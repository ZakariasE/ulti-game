// Helpers for stored hand replays (v1 — see _buildReplay in server GameState.js).
import { componentLabel } from './bids'
import { tr } from '../lib/i18n'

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
  return /^S\d$/.test(lane) ? tr('{name} vonala', { name: seatName(Number(lane[1])) }) : componentLabel(lane)
}

export function bidText(b, seatName) {
  const [, action, extra] = b
  if (action === 'declare') return `${tr('Bemondta')}: ${extra}`
  if (action === 'pass') return tr('Passz')
  if (action === 'rob') return tr('Felvette a talont')
  if (action === 'hozam') return `${tr('Hozzámondta')}: ${(extra || []).map((c) => componentLabel(c)).join(', ')}`
  if (action === 'kontra') return `Kontra: ${(extra || []).map((l) => laneText(l, seatName)).join(', ')}`
  return action
}

export function eventText(e, seatName) {
  const who = typeof e.by === 'number' ? seatName(e.by) : tr('Védők')
  if (e.mehet) return `${who}: mehet`
  if (e.claim) return `${who}: ${e.claim === 'betli' ? 'kimutattom' : 'nincs több ütés'} — ${tr('elfogadva')}`
  if (e.concede) return `${who}: bedobom${e.hundred ? ` (${tr('százzal')})` : ''}${e.ellen ? ` (${tr('ellen ultival')})` : ''}`
  if (e.k) return `${who}: ${e.nego ? tr('emel') : 'kontra'} — ${e.k.map((l) => laneText(l, seatName)).join(', ')}`
  return ''
}

// "1. ütés előtt" / "3. ütés, 2. lap" — when an event happened.
export function eventWhen(e) {
  if (e.t === 0 && e.i === 0) return tr('kezdés előtt')
  if (e.i === 0) return tr('{n}. ütés után', { n: e.t })
  return tr('{t}. ütés, {i}. lap', { t: e.t + 1, i: e.i + 1 })
}
