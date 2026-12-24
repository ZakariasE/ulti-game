// Only the table host (who opened the room) may start the game, change the
// stake and close the table; closing sends everyone back to the start screen.
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const { Server } = require('socket.io')
const { io: ioClient } = require('socket.io-client')
const { registerHandlers } = require('../../socket/handlers')
const rooms = require('../../rooms/RoomManager')

let server, io, url
test.before(async () => {
  server = http.createServer()
  io = new Server(server)
  io.on('connection', (socket) => registerHandlers(io, socket))
  await new Promise((r) => server.listen(0, r))
  url = `http://localhost:${server.address().port}`
})
test.after(() => {
  io.close()
  server.close()
  for (const timer of rooms.emptyTimers.values()) clearTimeout(timer)
})

function connect() {
  const c = ioClient(url, { transports: ['websocket'], forceNew: true })
  c.events = []
  c.onAny((ev, data) => c.events.push([ev, data]))
  return c
}
const waitFor = (c, ev, pred = () => true, ms = 2000) => new Promise((resolve, reject) => {
  const seen = c.events.find(([e, d]) => e === ev && pred(d))
  if (seen) return resolve(seen[1])
  const timer = setTimeout(() => reject(new Error(`timeout waiting for ${ev}`)), ms)
  c.on(ev, function on(d) { if (pred(d)) { clearTimeout(timer); c.off(ev, on); resolve(d) } })
})
const settle = () => new Promise((r) => setTimeout(r, 80))
const errors = (c) => c.events.filter(([e]) => e === 'game:error').map(([, d]) => d.message)

async function lobby() {
  const cs = [connect(), connect(), connect()]
  cs[0].emit('room:create', { playerName: 'Host', options: {} })
  const { roomCode } = await waitFor(cs[0], 'room:created')
  for (const [i, c] of cs.slice(1).entries()) {
    c.emit('room:join', { roomCode, playerName: `P${i + 1}` })
    await waitFor(c, 'room:joined')
  }
  return { cs, roomCode }
}

test('the creator is the host; a non-host cannot start the game', async () => {
  const { cs, roomCode } = await lobby()
  try {
    const state = rooms.getRoom(roomCode)
    assert.deepEqual(state.players.map((p) => !!p.isHost), [true, false, false])
    cs[1].emit('game:start', { roomCode })
    await settle()
    assert.deepEqual(errors(cs[1]), ['Csak a házigazda indíthatja a játékot'])
    assert.equal(state.phase, 'LOBBY')
    cs[0].emit('game:start', { roomCode })
    await waitFor(cs[0], 'bid:state')
  } finally { cs.forEach((c) => c.close()) }
})

test('if the host leaves the lobby, the next player becomes host', async () => {
  const { cs, roomCode } = await lobby()
  try {
    cs[0].emit('room:create', { playerName: 'Host', options: {} }) // leaves this room for a new one
    await settle()
    const state = rooms.getRoom(roomCode)
    assert.equal(state.players.length, 2)
    assert.equal(state.players.filter((p) => p.isHost).length, 1)
    assert.ok(state.players[0].isHost)
  } finally { cs.forEach((c) => c.close()) }
})

test('only the host changes the stake and closes; closing sends everyone out', async () => {
  const { cs, roomCode } = await lobby()
  try {
    cs[0].emit('game:start', { roomCode })
    await Promise.all(cs.map((c) => waitFor(c, 'bid:state')))
    const state = rooms.getRoom(roomCode)
    state.phase = 'BULI_OVER' // stand-in for a finished buli

    cs[1].emit('buli:stake', { roomCode, stake: 0, currency: 'HUF' })
    cs[2].emit('game:close', { roomCode })
    await settle()
    assert.deepEqual(errors(cs[1]), ['Csak a házigazda módosíthatja a beállításokat'])
    assert.deepEqual(errors(cs[2]), ['Csak a házigazda zárhatja le az asztalt'])
    assert.equal(state.options.stake, 1)
    assert.ok(rooms.getRoom(roomCode), 'a non-host close must not end the table')

    cs[0].emit('buli:stake', { roomCode, stake: 5, currency: 'EUR' })
    await Promise.all(cs.map((c) => waitFor(c, 'table:settings', (d) => d.options.stake === 5 && d.options.currency === 'EUR')))

    cs[0].emit('game:close', { roomCode })
    await Promise.all(cs.map((c) => waitFor(c, 'game:left')))
    assert.equal(rooms.getRoom(roomCode), null)
    for (const c of cs) assert.equal(rooms.getRoomBySocket(c.id), null)

    // Rejoining the closed table fails.
    cs[1].emit('room:rejoin', { roomCode })
    await waitFor(cs[1], 'room:rejoinFailed')
  } finally { cs.forEach((c) => c.close()) }
})
