import { useState } from 'react'
import { useGame } from '../../context/GameContext'
import { SUIT_NAMES, sortHand } from '../../lib/cards'
import { declarationLabel, bidTotalValue, declarationMode } from '../../lib/bids'
import OpponentArea from './OpponentArea'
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
import KontraNegoBar from './KontraNegoBar'
import MarriageBar from './MarriageBar'
import ClaimBar from './ClaimBar'
import TalonPeek from './TalonPeek'
import RevealedHand from './RevealedHand'
import FelkezesReveal from './FelkezesReveal'
import Announcements from './Announcements'
import ErrorToast from './ErrorToast'
import styles from '../../styles/GameTable.module.css'

export default function GameTable({ roomCode }) {
  const { state } = useGame()
  const [showElszamolas, setShowElszamolas] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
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
    return `${list.length > 1 ? 'jelentések' : 'jelentés'}: ${values}`
  }

  const me = players.find((p) => p.id === myPlayerId)
  // Opponents in table order, clockwise from me: play goes anticlockwise, so the
  // previous player (seat − 1) sits on my left and the next player (seat + 1) on
  // my right.
  // With 4 players: previous (left), across, next (right).
  const n = players.length
  const seatOf = (offset) => players.find((p) => me && p.seatIndex === (me.seatIndex + offset + n) % n)
  const opponents = me
    ? Array.from({ length: n - 1 }, (_, i) => seatOf(-(i + 1))).filter(Boolean)
    : players.filter((p) => p.id !== myPlayerId)
  const sittingOutId = state.sittingOutId
  const iSitOut = sittingOutId && sittingOutId === myPlayerId
  const declarerPlayer = declarerId ? players.find((p) => p.id === declarerId) : null

  // My side: the declarer plays alone; the two defenders are partners. You can
  // review your own side's won tricks.
  const mySide = declarerId
    ? (myPlayerId === declarerId ? [declarerId] : players.filter((p) => p.id !== declarerId).map((p) => p.id))
    : [myPlayerId]

  const myTurn = currentTurnId === myPlayerId
  const turnPlayer = players.find((p) => p.id === currentTurnId)
  const winnerPlayer = players.find((p) => p.id === lastTrickWinnerId)
  let banner, bannerClass
  if (lastTrickWinnerId) {
    banner = winnerPlayer?.id === myPlayerId
      ? 'Vitted az ütést' : `${winnerPlayer?.name} vitte az ütést`
    bannerClass = styles.bannerWin
  } else if (phase === 'PLAYING' || phase === 'BIDDING') {
    banner = myTurn ? 'Te jössz' : `${turnPlayer?.name || '...'} következik`
    bannerClass = myTurn ? styles.bannerMe : styles.bannerWait
  }

  return (
    <div className={styles.table}>
      <Announcements />
      <ErrorToast />

      <div className={styles.opponents}>
        {opponents.map((opp) => (
          <OpponentArea
            key={opp.id}
            player={opp}
            cardCount={handCounts[opp.id] ?? 10}
            score={scores[opp.id]}
            isDeclarer={declarerId === opp.id}
            isActive={currentTurnId === opp.id}
            wonTrick={lastTrickWinnerId === opp.id}
            revealable={mySide.includes(opp.id)}
            sittingOut={sittingOutId === opp.id}
            revealedCards={revealedHands?.[opp.id] ? sortHand(revealedHands[opp.id], revealMode) : null}
            marriages={fmtMarriages(marriagesByPlayer[opp.id])}
          />
        ))}
      </div>

      <div className={styles.infoBar}>
        {declaration ? (
          <span className={styles.goal}>
            <span className={styles.goalLabel}>Bemondás:</span>
            <strong className={styles.goalContract}>{declarationLabel(declaration)}</strong>
            <span className={styles.goalMeta}>
              {trumpSuit ? `adu: ${SUIT_NAMES[trumpSuit]}` : 'adu rejtve'}
              {' · érték: '}<strong>{playStake}</strong>
              {' · felvevő: '}<strong>{declarerPlayer?.id === myPlayerId ? 'te' : declarerPlayer?.name}</strong>
            </span>
          </span>
        ) : currentHighBid ? (
          // During bidding (incl. the reopened félkezes round) show the standing bid.
          <span className={styles.goal}>
            <span className={styles.goalLabel}>Licit:</span>
            <strong className={styles.goalContract}>{declarationLabel(currentHighBid.declaration)}</strong>
            <span className={styles.goalMeta}>
              {currentHighBid.declaration.trumpSuit ? `adu: ${SUIT_NAMES[currentHighBid.declaration.trumpSuit]}` : ''}
              {' · '}<strong>{players.find((p) => p.id === currentHighBid.playerId)?.name || '?'}</strong>
            </span>
          </span>
        ) : (
          <span>Licit folyamatban...</span>
        )}
        <span className={styles.room}>
          {!options?.buli?.on && (
            <button className={styles.historyBtn} onClick={() => setShowHistory(true)}>Pontok története</button>
          )}
          Szoba: {roomCode}
        </span>
      </div>

      <BuliScoreboard onOpenHistory={() => setShowHistory(true)} />
      {showHistory && <HistoryModal onClose={() => setShowHistory(false)} />}

      {banner && <div className={`${styles.banner} ${bannerClass}`}>{banner}</div>}

      <KontraBar roomCode={roomCode} />
      <KontraNegoBar roomCode={roomCode} />
      <MarriageBar />
      <ClaimBar roomCode={roomCode} />
      <TalonPeek />
      <RevealedHand />
      <FelkezesReveal />

      {phase !== 'BIDDING' && <TrickArea />}

      {phase === 'BIDDING' && <BidPanel roomCode={roomCode} />}
      <TrumpChoice />
      <RoundResult roomCode={roomCode} />
      <BuliResult roomCode={roomCode} onElszamolas={() => setShowElszamolas(true)} />
      {showElszamolas && phase === 'BULI_OVER' && (
        <Elszamolas onClose={() => setShowElszamolas(false)} />
      )}

      <div className={`${styles.myArea} ${myTurn ? styles.myAreaActive : ''}`}>
        <div className={styles.myInfo}>
          <span>
            {me?.name} (te){declarerId === myPlayerId ? ' 👑 Felvevő' : ''}
            {marriagesByPlayer[myPlayerId]?.length
              ? <span className={styles.marriageTag}>{fmtMarriages(marriagesByPlayer[myPlayerId])}</span>
              : null}
          </span>
          <span className={styles.myPile}><TrickPile ownerId={myPlayerId} revealable align="left" /></span>
          <span>Pont: {scores[myPlayerId] ?? 0}</span>
        </div>
        {iSitOut
          ? <p className={styles.sitOutNote}>Te osztasz — ebből a leosztásból kimaradsz. A két szomszédod lapjait látod.</p>
          : <PlayerHand roomCode={roomCode} />}
      </div>
    </div>
  )
}
