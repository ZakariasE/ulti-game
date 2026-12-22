// Custom announcement sounds: upload validation and the DB round trip.
process.env.PGLITE_DIR = ':memory:'
delete process.env.DATABASE_URL
const test = require('node:test')
const assert = require('node:assert')
const sounds = require('../../sounds')
const db = require('../../db')

// A PCM WAV of `secs` seconds of silence (8 kHz, 8-bit mono).
function wav(secs) {
  const n = Math.round(8000 * secs)
  const b = Buffer.alloc(44 + n, 0x80)
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8, 'latin1')
  b.write('fmt ', 12, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34)
  b.write('data', 36, 'latin1'); b.writeUInt32LE(n, 40)
  return b
}
const mp3 = (bytes = 2000) => Buffer.concat([Buffer.from('ID3'), Buffer.alloc(bytes - 3)])

test('validate: format, size, length and key', () => {
  assert.strictEqual(sounds.validate('passz', wav(1)).mime, 'audio/wav')
  assert.strictEqual(sounds.validate('passz', mp3(), 2.5).mime, 'audio/mpeg')
  assert.strictEqual(sounds.validate('kontra', Buffer.concat([Buffer.from('OggS'), Buffer.alloc(20)]), 1).mime, 'audio/ogg')
  assert.throws(() => sounds.validate('nope', mp3(), 1), /Ismeretlen hang/)
  assert.throws(() => sounds.validate('passz', Buffer.from('<html>not audio</html>'), 1), /MP3, OGG vagy WAV/)
  assert.throws(() => sounds.validate('passz', mp3(sounds.MAX_BYTES + 1), 1), /1 MB/)
  assert.throws(() => sounds.validate('passz', wav(3.5)), /3 másodperc/) // WAV length read from the header
  assert.throws(() => sounds.validate('passz', mp3(), 4), /3 másodperc/)
  assert.throws(() => sounds.validate('passz', mp3()), /Hiányzó/) // other formats need the measured length
})

test('save / listFor / get / remove', async () => {
  const { rows } = await db.query(
    "INSERT INTO users (username, username_lc, password_hash) VALUES ('Anna', 'anna', 'x') RETURNING id")
  const uid = rows[0].id
  await sounds.save(uid, 'passz', wav(0.5))
  await sounds.save(uid, 'kontra', mp3(), 1)
  const listed = await sounds.listFor([uid, 999])
  assert.deepStrictEqual(Object.keys(listed[uid]).sort(), ['kontra', 'passz'])
  assert.ok(!listed[999])
  const clip = await sounds.get(uid, 'passz')
  assert.strictEqual(clip.mime, 'audio/wav')
  assert.ok(Buffer.from(clip.data).equals(wav(0.5)))
  await sounds.remove(uid, 'passz')
  assert.deepStrictEqual(Object.keys((await sounds.listFor([uid]))[uid]), ['kontra'])
})
