import { useState } from 'react'
import { useGame } from '../../context/GameContext'
import { SUIT_NAMES, sortHand } from '../../lib/cards'
import { declarationLabel, bidTotalValue, declarationMode, componentLabel, kontraLevelName, isIndividualKontra, ELLEN_LABELS } from '../../lib/bids'
import OpponentArea from './OpponentArea'
import Seat from './Seat'
import CardComponent from './CardComponent'
import TrickArea from './TrickArea'
import TrickPile from './TrickPile'
import PlayerHand from './PlayerHand'
import BidPanel from './BidPanel'
import TrumpChoice from './TrumpChoice'
import RoundResult from './RoundResult'
import BuliResult from './BuliResult'
import BuliScoreboard from './BuliScoreboard'
import HistoryModal from './HistoryModal'
import Elszamolas from './Elszamolas'
import KontraBar from './KontraBar'
import TableSettings, { SettingsButton } from './TableSettings'
import KontraNegoBar from './KontraNegoBar'
import MarriageBar from './MarriageBar'
import ClaimBar from './ClaimBar'
import TalonPeek from './TalonPeek'
import TalonFlash from './TalonFlash'
import HandVisibility from './HandVisibility'
import Announcements from './Announcements'
import ErrorToast from './ErrorToast'
import VoiceControl from './VoiceControl'
import CornerMenu from '../CornerMenu'
import FitToScreen from './FitToScreen'
import Chat, { ChatButton } from './Chat'
import styles from '../../styles/GameTable.module.css'
import { useT } from '../../lib/i18n'

export default function GameTable({ roomCode }) {
  const t = useT()
  const { state } = useGame()
  const [showElszamolas, setShowElszamolas] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const { players, myPlayerId, scores, phase, declaration, declarerId, trumpSuit,
    currentTurnId, lastTrickWinnerId, currentHighBid, felkezesBid, kontra, options } = state
  // Running stake of the contract in play, reflecting every per-component kontra
  // level (kontra / rekontra / szubkontra …). Original félkez components are ×4.
  const playStake = declaration ? bidTotalValue(declaration, felkezesBid ? 4 : 1, 1, kontra) : 0
  const handCounts = state.handCounts || {}
  const marriagesByPlayer = state.marriagesByPlayer || {}
  // Terített: all hands are revealed after trick 1; show each opponent's cards
  // (face-up, larger) in place of the card backs, sorted like a hand.
  const revealedHands = state.revealedHands
  const revealMode = declarationMode(declaration)
  // Public jelentés display hides the suit — only the value (20/40) is shown.
  const fmtMarriages = (list) => {
    if (!list || !list.length) return ''
    const values = list.map((m) => m.value).join(', ')
    return `${t(list.length > 1 ? 'jelentések' : 'jelentés')}: ${values}`
  }

  const me = players.find((p) => p.id === myPlayerId)
  // Opponents in table order, clockwise from me: play goes anticlockwise, so the
  // previous player (seat − 1) sits on my left and the next player (seat + 1) on
  // my right. With 4 players: previous (left), across (top), next (right).
  const n = players.length
  const seatOf = (offset) => players.find((p) => me && p.seatIndex === (me.seatIndex + offset + n) % n)
  const opponents = me
    ? Array.from({ length: n - 1 }, (_, i) => seatOf(-(i + 1))).filter(Boolean)
    : players.filter((p) => p.id !== myPlayerId)
  const slotNames = opponents.length === 3 ? ['left', 'top', 'right'] : ['topLeft', 'topRight']
  const positions = { [myPlayerId]: 'bottom' }
  opponents.forEach((o, i) => { positions[o.id] = slotNames[i] })

  const sittingOutId = state.sittingOutId
  const iSitOut = sittingOutId && sittingOutId === myPlayerId
  const dealer = players.find((p) => p.seatIndex === state.dealerIndex)
  const declarerPlayer = declarerId ? players.find((p) => p.id === declarerId) : null

  // My side: the declarer plays alone; the two defenders are partners. You can
  // review your own side's won tricks.
  const mySide = declarerId
    ? (myPlayerId === declarerId ? [declarerId] : players.filter((p) => p.id !== declarerId).map((p) => p.id))
    : [myPlayerId]

  // Latest speech bubble per player; during bidding, their last action stays as a tag.
  // All of a player's live bubbles in one (e.g. a kontra and a jelentés made with
  // the same card), oldest first; the newest one sets the key and colour.
  const bubbleFor = (pid) => {
    const all = (state.announcements || []).filter((a) => a.playerId === pid && a.bubble)
    if (!all.length) return null
    // A chat message shows on its own (newest wins over the game sayings).
    if (all[all.length - 1].kind === 'chat') return all[all.length - 1]
    const mine = all.filter((a) => a.kind !== 'chat')
    const last = mine[mine.length - 1]
    const kind = mine.some((a) => a.kind === 'kontra') ? 'kontra' : last.kind
    // stay: tied to a trick (see announce) — no timed fade-out.
    return { ...last, kind, bubble: mine.map((a) => a.bubble).join(' · '), stay: mine.some((a) => a.untilTrick != null) }
  }
  const seatProps = (pid) => ({
    score: scores[pid],
    isDealer: dealer?.id === pid,
    isDeclarer: declarerId === pid,
    isActive: currentTurnId === pid && (phase === 'PLAYING' || phase === 'BIDDING'),
    marriages: fmtMarriages(marriagesByPlayer[pid]),
    bubble: bubbleFor(pid),
    lastBid: phase === 'BIDDING' ? state.lastBids?.[pid] : null,
  })

  const myTurn = currentTurnId === myPlayerId
  const turnPlayer = players.find((p) => p.id === currentTurnId)
  const winnerPlayer = players.find((p) => p.id === lastTrickWinnerId)
  let caption = null
  if (phase === 'PLAYING') {
    if (lastTrickWinnerId) caption = winnerPlayer?.id === myPlayerId ? t('Vitted az ütést') : t('{name} vitte az ütést', { name: winnerPlayer?.name })
    else caption = myTurn ? t('Te jössz') : t('{name} következik', { name: turnPlayer?.name || '…' })
  }

  // Terített hands show at each opponent's seat, in place of the card backs.
  const revealFor = (pid) =>
    revealedHands?.[pid] ? { cards: sortHand(revealedHands[pid], revealMode), label: null } : null

  // A bemutatott ulti (original 5 cards) or a claim (nincs több ütés / kimutattom)
  // is shown big in the middle of the table, with the bid panel kept below it.
  const nameOf = (pid) => (pid === myPlayerId ? t('Te') : players.find((p) => p.id === pid)?.name || '?')
  let centerReveal = null
  if (state.revealedHand && declarerId !== myPlayerId) {
    centerReveal = {
      label: `${t('{name} lapjai', { name: nameOf(declarerId) })} — ${state.claim?.kind === 'betli' ? 'kimutattom' : 'nincs több ütés'}`,
      cards: sortHand(state.revealedHand, revealMode),
    }
  } else if (state.felkezesReveal && state.felkezesReveal.playerId !== myPlayerId) {
    centerReveal = {
      playerId: state.felkezesReveal.playerId,
      felkez: true,
      label: `${t('Kötelező ulti')} — ${t('{name} eredeti 5 lapja', { name: nameOf(state.felkezesReveal.playerId) })}`,
      cards: sortHand(state.felkezesReveal.cards, 'trump'),
    }
  }

  const standing = declaration || currentHighBid?.declaration
  // Standing kontra levels, always on show in the top bar (bidding: the félkez
  // bidding kontra on the standing bid; play: every lane).
  const kontraTags = laneTags(declaration ? kontra : state.biddingKontra, standing, nameOf)
  const shownTrump = declaration ? trumpSuit : currentHighBid?.declaration?.trumpSuit

  return (
    <FitToScreen>
    <div className={styles.page}>
      <Announcements />
      <ErrorToast />

      <header className={styles.topBar}>
        <div className={styles.contract}>
          {standing ? (
            <>
              <span className={styles.label}>{declaration ? t('Bemondás') : t('Licit')}</span>
              <strong className={styles.contractName}>{declarationLabel(standing)}</strong>
              {shownTrump
                ? <span className={`${styles.suit} ${styles['suit_' + shownTrump]}`}>{SUIT_NAMES[shownTrump]}</span>
                : declaration && !declaration.isNoTrump ? <span className={styles.suit}>{t('adu rejtve')}</span> : null}
              {kontraTags.map((kt) => (
                <span key={kt.key} className={`${styles.kontraTag} ${kt.ellen ? styles.kontraTagEllen : ''}`}>{kt.text}</span>
              ))}
              {declaration && <span className={styles.meta}>{t('érték')} <strong>{playStake}</strong></span>}
              <span className={styles.meta}>
                {declaration ? `${t('felvevő')} ` : ''}
                <strong>{(declaration ? declarerPlayer?.id : currentHighBid?.playerId) === myPlayerId
                  ? t('te') : (declaration ? declarerPlayer?.name : players.find((p) => p.id === currentHighBid?.playerId)?.name)}</strong>
              </span>
            </>
          ) : (
            <span className={styles.meta}>{phase === 'BIDDING' ? t('Licit folyamatban…') : ''}</span>
          )}
        </div>
        <div className={styles.score}>
          <BuliScoreboard onOpenHistory={() => setShowHistory(true)} />
        </div>
        <div className={styles.room}>
          {!options?.buli?.on && (
            <button className={styles.ghostBtn} onClick={() => setShowHistory(true)}>{t('Pontok története')}</button>
          )}
          <span className={styles.roomCode}>{roomCode}</span>
          <SettingsButton onClick={() => setShowSettings(true)} />
          <ChatButton />
          <VoiceControl />
          <CornerMenu inline />
        </div>
      </header>
      {showHistory && <HistoryModal onClose={() => setShowHistory(false)} />}
      {showSettings && <TableSettings roomCode={roomCode} onClose={() => setShowSettings(false)} />}
      <Chat roomCode={roomCode} floating />

      <main className={styles.tableZone}>
        <div className={styles.rail}>
          <div className={styles.felt}>
            {opponents.map((opp) => (
              <div key={opp.id} className={`${styles.slot} ${styles[positions[opp.id]]}`}>
                <OpponentArea
                  player={opp}
                  cardCount={handCounts[opp.id] ?? 10}
                  revealable={mySide.includes(opp.id)}
                  sittingOut={sittingOutId === opp.id}
                  revealedCards={revealFor(opp.id)?.cards || null}
                  revealLabel={revealFor(opp.id)?.label}
                  hiddenNote={iSitOut && state.sitterHidden?.[opp.id] ? t('elrejtette a lapjait') : null}
                  seatProps={seatProps(opp.id)}
                  bubbleSide={['topRight', 'right'].includes(positions[opp.id]) ? 'left' : 'right'}
                />
              </div>
            ))}

            {phase !== 'BIDDING' && (
              <div className={`${styles.center} ${opponents.length === 3 ? styles.center4 : ''}`}>
                <TrickArea positions={positions} four={opponents.length === 3} />
              </div>
            )}
            {(() => {
              const four = opponents.length === 3
              // 4 players: the bemutatott ulti goes in the empty top corner on the
              // revealer's side (under the top seat there isn't room for it and
              // the bid panel).
              const corner = four && centerReveal?.felkez
                ? (positions[centerReveal.playerId] === 'right' ? styles.revealCornerRight : styles.revealCornerLeft)
                : ''
              const reveal = centerReveal && (
                <div className={`${styles.revealSlot} ${corner || (four ? styles.revealSlotLow : '')}`}>
                  <div className={styles.revealLabel}>{centerReveal.label}</div>
                  <div className={styles.revealCards}>
                    {/* Large cards only where there's room (3 players, ≤6 cards). */}
                    {centerReveal.cards.map((card) => <CardComponent key={card.id} card={card} size={!four && centerReveal.cards.length <= 6 ? 'large' : undefined} />)}
                  </div>
                </div>
              )
              const bid = phase === 'BIDDING' && (
                <div className={`${styles.bidSlot} ${four ? '' : styles.bidSlotWide}`}>
                  <BidPanel roomCode={roomCode} />
                </div>
              )
              // A reveal during bidding (bemutatott ulti): one column, the cards
              // on top and the bid panel at the bottom, so neither covers the other.
              if (reveal && bid && !corner) {
                return <div className={styles.revealStack}>{reveal}{bid}</div>
              }
              return <>{reveal}{bid}</>
            })()}
            {caption && (
              <div key={caption} className={`${styles.caption} ${myTurn && !lastTrickWinnerId ? styles.captionMe : ''}`}>
                {caption}
              </div>
            )}
          </div>
        </div>
      </main>

      <TrumpChoice />
      <RoundResult roomCode={roomCode} />
      <BuliResult roomCode={roomCode} onElszamolas={() => setShowElszamolas(true)} />
      {showElszamolas && phase === 'BULI_OVER' && (
        <Elszamolas roomCode={roomCode} onClose={() => setShowElszamolas(false)} />
      )}

      <footer className={styles.bottom}>
        <div className={styles.actionStrip}>
          <KontraBar roomCode={roomCode} />
          <KontraNegoBar roomCode={roomCode} />
          <MarriageBar />
          <ClaimBar roomCode={roomCode} />
          <TalonPeek />
          <TalonFlash />
        </div>
        <div className={styles.myRow}>
          <div className={styles.mySeat}>
            <Seat player={me} isMe sittingOut={iSitOut} bubbleSide="up" {...seatProps(myPlayerId)} />
            <HandVisibility roomCode={roomCode} />
          </div>
          <div className={styles.myHand}>
            {iSitOut
              ? <p className={styles.sitOutNote}>{options?.sitterView === false
                  ? t('Te osztasz — ebből a leosztásból kimaradsz. Ennél az asztalnál az osztó nem látja a lapokat.')
                  : t('Te osztasz — ebből a leosztásból kimaradsz. A többiek lapjait látod, ha nem rejtik el.')}</p>
              : <PlayerHand roomCode={roomCode} />}
          </div>
          <div className={styles.myPile}>
            <TrickPile ownerId={myPlayerId} revealable align="right" />
          </div>
        </div>
      </footer>
    </div>
    </FitToScreen>
  )
}

// Top-bar tags for every raised kontra lane ("Parti: Kontra", "Ulti: Rekontra"),
// and each ellen mondás ("Ellen ulti", then "Ellen ulti: Kontra"…). Individual
// (per-defender) lanes read as one tag when both defenders are level, else one
// per defender with their name.
function laneTags(kmap, decl, nameOf) {
  if (!kmap || !decl) return []
  const level = (k) => kontraLevelName(2 ** (k.step || 0))
  // The bidding map doesn't always flag ellen lanes; their keys do.
  const entries = Object.entries(kmap).map(([lane, k]) => [lane, { ...k, ellen: k.ellen || lane in ELLEN_LABELS }])
  const tags = []
  if (isIndividualKontra(decl)) {
    const label = componentLabel(decl.scoring[0])
    const lanes = entries.filter(([, k]) => !k.ellen)
    const steps = lanes.map(([, k]) => k.step || 0)
    if (lanes.length && steps.every((st) => st === steps[0])) {
      if (steps[0] > 0) tags.push({ key: 'ind', text: `${label}: ${level(lanes[0][1])}` })
    } else {
      for (const [lane, k] of lanes) {
        if ((k.step || 0) > 0) tags.push({ key: lane, text: `${label} (${nameOf(lane)}): ${level(k)}` })
      }
    }
  } else {
    for (const [lane, k] of entries) {
      if (k.ellen || !(k.step > 0)) continue
      tags.push({ key: lane, text: `${componentLabel(lane)}: ${level(k)}` })
    }
  }
  for (const [lane, k] of entries) {
    if (!k.ellen) continue
    tags.push({ key: lane, ellen: true, text: (k.step || 0) > 0 ? `${componentLabel(lane)}: ${level(k)}` : componentLabel(lane) })
  }
  return tags
}
