// Custom announcement sounds: a signed-in player may record their own clip for
// any spoken word; everyone at their table then hears it instead of the
// default (client/lib/voice.js). Stored in the database (user_sounds.data).
const db = require('./db')

// Clip names — keep in step with PHRASES in client/lib/voice.js.
const KEYS = [
  'passz', 'mehet', 'felveszem_a_talont', 'bemondom', 'jelentes', 'husz', 'negyven', 'adu', 'ellen',
  'teritett', 'kontra', 'rekontra', 'szubkontra', 'mordkontra', 'hirskontra', 'fedaksari', 'parti',
  'ulti', 'negy_asz', 'negyven_szaz', 'husz_szaz', 'durchmars', 'betli', 'piros', 'makk', 'zold', 'tok',
]
const MAX_BYTES = 1024 * 1024
const MAX_SECONDS = 3

// Sniff the container from the first bytes; the browser-reported type is not trusted.
function sniff(buf) {
  if (buf.length < 12) return null
  if (buf.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg'
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WAVE') return 'audio/wav'
  if (buf.toString('latin1', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'audio/mpeg'
  return null
}

// Exact length for PCM WAV (byte rate in the header); null for other formats.
function wavSeconds(buf) {
  let off = 12
  let byteRate = null
  while (off + 8 <= buf.length) {
    const id = buf.toString('latin1', off, off + 4)
    const size = buf.readUInt32LE(off + 4)
    if (id === 'fmt ' && off + 16 <= buf.length) byteRate = buf.readUInt32LE(off + 16)
    if (id === 'data') return byteRate ? size / byteRate : null
    off += 8 + size + (size % 2)
  }
  return null
}

// Validates an upload; returns { mime, duration } or throws a user-facing error.
// The client measures the length by decoding the clip; WAV is checked here too.
function validate(key, data, duration) {
  if (!KEYS.includes(key)) throw new Error('Ismeretlen hang')
  const buf = Buffer.isBuffer(data) ? data : data instanceof ArrayBuffer ? Buffer.from(data) : null
  if (!buf || !buf.length) throw new Error('Hiányzó hangfájl')
  if (buf.length > MAX_BYTES) throw new Error('A hangfájl legfeljebb 1 MB lehet')
  const mime = sniff(buf)
  if (!mime) throw new Error('Csak MP3, OGG vagy WAV hangfájl tölthető fel')
  const secs = mime === 'audio/wav' ? wavSeconds(buf) : Number(duration)
  if (!(secs > 0)) throw new Error('Hiányzó hangfájl')
  if (secs > MAX_SECONDS + 0.05) throw new Error('A hang legfeljebb 3 másodperc lehet')
  return { buf, mime, duration: secs }
}

async function save(userId, key, data, duration) {
  const v = validate(key, data, duration)
  await db.query(
    `INSERT INTO user_sounds (user_id, key, mime, data, duration, updated_at) VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (user_id, key) DO UPDATE SET mime = $3, data = $4, duration = $5, updated_at = now()`,
    [userId, key, v.mime, v.buf, v.duration],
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

module.exports = { KEYS, MAX_BYTES, MAX_SECONDS, sniff, wavSeconds, validate, save, remove, listFor, get }
