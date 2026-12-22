// Advanced statistics for one account, filterable by role, round (félkez /
// teljes), contract type and the cards the player held. Computed in memory from
// the recorded hands (entry = the points-history row, replay = the full hand).
const db = require('../db')
const { replayStartHands } = require('../game/GameState')
const { normalizeCurrency } = require('../game/currency')
const fx = require('./fx')
const { aggregateKontra } = require('./kontra')

const SUITS = ['makk', 'zold', 'tok', 'piros']
const RANKS = ['asz', '10', 'kiraly', 'felso', 'also', '9', '8', '7']

// "Ulti + Parti (Makk)" → "Ulti + Parti": the type, without the concrete suit.
function contractType(entry) {
  return String(entry.contract || '?').replace(/\s*\((Makk|Zöld|Tök|Piros)\)$/, '')
}

// Saying rows: drop the hozám tag and the flat ulti bonus; both csendes rows are one type.
function sayingType(label) {
  if (/bónusz/i.test(label)) return null
  if (/csendes ulti/i.test(label)) return 'Csendes ulti'
  return label.replace(/\s*\(hozám\)$/, '')
}

function normalizeFilters(f = {}) {
  const role = ['declarer', 'defender'].includes(f.role) ? f.role : 'all'
  const round = ['felkez', 'teljes'].includes(f.round) ? f.round : 'all'
  const scope = f.scope === 'five' ? 'five' : 'start'
  const cards = (Array.isArray(f.cards) ? f.cards : [])
    .filter((c) => c && (SUITS.includes(c.suit) || c.suit === 'adu') && RANKS.includes(String(c.rank)))
    .slice(0, 32)
    .map((c) => ({ suit: c.suit, rank: String(c.rank), has: c.has !== false }))
  return { role, round, scope, cards, contract: typeof f.contract === 'string' && f.contract ? f.contract : null }
}

// Did this hand's cards (at the chosen moment) match every card condition?
// → true / false, or null when it can't be told (no replay, no félkez hand, or
// an "adu" card in a contract without a trump).
function cardsMatch(h, mySeat, f) {
  if (!f.cards.length) return true
  const r = h.replay
  if (!r) return null
  const hand = f.scope === 'five' ? (r.five && r.five[mySeat]) : replayStartHands(r)[mySeat]
  if (!hand) return null
  const held = new Set(hand)
  const trump = r.decl && r.decl.trump
  for (const c of f.cards) {
    let suit = c.suit
    if (suit === 'adu') {
      if (!trump) return null
      suit = trump
    }
    if (held.has(`${suit}_${c.rank}`) !== c.has) return false
  }
  return true
}

const blank = () => ({ n: 0, won: 0, lost: 0, empty: 0, points: 0 })

async function getAdvanced(userId, rawFilters, displayCurrency) {
  const f = normalizeFilters(rawFilters)
  // fx_day: the rate day this hand's money was recorded at (its hand / buli row).
  const { rows } = await db.query(
    `SELECT h.game_id, h.buli_index, h.entry, h.replay, gp.pid, g.options,
            g.stake, g.currency, g.n_players,
            (SELECT r.fx_day FROM results r
              WHERE r.game_id = h.game_id AND r.pid = gp.pid
                AND ((r.unit = 'hand' AND r.unit_no = h.n) OR (r.unit = 'buli' AND r.unit_no = h.buli_index))
              LIMIT 1) AS fx_day
       FROM hands h
       JOIN game_players gp ON gp.game_id = h.game_id AND gp.user_id = $1
       JOIN games g ON g.id = h.game_id
      ORDER BY h.id`, [userId])

  const contractTypes = new Set()
  const roles = { declarer: blank(), defender: blank() }
  const byContract = {}
  const bySaying = {}
  let matched = 0
  let skippedNoCards = 0
  const kontraRows = [] // the matched hands, for the kontra section

  for (const row of rows) {
    const e = row.entry || {}
    const me = row.pid
    if (e.sittingOutId === me) continue // sat this hand out (4 players)
    const role = e.declarerId === me ? 'declarer' : 'defender'
    const type = contractType(e)
    contractTypes.add(type)

    if (f.role !== 'all' && role !== f.role) continue
    if (f.round === 'felkez' && !e.felkez) continue
    if (f.round === 'teljes' && e.felkez) continue
    if (f.contract && type !== f.contract) continue
    const mySeat = row.replay ? row.replay.seats.indexOf(me) : -1
    const cm = cardsMatch(row, mySeat, f)
    if (cm === null) { skippedNoCards++; continue }
    if (!cm) continue
    matched++
    kontraRows.push(row)

    // Outcome from the declarer's net: > 0 the declarer won the hand.
    const declNet = Number((e.changes || {})[e.declarerId] || 0)
    const myWin = role === 'declarer' ? declNet > 0 : declNet < 0
    const myLoss = role === 'declarer' ? declNet < 0 : declNet > 0
    // Points: buli hands store the declarer's raw score (one unit per defender);
    // non-buli hands store each player's pairwise change.
    const myPoints = e.buliIndex != null ? (role === 'declarer' ? declNet : -declNet) : Number((e.changes || {})[me] || 0)

    const rs = roles[role]
    rs.n++
    if (myWin) rs.won++
    else if (myLoss) rs.lost++
    else rs.empty++
    rs.points += myPoints

    const c = (byContract[type] = byContract[type] || { type, declarer: blank(), defender: blank() })
    const cs = c[role]
    cs.n++
    if (myWin) cs.won++
    else if (myLoss) cs.lost++
    else cs.empty++
    cs.points += myPoints

    for (const sv of e.sayings || []) {
      const st = sayingType(sv.label || '')
      if (!st) continue
      const s = (bySaying[st] = bySaying[st] || { type: st, declarer: blank(), defender: blank() })
      const ss = s[role]
      ss.n++
      // `won` / delta are from the declarer's side; flip for a defender.
      const declSide = /csendes/i.test(sv.label) ? Number(sv.delta) > 0 : !!sv.won
      if (role === 'declarer' ? declSide : !declSide) ss.won++
      else ss.lost++
      ss.points += role === 'declarer' ? Number(sv.delta || 0) : -Number(sv.delta || 0)
    }
  }

  // Kontra money in the viewer's display currency, each hand at its own rate day.
  const to = normalizeCurrency(displayCurrency)
  const conv = fx.converter(await fx.tablesFor(kontraRows.map((r) => r.fx_day)), to)

  return {
    filters: f,
    matched,
    skippedNoCards,
    totalHands: rows.length,
    contractTypes: [...contractTypes].sort((a, b) => a.localeCompare(b, 'hu')),
    roles,
    byContract: Object.values(byContract).sort((a, b) => (b.declarer.n + b.defender.n) - (a.declarer.n + a.defender.n)),
    bySaying: Object.values(bySaying).sort((a, b) => (b.declarer.n + b.defender.n) - (a.declarer.n + a.defender.n)),
    kotelezo: _kotelezo(rows),
    kontra: { ...aggregateKontra(kontraRows, conv), currency: to },
  }
}

// Required sayings, per finished kötelező buli (independent of the filters):
// how often each was satisfied, how the Betli/40-100 one was met, and how the
// satisfying hand went when the player was its declarer.
function _kotelezo(rows) {
  const bulis = {}
  for (const row of rows) {
    if (row.buli_index == null || !(row.options && row.options.kotelezo && row.options.kotelezo.on)) continue
    const key = `${row.game_id}|${row.buli_index}`
    const b = (bulis[key] = bulis[key] || { ulti: null, betli: null })
    const e = row.entry || {}
    const mark = (e.kotelezo || {})[row.pid] || ''
    const declNet = Number((e.changes || {})[e.declarerId] || 0)
    const iDeclared = e.declarerId === row.pid
    const result = iDeclared ? (declNet > 0 ? 'won' : declNet < 0 ? 'lost' : 'empty') : 'other'
    if (mark.includes('U')) b.ulti = { result }
    if (mark.includes('B')) b.betli = { result, via: /40-100/.test(e.contract || '') ? '40-100' : 'Betli' }
  }
  const list = Object.values(bulis)
  const out = {
    bulis: list.length,
    ulti: { done: 0, won: 0, lost: 0, other: 0 },
    betli: { done: 0, viaBetli: 0, via40100: 0, won: 0, lost: 0, other: 0 },
    both: 0,
  }
  for (const b of list) {
    if (b.ulti) {
      out.ulti.done++
      out.ulti[b.ulti.result === 'won' ? 'won' : b.ulti.result === 'lost' ? 'lost' : 'other']++
    }
    if (b.betli) {
      out.betli.done++
      if (b.betli.via === '40-100') out.betli.via40100++
      else out.betli.viaBetli++
      out.betli[b.betli.result === 'won' ? 'won' : b.betli.result === 'lost' ? 'lost' : 'other']++
    }
    if (b.ulti && b.betli) out.both++
  }
  return out
}

module.exports = { getAdvanced, normalizeFilters }
