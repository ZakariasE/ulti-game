// Information leaks: no client may ever receive a card it is not allowed to see
// (another player's hand, the talon, the acting player's legal cards) beyond
// what the rules reveal — see helpers/visibility.js for the list.
//
// Two layers:
//   1. Engine: after every move of a random simulation, each player's
//      resyncSnapshot (what a reconnecting client is sent) is checked.
//   2. Wire: real hands over socket.io; after every action, every event each
//      client has received is scanned for card ids it may not know yet.
const { resetDb } = require('../../__tests__/helpers/db')
const test = require('node:test')
const assert = require('node:assert/strict')
const S = require('../../__tests__/helpers/sockets')
const T = require('../../__tests__/helpers/table')
const { runSession } = require('../../__tests__/helpers/agent')
const { seededRandom, withRandom, seedMathRandom } = require('../../__tests__/helpers/rng')
const { visibleTo, cardIdsIn, talonOwnerOf, sitterWatches } = require('../../__tests__/helpers/visibility')
const { resyncSnapshot } = require('../resync')
const { G, C } = T

// ── 1. resync snapshots (engine) ───────────────────────────────────────────────

function checkSnapshots(state) {
  const owner = talonOwnerOf(state)
  for (const p of state.players) {
    const snap = resyncSnapshot(state, p.id)
    const allowed = visibleTo(state, p.id, owner)
    for (const id of cardIdsIn(snap)) {
      assert.ok(allowed.has(id), `resync for ${p.id} (${state.phase}/${state.bidding && state.bidding.phase}) contains ${id}`)
    }
    // …and it carries the player's real hand and whose turn it is.
    assert.deepEqual(snap.myHand.map((c) => c.id), (state.hands[p.id] || []).map((c) => c.id))
    if (state.phase === 'BIDDING') assert.equal(snap.currentTurnId, T.bidder(state))
    if (state.phase === 'PLAYING') {
      assert.deepEqual(snap.currentTrick, state.play.currentTrick.cards)
      assert.equal(snap.completedTricks.length, state.play.completedTricks.length)
      assert.equal(snap.declarerId, state.play.declarerId)
      assert.equal(snap.myTalon !== null, p.id === state.play.declarerId, 'only the declarer gets the talon')
    }
  }
}

for (const [label, players, options] of [
  ['3 players, base', 3, {}],
  ['4 players, base (sitter)', 4, {}],
  ['3 players, félkez + kötelező (ulti reveal)', 3, { felkezes: true, buli: { on: true, handsPerBuli: 6 }, kotelezo: { on: true } }],
  ['4 players, félkez + kötelező', 4, { felkezes: true, buli: { on: true, handsPerBuli: 6 }, kotelezo: { on: true } }],
]) {
  test(`resync snapshots never show a card the player may not see — ${label}`, () => {
    for (let k = 0; k < 6; k++) {
      const rng = seededRandom(500 + k)
      withRandom(rng, () => runSession({ rng, players, options, hands: 12, newGame: T.newGame, dealSeeded: T.dealSeeded, onStep: checkSnapshots }))
    }
  })
}

// ── 2. over the wire ───────────────────────────────────────────────────────────

let srv
test.before(async () => {
  seedMathRandom(99)
  srv = await S.startServer()
  await resetDb()
})
test.after(() => srv.close())

// Watch a table: after every action, check each client's new events.
function watch(t) {
  const known = {} // pid → Set of ids it was allowed to see so far this game
  const seen = {} // pid → index of the next unchecked event
  const legalLeaks = []
  const pids = Object.keys(t.byPid)
  pids.forEach((p) => { known[p] = new Set(); seen[p] = 0 })
  return {
    legalLeaks,
    async check() {
      await S.pause(5)
      const owner = talonOwnerOf(t.state)
      for (const pid of pids) {
        for (const id of visibleTo(t.state, pid, owner)) known[pid].add(id)
        const c = t.byPid[pid]
        for (; seen[pid] < c.events.length; seen[pid]++) {
          let [ev, data] = c.events[seen[pid]]
          if (ev === 'play:turnStart' && data.currentPlayerId !== pid) {
            // Known leak (PR #7): the acting player's legal cards go to everyone.
            if (data.legalCardIds.length || data.marriageOptions.length) legalLeaks.push(data)
            data = { ...data, legalCardIds: [], marriageOptions: [] }
          }
          for (const id of cardIdsIn(data)) {
            assert.ok(known[pid].has(id), `${pid} received ${id} in "${ev}" — not theirs to see`)
          }
        }
      }
    },
    newHand() { pids.forEach((p) => known[p].clear()) },
  }
}

// Drive a hand: `script(state, who)` returns [event, payload] for the bidder; play
// uses the first legal card. Optional claim after trick `claimAt`.
async function drive(t, w, { script, claimAt = null, trump = 'makk' }) {
  const s = t.state
  await w.check()
  while (s.phase === 'BIDDING') {
    const who = S.bidderId(s)
    const [ev, payload] = script(s, who)
    await S.act(t, who, ev, payload)
    await w.check()
  }
  while (s.phase === 'PLAYING') {
    if (s.play.kontraNego) {
      for (const id of G.kontraNegoPending(s)) await S.act(t, id, 'kontra:nego', { lanes: [] })
    } else if (s.play.claim) {
      for (const id of s.play.defenderIds) await S.act(t, id, 'claim:respond', { agree: true })
    } else if (claimAt != null && s.play.trickCount === claimAt && s.play.currentTrick.cards.length === 0) {
      claimAt = null
      await S.act(t, s.play.declarerId, 'claim:start')
    } else {
      const who = T.toPlay(s)
      const cardId = G._getLegalCardIds(s, who)[0]
      if (!s.play.openingLeadDone) await S.act(t, who, 'play:firstLead', { cardId, trumpSuit: s.play.declaration.trumpSuit || s.play.declaration.isNoTrump ? undefined : trump, announcedMarriages: [] })
      else await S.act(t, who, 'card:play', { cardId })
    }
    await w.check()
  }
  await S.pause(30)
  await w.check()
}

// Opener declares `first`; the next player robs and declares `second`; all pass.
const robScript = (first, second) => (s, who) => {
  const b = s.bidding
  if (b.phase === 'DISCARD') return ['bid:discard', { cardIds: s.hands[who].slice(0, 2).map((c) => c.id) }]
  if (b.phase === 'DECLARE') return ['bid:declare', b.currentHighBid ? second : first]
  const robbed = b.history.some((h) => h.action === 'rob')
  if (b.phase === 'ROB_OFFER' && !robbed && b.currentHighBid.playerId !== who) return ['bid:rob', {}]
  return ['bid:pass', {}]
}

test('wire, 3 players: a rob, a claim (declarer\'s hand shown) — nobody sees anything else', async () => {
  const t = await S.table(srv, 3)
  const w = watch(t)
  await drive(t, w, { script: robScript(C.parti(), C.ulti()), claimAt: 3 })
  assert.equal(t.state.phase, 'SCORING')
  assert.equal(t.state.play.completedTricks.length, 10)
})

test('wire, 4 players: the sitter sees exactly the hands they may watch, the others nothing extra', async () => {
  const t = await S.table(srv, 4)
  const w = watch(t)
  const sitter = t.state.sittingOutId
  await drive(t, w, { script: robScript(C.parti(), C.betli()) })
  const got = t.byPid[sitter].events.filter(([e]) => e === 'sitter:hand').map(([, d]) => d.playerId)
  assert.deepEqual([...new Set(got)].sort(), sitterWatches(t.state).sort())
  for (const [pid, c] of Object.entries(t.byPid)) {
    if (pid !== sitter) assert.ok(!c.events.some(([e]) => e === 'sitter:hand'), `${pid} got sitter:hand`)
  }
})

test('wire, terített betli: every hand is shown after trick 1, not before', async () => {
  const t = await S.table(srv, 3)
  const w = watch(t)
  await drive(t, w, { script: (s, who) => (s.bidding.phase === 'DISCARD' ? ['bid:discard', { cardIds: s.talonInHand.cardIds }] : s.bidding.phase === 'DECLARE' ? ['bid:declare', C.openBetli()] : ['bid:pass', {}]) })
  for (const c of t.clients) {
    const i = c.events.findIndex(([e]) => e === 'hands:revealed')
    if (t.state.play.trickCount === 1 && t.state.play.completedTricks[0].winnerId === t.state.play.declarerId) continue // lost at trick 1: no reveal
    assert.ok(i > c.events.findIndex(([e]) => e === 'trick:completed'), 'revealed only after trick 1')
  }
})

test('wire, félkez + kötelező: the required-ulti 5 cards are shown to all, nothing more', async () => {
  const t = await S.table(srv, 3, { options: { felkezes: true, buli: { on: true }, kotelezo: { on: true } } })
  const w = watch(t)
  let declared = false
  await drive(t, w, {
    script: (s, who) => {
      const b = s.bidding
      if (b.phase === 'POST_DEAL_DISCARD') return ['bid:discard', { cardIds: s.hands[who].slice(-2).map((c) => c.id) }]
      if (b.phase === 'BID' && !declared) {
        declared = true
        // An ulti in a suit with ≤ 3 cards in the 5-card hand → it is revealed.
        const counts = {}
        s.hands[who].forEach((c) => { counts[c.suit] = (counts[c.suit] || 0) + 1 })
        const suit = ['makk', 'zold', 'tok', 'piros'].find((x) => (counts[x] || 0) <= 3)
        return ['bid:declare', C.ulti({ suit })]
      }
      return ['bid:pass', {}]
    },
  })
  assert.ok(t.clients.every((c) => c.events.some(([e, d]) => e === 'felkezes:reveal' && d && d.cards.length === 5)))
})

test('wire: play:turnStart gives the legal cards / marriage options only to the player to act', {
  todo: 'handlers._promptNextTurn broadcasts legalCardIds (on a lead: the whole hand) and marriageOptions (which K+O pairs they hold) to the whole room. Fixed by PR #7 (_publicTurn).',
}, async () => {
  const t = await S.table(srv, 3)
  const w = watch(t)
  await drive(t, w, { script: robScript(C.parti(), C.ulti()) })
  assert.deepEqual(w.legalLeaks, [])
})
