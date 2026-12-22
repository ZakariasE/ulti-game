// Custom announcement sounds: WAV upload → trimmed, levelled MP3; DB round trip.
process.env.PGLITE_DIR = ':memory:'
delete process.env.DATABASE_URL
const test = require('node:test')
const assert = require('node:assert')
const sounds = require('../../sounds')
const db = require('../../db')

// 16-bit PCM WAV: `pad` s of silence, `secs` s of a 440 Hz tone at `amp`, `pad` s of silence.
function wav(secs, { rate = 22050, amp = 3000, pad = 0, channels = 1, bits = 16 } = {}) {
  const n = Math.round(rate * (secs + 2 * pad))
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8, 'latin1')
  b.write('fmt ', 12, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(channels, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(bits, 34)
  b.write('data', 36, 'latin1'); b.writeUInt32LE(n * 2, 40)
  const start = Math.round(rate * pad)
  const end = start + Math.round(rate * secs)
  for (let i = start; i < end; i++) b.writeInt16LE(Math.round(amp * Math.sin((i / rate) * 2 * Math.PI * 440)), 44 + i * 2)
  return b
}
const isMp3 = (buf) => buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0

test('prepare: encodes to MP3, trims silence, checks the trimmed length', async () => {
  const { mp3, duration } = await sounds.prepare('passz', wav(0.8, { pad: 1 }))
  assert.ok(isMp3(mp3), 'MP3 frame header')
  assert.ok(duration > 0.8 && duration < 1, `trimmed to ~0.9 s, got ${duration}`)
  // 2.5 s of speech inside 2 s of silence on each side is fine after trimming…
  assert.ok((await sounds.prepare('passz', wav(2.5, { pad: 2 }))).duration < 3)
  // …3.5 s of sound is not.
  await assert.rejects(sounds.prepare('passz', wav(3.5)), /3 másodperc/)
})

test('prepare: rejects bad input', async () => {
  await assert.rejects(sounds.prepare('nope', wav(1)), /Ismeretlen hang/)
  await assert.rejects(sounds.prepare('passz', Buffer.from('ID3 this is an mp3, not a wav')), /Hibás hangfájl/)
  await assert.rejects(sounds.prepare('passz', wav(1, { channels: 2 })), /Hibás hangfájl/)
  await assert.rejects(sounds.prepare('passz', wav(1, { bits: 8 })), /Hibás hangfájl/)
  await assert.rejects(sounds.prepare('passz', wav(1, { amp: 0 })), /üres/)
  await assert.rejects(sounds.prepare('passz', Buffer.alloc(sounds.MAX_BYTES + 1)), /1 MB/)
})

test('tidy: levels quiet and loud clips without clipping', () => {
  const quiet = sounds.parseWav(wav(1, { amp: 600 }))
  const loud = sounds.parseWav(wav(1, { amp: 30000 }))
  const peak = (s) => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  const q = sounds.tidy(quiet.samples, quiet.rate)
  const l = sounds.tidy(loud.samples, loud.rate)
  assert.ok(peak(q) > 3000, `quiet clip boosted (${peak(q)})`)
  assert.ok(peak(l) < 32767 * 0.96, `loud clip not clipped (${peak(l)})`)
  assert.ok(Math.abs(peak(q) - peak(l)) < 1000, 'similar level afterwards')
})

test('save / listFor / get / remove', async () => {
  const { rows } = await db.query(
    "INSERT INTO users (username, username_lc, password_hash) VALUES ('Anna', 'anna', 'x') RETURNING id")
  const uid = rows[0].id
  await sounds.save(uid, 'passz', wav(0.5))
  await sounds.save(uid, 'kontra', wav(1))
  const listed = await sounds.listFor([uid, 999])
  assert.deepStrictEqual(Object.keys(listed[uid]).sort(), ['kontra', 'passz'])
  assert.ok(!listed[999])
  const clip = await sounds.get(uid, 'passz')
  assert.strictEqual(clip.mime, 'audio/mpeg')
  assert.ok(isMp3(Buffer.from(clip.data)))
  await sounds.remove(uid, 'passz')
  assert.deepStrictEqual(Object.keys((await sounds.listFor([uid]))[uid]), ['kontra'])
})
