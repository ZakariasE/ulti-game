import { useState } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import {
  CHOOSABLE, NO_TRUMP_CONTRACTS, TRUMP_COMPONENTS, componentLabel, makeDeclaration,
  declarationValue, bidTotalValue, declarationLabel, beatsDeclaration, kontraLevelName, isIndividualKontra,
} from '../../lib/bids'
import { SUIT_NAMES } from '../../lib/cards'
import styles from '../../styles/BidPanel.module.css'
import { useT } from '../../lib/i18n'

const FELKEZES_SUITS = ['makk', 'zold', 'tok', 'piros']
const ELLEN_LABEL = { ellen_ulti: 'Ellen ulti', ellen_negy_asz: 'Ellen négy ász' }
// Sayings that require a trump suit (cleared when Színtelen / no-trump is chosen).
// Durchmars is NOT here — it works both as a trump component and no-trump.
const TRUMP_ONLY = ['ulti', 'four_aces', 'forty_hundred', 'twenty_hundred']
// The betli contracts stay as their own exclusive chips; the no-trump durchmars is
// expressed as the durchmars component + the Színtelen (no-trump) color.
const BETLI_CONTRACTS = ['betli', 'heart_betli', 'open_betli']

export default function BidPanel({ roomCode }) {
  const t = useT()
  const { state, dispatch } = useGame()
  const { emit } = useSocket()
  const { currentTurnId, biddingPhase, biddingMode, currentHighBid, myPlayerId, players, options,
    biddingKontra, pendingDiscard, pendingBidKontra, pendingHozam, mandatoryBetli } = state

  const [picked, setPicked] = useState([]) // chosen trump components
  const [ntContract, setNtContract] = useState(null) // chosen no-trump contract (exclusive)
  const [color, setColor] = useState('normal')
  const [felkTrump, setFelkTrump] = useState(null) // félkezes: concrete trump suit
  const [open, setOpen] = useState(false) // terített: only for a trump durchmars
  const [hozamOpen, setHozamOpen] = useState(false) // terített hozámondott durchmars

  const felkezes = !!options?.felkezes
  const bkontra = biddingKontra || {} // per-component bidding kontra levels
  // A bid made in the 5-card round is ×4; a bid in the reopened round is ×1. Redeal
  // doublings are NOT shown here — they never affect the bid's rank, only the final
  // score at the leosztás vége screen (see RoundResult / scoring redealMult).
  const mult = biddingMode === 'felkezes' ? 4 : 1
  // Only the 5-card félkezes round names the concrete trump at declaration; the
  // reopened round works like the base game (color only, suit at first lead).
  const namedTrump = felkezes && biddingMode === 'felkezes'
  // In the 5-card round the named suit fixes the color; otherwise use the toggle.
  const effColor = namedTrump ? (felkTrump === 'piros' ? 'red' : 'normal') : color
  const isMyTurn = currentTurnId === myPlayerId
  const currentDecl = currentHighBid?.declaration
  // The standing bid's value uses ITS round's ×4 factor; a bid made now uses the
  // current round's factor. Outbidding compares effective values across rounds.
  const curFelk = currentHighBid?.round === 'felkezes' ? 4 : 1
  const myFelk = biddingMode === 'felkezes' ? 4 : 1
  // The standing bid's value includes any per-component kontra carried from the
  // félkez round (bkontra), so the displayed worth reflects the real stake.
  const highBidText = currentDecl
    ? `${declarationLabel(currentDecl)} (${bidTotalValue(currentDecl, curFelk, 1, bkontra)}) — ${players.find((p) => p.id === currentHighBid.playerId)?.name || '?'}` +
      // Ellen mondások said against it (defense), with who said them.
      Object.entries(bkontra).filter(([, k]) => k?.ellen).map(([lane, k]) =>
        ` · ${ELLEN_LABEL[lane]}${k.level > 1 ? ` ×${k.level}` : ''} — ${k.by === myPlayerId ? t('Te') : players.find((p) => p.id === k.by)?.name || '?'}`).join('')
    : null

  // Per-lane bidding kontra (félkezes 5-card round only): the lanes of the
  // standing bid that MY side is next in line to double. Lanes are per-DEFENDER
  // (keyed by player id) for individual-kontra contracts (betli / nt-durchmars),
  // otherwise scoring components.
  const myParty = currentHighBid && currentHighBid.playerId === myPlayerId ? 'declarer' : 'defenders'
  const individualBid = isIndividualKontra(currentDecl)
  const bidKontraOptions = (namedTrump && isMyTurn && biddingPhase === 'BID' && currentDecl)
    ? Object.entries(bkontra).filter(([lane, k]) => {
        const next = (k?.lastParty === 'defenders') ? 'declarer' : 'defenders'
        if (next !== myParty) return false
        if (individualBid && myParty === 'defenders' && lane !== myPlayerId) return false
        return true
      }).map(([lane]) => lane)
    : []
  // Ellen mondások (defense) a defender may DECLARE on their turn: trump contract,
  // for a component the declarer did NOT bid, not already declared.
  const availableEllen = (namedTrump && isMyTurn && biddingPhase === 'BID' && currentDecl && myParty === 'defenders' && currentDecl.trumpSuit)
    ? ['ellen_ulti', 'ellen_negy_asz'].filter((lane) =>
        !currentDecl.scoring.includes(lane === 'ellen_ulti' ? 'ulti' : 'four_aces') && !bkontra[lane] &&
        !(lane === 'ellen_negy_asz' && options?.fourAces === false))
    : []
  const ellenValue = (lane) => {
    const base = TRUMP_COMPONENTS[lane === 'ellen_ulti' ? 'ulti' : 'four_aces']?.base || 4
    return base * (currentDecl?.color === 'red' ? 2 : 1) * 2 * mult // ellen = ×2 base
  }
  const laneLabel = (lane) => (ELLEN_LABEL[lane]
    ? ELLEN_LABEL[lane]
    : individualBid
      ? (lane === myPlayerId
          ? componentLabel(currentDecl.scoring[0]) // my own line reads like a normal kontra
          : `${componentLabel(currentDecl.scoring[0])} (${players.find((p) => p.id === lane)?.name || '?'})`)
      : componentLabel(lane))
  const staged = pendingBidKontra || []
  // Toggle a group of lanes together (a single lane, or the combined declarer rekontra).
  const toggleBidKontraGroup = (lanes) => {
    const allStaged = lanes.every((l) => staged.includes(l))
    lanes.forEach((l) => { if (allStaged || !staged.includes(l)) dispatch({ type: 'TOGGLE_BID_KONTRA', component: l }) })
  }
  // When the DECLARER answers an individual-kontra bid (betli / nt-durchmars) and
  // BOTH defender lanes stand at the same level — i.e. both defenders kontrázott
  // equally, so it is effectively a uniform kontra — offer ONE combined rekontra
  // button that raises both lanes together, instead of one button per defender.
  const declarerCombinesLanes = individualBid && myParty === 'declarer' &&
    bidKontraOptions.length > 1 &&
    new Set(bidKontraOptions.map((l) => bkontra[l]?.level || 1)).size === 1
  const kontraChips = declarerCombinesLanes
    ? [{ key: 'combined', lanes: bidKontraOptions, step: bkontra[bidKontraOptions[0]]?.step || 0, label: componentLabel(currentDecl.scoring[0]) }]
    : bidKontraOptions.map((lane) => ({ key: lane, lanes: [lane], step: bkontra[lane]?.step || 0, label: laneLabel(lane) }))
  // Mandatory kontra: a defender facing the required-completing betli must kontra
  // their own line (or outbid) — they may not pass until it is doubled.
  const myLaneDoubled = (bkontra[myPlayerId]?.level || 1) > 1
  const mustKontra = !!mandatoryBetli && isMyTurn && biddingPhase === 'BID' && myParty === 'defenders' && !myLaneDoubled
  const commitBidKontra = () => {
    if (staged.length) emit('bid:kontra', { roomCode, components: staged })
  }

  if (!isMyTurn) {
    const bidder = players.find((p) => p.id === currentTurnId)
    return (
      <div className={styles.panel}>
        <h3>{t('Licit')}</h3>
        {highBidText && <p>{t('Jelenlegi bemondás:')} <strong>{highBidText}</strong></p>}
        <p className={styles.waiting}>{t('{name} következik...', { name: bidder?.name || '...' })}</p>
      </div>
    )
  }

  // POST_DEAL_DISCARD (félkez winner): set the talon AND optionally hozámond —
  // add-on components (same color/trump as the félkez bid), each worth ×2.
  if (biddingPhase === 'POST_DEAL_DISCARD') {
    const decl = currentHighBid?.declaration
    const already = new Set(decl?.components || [])
    const isRed = decl?.color === 'red'
    const hozamPick = pendingHozam || []
    // Adu nélküli (betli / nt-durchmars) nyerő bid: nincs hozámondás (a szerver is
    // elutasítja), így csak a talont rakja le.
    const noHozam = !!decl?.isNoTrump
    const addable = noHozam ? [] : CHOOSABLE.filter((c) => {
      if (already.has(c)) return false
      if (c === 'four_aces' && options?.fourAces === false) return false
      if (c === 'twenty_hundred' && already.has('forty_hundred')) return false
      if (c === 'forty_hundred' && already.has('twenty_hundred')) return false
      return true
    })
    const colorLabel = isRed ? ' — piros' : (decl?.trumpSuit ? ` — ${SUIT_NAMES[decl.trumpSuit]}` : '')
    const discardReady = (pendingDiscard || []).length === 2
    const toggleHz = (c) => dispatch({ type: 'TOGGLE_HOZAM', component: c })
    // A hozámondott durchmars may be terített (doubles it, reveals the hand).
    const hzDurchmars = hozamPick.includes('durchmars')
    const hzOpen = hozamOpen && hzDurchmars
    const confirm = () => emit('bid:discard', { roomCode, cardIds: pendingDiscard, hozam: noHozam ? [] : hozamPick, hozamOpen: hzOpen })
    return (
      <div className={styles.panel}>
        <h3>{noHozam ? 'Talon' : t('Talon + hozámondás')}</h3>
        <p className={styles.waiting}>
          {noHozam ? t('Válassz 2 eldobandó lapot (lent).') : t('Válassz 2 eldobandó lapot (lent). Hozzámondhatsz továbbiakat (×2):')}
        </p>
        {!noHozam && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>{t('Hozámondás')}{colorLabel} — {t('mind ×2')}</div>
            <div className={styles.chips}>
              {addable.map((c) => {
                const on = hozamPick.includes(c)
                const disabled =
                  (c === 'twenty_hundred' && hozamPick.includes('forty_hundred')) ||
                  (c === 'forty_hundred' && hozamPick.includes('twenty_hundred'))
                // A terített durchmars add-on doubles the durchmars base (6→12).
                const openMul = c === 'durchmars' && hzOpen ? 2 : 1
                const val = (TRUMP_COMPONENTS[c]?.base || 0) * (isRed ? 2 : 1) * 2 * openMul
                return (
                  <button
                    key={c}
                    className={`${styles.chip} ${on ? styles.chipOn : ''}`}
                    disabled={disabled}
                    onClick={() => toggleHz(c)}
                  >
                    {c === 'durchmars' && hzOpen ? 'Terített durchmars' : componentLabel(c)} ({val})
                  </button>
                )
              })}
            </div>
            {hzDurchmars && (
              <div className={styles.chips}>
                <button
                  className={`${styles.chip} ${hzOpen ? styles.chipOn : ''}`}
                  onClick={() => setHozamOpen((v) => !v)}
                >
                  Terített durchmars (×2)
                </button>
              </div>
            )}
            {hozamPick.length > 0 && decl?.hasParti && hozamPick.some((c) => c === 'forty_hundred' || c === 'twenty_hundred' || c === 'durchmars') && (
              <p className={styles.hint}>{t('Figyelem: nem-parti bemondás hozzáadásával a parti elveszik.')}</p>
            )}
          </div>
        )}
        <div className={styles.actions}>
          <button className={styles.btnPrimary} disabled={!discardReady} onClick={confirm}>
            {discardReady ? (!noHozam && hozamPick.length ? t('Talon + hozámondás') : t('Talon lerakása')) : t('Válassz 2 lapot')}
          </button>
        </div>
      </div>
    )
  }

  if (biddingPhase === 'ROB_OFFER') {
    return (
      <div className={styles.panel}>
        <h3>{t('Te licitálsz')}</h3>
        {highBidText && <p>{t('Jelenlegi bemondás:')} <strong>{highBidText}</strong></p>}
        <div className={styles.actions}>
          <button className={styles.btnPrimary} onClick={() => emit('bid:rob', { roomCode })}>
            {t('Talon felvétele')}
          </button>
          <button className={styles.btnSecondary} onClick={() => emit('bid:pass', { roomCode })}>
            {t('Passz')}
          </button>
        </div>
      </div>
    )
  }

  // DISCARD is combined with the declaration here (pick 2 to discard + a bid,
  // one confirm). BID (félkezes 5-card) and DECLARE (normal, after robbing) too.
  if (biddingPhase !== 'DECLARE' && biddingPhase !== 'BID' && biddingPhase !== 'DISCARD') return null
  const needDiscard = biddingPhase === 'DISCARD'
  const discardReady = !needDiscard || (pendingDiscard || []).length === 2

  // A betli contract is exclusive (its own chip). "Színtelen" (no-trump) is a
  // color option: durchmars + Színtelen = the no-trump durchmars.
  const isNt = !!ntContract
  const noTrumpMode = !isNt && (namedTrump ? felkTrump === 'notrump' : color === 'notrump')
  // Terített applies to any durchmars (trump 6→12, or no-trump 12→24).
  const canOpen = !isNt && picked.includes('durchmars')
  const openNow = open && canOpen
  // Build the candidate declaration: a betli contract, else a no-trump durchmars
  // (Színtelen + durchmars), else the trump picks (empty picks = a simple parti).
  let candidate
  if (isNt) {
    candidate = makeDeclaration('notrump', { contract: ntContract })
  } else if (noTrumpMode) {
    candidate = picked.length > 0 && picked.every((c) => c === 'durchmars')
      ? makeDeclaration('notrump', { contract: openNow ? 'open_durchmars' : 'durchmars_nt' })
      : { invalid: true, error: t('Színtelen mellé csak durchmars mondható') }
  } else {
    candidate = picked.length === 0
      ? makeDeclaration('simple', { color: effColor })
      : makeDeclaration('trump', { components: picked, color: effColor, open: openNow })
  }
  // The 5-card round requires a named trump suit before a TRUMP bid (no-trump has none).
  const suitReady = isNt || !namedTrump || !!felkTrump
  const candValid = !candidate.invalid && suitReady && discardReady
  const candHigher = candValid && beatsDeclaration(candidate, myFelk, currentDecl, curFelk, bkontra)

  // Picking a trump-only saying leaves no-trump mode; picking any component clears
  // a betli choice.
  function toggle(comp) {
    setNtContract(null)
    if (TRUMP_ONLY.includes(comp)) {
      if (namedTrump && felkTrump === 'notrump') setFelkTrump(null)
      if (!namedTrump && color === 'notrump') setColor('normal')
    }
    setPicked((prev) => (prev.includes(comp) ? prev.filter((c) => c !== comp) : [...prev, comp]))
  }
  function pickNt(key) {
    setNtContract((prev) => (prev === key ? null : key))
    setPicked([])
    setOpen(false)
    setFelkTrump(null)
  }
  // Terített durchmars contract button: toggle terített + ensure durchmars is
  // among the picks (so it works without pre-selecting the durchmars chip).
  function toggleTeritett() {
    setNtContract(null)
    if (openNow) {
      setOpen(false)
    } else {
      setOpen(true)
      setPicked((prev) => (prev.includes('durchmars') ? prev : [...prev, 'durchmars']))
    }
  }
  // Choosing a color/suit; Színtelen (no-trump) clears trump-only sayings + betli.
  function chooseColor(c) {
    setColor(c)
    if (c === 'notrump') { setNtContract(null); setPicked((prev) => prev.filter((x) => !TRUMP_ONLY.includes(x))) }
  }
  function chooseFelkTrump(s) {
    // Clicking the chosen suit again clears it (so a pick can always be undone
    // — Passz stays disabled while anything is picked).
    if (s === felkTrump) { setFelkTrump(null); return }
    setFelkTrump(s)
    if (s === 'notrump') { setNtContract(null); setPicked((prev) => prev.filter((x) => !TRUMP_ONLY.includes(x))) }
  }

  // When robbing (DISCARD phase), put down the 2 selected cards and declare in
  // one action (the discard is applied server-side just before the declaration).
  function commitDiscardIfNeeded() {
    if (needDiscard) emit('bid:discard', { roomCode, cardIds: pendingDiscard })
  }

  function declareBid() {
    commitDiscardIfNeeded()
    if (isNt) emit('bid:declare', { roomCode, type: 'notrump', contract: ntContract })
    else if (noTrumpMode) emit('bid:declare', { roomCode, type: 'notrump', contract: openNow ? 'open_durchmars' : 'durchmars_nt' })
    else {
      const trumpSuit = namedTrump ? felkTrump : undefined
      if (picked.length === 0) emit('bid:declare', { roomCode, type: 'simple', color: effColor, trumpSuit })
      else emit('bid:declare', { roomCode, type: 'trump', components: picked, color: effColor, trumpSuit, open: openNow })
    }
    setPicked([])
    setNtContract(null)
    setFelkTrump(null)
    setColor('normal')
    setOpen(false)
  }

  return (
    <div className={styles.panel}>
      <h3>{t('Mondd be a játékod')}</h3>
      {highBidText && <p>{t('Ezt kell überelni:')} <strong>{highBidText}</strong></p>}

      <div className={styles.section}>
        <div className={styles.sectionTitle}>{t('Bemondás')}</div>
        <div className={styles.chips}>
          {(options?.fourAces === false ? CHOOSABLE.filter((c) => c !== 'four_aces') : CHOOSABLE).map((comp) => (
            <button
              key={comp}
              className={`${styles.chip} ${!isNt && picked.includes(comp) ? styles.chipOn : ''}`}
              onClick={() => toggle(comp)}
            >
              {componentLabel(comp)}
            </button>
          ))}
          {/* Betli contracts are their own exclusive chips (no-trump durchmars is
              expressed via the durchmars component + the Színtelen color). */}
          {BETLI_CONTRACTS.map((key) => (
            <button
              key={key}
              className={`${styles.chip} ${ntContract === key ? styles.chipOn : ''}`}
              onClick={() => pickNt(key)}
            >
              {NO_TRUMP_CONTRACTS[key].label}
            </button>
          ))}
          {/* Terített durchmars is its own contract button: it selects durchmars +
              terített in one. The color row still picks trump / piros / Színtelen. */}
          <button
            className={`${styles.chip} ${openNow ? styles.chipOn : ''}`}
            onClick={toggleTeritett}
          >
            Terített durchmars (×2)
          </button>
        </div>
        {/* Color / trump suit + Színtelen (no-trump). Hidden for a betli contract. */}
        {!isNt && (namedTrump ? (
          <div className={styles.colorRow}>
            {FELKEZES_SUITS.map((s) => (
              <button
                key={s}
                className={`${styles.chip} ${s === 'piros' ? styles.red : ''} ${felkTrump === s ? styles.chipOn : ''}`}
                onClick={() => chooseFelkTrump(s)}
              >
                {SUIT_NAMES[s]}{s === 'piros' ? ' ♥ (×2)' : ''}
              </button>
            ))}
            <button className={`${styles.chip} ${felkTrump === 'notrump' ? styles.chipOn : ''}`} onClick={() => chooseFelkTrump('notrump')}>{t('Színtelen')}</button>
          </div>
        ) : (
          <div className={styles.colorRow}>
            <button className={`${styles.chip} ${color === 'normal' ? styles.chipOn : ''}`} onClick={() => chooseColor('normal')}>{t('Sima')}</button>
            <button className={`${styles.chip} ${styles.red} ${color === 'red' ? styles.chipOn : ''}`} onClick={() => chooseColor('red')}>Piros ♥ (×2)</button>
            <button className={`${styles.chip} ${color === 'notrump' ? styles.chipOn : ''}`} onClick={() => chooseColor('notrump')}>{t('Színtelen')}</button>
          </div>
        ))}
        <div className={styles.preview}>
          {candidate.invalid
            ? <span className={styles.invalid}>{candidate.error}</span>
            : (!isNt && namedTrump && !felkTrump)
              ? <span className={styles.invalid}>{t('Válassz színt vagy Színtelen')}</span>
              : !discardReady
                ? <span className={styles.invalid}>{t('Válassz 2 eldobandó lapot (lent)')}</span>
                : <>{t('Bemondás')}: <strong>{isNt || noTrumpMode ? declarationLabel(candidate) : (picked.length === 0 ? (effColor === 'red' ? 'Szimpla (piros)' : 'Szimpla') : declarationLabel(candidate))}</strong>{!isNt && !noTrumpMode && namedTrump && felkTrump ? ` — ${SUIT_NAMES[felkTrump]}` : ''} — {declarationValue(candidate) * mult} {t('pont')}</>}
        </div>
        <div className={styles.actions}>
          <button className={styles.btnPrimary} disabled={!candHigher} onClick={declareBid}>
            {candValid && !candHigher ? t('Magasabbat kell mondani') : t('Bemondom')}
          </button>
          {biddingPhase === 'BID' && (() => {
            // Something picked (a contract, a suit, terített or a kontra) ⇒ no
            // Passz: clear the picks first.
            const anyPicked = picked.length > 0 || !!ntContract || !!felkTrump || openNow || staged.length > 0
            return (
              <button
                className={styles.btnSecondary}
                disabled={mustKontra || anyPicked}
                title={anyPicked && !mustKontra ? t('Passzoláshoz előbb töröld a kijelölést') : undefined}
                onClick={() => emit('bid:pass', { roomCode })}
              >{t('Passz')}</button>
            )
          })()}
          {/* Per-component bidding kontra (félkez 5-card round): individual chips
              right next to Bemondom/Passz. Toggle any subset, then Kontrázok. */}
          {kontraChips.map((chip) => {
            // Name by step (Kontra/Rekontra/…); a 5-card kontra multiplies ×4.
            const nextName = kontraLevelName(2 ** (chip.step + 1))
            const on = chip.lanes.every((l) => staged.includes(l))
            return (
              <button
                key={chip.key}
                className={`${styles.btnKontra} ${on ? styles.btnKontraOn : ''}`}
                onClick={() => toggleBidKontraGroup(chip.lanes)}
              >
                {nextName} {chip.label}
              </button>
            )
          })}
          {/* Ellen mondások (defense): declare ellen ulti / ellen négy ász (only for
              a component the declarer did not bid). Staged like a bidding kontra. */}
          {availableEllen.map((lane) => {
            const on = staged.includes(lane)
            return (
              <button
                key={lane}
                className={`${styles.btnKontra} ${on ? styles.btnKontraOn : ''}`}
                onClick={() => dispatch({ type: 'TOGGLE_BID_KONTRA', component: lane })}
              >
                {ELLEN_LABEL[lane]} ({ellenValue(lane)})
              </button>
            )
          })}
          {staged.length > 0 && (() => {
            // Declaring an ellen mondás is a saying (Bemondom), not a kontra.
            const nEllen = staged.filter((l) => ELLEN_LABEL[l]).length
            const nKontra = staged.length - nEllen
            const label = nKontra === 0 ? t('Bemondom') : nEllen === 0 ? `${t('Kontrázok')} (${nKontra})` : t('Bemondom + kontrázok')
            return <button className={styles.btnKontraGo} onClick={commitBidKontra}>{label}</button>
          })()}
        </div>
        {mustKontra && (
          <p className={styles.hint}><strong>{t('Kötelező kontrázni vagy überelni ezt a betlit')}</strong> {t('(a bemondó betlije befejezi a kötelező mondását).')}</p>
        )}
        {!isNt && !noTrumpMode && !namedTrump && (
          <p className={styles.hint}>
            {t('Az adu színt (Makk/Zöld/Tök) az első hívásnál választod ki. A Piros = piros adu. Színtelen = adu nélkül.')}
          </p>
        )}
      </div>
    </div>
  )
}
