// Kontra statistics (Részletes statisztika → Kontra): how kontra / rekontra /
// szubkontra / … went, per kontrázható saying (Parti, Ulti, Betli, …), for the
// player as declarer and as defender, by escalation step and by timing (5 cards =
// félkez bidding, ×4; 10 cards = play, ×2).
//
// Data per recorded hand:
//  - `entry.sayings[]` (every hand): each saying's FINAL kontra level, won, delta.
//  - `replay` (hands recorded since replays exist): the bid log (félkez kontras),
//    play events (card-timed kontras and the post-trick-1 negotiation, with who
//    raised them) and each lane's final [level, step]. Timing and "who gave it"
//    come from here.
// Older hands without a replay: a teljes-kéz contract was kontra'd at 10 cards
// (there is no kontra in teljes-kéz bidding) and its step count is log2(level);
// a félkez one is ambiguous (×4 = one 5-card kontra, or kontra + rekontra in
// play), except ×2 (a single play kontra) and hozám add-ons (always in play).
const { isIndividualKontra } = require('../game/bidding')

const STEP_MAX = 4 // 1 Kontra, 2 Rekontra, 3 Szubkontra, 4+ grouped

// Saying rows that have no kontra of their own: ellen mondások (defender sayings —
// the declarer "kontrázza" those), csendes ulti, the ulti bonus.
function kontraType(label) {
  if (/bónusz|csendes/i.test(label)) return null
  return label.replace(/\s*\(hozám\)$/, '')
}

// Each lane's kontra steps from a replay: [{ party, seats:[…], five }] in order.
// Félkez bidding kontras count only after the last declaration (an outbid clears
// the kontra). Both defenders may name the same lane in one negotiation round;
// that is one step (credited to both).
function laneSteps(replay, declSeat) {
  const lanes = {}
  const add = (lane, seat, five) => {
    const party = seat === declSeat ? 'declarer' : 'defenders'
    const list = (lanes[lane] = lanes[lane] || [])
    const last = list[list.length - 1]
    if (last && last.party === party && last.five === five) {
      if (!last.seats.includes(seat)) last.seats.push(seat)
    } else {
      list.push({ party, seats: [seat], five })
    }
  }
  const bids = replay.bids || []
  let lastDeclare = -1
  bids.forEach((b, i) => { if (b[1] === 'declare') lastDeclare = i })
  bids.forEach((b, i) => {
    if (i <= lastDeclare || b[1] !== 'kontra') return
    const comps = b.find((x) => Array.isArray(x)) || []
    for (const lane of comps) add(lane, b[0], true)
  })
  for (const e of replay.events || []) {
    for (const lane of e.k || []) add(lane, e.by, false)
  }
  return lanes
}

// One kontrázható saying of one hand, seen by `me`:
// { type, role, won (for me), kontrad, level, steps (null = unknown), first:
//   'five'|'ten'|'unknown'|null, gave (true/false/null), declRekontra, points, money }
// where points / money are the part of my result that the kontra added (the
// payout above ×1).
function handKontraRows(h) {
  const e = h.entry || {}
  const me = h.pid
  if (e.sittingOutId === me) return []
  const role = e.declarerId === me ? 'declarer' : 'defender'
  const r = h.replay && Array.isArray(h.replay.seats) ? h.replay : null
  const declSeat = r ? r.seats.indexOf(e.declarerId) : -1
  const mySeat = r ? r.seats.indexOf(me) : -1
  const defSeats = r ? r.seats.map((_, i) => i).filter((i) => i !== declSeat) : []
  const steps = r ? laneSteps(r, declSeat) : null
  const individual = r ? isIndividualKontra(r.decl) : false
  const stake = Number(h.stake) || 0
  const nPlayers = Number(h.n_players) || 3
  const buli = e.buliIndex != null

  const out = []
  const sayings = e.sayings || []
  sayings.forEach((sv, i) => {
    if (sv.ellen) return
    const type = kontraType(sv.label || '')
    if (!type) return
    const delta = Number(sv.delta || 0) // declarer's side, per defender, at the common level
    const common = Number(sv.kontra || 1)
    const sign = sv.won ? 1 : -1
    const unit = Math.abs(delta) / common // payout at ×1 (incl. ×4 félkez, redeal, lost-ulti ×2, 100)

    // Lanes behind this saying: [{ lane, level, step }] — per defender for
    // individual contracts, else the component itself (same for both defenders).
    let lanes = null
    if (r && r.decl && Array.isArray(r.decl.scoring)) {
      const key = individual ? null : r.decl.scoring[i]
      if (individual) {
        lanes = defSeats.map((s) => {
          const k = (r.kontra || {})[`S${s}`] || [1, 0]
          return { lane: `S${s}`, seat: s, level: k[0], step: k[1] }
        })
      } else if (key) {
        const k = (r.kontra || {})[key] || [common, null]
        lanes = defSeats.map((s) => ({ lane: key, seat: s, level: k[0], step: k[1] }))
      }
    }
    if (!lanes) lanes = [{ lane: null, seat: null, level: common, step: null }, { lane: null, seat: null, level: common, step: null }]

    // The lane that matters to me: my own as a defender; as the declarer the
    // highest one (individual lines can differ).
    const mine = role === 'defender'
      ? (lanes.find((l) => l.seat === mySeat) || lanes[0])
      : lanes.reduce((a, b) => (b.level > a.level ? b : a))
    const level = mine.level

    // Kontra share of the result, per-defender unit like the other saying stats.
    const extra = (l) => sign * unit * (l.level - 1)
    const points = role === 'defender' ? -extra(mine) : lanes.reduce((t, l) => t + extra(l), 0) / lanes.length
    // Money actually moved by the kontra. Buli: the standing (common level) is
    // settled against every other player (n−1), the excess pairwise (side-ledger).
    const minLevel = Math.min(...lanes.map((l) => l.level))
    const declMoney = sign * unit * ((minLevel - 1) * (buli ? nPlayers - 1 : lanes.length) +
      lanes.reduce((t, l) => t + (l.level - minLevel), 0))
    const money = (role === 'defender' ? -extra(mine) : declMoney) * stake

    // Steps / timing / who gave the kontra.
    const log = mine.lane && steps ? (steps[mine.lane] || []) : null
    let nSteps = null
    let first = null
    let gave = null
    const hozam = /\(hozám\)$/.test(sv.label || '')
    if (log && mine.step != null && log.length === mine.step) {
      nSteps = log.length
      first = log.length ? (log[0].five ? 'five' : 'ten') : null
      if (role === 'defender' && log.length) gave = log[0].seats.includes(mySeat)
    } else if (level > 1) {
      // No (usable) replay: what the level alone tells.
      const log2 = Math.round(Math.log2(level))
      if (!e.felkez || hozam) { nSteps = log2; first = 'ten' } else if (level === 2) { nSteps = 1; first = 'ten' } else first = 'unknown'
    } else nSteps = 0
    const kontrad = level > 1

    out.push({
      type, role, kontrad, level, steps: nSteps, first, gave,
      won: role === 'declarer' ? !!sv.won : !sv.won,
      points, money,
    })
  })
  return out
}

const blankSide = () => ({
  n: 0, kontrad: 0, kontradWon: 0, plainWon: 0, gave: 0, gaveKnown: 0,
  rekontra: 0, rekontraWon: 0, points: 0, money: 0,
})
const blankBucket = () => ({ n: 0, won: 0, points: 0, money: 0 })

// rows: [{ entry, replay, pid, stake, currency, fx_day, n_players }]; conv(amount,
// currency, day) → display currency or null (no rate known).
function aggregateKontra(rows, conv = (v) => v) {
  const byType = {}
  const totals = { declarer: blankSide(), defender: blankSide() }
  const bySteps = {}
  const byTiming = {}
  let unconverted = 0
  for (const h of rows) {
    for (const x of handKontraRows(h)) {
      let m = conv(x.money, h.currency, h.fx_day)
      if (m == null) { if (x.money) unconverted++; m = 0 }
      const t = (byType[x.type] = byType[x.type] || { type: x.type, declarer: blankSide(), defender: blankSide() })
      for (const s of [t[x.role], totals[x.role]]) {
        s.n++
        if (x.kontrad) {
          s.kontrad++
          if (x.won) s.kontradWon++
          s.points += x.points
          s.money += m
          if (x.role === 'defender' && x.gave != null) { s.gaveKnown++; if (x.gave) s.gave++ }
          if (x.steps != null && x.steps >= 2) { s.rekontra++; if (x.won) s.rekontraWon++ }
        } else if (x.won) s.plainWon++
      }
      if (!x.kontrad) continue
      const sk = x.steps == null ? '?' : String(Math.min(x.steps, STEP_MAX))
      const sb = (bySteps[sk] = bySteps[sk] || { step: sk, declarer: blankBucket(), defender: blankBucket() })
      const tb = (byTiming[x.first] = byTiming[x.first] || { timing: x.first, declarer: blankBucket(), defender: blankBucket() })
      for (const b of [sb[x.role], tb[x.role]]) {
        b.n++
        if (x.won) b.won++
        b.points += x.points
        b.money += m
      }
    }
  }
  const order = (list, keys) => list.sort((a, b) => keys.indexOf(a) - keys.indexOf(b))
  return {
    totals,
    byType: Object.values(byType)
      .filter((t) => t.declarer.n + t.defender.n > 0)
      .sort((a, b) => (b.declarer.kontrad + b.defender.kontrad) - (a.declarer.kontrad + a.defender.kontrad) ||
        (b.declarer.n + b.defender.n) - (a.declarer.n + a.defender.n)),
    bySteps: order(Object.keys(bySteps), ['1', '2', '3', '4', '?']).map((k) => bySteps[k]),
    byTiming: order(Object.keys(byTiming), ['five', 'ten', 'unknown']).map((k) => byTiming[k]),
    unconverted,
  }
}

module.exports = { aggregateKontra, handKontraRows, laneSteps }
