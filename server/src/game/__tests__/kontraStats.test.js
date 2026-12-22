// Kontra statistics (stats/kontra.js): aggregation over recorded hands.
const test = require('node:test')
const assert = require('node:assert/strict')
const G = require('../GameState')
const { aggregateKontra, handKontraRows } = require('../../stats/kontra')

const replay = (o) => ({ v: 1, seats: ['a', 'b', 'c'], felkez: false, bids: [], events: [], kontra: {}, ...o })

// Félkez Parti by b (seat 1): c kontras in the 5-card round (×4), b rekontras on
// the opening lead (×2), c szubkontras in the post-trick-1 negotiation (×2) → ×16.
const felkezParti = {
  entry: {
    declarerId: 'b', felkez: true, buliIndex: null, contract: 'Parti (Makk)',
    sayings: [{ label: 'Parti', won: false, ellen: false, kontra: 16, delta: -64 }],
  },
  replay: replay({
    felkez: true,
    bids: [[1, 'declare', 'Parti (Makk)'], [2, 'kontra', ['parti']], [0, 'pass'], [1, 'pass']],
    decl: { scoring: ['parti'], trump: 'makk' },
    kontra: { parti: [16, 3] },
    events: [
      { t: 0, i: 0, by: 1, k: ['parti'] },
      { t: 1, i: 0, by: 1, mehet: 1 },
      { t: 1, i: 0, by: 2, k: ['parti'], nego: 1 },
      { t: 1, i: 0, by: 0, k: ['parti'], nego: 1 }, // same negotiation round: one step
      { t: 1, i: 0, by: 1, mehet: 1 },
    ],
  }),
  stake: 10, currency: 'HUF', n_players: 3,
}

// An old teljes-kéz Ulti + Parti (no replay): ulti kontra'd ×2 and won.
const oldTeljes = {
  entry: {
    declarerId: 'a', felkez: false, buliIndex: null,
    sayings: [
      { label: 'Ulti', won: true, kontra: 2, delta: 8 },
      { label: 'Parti', won: true, kontra: 1, delta: 1 },
      { label: 'Csendes ulti', won: true, kontra: 1, delta: 2 },
    ],
  },
  replay: null, stake: 1, currency: 'HUF', n_players: 3,
}

// An old félkez Ulti (no replay) at ×4: one 5-card kontra or kontra + rekontra.
const oldFelkez = {
  entry: { declarerId: 'a', felkez: true, buliIndex: null, sayings: [{ label: 'Ulti', won: false, kontra: 4, delta: -128 }] },
  replay: null, stake: 1, currency: 'HUF', n_players: 3,
}

// Teljes Betli by a, individual kontra: b (seat 1) kontras his line, c does not. Won.
const betli = {
  entry: { declarerId: 'a', felkez: false, buliIndex: null, sayings: [{ label: 'Betli', won: true, kontra: 1, delta: 5 }] },
  replay: replay({
    decl: { scoring: ['betli'], noTrump: true },
    kontra: { S1: [2, 1], S2: [1, 0] },
    events: [{ t: 0, i: 1, by: 1, k: ['S1'] }],
  }),
  stake: 2, currency: 'EUR', n_players: 3,
}

// 4-player buli hand: d sits out; parti kontra'd ×2 by c, won by a.
const buli4 = {
  entry: {
    declarerId: 'a', sittingOutId: 'd', felkez: false, buliIndex: 0,
    sayings: [{ label: 'Parti', won: true, kontra: 2, delta: 2 }],
  },
  replay: replay({ decl: { scoring: ['parti'] }, kontra: { parti: [2, 1] }, events: [{ t: 0, i: 1, by: 1, k: ['parti'] }] }),
  stake: 1, currency: 'HUF', n_players: 4,
}

const as = (row, pid) => ({ ...row, pid })

test('félkez chain: steps, timing, who gave it and the kontra share of the result', () => {
  const [d] = handKontraRows(as(felkezParti, 'b'))
  assert.deepEqual(
    { type: d.type, role: d.role, kontrad: d.kontrad, level: d.level, steps: d.steps, first: d.first, won: d.won },
    { type: 'Parti', role: 'declarer', kontrad: true, level: 16, steps: 3, first: 'five', won: false },
  )
  assert.equal(d.points, -60) // 4 per defender at ×1 → −64, so −60 is the kontra's
  assert.equal(d.money, -1200) // 60 × 2 defenders × stake 10
  const [c] = handKontraRows(as(felkezParti, 'c'))
  assert.equal(c.gave, true)
  assert.equal(c.points, 60)
  assert.equal(c.money, 600)
  const [a] = handKontraRows(as(felkezParti, 'a'))
  assert.equal(a.gave, false) // a only joined the szubkontra
})

test('old hands without a replay: timing from the level where it is certain', () => {
  const rows = handKontraRows(as(oldTeljes, 'a'))
  assert.deepEqual(rows.map((r) => r.type), ['Ulti', 'Parti']) // csendes ulti has no kontra
  assert.deepEqual([rows[0].steps, rows[0].first, rows[0].points], [1, 'ten', 4])
  assert.equal(rows[1].kontrad, false)
  const [u] = handKontraRows(as(oldFelkez, 'a'))
  assert.deepEqual([u.steps, u.first, u.points], [null, 'unknown', -96])
})

test('individual betli lines are judged per defender', () => {
  const [b] = handKontraRows(as(betli, 'b'))
  assert.deepEqual([b.kontrad, b.gave, b.points, b.money], [true, true, -5, -10])
  const [c] = handKontraRows(as(betli, 'c'))
  assert.equal(c.kontrad, false)
  const [a] = handKontraRows(as(betli, 'a'))
  assert.deepEqual([a.kontrad, a.level, a.points, a.money], [true, 2, 2.5, 10])
})

test('buli money: the standing is settled against every other player', () => {
  const [a] = handKontraRows(as(buli4, 'a'))
  assert.equal(a.money, 3) // +1 raw kontra share × 3 other players
  assert.deepEqual(handKontraRows(as(buli4, 'd')), []) // sat this hand out
})

test('aggregateKontra totals, steps and timing buckets', () => {
  const rows = [as(felkezParti, 'b'), as(oldTeljes, 'b'), as(oldFelkez, 'b'), as(betli, 'b'), as(buli4, 'b')]
  const eur = (v, cur) => (cur === 'EUR' ? null : v) // no EUR rate known
  const k = aggregateKontra(rows, eur)
  assert.equal(k.unconverted, 1)
  const { declarer, defender } = k.totals
  assert.deepEqual([declarer.n, declarer.kontrad, declarer.kontradWon, declarer.rekontra], [1, 1, 0, 1])
  assert.deepEqual([defender.n, defender.kontrad, defender.kontradWon, defender.plainWon], [5, 4, 1, 0])
  assert.deepEqual([defender.gave, defender.gaveKnown], [2, 2])
  assert.equal(defender.points, -4 + 96 - 5 - 1)
  assert.equal(defender.money, -4 + 96 + 0 - 1)
  const parti = k.byType.find((t) => t.type === 'Parti')
  assert.deepEqual([parti.declarer.kontrad, parti.defender.kontrad, parti.defender.n], [1, 1, 2])
  assert.deepEqual(k.bySteps.map((s) => s.step), ['1', '3', '?'])
  assert.deepEqual(k.byTiming.map((s) => s.timing), ['five', 'ten', 'unknown'])
  assert.equal(k.byTiming.find((s) => s.timing === 'ten').defender.n, 3)
})

test('a hand played through the engine yields the same kontra story', () => {
  const st = G.createGameState('TEST01', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], { felkezes: true })
  st.players.forEach((p, i) => { p.seatIndex = i })
  G.applyDeal(st)
  const at = (s) => st.players.find((p) => p.handSeat === s)
  const s0 = st.bidding.currentBidderSeat
  const decl = at(s0)
  const d1 = at((s0 + 1) % 3)
  const d2 = at((s0 + 2) % 3)
  G.applyDeclare(st, decl.id, { type: 'simple', color: 'normal', trumpSuit: 'makk' })
  G.applyBiddingKontra(st, d1.id, ['parti']) // 5 cards: ×4
  G.applyBidPass(st, d2.id)
  G.applyBidPass(st, decl.id)
  G.applyBidDiscard(st, decl.id, st.hands[decl.id].slice(0, 2).map((c) => c.id))
  while (st.phase === 'BIDDING') G.applyBidPass(st, at(st.bidding.currentBidderSeat).id)
  G.applyKontra(st, decl.id, ['parti']) // rekontra on the opening lead: ×2
  let first = true
  while (st.phase === 'PLAYING') {
    const nego = st.play.kontraNego
    if (nego) {
      if (nego.turn === 'declarer') G.respondKontraNego(st, decl.id, [])
      else for (const d of [d1, d2]) if (st.play.kontraNego && !nego.acted[d.id]) G.respondKontraNego(st, d.id, d === d1 ? ['parti'] : [])
      continue
    }
    const t = st.play.currentTrick
    const p = at((t.leaderSeat + t.cards.length) % 3)
    const card = G._getLegalCardIds(st, p.id)[0]
    if (first) G.applyFirstLead(st, p.id, card, null)
    else G.applyPlayCard(st, p.id, card)
    first = false
  }
  const entry = st.history[st.history.length - 1]
  const hand = { entry, replay: st._replays[entry.n], stake: 1, currency: 'HUF', n_players: 3 }
  const [x] = handKontraRows({ ...hand, pid: decl.id })
  assert.deepEqual([x.type, x.level, x.steps, x.first], ['Parti', 16, 3, 'five'])
  const [y] = handKontraRows({ ...hand, pid: d1.id })
  assert.equal(y.gave, true)
})
