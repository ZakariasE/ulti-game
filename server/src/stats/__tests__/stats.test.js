// Account statistics: what the recorder writes for finished hands / bulis,
// the money and currency handling (ECB rates, served offline from a fixture),
// and what the profile pages read back. In-memory PGlite; no network.
const { db, resetDb, fakeNetwork, RATES } = require('../../__tests__/helpers/db')
const test = require('node:test')
const assert = require('node:assert/strict')
const T = require('../../__tests__/helpers/table')
const { suit } = require('../../__tests__/helpers/cards')
const auth = require('../../auth')
const recorder = require('../recorder')
const fx = require('../fx')
const profile = require('../profile')
const advanced = require('../advanced')
const { G, C } = T

const DAY = '2026-12-21'
let restoreNet
test.before(() => { restoreNet = fakeNetwork({ ecb: { day: DAY, rates: RATES } }) })
test.after(() => restoreNet())
test.beforeEach(() => resetDb())

const num = (v) => Number(v)
const sum = (list) => list.reduce((s, v) => s + v, 0)

// A game whose players a, b (accounts) and c (guest) are linked to users.
async function withAccounts(state, names = ['Anna', 'Bela']) {
  const users = []
  for (const [i, name] of names.entries()) {
    const { user } = await auth.register(name, 'jelszo1')
    state.players[i].userId = user.id
    state.players[i].name = name
    users.push(user)
  }
  return users
}

// a wins a piros ulti (stacked): deltas a +20, b −10, c −10.
function ultiHand(state) {
  T.deal(state, { a: [...suit('piros'), 'makk_asz', 'makk_10'], talon: 'zold_7 zold_8' })
  T.declare(state, C.ulti({ red: true }))
  T.playOut(state)
}

// The first bidder throws in a betli at once: their raw −10.
function concedeHand(state) {
  T.declare(state, C.betli())
  G.startConcede(state, state.play.declarerId)
}

test('a game with only guests is never recorded', async () => {
  const s = T.newGame()
  ultiHand(s)
  assert.equal(recorder.recordRoundEnd(s), null)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM games')).rows[0].n, 0)
})

test('non-buli hand: game, seats, hand + replay, results (points × stake) and who-paid-whom', async () => {
  const s = T.newGame({ options: { stake: 10, currency: 'HUF' } })
  const [anna, bela] = await withAccounts(s)
  ultiHand(s)
  await recorder.recordRoundEnd(s)
  assert.equal(recorder.recordRoundEnd(s), null, 'idempotent')

  const game = (await db.query('SELECT * FROM games')).rows
  assert.equal(game.length, 1)
  assert.deepEqual([game[0].n_players, num(game[0].stake), game[0].buli, game[0].currency], [3, 10, false, 'HUF'])
  const seats = (await db.query('SELECT pid, user_id, name FROM game_players ORDER BY seat')).rows
  assert.deepEqual(seats.map((r) => [r.pid, r.user_id, r.name]), [['a', anna.id, 'Anna'], ['b', bela.id, 'Bela'], ['c', null, 'C']])

  const hands = (await db.query('SELECT n, declarer_pid, contract, entry, replay FROM hands')).rows
  assert.equal(hands.length, 1)
  assert.equal(hands[0].declarer_pid, 'a')
  assert.equal(hands[0].replay.v, 1)
  assert.equal(hands[0].replay.tricks.length, 10)

  const results = (await db.query('SELECT pid, user_id, points, money, currency, fx_day FROM results ORDER BY pid')).rows
  assert.deepEqual(results.map((r) => [r.pid, num(r.points), num(r.money)]), [['a', 20, 200], ['b', -10, -100], ['c', -10, -100]])
  assert.equal(sum(results.map((r) => num(r.points))), 0)
  assert.ok(results.every((r) => r.currency === 'HUF' && r.fx_day.toISOString().slice(0, 10) === DAY))

  const pairs = (await db.query('SELECT payee_pid, payer_pid, points, money FROM pair_results ORDER BY payer_pid')).rows
  assert.deepEqual(pairs.map((p) => [p.payee_pid, p.payer_pid, num(p.points), num(p.money)]), [['a', 'b', 10, 100], ['a', 'c', 10, 100]])
})

test('buli: nothing is written until the buli ends; then one unit, zero-sum (n·Sᵢ − ΣS)', async () => {
  const s = T.newGame({ options: { buli: { on: true, handsPerBuli: 2, premium: 50 }, stake: 2, currency: 'EUR' } })
  await withAccounts(s)
  T.dealSeeded(s, 1)
  concedeHand(s) // a: −10
  assert.equal(recorder.recordRoundEnd(s), null, 'an unfinished buli is not recorded')
  T.nextHand(s, null, 2)
  concedeHand(s) // b: −10
  assert.equal(s.buli.over, true)
  await recorder.recordRoundEnd(s)

  // S = points + penalties + premium: a −10−25, b −10−25, c 0+50.
  const results = (await db.query("SELECT pid, points, money, detail, unit FROM results WHERE unit = 'buli' ORDER BY pid")).rows
  const S = { a: -35, b: -35, c: 50 }
  const total = sum(Object.values(S))
  for (const r of results) assert.equal(num(r.points), 3 * S[r.pid] - total, r.pid)
  assert.equal(sum(results.map((r) => num(r.points))), 0)
  assert.deepEqual(results.find((r) => r.pid === 'c').detail, { buliPoints: 0, penalty: 0, premium: 50, side: 0 })
  assert.ok(results.every((r) => num(r.money) === 2 * num(r.points)))
  assert.equal((await db.query('SELECT count(*)::int AS n FROM hands')).rows[0].n, 2)

  // Pairs agree with the results: each player's net = received − paid.
  const pairs = (await db.query('SELECT payee_pid, payer_pid, points FROM pair_results')).rows
  for (const r of results) {
    const net = sum(pairs.filter((p) => p.payee_pid === r.pid).map((p) => num(p.points))) - sum(pairs.filter((p) => p.payer_pid === r.pid).map((p) => num(p.points)))
    assert.equal(net, num(r.points), `pairs for ${r.pid}`)
  }
})

test('buli settlement: the per-defender betli side-ledger is added at Elszámolás', () => {
  const s = T.newGame({ options: { buli: { on: true, handsPerBuli: 1 } } })
  T.dealSeeded(s, 3)
  T.declare(s, C.betli())
  T.play(s, [T.firstLegal(s, 'a')])
  T.play(s, [T.firstLegal(s, 'b')], { kontra: { b: ['b'] } }) // only b kontras his line
  T.playOut(s)
  const unit = recorder._buliUnit(s)
  assert.equal(sum(unit.results.map((r) => r.points)), 0)
  const side = Object.values(s.sidePairs)
  assert.equal(side.length, 1, 'one side-ledger entry between a and b')
  assert.notEqual(unit.results.find((r) => r.pid === 'b').detail.side, 0)
  assert.equal(unit.results.find((r) => r.pid === 'c').detail.side, 0)
})

test('Elszámolás stake change rewrites the recorded money (points stay)', async () => {
  const s = T.newGame({ options: { stake: 10 } })
  await withAccounts(s)
  ultiHand(s)
  await recorder.recordRoundEnd(s)
  s.options.stake = 3
  s.options.currency = 'EUR'
  await recorder.updateStake(s)
  const rows = (await db.query('SELECT pid, points, money, currency FROM results ORDER BY pid')).rows
  assert.deepEqual(rows.map((r) => [num(r.points), num(r.money), r.currency]), [[20, 60, 'EUR'], [-10, -30, 'EUR'], [-10, -30, 'EUR']])
  const g = (await db.query('SELECT stake, currency FROM games')).rows[0]
  assert.deepEqual([num(g.stake), g.currency], [3, 'EUR'])
})

test('profile: totals, per-opponent (guests lumped), money converted at each row\'s rate day', async () => {
  const s = T.newGame({ options: { stake: 10, currency: 'HUF' } })
  const [anna, bela] = await withAccounts(s)
  ultiHand(s)
  await recorder.recordRoundEnd(s)
  // A second day with a different HUF rate: the first hand keeps its own day's rate.
  await db.query('INSERT INTO fx_rates (day, rates) VALUES ($1, $2) ON CONFLICT (day) DO NOTHING', [DAY, JSON.stringify(RATES)])

  const p = await profile.getProfile(anna.id, 'EUR')
  assert.equal(p.totals.points, 20)
  assert.equal(p.totals.byCurrency.HUF, 200)
  assert.equal(p.totals.money, 200 / RATES.HUF) // HUF → EUR at 400
  assert.equal(p.totals.currency, 'EUR')
  assert.equal(p.totals.hands, 1)
  assert.deepEqual([p.totals.declared, p.totals.declaredWon], [1, 1])
  const vsBela = p.opponents.find((o) => o.key === bela.id)
  const vsGuests = p.opponents.find((o) => o.key === 'guests')
  assert.deepEqual([vsBela.points, vsGuests.points, vsGuests.name], [10, 10, 'Vendégek'])

  const same = await profile.getProfile(anna.id, 'HUF')
  assert.equal(same.totals.money, 200)
  const bp = await profile.getProfile(bela.id, 'huf')
  assert.equal(bp.totals.points, -10)
})

test('profile:game — only for a player who was in the game', async () => {
  const s = T.newGame()
  const [anna] = await withAccounts(s)
  const { user: stranger } = await auth.register('Stranger', 'jelszo1')
  ultiHand(s)
  await recorder.recordRoundEnd(s)
  const gameId = s._dbGameId
  const g = await profile.getGame(anna.id, gameId)
  assert.equal(g.myPid, 'a')
  assert.equal(g.hands.length, 1)
  assert.ok(g.hands[0].replay)
  await assert.rejects(profile.getGame(stranger.id, gameId), /Nincs ilyen játszma/)
})

test('advanced stats: declarer/defender records and per-contract breakdown from recorded hands', async () => {
  const s = T.newGame()
  const [anna, bela] = await withAccounts(s)
  ultiHand(s)
  await recorder.recordRoundEnd(s)
  const a = await advanced.getAdvanced(anna.id, { role: 'declarer' })
  assert.deepEqual([a.matched, a.roles.declarer.n, a.roles.declarer.won, a.roles.declarer.points], [1, 1, 1, 20])
  const b = await advanced.getAdvanced(bela.id, {})
  assert.deepEqual([b.roles.defender.n, b.roles.defender.lost], [1, 1])
  // Card filter: Anna held the piros 7 at the start of play (adu = the hand's trump).
  const held = await advanced.getAdvanced(anna.id, { cards: [{ suit: 'adu', rank: '7', has: true }] })
  assert.equal(held.matched, 1)
  const notHeld = await advanced.getAdvanced(anna.id, { cards: [{ suit: 'piros', rank: '7', has: false }] })
  assert.equal(notHeld.matched, 0)
})

// ── fx ─────────────────────────────────────────────────────────────────────────

test('fx: parses the ECB daily XML; rejects a broken response', () => {
  const xml = require('../../__tests__/helpers/db').ecbXml('2026-01-02', { HUF: 401.5, USD: 1.05, GBP: 0.86, CHF: 0.94, CZK: 25.1 })
  const parsed = fx._parseEcb(xml)
  assert.equal(parsed.day, '2026-01-02')
  assert.deepEqual(parsed.rates, { EUR: 1, HUF: 401.5, USD: 1.05, GBP: 0.86, CHF: 0.94, CZK: 25.1 })
  assert.throws(() => fx._parseEcb('<html>maintenance</html>'), /unexpected ECB/)
})

test('fx: converter — same currency unchanged, cross rates via EUR, unknown → null', () => {
  const conv = fx.converter({ tables: { [DAY]: RATES }, fallback: null }, 'HUF')
  assert.equal(conv(10, 'HUF', DAY), 10)
  assert.equal(conv(10, 'EUR', DAY), 4000)
  assert.equal(conv(11, 'USD', DAY), 4000)
  assert.equal(conv(10, 'EUR', '1999-01-01'), null, 'no table for that day and no fallback')
  const withFallback = fx.converter({ tables: {}, fallback: RATES }, 'EUR')
  assert.equal(withFallback(400, 'HUF', null), 1)
})

test('fx: a failed fetch falls back to the newest stored day; nothing reaches the network', async (t) => {
  await db.query('INSERT INTO fx_rates (day, rates) VALUES ($1, $2), ($3, $4)',
    ['2026-01-01', JSON.stringify({ ...RATES, HUF: 390 }), '2026-02-01', JSON.stringify({ ...RATES, HUF: 410 })])
  const blocked = fakeNetwork() // every fetch fails now
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 13 * 3600e3) // past the 12 h cache
  try {
    const r = await fx.currentRates()
    assert.equal(r.day, '2026-02-01')
    assert.equal(r.rates.HUF, 410)
    assert.ok(blocked.calls.every((u) => /ecb\.europa\.eu/.test(u)))
  } finally { blocked() }
})
