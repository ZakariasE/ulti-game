// Randomised simulation: thousands of seeded hands where every player picks at
// random among the moves the rules allow (bids, robs, kontra, ellen, marriages,
// cards, claims, bedobás, negotiation answers). After every move:
//   • card conservation — all 32 cards, none duplicated or lost
//   • somebody (and only someone in the hand) is due to act
//   • whoever is due to play has at least one legal card, from their own hand
//   • the sitting-out dealer (4 players) holds nothing and never acts
//   • a refused move throws a plain Error and leaves the state untouched
// and after every hand: the deltas sum to zero, running scores sum to zero,
// declarerRaw = Σ component deltas, the hand finished (bounded number of moves).
//
// SIM_HANDS=20000 npm test   runs more hands (default ~2400 across the configs).
// SIM_SEED=123               changes the seed (a failure message names the config + seed).
const test = require('node:test')
const assert = require('node:assert/strict')
const { runSession } = require('../../__tests__/helpers/agent')
const T = require('../../__tests__/helpers/table')
const { seededRandom, withRandom } = require('../../__tests__/helpers/rng')

const TOTAL = Number(process.env.SIM_HANDS) || 2400
const SEED = Number(process.env.SIM_SEED) || 20261222
const SESSION = 20 // hands per session (a fresh table each time)

const CONFIGS = [
  ['3 players, base game', 3, {}],
  ['4 players, base game (rotating sitter)', 4, {}],
  ['3 players, félkez + buli + kötelező', 3, { felkezes: true, buli: { on: true, handsPerBuli: 8 }, kotelezo: { on: true } }],
  ['4 players, félkez tripla + buli + kötelező', 4, { felkezes: true, redealDouble: false, buli: { on: true, handsPerBuli: 8 }, kotelezo: { on: true } }],
  ['3 players, félkez without négy ász', 3, { felkezes: true, fourAces: false }],
  ['3 players, base game + buli, stake 5 EUR', 3, { buli: { on: true, handsPerBuli: 6 }, stake: 5, currency: 'EUR' }],
]

const perConfig = Math.ceil(TOTAL / CONFIGS.length / SESSION)

for (const [i, [label, players, options]] of CONFIGS.entries()) {
  test(`simulation: ${label}`, (t) => {
    const totals = { hands: 0, steps: 0, rejected: 0, contracts: {}, ended: {} }
    for (let k = 0; k < perConfig; k++) {
      const seed = SEED + i * 1000 + k
      const rng = seededRandom(seed)
      let stats
      try {
        ;({ stats } = withRandom(rng, () => runSession({
          rng, players, options, hands: SESSION, newGame: T.newGame, dealSeeded: T.dealSeeded,
        })))
      } catch (err) {
        err.message = `[${label}, session seed ${seed}] ${err.message}`
        throw err
      }
      totals.hands += stats.hands
      totals.steps += stats.steps
      totals.rejected += stats.rejected
      for (const [c, n] of Object.entries(stats.contracts)) totals.contracts[c] = (totals.contracts[c] || 0) + n
      for (const [c, n] of Object.entries(stats.ended)) totals.ended[c] = (totals.ended[c] || 0) + n
    }
    assert.equal(totals.hands, perConfig * SESSION)
    // The random players must actually reach the interesting endings.
    assert.ok(Object.keys(totals.contracts).length >= 10, 'a variety of contracts was played')
    for (const how of ['played out / claimed', 'ended early', 'conceded']) assert.ok(totals.ended[how] > 0, `some hands ${how}`)
    t.diagnostic(`${totals.hands} hands, ${totals.steps} moves, ${totals.rejected} refused, ${Object.keys(totals.contracts).length} contract types, endings ${JSON.stringify(totals.ended)}`)
  })
}
