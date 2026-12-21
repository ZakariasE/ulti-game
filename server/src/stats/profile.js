// Read side of the account statistics: the signed-in player's totals, money
// over time, per-opponent breakdown and game history. Money is converted into
// the viewer's display currency at the rates of the day each row was recorded
// (a buli's end); the unconverted per-currency sums come along too.
const db = require('../db')
const fx = require('./fx')
const { normalizeCurrency } = require('../game/currency')

const num = (v) => (v == null ? 0 : Number(v))

async function getProfile(userId, displayCurrency) {
  const to = normalizeCurrency(displayCurrency)
  const [games, results, pairs, hands] = await Promise.all([
    db.query(
      `SELECT g.id, g.room_code, g.n_players, g.stake, g.currency, g.buli, g.started_at, g.last_at, gp.pid
         FROM game_players gp JOIN games g ON g.id = gp.game_id
        WHERE gp.user_id = $1 ORDER BY g.last_at DESC`, [userId]),
    db.query('SELECT game_id, unit, unit_no, points, money, currency, fx_day, at FROM results WHERE user_id = $1 ORDER BY at, id', [userId]),
    db.query(
      `SELECT game_id, payee_user, payer_user, points, money, currency, fx_day FROM pair_results
        WHERE payee_user = $1 OR payer_user = $1`, [userId]),
    db.query(
      `SELECT h.game_id, h.declarer_pid, h.entry FROM hands h
        WHERE h.game_id IN (SELECT game_id FROM game_players WHERE user_id = $1)`, [userId]),
  ])
  const gameIds = games.rows.map((g) => g.id)
  const seats = gameIds.length
    ? (await db.query(
        `SELECT gp.game_id, gp.pid, gp.user_id, gp.name, u.username
           FROM game_players gp LEFT JOIN users u ON u.id = gp.user_id
          WHERE gp.game_id = ANY($1::int[]) ORDER BY gp.seat`, [gameIds])).rows
    : []
  const seatsByGame = {}
  for (const s of seats) (seatsByGame[s.game_id] = seatsByGame[s.game_id] || []).push(s)
  const myPid = {}
  for (const g of games.rows) myPid[g.id] = g.pid

  // ── Currency conversion (each row at its own recorded rate day) ──
  const conv = fx.converter(await fx.tablesFor([...results.rows, ...pairs.rows].map((r) => r.fx_day)), to)
  let unconverted = 0 // rows with no known rate (left out of the converted totals)
  const money$ = (r) => {
    const v = conv(num(r.money), r.currency, r.fx_day)
    if (v == null) { unconverted++; return 0 }
    return v
  }

  // ── Totals + money over time ──
  let points = 0
  let money = 0
  const byCurrency = {}
  const timeline = []
  const perGame = {}
  for (const r of results.rows) {
    points += num(r.points)
    const m = money$(r)
    money += m
    byCurrency[r.currency] = (byCurrency[r.currency] || 0) + num(r.money)
    timeline.push({ at: r.at, money, points })
    const pg = (perGame[r.game_id] = perGame[r.game_id] || { points: 0, money: 0, moneyConv: 0, bulis: 0, hands: 0 })
    pg.points += num(r.points)
    pg.money += num(r.money)
    pg.moneyConv += m
    if (r.unit === 'buli') pg.bulis++
    else pg.hands++
  }

  // ── Opponents (accounts) + guests lumped together ──
  const opp = {} // key: userId | 'guests'
  const row = (key, name) => (opp[key] = opp[key] || {
    key, name, games: new Set(), hands: 0, points: 0, money: 0,
    myDeclared: 0, myWon: 0, theirDeclared: 0, theirWon: 0,
  })
  for (const g of games.rows) {
    for (const s of seatsByGame[g.id] || []) {
      if (s.pid === g.pid) continue
      const r = s.user_id ? row(s.user_id, s.username || s.name) : row('guests', 'Vendégek')
      r.games.add(g.id)
    }
  }
  for (const p of pairs.rows) {
    const iGet = p.payee_user === userId
    const other = iGet ? p.payer_user : p.payee_user
    const r = other ? opp[other] : opp.guests
    if (!r) continue
    r.points += iGet ? num(p.points) : -num(p.points)
    const m = money$(p)
    r.money += iGet ? m : -m
  }
  // Declarer record in hands played together (a hand counts for an opponent
  // when both of you were in it — the 4-player sitter is not).
  let myHands = 0
  let myDeclared = 0
  let myWon = 0
  for (const h of hands.rows) {
    const e = h.entry || {}
    const me = myPid[h.game_id]
    const sitter = e.sittingOutId || null
    if (sitter === me) continue
    myHands++
    const won = (e.changes && num(e.changes[e.declarerId]) > 0)
    if (e.declarerId === me) { myDeclared++; if (won) myWon++ }
    for (const s of seatsByGame[h.game_id] || []) {
      if (s.pid === me || s.pid === sitter) continue
      const r = s.user_id ? opp[s.user_id] : opp.guests
      if (!r) continue
      r.hands++
      if (e.declarerId === me) { r.myDeclared++; if (won) r.myWon++ }
      if (e.declarerId === s.pid) { r.theirDeclared++; if (won) r.theirWon++ }
    }
  }

  const opponents = Object.values(opp)
    .map((r) => ({ ...r, games: r.games.size }))
    .sort((a, b) => (a.key === 'guests') - (b.key === 'guests') || b.games - a.games)

  const gameList = games.rows.map((g) => ({
    id: g.id,
    roomCode: g.room_code,
    stake: num(g.stake),
    currency: g.currency,
    buli: g.buli,
    nPlayers: g.n_players,
    startedAt: g.started_at,
    lastAt: g.last_at,
    players: (seatsByGame[g.id] || []).map((s) => ({ name: s.user_id ? (s.username || s.name) : s.name, guest: !s.user_id, me: s.pid === g.pid })),
    ...(perGame[g.id] || { points: 0, money: 0, moneyConv: 0, bulis: 0, hands: 0 }),
  }))

  return {
    totals: {
      games: games.rows.length,
      bulis: results.rows.filter((r) => r.unit === 'buli').length,
      hands: myHands,
      declared: myDeclared,
      declaredWon: myWon,
      points,
      money,
      currency: to,
      byCurrency,
      unconverted,
    },
    timeline,
    opponents,
    games: gameList,
  }
}

// One game's hands and settlements — only for a player who was in it.
async function getGame(userId, gameId) {
  const mine = await db.query('SELECT pid FROM game_players WHERE game_id = $1 AND user_id = $2', [gameId, userId])
  if (!mine.rows.length) throw new Error('Nincs ilyen játszma')
  const [game, seats, hands, results] = await Promise.all([
    db.query('SELECT id, room_code, stake, currency, buli, n_players, options, started_at, last_at FROM games WHERE id = $1', [gameId]),
    db.query(
      `SELECT gp.pid, gp.user_id, gp.name, u.username FROM game_players gp LEFT JOIN users u ON u.id = gp.user_id
        WHERE gp.game_id = $1 ORDER BY gp.seat`, [gameId]),
    db.query('SELECT entry, replay FROM hands WHERE game_id = $1 ORDER BY id', [gameId]),
    db.query('SELECT unit, unit_no, pid, points, money, detail FROM results WHERE game_id = $1 ORDER BY id', [gameId]),
  ])
  const g = game.rows[0]
  return {
    id: g.id,
    roomCode: g.room_code,
    stake: num(g.stake),
    currency: g.currency,
    buli: g.buli,
    options: g.options,
    startedAt: g.started_at,
    myPid: mine.rows[0].pid,
    players: seats.rows.map((s) => ({ pid: s.pid, name: s.user_id ? (s.username || s.name) : s.name, guest: !s.user_id })),
    hands: hands.rows.map((h) => ({ ...h.entry, replay: h.replay || null })),
    results: results.rows.map((r) => ({ ...r, points: num(r.points), money: num(r.money) })),
  }
}

module.exports = { getProfile, getGame }
