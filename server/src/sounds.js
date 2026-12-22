// Custom announcement sounds: a signed-in player may record or upload their own
// clip for any spoken word; everyone at their table then hears it instead of
// the default (client/lib/voice.js). The browser decodes whatever it recorded
// or was given and sends plain 16-bit mono PCM WAV; here it is trimmed,
// levelled and encoded to MP3, which is what is stored (user_sounds.data) and
// served — so every clip plays everywhere and the length is measured here.
const db = require('./db')

// Clip names — keep in step with PHRASES in client/lib/voice.js.
const KEYS = [
  'passz', 'mehet', 'felveszem_a_talont', 'bemondom', 'jelentes', 'husz', 'negyven', 'adu', 'ellen',
  'teritett', 'kontra', 'rekontra', 'szubkontra', 'mordkontra', 'hirskontra', 'fedaksari', 'parti',
  'ulti', 'negy_asz', 'negyven_szaz', 'husz_szaz', 'durchmars', 'betli', 'piros', 'makk', 'zold', 'tok',
]
const MAX_BYTES = 1024 * 1024 // the WAV upload
const MAX_SECONDS = 3 // after trimming silence
const KBPS = 64

// lamejs ships its CommonJS entry as a browser script, so load the ES module.
let lamePromise = null
const lame = () => (lamePromise = lamePromise || import('@breezystack/lamejs'))

// PCM WAV → { rate, samples: Int16Array } (mono, 16-bit only), or throws.
function parseWav(buf) {
  if (buf.length < 44 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') {
    throw new Error('Hibás hangfájl')
  }
  let off = 12
  let fmt = null
  while (off + 8 <= buf.length) {
    const id = buf.toString('latin1', off, off + 4)
    const size = buf.readUInt32LE(off + 4)
    if (id === 'fmt ' && off + 24 <= buf.length) {
      fmt = { format: buf.readUInt16LE(off + 8), channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) }
    }
    if (id === 'data') {
      if (!fmt || fmt.format !== 1 || fmt.channels !== 1 || fmt.bits !== 16 || fmt.rate < 8000 || fmt.rate > 48000) {
        throw new Error('Hibás hangfájl')
      }
      const len = Math.min(size, buf.length - off - 8) & ~1
      const samples = new Int16Array(len / 2)
      for (let i = 0; i < samples.length; i++) samples[i] = buf.readInt16LE(off + 8 + i * 2)
      return { rate: fmt.rate, samples }
    }
    off += 8 + size + (size % 2)
  }
  throw new Error('Hibás hangfájl')
}

// Cut leading/trailing silence (keeping a short lead-in/out) and level the
// clip: towards a common loudness, never clipping, and not boosting plain noise.
function tidy(samples, rate) {
  let peak = 0
  for (const v of samples) peak = Math.max(peak, Math.abs(v))
  const threshold = Math.max(400, peak * 0.06)
  let a = 0
  let b = samples.length - 1
  while (a < samples.length && Math.abs(samples[a]) < threshold) a++
  while (b > a && Math.abs(samples[b]) < threshold) b--
  if (a >= b) throw new Error('A felvétel üres — nem hallatszik semmi')
  const out = samples.slice(Math.max(0, a - Math.round(rate * 0.03)), Math.min(samples.length, b + Math.round(rate * 0.08)))
  let sum = 0
  for (const v of out) sum += v * v
  const rms = Math.sqrt(sum / out.length)
  const gain = Math.min(4100 / rms, (0.95 * 32767) / peak, 8)
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(out[i] * gain)))
  return out
}

async function encodeMp3(samples, rate) {
  const { Mp3Encoder } = await lame()
  const enc = new Mp3Encoder(1, rate, KBPS)
  const parts = []
  for (let i = 0; i < samples.length; i += 1152) parts.push(enc.encodeBuffer(samples.subarray(i, i + 1152)))
  parts.push(enc.flush())
  return Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.length)))
}

// WAV upload → { mp3, duration } ready to store, or throws a user-facing error.
async function prepare(key, data) {
  if (!KEYS.includes(key)) throw new Error('Ismeretlen hang')
  const buf = Buffer.isBuffer(data) ? data : data instanceof ArrayBuffer ? Buffer.from(data) : null
  if (!buf || !buf.length) throw new Error('Hiányzó hangfájl')
  if (buf.length > MAX_BYTES) throw new Error('A hangfájl legfeljebb 1 MB lehet')
  const { rate, samples } = parseWav(buf)
  const clip = tidy(samples, rate)
  const duration = clip.length / rate
  if (duration > MAX_SECONDS) throw new Error('A hang legfeljebb 3 másodperc lehet')
  return { mp3: await encodeMp3(clip, rate), duration }
}

async function save(userId, key, data) {
  const { mp3, duration } = await prepare(key, data)
  await db.query(
    `INSERT INTO user_sounds (user_id, key, mime, data, duration, updated_at) VALUES ($1, $2, 'audio/mpeg', $3, $4, now())
     ON CONFLICT (user_id, key) DO UPDATE SET mime = 'audio/mpeg', data = $3, duration = $4, updated_at = now()`,
    [userId, key, mp3, duration],
  )
}

async function remove(userId, key) {
  await db.query('DELETE FROM user_sounds WHERE user_id = $1 AND key = $2', [userId, key])
}

// { userId: { key: version } } — version changes on every upload (cache buster).
async function listFor(userIds) {
  const ids = [...new Set((userIds || []).map(Number).filter(Number.isInteger))].slice(0, 8)
  const out = {}
  if (!ids.length) return out
  const { rows } = await db.query(
    'SELECT user_id, key, updated_at FROM user_sounds WHERE user_id = ANY($1::int[])', [ids])
  for (const r of rows) (out[r.user_id] = out[r.user_id] || {})[r.key] = new Date(r.updated_at).getTime()
  return out
}

async function get(userId, key) {
  const { rows } = await db.query('SELECT mime, data FROM user_sounds WHERE user_id = $1 AND key = $2', [userId, key])
  return rows[0] || null
}

module.exports = { KEYS, MAX_BYTES, MAX_SECONDS, parseWav, tidy, prepare, save, remove, listFor, get }
