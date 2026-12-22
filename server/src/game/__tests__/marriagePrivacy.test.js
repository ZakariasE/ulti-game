// Announced marriages (jelentés) are public only by value (20 / 40): no event
// may carry the suit, which would reveal the announcer's King + Over.
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
// No shuffle: the deck is dealt in order, so every hand holds a King + Over
// (makk / piros / tök) and the announcements happen in the first trick.
// Must be stubbed before GameState (via handlers) loads and copies it.
require('../deck').shuffle = (d) => d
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

// A bot that declares a plain Parti when it opens (putting down its last two
// cards — the picked-up talon), passes otherwise, and
// announces every marriage it holds on its first card.
function bot(name) {
  const c = ioClient(url, { transports: ['websocket'], forceNew: true })
  c.events = []
  c.onAny((ev, data) => c.events.push([ev, data]))
  c.on('room:created', (d) => { c.pid = d.playerId; c.room = d.roomCode })
  c.on('room:joined', (d) => { c.pid = d.playerId; c.room = d.roomCode })
  c.on('hand:dealt', (d) => { c.hand = d.hand })
  c.on('bid:state', (d) => {
    if (d.currentBidderId !== c.pid) return
    if (d.phase === 'DISCARD') {
      c.emit('bid:discard', { roomCode: c.room, cardIds: c.hand.slice(-2).map((x) => x.id) })
      c.emit('bid:declare', { roomCode: c.room, type: 'simple', color: 'normal' })
    } else if (d.phase !== 'DECLARE') c.emit('bid:pass', { roomCode: c.room })
  })
  c.on('play:turnStart', (d) => {
    if (d.currentPlayerId !== c.pid || !d.legalCardIds.length) return
    const payload = { roomCode: c.room, cardId: d.legalCardIds[0], announcedMarriages: d.marriageOptions || [] }
    if (d.needsOpeningLead) c.emit('play:firstLead', { ...payload, trumpSuit: 'makk' })
    else c.emit('card:play', payload)
  })
  c.on('round:completed', () => setTimeout(() => c.emit('round:continue', { roomCode: c.room }), 20))
  return c
}

const waitFor = (c, ev, pred = () => true, ms = 5000) => new Promise((resolve, reject) => {
  const seen = c.events.find(([e, d]) => e === ev && pred(d))
  if (seen) return resolve(seen[1])
  const timer = setTimeout(() => reject(new Error(`timeout waiting for ${ev}`)), ms)
  c.on(ev, function on(d) { if (pred(d)) { clearTimeout(timer); c.off(ev, on); resolve(d) } })
})

// Any marriage-shaped object ({ value: 20|40, … }) that also names a suit.
function suitedMarriages(x, out = []) {
  if (Array.isArray(x)) x.forEach((v) => suitedMarriages(v, out))
  else if (x && typeof x === 'object') {
    if ((x.value === 20 || x.value === 40) && 'suit' in x) out.push(x)
    Object.values(x).forEach((v) => suitedMarriages(v, out))
  }
  return out
}

test('marriage announcements reach the table as values only', async () => {
  const bots = ['A', 'B', 'C'].map(bot)
  try {
    bots[0].emit('room:create', { playerName: 'A', options: {} })
    await waitFor(bots[0], 'room:created')
    for (const b of bots.slice(1)) {
      b.emit('room:join', { roomCode: bots[0].room, playerName: 'B' })
      await waitFor(b, 'room:joined')
    }
    bots[0].emit('game:start', { roomCode: bots[0].room })

    // Play hands until both announcement paths have fired: the declarer's
    // (declarer:marriages) and a defender's (marriage:announced).
    const announced = (ev) => bots[0].events.some(([e, d]) => e === ev &&
      (d.announcedMarriages || d.marriages || []).length > 0)
    for (let i = 0; i < 400 && !(announced('declarer:marriages') && announced('marriage:announced')); i++) {
      await new Promise((r) => setTimeout(r, 25))
    }
    assert.ok(announced('declarer:marriages'), 'the declarer announced no marriage')
    assert.ok(announced('marriage:announced'), 'no defender announced a marriage')

    // A rejoin snapshot mid-hand must not carry suits either.
    const state = rooms.getRoom(bots[0].room)
    const { resyncSnapshot } = require('../../socket/resync')
    for (const p of state.players) assert.deepEqual(suitedMarriages(resyncSnapshot(state, p.id)), [])

    for (const b of bots) {
      const live = b.events.filter(([e]) => e !== 'round:completed') // a finished hand's result may name suits
      assert.deepEqual(suitedMarriages(live.map(([, d]) => d)), [], `${b.pid} received a marriage suit`)
    }
  } finally {
    bots.forEach((b) => b.close())
  }
})
