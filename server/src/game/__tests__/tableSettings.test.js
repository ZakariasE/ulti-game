// In-game table settings: stake / currency, redeal dupla-tripla, Négy ász.
// Changeable only between bulis (lobby, last hand's result, buli-over screen);
// without buli, between hands. Everyone else may only look.
const test = require('node:test')
const assert = require('node:assert/strict')
const G = require('../GameState')

const P = () => ['a', 'b', 'c'].map((id, i) => ({ id, name: id, seatIndex: i }))
const buliGame = () => G.createGameState('X', P(), { felkezes: true, fourAces: true, redealDouble: true, buli: { on: true, handsPerBuli: 18, premium: 50 }, stake: 1 })

test('editable in the lobby, on the buli-over screen and on the last hand of a buli', () => {
  const s = buliGame()
  assert.equal(G.settingsEditable(s), true) // LOBBY
  s.buli = { over: false }
  for (const phase of ['DEALING', 'BIDDING', 'PLAYING', 'SCORING']) {
    s.phase = phase
    assert.equal(G.settingsEditable(s), false, phase)
  }
  s.buli.over = true // the last hand's result
  assert.equal(G.settingsEditable(s), true)
  s.phase = 'BULI_OVER'
  assert.equal(G.settingsEditable(s), true)
})

test('without buli: between hands only', () => {
  const s = G.createGameState('X', P(), {})
  s.phase = 'PLAYING'
  assert.equal(G.settingsEditable(s), false)
  s.phase = 'SCORING'
  assert.equal(G.settingsEditable(s), true)
})

test('applies stake, currency, dupla/tripla and Négy ász; reports what changed', () => {
  const s = buliGame()
  s.phase = 'BULI_OVER'
  const changed = G.applyTableSettings(s, { stake: 2.5, currency: 'EUR', redealDouble: false, fourAces: false }, ['HUF', 'EUR'])
  assert.deepEqual(changed.sort(), ['currency', 'fourAces', 'redealDouble', 'stake'])
  assert.equal(s.options.stake, 2.5)
  assert.equal(s.options.currency, 'EUR')
  assert.equal(s.options.redealDouble, false)
  assert.equal(s.options.fourAces, false)
  assert.deepEqual(G.applyTableSettings(s, { stake: 2.5, fourAces: false }), [])
})

test('refused mid-buli and on bad values, changing nothing', () => {
  const s = buliGame()
  s.phase = 'BIDDING'
  s.buli = { over: false }
  const before = JSON.stringify(s.options)
  assert.throws(() => G.applyTableSettings(s, { stake: 5 }), /buli elején vagy végén/)
  s.phase = 'BULI_OVER'
  assert.throws(() => G.applyTableSettings(s, { stake: 5, fourAces: 'yes' }), /Érvénytelen beállítás/)
  assert.throws(() => G.applyTableSettings(s, { stake: -1 }), /Érvénytelen tét/)
  assert.throws(() => G.applyTableSettings(s, { currency: 'XYZ' }, ['HUF']), /pénznem/)
  assert.equal(JSON.stringify(s.options), before)
})

test('Négy ász switched off is refused in the next bids; tripla drives the next redeal', () => {
  const s = buliGame()
  s.phase = 'BULI_OVER'
  G.applyTableSettings(s, { fourAces: false, redealDouble: false })
  s.phase = 'DEALING'
  G.applyDeal(s)
  const cur = s.players.find((p) => p.handSeat === s.bidding.currentBidderSeat).id
  assert.throws(() => G.applyDeclare(s, cur, { type: 'trump', components: ['four_aces'], color: 'normal', trumpSuit: 'zold' }), /Négy ász/)
  // Two full go-arounds of passes → redeal ×3 (tripla).
  for (let i = 0; i < 6; i++) G.applyBidPass(s, s.players.find((p) => p.handSeat === s.bidding.currentBidderSeat).id)
  assert.equal(s.redealMultiplier, 3)
})
