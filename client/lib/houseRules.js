// The table's house rules as short lines (waiting room, settings panel), and
// when the host may change the in-game settings (mirror of settingsEditable in
// server/src/game/GameState.js).
import { DEFAULT_CURRENCY, fmtMoney } from './currency'

// [{ key, text }] — `key` lets the settings panel leave out what it edits.
export function houseRules(options, playerCount, t) {
  const o = options || {}
  const out = []
  if (o.felkezes) out.push({ key: 'felkezes', text: t('Félkezes (5 lap, 4×)') })
  if (o.felkezes) {
    out.push({ key: 'redealDouble', text: o.redealDouble === false ? t('Újraosztás: tripla (×3, ×5, ×7…)') : t('Újraosztás: dupla (×2, ×4, ×8…)') })
  }
  out.push({ key: 'fourAces', text: o.fourAces === false ? t('Négy ász kikapcsolva') : t('Négy ász bemondható') })
  out.push({
    key: 'sitterView',
    text: o.sitterView === false ? t('A kimaradó osztó nem látja a lapokat') : t('A kimaradó osztó látja a lapokat (elrejthető)'),
  })
  if (o.buli?.on) {
    const hands = o.buli.handsPerBuli ?? (playerCount === 4 ? 24 : 18)
    out.push({
      key: 'buli',
      text: `Buli — ${hands} ${t('leosztás')}${o.buli.handsPerBuli == null ? ` (${t('3 fő: 18, 4 fő: 24')})` : ''}, ${t('prémium')} ${o.buli.premium}`,
    })
  }
  if (o.kotelezo?.on) {
    out.push({ key: 'kotelezo', text: `${t('Kötelező mondások')} (Ulti −${o.kotelezo.ultiPenalty}, Betli/40-100 −${o.kotelezo.betliPenalty})` })
  }
  if (o.stake != null) out.push({ key: 'stake', text: `${t('Tét')}: ${fmtMoney(o.stake, o.currency || DEFAULT_CURRENCY)} ${t('/ pont')}` })
  return out
}

// Stake, dupla / tripla and Négy ász change only between bulis: the lobby, the
// last hand's result and the buli-over screen (without buli: between hands).
export function settingsEditable(phase, options, buli) {
  if (phase === 'LOBBY' || phase === 'BULI_OVER') return true
  if (phase !== 'SCORING') return false
  return options?.buli?.on ? !!buli?.over : true
}
