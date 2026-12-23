const { componentBasePoints, componentLabel, isIndividualKontra } = require('./bidding')
const { isUltiWinCondition } = require('./rules')

function countCardPoints(cards, trumpSuit) {
  if (!trumpSuit) return 0
  return cards.reduce((sum, c) => sum + (c.rank === 'asz' || c.rank === '10' ? 10 : 0), 0)
}

function declarerTrickCount(completedTricks, declarerId) {
  return completedTricks.filter((t) => t.winnerId === declarerId).length
}

function acesWonByDeclarer(completedTricks, declarerId) {
  return acesWonBy(completedTricks, [declarerId])
}

// Aces captured in tricks won by any of `ids`.
function acesWonBy(completedTricks, ids) {
  let aces = 0
  for (const t of completedTricks) {
    if (!ids.includes(t.winnerId)) continue
    aces += t.cards.filter((c) => c.card.rank === 'asz').length
  }
  return aces
}

// Decide whether one scoring component was fulfilled.
function componentWon(component, ctx) {
  const { declaration, declarerId, completedTricks, declarerTotal, defenderTotal, announced } = ctx
  const trumpSuit = declaration.trumpSuit
  const declTricks = declarerTrickCount(completedTricks, declarerId)

  switch (component) {
    case 'parti':
      // The declarer must capture more points than the defenders (each side's
      // total includes its own announced marriages).
      return declarerTotal > defenderTotal
    case 'ulti':
      return isUltiWinCondition(completedTricks, declarerId, trumpSuit)
    case 'four_aces':
      return acesWonByDeclarer(completedTricks, declarerId) === 4
    case 'forty_hundred':
      return announced.some((m) => m.value === 40) && declarerTotal >= 100
    case 'twenty_hundred':
      return announced.some((m) => m.value === 20) && declarerTotal >= 100
    case 'durchmars': // trump component
      return declTricks === completedTricks.length
    case 'betli':
    case 'heart_betli':
    case 'open_betli':
      return declTricks === 0
    case 'durchmars_nt':
    case 'open_durchmars':
      return declTricks === completedTricks.length
    default:
      throw new Error(`Unknown scoring component: ${component}`)
  }
}

function marriagePoints(marriages, ids, eligible) {
  if (!eligible) return 0
  return ids.reduce((sum, id) => sum + (marriages[id] || []).reduce((s, m) => s + m.value, 0), 0)
}

// Csendes ulti (silent ulti): in a trump contract that did NOT declare ulti, if the
// trump 7 is played in the LAST trick, that is an "attempt". It succeeds if that 7
// wins the last trick (worth half a declared ulti) and is defeated if a higher trump
// beats it (pays double, like a lost declared ulti). Either the declarer or a
// defender may attempt; scoring is always declarer-vs-defenders.
//   value = ulti base incl. red doubling (4 / 8) × (félkez ? 1 : 0.5) × redealMult
// declarer ledger: attempt succeeds → +value if the attacker was the declarer, −value
// if a defender; a defeated attempt flips and doubles it.
function _csendesUlti({ declaration, declarerId, completedTricks, felkezesBid, redealMultiplier, conceded, concededCsendes }) {
  const trumpSuit = declaration.trumpSuit
  if (!trumpSuit) return null // no-trump contracts (betli / nt-durchmars) can't have it
  if (declaration.scoring.includes('ulti')) return null // a declared ulti, not silent
  const base = componentBasePoints('ulti', declaration.color) // 4, or 8 in red
  const baseUnit = base * (felkezesBid ? 1 : 0.5) // félkez halves the hozám-ulti (8/16); teljes halves 4/8
  // Bedobás accepted "csak csendes ultival": the defense's csendes ulti, made.
  if (conceded) {
    return concededCsendes
      ? { won: false, amount: baseUnit * (redealMultiplier || 1), baseUnit, success: true, attempterIsDeclarer: false }
      : null
  }
  if (completedTricks.length !== 10) return null // needs the real last trick
  const last = completedTricks[9]
  const seven = last.cards.find((c) => c.card.suit === trumpSuit && c.card.rank === '7')
  if (!seven) return null // the trump 7 was not played in the last trick → no attempt
  const attempterIsDeclarer = seven.playerId === declarerId
  const success = last.winnerId === seven.playerId // the 7 won ⇒ silent ulti made
  const amount = baseUnit * (redealMultiplier || 1) * (success ? 1 : 2) // defeated ⇒ ×2
  const won = attempterIsDeclarer === success // declarer's ledger direction
  return { won, amount, baseUnit, success, attempterIsDeclarer }
}

// Returns { components:[{key,label,won,basePoints,kontraLevel,delta}], deltas, cardTotal }
function calculateRoundScore({ declaration, declarerId, defenderIds,
                               completedTricks, talon, declarerPoints, kontra = {}, marriages = {},
                               felkezesBid = false, redealMultiplier = 1, ultiBonus = 0,
                               conceded = false, conceded100 = false, concededEllenUlti = false, concededCsendes = false, forcePartiWon = false }) {
  const trumpSuit = declaration.trumpSuit
  const announced = marriages[declarerId] || [] // declarer's own (for 40-100 / 20-100)

  // Trick points. The talon's point cards (Aces/Tens) belong to the DEFENDERS:
  // `declarerPoints` is only what the declarer captured in tricks, so everything
  // else — the defenders' own tricks plus the talon — makes up their total.
  const talonPts = countCardPoints(talon, trumpSuit)
  const declarerTrickPoints = declarerPoints
  const defenderTrickPoints = 90 - declarerPoints

  // Marriages count only if the announcing side won at least one trick.
  const declWonATrick = declarerTrickCount(completedTricks, declarerId) > 0
  const defWonATrick = completedTricks.some((t) => defenderIds.includes(t.winnerId))
  const declarerMarriage = marriagePoints(marriages, [declarerId], declWonATrick)
  const defenderMarriage = marriagePoints(marriages, defenderIds, defWonATrick)

  const declarerTotal = declarerTrickPoints + declarerMarriage
  const defenderTotal = defenderTrickPoints + defenderMarriage
  const cardTotal = declarerTotal

  // Breakdown of the Parti card race, per side (for the round-over screen). Not
  // shown on a concede or a quick félkez parti — no card race happened.
  let partiDetail = null
  if (!conceded && !forcePartiWon && declaration.scoring.includes('parti')) {
    const sumHits = (ids) => completedTricks
      .filter((t) => ids.includes(t.winnerId))
      .reduce((s, t) => s + t.cards.reduce((x, c) => x + (c.card.rank === 'asz' || c.card.rank === '10' ? 10 : 0), 0), 0)
    const lastWinner = completedTricks.length ? completedTricks[completedTricks.length - 1].winnerId : null
    partiDetail = {
      declarer: {
        hits: sumHits([declarerId]),
        announcements: declarerMarriage,
        lastTrick: lastWinner === declarerId ? 10 : 0,
        talon: 0,
        total: declarerTotal,
      },
      defenders: {
        hits: sumHits(defenderIds),
        announcements: defenderMarriage,
        lastTrick: lastWinner && defenderIds.includes(lastWinner) ? 10 : 0,
        talon: talonPts,
        total: defenderTotal,
      },
    }
  }

  const ctx = { declaration, declarerId, completedTricks, declarerTotal, defenderTotal, announced }
  const deltas = {}
  const setup = (id) => { if (deltas[id] === undefined) deltas[id] = 0 }
  setup(declarerId)
  defenderIds.forEach(setup)

  // Individual (per-defender) kontra: betli / no-trump durchmars. Each defender
  // has their own kontra line, so `deltas` differ per defender (used directly in
  // non-buli). The buli STANDING (declarerRaw) tracks the COMMON kontra level —
  // the level BOTH defenders share (their minimum) — so when both kontra equally
  // it behaves exactly like a normal (uniform) kontra of the whole contract. Only
  // each defender's EXCESS beyond that common level goes to `sidePairs`, a pairwise
  // side-ledger that surfaces only at Elszámolás (never in the buli standing).
  if (isIndividualKontra(declaration)) {
    const key = declaration.scoring[0]
    const won = conceded ? false : componentWon(key, ctx)
    const base = componentBasePoints(key, declaration.color, declaration.open)
    const mult = felkezesBid ? 4 : 1
    const redealMult = redealMultiplier // shown separately (dupla/négyszeres/…), not folded into mult
    const baseUnit = base * mult * redealMult
    const levels = defenderIds.map((d) => (kontra[d] && kontra[d].level) || 1)
    const commonLevel = levels.length ? Math.min(...levels) : 1 // shared kontra ⇒ standing
    const sidePairs = {}
    const addPair = (x, y, amt) => { // x owes y `amt`
      const a = x < y ? x : y
      const b = x < y ? y : x
      sidePairs[`${a}|${b}`] = (sidePairs[`${a}|${b}`] || 0) + (x === a ? amt : -amt)
    }
    const perDefender = defenderIds.map((defId) => {
      const level = (kontra[defId] && kontra[defId].level) || 1
      const amount = baseUnit * level
      if (won) { deltas[declarerId] += amount; deltas[defId] -= amount }
      else { deltas[declarerId] -= amount; deltas[defId] += amount }
      const extra = baseUnit * (level - commonLevel) // only the excess over the shared level
      if (extra) {
        if (won) addPair(defId, declarerId, extra) // defender pays the declarer more
        else addPair(declarerId, defId, extra)     // declarer pays that defender more
      }
      return { id: defId, level, amount }
    })
    // Buli standing: the shared kontra level applies to the whole contract.
    const delta = (won ? baseUnit : -baseUnit) * commonLevel
    const components = [{
      key, label: componentLabel(key), won, basePoints: base,
      kontraLevel: commonLevel, hundred: false, lossMult: 1, mult, redealMult, hozam: false,
      individual: true, perDefender, delta,
    }]
    return { components, deltas, declarerRaw: delta, cardTotal, partiDetail: null, declarerId, color: declaration.color, sidePairs }
  }

  const hozamSet = new Set(declaration.hozam || [])
  const components = declaration.scoring.map((key) => {
    // forcePartiWon = quick félkez-parti (declarer auto-wins the parti after
    // trick 1 with no kontra); conceded = every component lost.
    const won = (forcePartiWon && key === 'parti') ? true : (conceded ? false : componentWon(key, ctx))
    const basePoints = componentBasePoints(key, declaration.color, declaration.open)
    const kontraLevel = (kontra[key] && kontra[key].level) || 1
    // Reaching 100 doubles the Parti stake. Normal hand: whichever side hit ≥100.
    // Concede-with-100 (bedobom százzal): forced for the parti. Never on a quick
    // parti (only one trick was played).
    let hundred = false
    if (key === 'parti' && !forcePartiWon) {
      hundred = conceded ? conceded100 : (won ? declarerTotal : defenderTotal) >= 100
    }
    // Per-component multiplier: a hozámondott add-on scores ×2; an original
    // félkez component ×4 (only if the bid was won in the 5-card round); a normal
    // teljes-kéz component ×1. Redeal doublings apply to the whole hand and are
    // tracked separately (redealMult) so the breakdown can label them (dupla/…) —
    // they were never part of the bid's rank, only the final score.
    const isHozam = hozamSet.has(key)
    const mult = isHozam ? 2 : (felkezesBid ? 4 : 1)
    const redealMult = redealMultiplier
    const payout = basePoints * kontraLevel * (hundred ? 2 : 1) * mult * redealMult
    // A lost Ulti costs the declarer double (win +N, lose −2N).
    const lossMult = key === 'ulti' ? 2 : 1
    const amount = won ? payout : payout * lossMult

    if (won) {
      deltas[declarerId] += amount * defenderIds.length
      defenderIds.forEach((id) => { deltas[id] -= amount })
    } else {
      deltas[declarerId] -= amount * defenderIds.length
      defenderIds.forEach((id) => { deltas[id] += amount })
    }
    return { key, label: componentLabel(key), won, basePoints, kontraLevel, hundred, lossMult, mult, redealMult, hozam: isHozam, delta: won ? amount : -amount }
  })

  // Csendes ulti (silent ulti) — only when the trump 7 was played in the last
  // trick. An extra declarer-vs-defenders row: declarer wins/pays the (halved) ulti
  // value, doubled on a defeated attempt (see _csendesUlti).
  // An announced ellen ulti supersedes the automatic csendes ulti — the same
  // trump-7-last-trick event is already captured by the ellen_ulti row below.
  const csendes = kontra.ellen_ulti ? null : _csendesUlti({ declaration, declarerId, completedTricks, felkezesBid, redealMultiplier, conceded, concededCsendes })
  if (csendes) {
    const { won, amount, baseUnit, success } = csendes
    if (won) {
      deltas[declarerId] += amount * defenderIds.length
      defenderIds.forEach((id) => { deltas[id] -= amount })
    } else {
      deltas[declarerId] -= amount * defenderIds.length
      defenderIds.forEach((id) => { deltas[id] += amount })
    }
    components.push({
      key: 'csendes_ulti',
      label: success ? 'Csendes ulti' : 'Elbukott csendes ulti',
      won, basePoints: baseUnit, kontraLevel: 1, hundred: false, mult: 1, hozam: false,
      redealMult: redealMultiplier, lossMult: success ? 1 : 2,
      csendes: true, attemptFailed: !success, delta: won ? amount : -amount,
    })
  }

  // Ellen mondások — a defense-declared ellen ulti / ellen négy ász. A defense-side
  // claim worth 2× the normal component (ulti 4→8 / négy ász 4→8; ×2 red; ×4 in
  // félkez), scored declarer-vs-BOTH-defenders (so it feeds declarerRaw exactly like
  // csendes ulti). Present only when a defender declared it (a lane in `kontra`, with
  // `ellen`). Ellen ulti loss-doubles (a failed defense attempt pays the declarer 2×);
  // ellen négy ász does not.
  //
  //   • Concede (bedobás): the declarer threw in ⇒ the defenders WIN both mondások.
  //   • Claim (nincs több ütés): applyClaimAll gives every remaining trick (and card)
  //     to the declarer, so the normal card evaluation below already yields "declarer
  //     won" — ellen ulti fails, and ellen négy ász wins only if the defense had
  //     already captured all four aces before the claim.
  if (kontra.ellen_ulti || kontra.ellen_negy_asz) {
    const redealMult = redealMultiplier
    const addEllen = (laneKey, baseComp, defenseWon, lossMult, label) => {
      const k = kontra[laneKey]
      if (!k || !k.ellen) return
      // An ellen is worth 2× what the declarer would get for saying that component
      // at the same moment: said in the félkez 5-card round → ×4 (like a félkez
      // component); said in teljes kéz against a félkez bid → ×2 (like a hozámondás
      // add-on); against a teljes-kéz bid → ×1.
      const felkMult = !felkezesBid ? 1 : (k.felkez ? 4 : 2)
      const base = componentBasePoints(baseComp, declaration.color) // 4, or 8 red
      const level = k.level || 1
      const unit = base * 2 * felkMult * level * redealMult // ellen = ×2 base
      const amount = defenseWon ? unit : unit * lossMult
      if (defenseWon) { // defense achieved it ⇒ declarer pays each defender
        deltas[declarerId] -= amount * defenderIds.length
        defenderIds.forEach((id) => { deltas[id] += amount })
      } else { // defense failed ⇒ each defender pays the declarer (×lossMult)
        deltas[declarerId] += amount * defenderIds.length
        defenderIds.forEach((id) => { deltas[id] -= amount })
      }
      components.push({
        key: laneKey, label, won: !defenseWon, ellen: true, defenseWon,
        basePoints: base * 2, kontraLevel: level, hundred: false, mult: felkMult,
        redealMult, hozam: false, lossMult, delta: defenseWon ? -amount : amount,
      })
    }
    if (conceded) {
      // Declarer threw in → the defenders win their ellen mondások (at whatever
      // kontra level was reached before the concede).
      // Ellen ulti only if the defense demanded it and the declarer accepted
      // ("csak ellen ultival"); after a plain "rendben" concede it is void.
      if (concededEllenUlti) addEllen('ellen_ulti', 'ulti', true, 2, 'Ellen ulti')
      addEllen('ellen_negy_asz', 'four_aces', true, 1, 'Ellen négy ász')
    } else if (completedTricks.length === 10) {
      // Ellen ulti: the defense wins the last trick with the trump 7.
      const ellenUltiWon = !!trumpSuit && defenderIds.some((d) => isUltiWinCondition(completedTricks, d, trumpSuit))
      addEllen('ellen_ulti', 'ulti', ellenUltiWon, 2, 'Ellen ulti')
      // Ellen négy ász: the two defenders together capture all four aces in tricks.
      const ellenAcesWon = acesWonBy(completedTricks, defenderIds) === 4
      addEllen('ellen_negy_asz', 'four_aces', ellenAcesWon, 1, 'Ellen négy ász')
    }
  }

  // Kötelező ulti premium (lean-trump <3 in the 5-card hand): a flat declarer
  // bonus (+10, +20 red), shown as its own row. It is NOT a pairwise defender
  // payment, so it only feeds declarerRaw (what buli tracks) — not `deltas`.
  if (ultiBonus > 0) {
    components.push({
      key: 'ulti_bonus', label: 'Ulti bónusz (kevés adu)', won: true, flat: true,
      basePoints: ultiBonus, kontraLevel: 1, hundred: false, lossMult: 1, delta: ultiBonus,
    })
  }

  // Raw per-defender total for the declarer (one "unit", not the pairwise ×2).
  // Buli mode tracks this; the pairwise expansion happens only at settlement.
  const declarerRaw = components.reduce((s, c) => s + c.delta, 0)

  return { components, deltas, declarerRaw, cardTotal, partiDetail, declarerId, color: declaration.color, quickParti: !!forcePartiWon }
}

module.exports = { calculateRoundScore }
