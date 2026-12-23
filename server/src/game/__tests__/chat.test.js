const test = require('node:test')
const assert = require('node:assert')
const { addChatMessage, MAX_LEN, MAX_HISTORY } = require('../chat')

const room = () => ({ players: [{ id: 'a', name: 'Anna' }, { id: 'b', name: 'Bence' }] })

test('stores a trimmed message with the sender name', () => {
  const s = room()
  const m = addChatMessage(s, 'a', '  szia   mindenki \n', 1000)
  assert.deepStrictEqual(m, { id: 1, playerId: 'a', name: 'Anna', text: 'szia mindenki', ts: 1000 })
  assert.strictEqual(s.chat.length, 1)
})

test('empty messages are dropped; long ones cut', () => {
  const s = room()
  assert.strictEqual(addChatMessage(s, 'a', '   ', 1), null)
  assert.strictEqual(addChatMessage(s, 'a', 'x'.repeat(500), 2).text.length, MAX_LEN)
})

test('only seated players may chat', () => {
  assert.throws(() => addChatMessage(room(), 'zz', 'hi', 1))
})

test('a burst of more than 5 in 5 s is refused, per seat', () => {
  const s = room()
  for (let i = 0; i < 5; i++) addChatMessage(s, 'a', 'm' + i, 1000 + i)
  assert.throws(() => addChatMessage(s, 'a', 'too fast', 1010), /lassíts/)
  assert.ok(addChatMessage(s, 'b', 'other seat fine', 1010))
  assert.ok(addChatMessage(s, 'a', 'later ok', 7000))
})

test('history keeps the last 100', () => {
  const s = room()
  for (let i = 0; i < MAX_HISTORY + 20; i++) addChatMessage(s, i % 2 ? 'a' : 'b', 'm' + i, i * 2000)
  assert.strictEqual(s.chat.length, MAX_HISTORY)
  assert.strictEqual(s.chat[0].text, 'm20')
})
