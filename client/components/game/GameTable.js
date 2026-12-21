import { useState } from 'react'
import { useGame } from '../../context/GameContext'
import { SUIT_NAMES, sortHand } from '../../lib/cards'
import { declarationLabel, bidTotalValue, declarationMode } from '../../lib/bids'
import OpponentArea from './OpponentArea'
import Seat from './Seat'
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
  const bubbleFor = (pid) => [...(state.announcements || [])].reverse().find((a) => a.playerId === pid && a.bubble)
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
    if (lastTrickWinnerId) caption = winnerPlayer?.id === myPlayerId ? 'Vitted az ütést' : `${winnerPlayer?.name} vitte az ütést`
    else caption = myTurn ? 'Te jössz' : `${turnPlayer?.name || '…'} következik`
  }

  // Cards shown face-up at an opponent's seat (in place of the backs):
  // terített hands, a claim (nincs több ütés / kimutattom), or a required-ulti
  // reveal of the original 5 cards (bemutatott ulti).
  const revealFor = (pid) => {
    if (revealedHands?.[pid]) return { cards: sortHand(revealedHands[pid], revealMode), label: null }
    if (state.revealedHand && pid === declarerId) {
      return { cards: sortHand(state.revealedHand, revealMode), label: state.claim?.kind === 'betli' ? 'Kimutattom' : 'Nincs több ütés' }
    }
    if (state.felkezesReveal?.playerId === pid) {
      return { cards: sortHand(state.felkezesReveal.cards, 'trump'), label: 'Kötelező ulti — eredeti 5 lap' }
    }
    return null
  }

  const standing = declaration || currentHighBid?.declaration
  const shownTrump = declaration ? trumpSuit : currentHighBid?.declaration?.trumpSuit

  return (
    <div className={styles.page}>
      <Announcements />
      <ErrorToast />

      <header className={styles.topBar}>
        <div className={styles.contract}>
          {standing ? (
            <>
              <span className={styles.label}>{declaration ? 'Bemondás' : 'Licit'}</span>
              <strong className={styles.contractName}>{declarationLabel(standing)}</strong>
              {shownTrump
                ? <span className={`${styles.suit} ${styles['suit_' + shownTrump]}`}>{SUIT_NAMES[shownTrump]}</span>
                : declaration && !declaration.isNoTrump ? <span className={styles.suit}>adu rejtve</span> : null}
              {declaration && <span className={styles.meta}>érték <strong>{playStake}</strong></span>}
              <span className={styles.meta}>
                {declaration ? 'felvevő ' : ''}
                <strong>{(declaration ? declarerPlayer?.id : currentHighBid?.playerId) === myPlayerId
                  ? 'te' : (declaration ? declarerPlayer?.name : players.find((p) => p.id === currentHighBid?.playerId)?.name)}</strong>
              </span>
            </>
          ) : (
            <span className={styles.meta}>{phase === 'BIDDING' ? 'Licit folyamatban…' : ''}</span>
          )}
        </div>
        <div className={styles.score}>
          <BuliScoreboard onOpenHistory={() => setShowHistory(true)} />
        </div>
        <div className={styles.room}>
          {!options?.buli?.on && (
            <button className={styles.ghostBtn} onClick={() => setShowHistory(true)}>Pontok története</button>
          )}
          <span className={styles.roomCode}>{roomCode}</span>
        </div>
      </header>
      {showHistory && <HistoryModal onClose={() => setShowHistory(false)} />}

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
                  seatProps={seatProps(opp.id)}
                  bubbleSide={['topRight', 'right'].includes(positions[opp.id]) ? 'left' : 'right'}
                />
              </div>
            ))}

            {phase !== 'BIDDING' && (
              <div className={styles.center}><TrickArea positions={positions} /></div>
            )}
            {phase === 'BIDDING' && (
              <div className={styles.bidSlot}><BidPanel roomCode={roomCode} /></div>
            )}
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
        <Elszamolas onClose={() => setShowElszamolas(false)} />
      )}

      <footer className={styles.bottom}>
        <div className={styles.actionStrip}>
          <KontraBar roomCode={roomCode} />
          <KontraNegoBar roomCode={roomCode} />
          <MarriageBar />
          <ClaimBar roomCode={roomCode} />
          <TalonPeek />
        </div>
        <div className={styles.myRow}>
          <div className={styles.mySeat}>
            <Seat player={me} isMe sittingOut={iSitOut} bubbleSide="up" {...seatProps(myPlayerId)} />
          </div>
          <div className={styles.myHand}>
            {iSitOut
              ? <p className={styles.sitOutNote}>Te osztasz — ebből a leosztásból kimaradsz. A két szomszédod lapjait látod.</p>
              : <PlayerHand roomCode={roomCode} />}
          </div>
          <div className={styles.myPile}>
            <TrickPile ownerId={myPlayerId} revealable align="right" />
          </div>
        </div>
      </footer>
    </div>
  )
}
