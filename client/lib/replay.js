// Helpers for stored hand replays (v1 — see _buildReplay in server GameState.js).
import { componentLabel } from './bids'

export function cardFromId(id) {
  const i = id.indexOf('_')
  return { id, suit: id.slice(0, i), rank: id.slice(i + 1) }
}

// Hands at the start of play: stored for early-ended hands, otherwise rebuilt
// from the tricks (mirror of server replayStartHands).
export function replayStartHands(r) {
  if (r.start) return r.start
  const hands = [[], [], []]
  for (const [lead, cards] of r.tricks || []) cards.forEach((c, i) => hands[(lead + i) % 3].push(c))
  return hands
}

// Per-defender lanes are "S<seat>"; everything else is a component / ellen key.
export function laneText(lane, seatName) {
  return /^S\d$/.test(lane) ? `${seatName(Number(lane[1]))} vonala` : componentLabel(lane)
}

export function bidText(b, seatName) {
  const [, action, extra] = b
  if (action === 'declare') return `Bemondta: ${extra}`
  if (action === 'pass') return 'Passz'
  if (action === 'rob') return 'Felvette a talont'
  if (action === 'kontra') return `Kontra: ${(extra || []).map((l) => laneText(l, seatName)).join(', ')}`
  return action
}

export function eventText(e, seatName) {
  const who = typeof e.by === 'number' ? seatName(e.by) : 'Védők'
  if (e.mehet) return `${who}: mehet`
  if (e.claim) return `${who}: ${e.claim === 'betli' ? 'kimutattom' : 'nincs több ütés'} — elfogadva`
  if (e.concede) return `${who}: bedobom${e.hundred ? ' (százzal)' : ''}${e.ellen ? ' (ellen ultival)' : ''}`
  if (e.k) return `${who}: ${e.nego ? 'emel' : 'kontra'} — ${e.k.map((l) => laneText(l, seatName)).join(', ')}`
  return ''
}

// "1. ütés előtt" / "3. ütés, 2. lap" — when an event happened.
export function eventWhen(e) {
  if (e.t === 0 && e.i === 0) return 'kezdés előtt'
  if (e.i === 0) return `${e.t}. ütés után`
  return `${e.t + 1}. ütés, ${e.i + 1}. lap`
}
