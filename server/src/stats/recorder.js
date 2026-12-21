// Writes finished play to the database for account statistics.
//
//  - Non-buli games: every hand is recorded as it ends (its pairwise deltas are
//    points; × stake is money).
//  - Buli games: nothing is written until a buli ENDS; then all of its hands plus
//    its settlement (Elszámolás maths: n·Sᵢ − ΣS + side-ledger, × stake) are
//    written in one transaction. An unfinished buli is never recorded.
//  - Games where nobody has an account are not recorded at all.
//
// Data is copied synchronously (the game state keeps changing); the writes are
// queued per game so the game row always exists before its results.
const db = require('../db')
const fx = require('./fx')

const queues = new WeakMap() // state → promise chain

function _enqueue(state, fn) {
  const next = (queues.get(state) || Promise.resolve())
    .then(fn)
    .catch((err) => console.error('[stats] write failed', err))
  queues.set(state, next)
  return next
}

const hasAccounts = (state) => state.players.some((p) => p.userId)
const userOf = (players, pid) => (players.find((p) => p.id === pid) || {}).userId || null

// Called whenever a hand has been scored (every round:completed path). Idempotent.
function recordRoundEnd(state) {
  if (!state.roundResult || state._recordedResult === state.roundResult) return null
  state._recordedResult = state.roundResult
  if (!hasAccounts(state)) { state._replays = {}; return null }

  const game = _gameInfo(state)
  if (state.options.buli.on && state.buli) {
    if (!state.buli.over || state.buli._recorded) return null
    state.buli._recorded = true
    const unit = _buliUnit(state)
    return _enqueue(state, () => _write(state, game, unit))
  }
  const unit = _handUnit(state)
  return _enqueue(state, () => _write(state, game, unit))
}

function _gameInfo(state) {
  return {
    roomCode: state.roomCode,
    options: JSON.parse(JSON.stringify(state.options)),
    stake: Number(state.options.stake) || 0,
    currency: fx.normalizeCurrency(state.options.currency),
    buli: !!state.options.buli.on,
    players: state.players.map((p) => ({ id: p.id, name: p.name, userId: p.userId || null, seat: p.seatIndex })),
  }
}

// One non-buli hand: deltas are already pairwise; each defender's delta is
// exactly what flowed between them and the declarer.
function _handUnit(state) {
  const r = state.roundResult
  const stake = Number(state.options.stake) || 0
  const entry = [...(state.history || [])].reverse().find((h) => h.type === 'hand')
  const results = Object.entries(r.deltas || {}).map(([pid, d]) => ({ pid, points: d, money: d * stake, detail: null }))
  const pairs = []
  for (const def of state.play.defenderIds) {
    const owed = -(r.deltas[def] || 0) // > 0: defender paid the declarer
    if (owed > 0) pairs.push({ payee: r.declarerId, payer: def, points: owed })
    else if (owed < 0) pairs.push({ payee: def, payer: r.declarerId, points: -owed })
  }
  return {
    kind: 'hand',
    no: entry ? entry.n : 0,
    hands: entry ? [_withReplay(state, entry)] : [],
    results,
    pairs: pairs.map((p) => ({ ...p, money: p.points * stake })),
  }
}

// A finished buli: S = buli points + penalties + premium; plus the
// individual-kontra side-ledger accumulated during this buli.
function _buliUnit(state) {
  const b = state.buli
  const res = b.result
  const stake = Number(state.options.stake) || 0
  const ids = state.players.map((p) => p.id)
  const S = {}
  for (const id of ids) S[id] = (res.points[id] || 0) + (res.penalties[id] || 0) + (res.premiums[id] || 0)
  const sum = ids.reduce((t, id) => t + S[id], 0)

  // This buli's side-ledger: "a|b" → amount a owes b.
  const side = {}
  const start = b.sideStart || {}
  for (const [k, v] of Object.entries(state.sidePairs || {})) {
    const d = v - (start[k] || 0)
    if (d) side[k] = d
  }
  const sideAOwesB = (a, bId) => {
    const [k0, k1] = [a, bId].sort()
    const v = side[`${k0}|${k1}`] || 0
    return a === k0 ? v : -v
  }
  const sideNet = (id) => ids.reduce((t, o) => (o === id ? t : t - sideAOwesB(id, o)), 0)

  const results = ids.map((id) => {
    const points = ids.length * S[id] - sum + sideNet(id)
    return {
      pid: id, points, money: points * stake,
      detail: { buliPoints: res.points[id] || 0, penalty: res.penalties[id] || 0, premium: res.premiums[id] || 0, side: sideNet(id) },
    }
  })
  const pairs = []
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i]
      const c = ids[j]
      const aToC = (S[c] - S[a]) + sideAOwesB(a, c) // > 0: a pays c
      if (aToC > 0) pairs.push({ payee: c, payer: a, points: aToC })
      else if (aToC < 0) pairs.push({ payee: a, payer: c, points: -aToC })
    }
  }
  return {
    kind: 'buli',
    no: b.index,
    hands: (state.history || []).filter((h) => h.type === 'hand' && h.buliIndex === b.index).map((h) => _withReplay(state, h)),
    results,
    pairs: pairs.map((p) => ({ ...p, money: p.points * stake })),
  }
}

// A copy of the history entry plus its replay (taken off the state once copied).
function _withReplay(state, entry) {
  const copy = JSON.parse(JSON.stringify(entry))
  const replays = state._replays || {}
  const replay = replays[entry.n] ? JSON.parse(JSON.stringify(replays[entry.n])) : null
  delete replays[entry.n]
  return { entry: copy, replay }
}

async function _write(state, game, unit) {
  // The rate day this money is valued at (null if no rate is known yet).
  const rates = await fx.currentRates().catch(() => null)
  const fxDay = rates ? rates.day : null
  const gameId = await db.tx(async (q) => {
    let gameId = state._dbGameId
    if (!gameId) {
      const { rows } = await q(
        'INSERT INTO games (room_code, options, n_players, stake, buli, currency) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [game.roomCode, JSON.stringify(game.options), game.players.length, game.stake, game.buli, game.currency],
      )
      gameId = rows[0].id
      for (const p of game.players) {
        await q('INSERT INTO game_players (game_id, pid, user_id, name, seat) VALUES ($1, $2, $3, $4, $5)',
          [gameId, p.id, p.userId, p.name, p.seat])
      }
    }
    for (const { entry: h, replay } of unit.hands) {
      await q('INSERT INTO hands (game_id, buli_index, n, declarer_pid, contract, entry, replay) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [gameId, h.buliIndex, h.n, h.declarerId, h.contract, JSON.stringify(h), replay ? JSON.stringify(replay) : null])
    }
    for (const r of unit.results) {
      await q('INSERT INTO results (game_id, unit, unit_no, pid, user_id, points, money, detail, currency, fx_day) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
        [gameId, unit.kind, unit.no, r.pid, userOf(game.players, r.pid), r.points, r.money, r.detail ? JSON.stringify(r.detail) : null, game.currency, fxDay])
    }
    for (const p of unit.pairs) {
      await q('INSERT INTO pair_results (game_id, unit, unit_no, payee_pid, payee_user, payer_pid, payer_user, points, money, currency, fx_day) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)',
        [gameId, unit.kind, unit.no, p.payee, userOf(game.players, p.payee), p.payer, userOf(game.players, p.payer), p.points, p.money, game.currency, fxDay])
    }
    await q('UPDATE games SET last_at = now() WHERE id = $1', [gameId])
    return gameId
  })
  state._dbGameId = gameId // only once the transaction has committed
}

// The stake / currency was changed on the Elszámolás screen: the whole game's
// recorded money follows it (points are stake-independent, money = points ×
// stake, in the game's currency; each row keeps the rate day it was recorded on).
function updateStake(state) {
  if (!hasAccounts(state)) return null
  const stake = Number(state.options.stake) || 0
  const currency = fx.normalizeCurrency(state.options.currency)
  return _enqueue(state, async () => {
    const gameId = state._dbGameId
    if (!gameId) return
    await db.tx(async (q) => {
      await q('UPDATE games SET stake = $2, currency = $3, last_at = now() WHERE id = $1', [gameId, stake, currency])
      await q('UPDATE results SET money = points * $2, currency = $3 WHERE game_id = $1', [gameId, stake, currency])
      await q('UPDATE pair_results SET money = points * $2, currency = $3 WHERE game_id = $1', [gameId, stake, currency])
    })
  })
}

module.exports = { recordRoundEnd, updateStake, _handUnit, _buliUnit }
