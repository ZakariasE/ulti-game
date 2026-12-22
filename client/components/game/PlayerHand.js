import { useMemo } from 'react'
import { useSocket } from '../../context/SocketContext'
import { useGame } from '../../context/GameContext'
import { sortHand } from '../../lib/cards'
import { declarationMode } from '../../lib/bids'
import CardComponent from './CardComponent'
import styles from '../../styles/PlayerHand.module.css'
import { useT } from '../../lib/i18n'

export default function PlayerHand({ roomCode }) {
  const t = useT()
  const { emit } = useSocket()
  const { state, dispatch } = useGame()
  const { myHand, legalCardIds, phase, biddingPhase, currentTurnId, myPlayerId,
    declaration, trumpSuit, pendingTrump, needsOpeningLead, pendingMarriages,
    pendingKontra, pendingDiscard, talonCardIds, claim, concede, kontraNego, handOver } = state

  const discardSel = pendingDiscard || []

  // A card can be played only once the server has prompted this turn with its
  // legal list (play:turnStart; cleared on every card:played). currentTurnId
  // alone lingers on whoever played the trick's last card through the 2s
  // freeze, and the server blocks play while a claim, a bedobás or the
  // post-trick-1 kontra negotiation is open — no highlighting/dimming then.
  const myPlayTurn = phase === 'PLAYING' && currentTurnId === myPlayerId &&
    legalCardIds.length > 0 && !claim && !concede && !kontraNego && !handOver
  // The declarer's very first card is the opening lead (played inline now).
  const openingLead = myPlayTurn && needsOpeningLead
  const needTrump = declaration && !declaration.isNoTrump && declaration.color === 'normal'
  // In félkezes the trump is named at declaration (trumpSuit already set); in the
  // base game the declarer picks it via TrumpChoice (pendingTrump).
  const effectiveTrump = trumpSuit || pendingTrump
  const trumpReady = !needTrump || !!effectiveTrump
  const canPlay = myPlayTurn && (!openingLead || trumpReady)
  const myBidTurn = phase === 'BIDDING' && currentTurnId === myPlayerId
  // POST_DEAL_DISCARD (félkez winner) is discard-only — confirmed here. A normal
  // DISCARD is combined with the declaration in the BidPanel (pick 2 + bid, one
  // confirm), so we only collect the selection here.
  const discardOnly = myBidTurn && biddingPhase === 'POST_DEAL_DISCARD'
  const isDiscarding = myBidTurn && (biddingPhase === 'DISCARD' || biddingPhase === 'POST_DEAL_DISCARD')

  // Order by strength; the ranking differs for no-trump contracts (Betli/Durchmars).
  const sorted = useMemo(
    () => sortHand(myHand, declarationMode(declaration)),
    [myHand, declaration]
  )

  function playCard(cardId) {
    // Marriages announced (first card) and kontra staged this turn are finalized
    // only now, when the card is actually played.
    if (openingLead) {
      emit('play:firstLead', {
        roomCode, cardId, trumpSuit: effectiveTrump,
        announcedMarriages: pendingMarriages, kontra: pendingKontra,
      })
    } else {
      emit('card:play', {
        roomCode, cardId, announcedMarriages: pendingMarriages,
        kontra: pendingKontra,
      })
    }
  }

  function toggleDiscard(cardId) {
    dispatch({ type: 'TOGGLE_DISCARD', cardId })
  }

  return (
    <div className={styles.wrap}>
      {isDiscarding && (
        <div className={styles.discardBar}>
          <span>{t(discardOnly ? 'Válassz 2 eldobandó lapot (fent erősítsd meg + hozámondás)' : 'Válassz 2 eldobandó lapot, majd mondj be')} ({discardSel.length}/2)</span>
        </div>
      )}
      <div className={styles.hand}>
        {sorted.map((card, i) => {
          // A gentle fan: each card tilts a little around the hand's centre.
          const mid = (sorted.length - 1) / 2
          const tilt = (i - mid) * 1.6
          const drop = Math.abs(i - mid) ** 2 * 0.4
          const wrap = (node) => (
            <div key={card.id} className={styles.slot}
              style={{ transform: `translateY(${drop}px) rotate(${tilt}deg)`, zIndex: i }}>
              <div className={styles.deal} style={{ animationDelay: `${i * 35}ms` }}>{node}</div>
            </div>
          )
          if (isDiscarding) {
            return wrap(
              <CardComponent
                key={card.id}
                card={card}
                size="large"
                selected={discardSel.includes(card.id)}
                fromTalon={talonCardIds.includes(card.id)}
                onClick={() => toggleDiscard(card.id)}
              />
            )
          }
          // The server's legal list is sent before a hidden trump is picked, so on
          // the opening lead hold back the Ulti's trump 7 here too (the server
          // enforces it).
          const ulti7 = openingLead && declaration && declaration.scoring.includes('ulti') &&
            card.suit === effectiveTrump && card.rank === '7' && myHand.length > 1
          const isLegal = legalCardIds.includes(card.id) && !ulti7
          return wrap(
            <CardComponent
              key={card.id}
              card={card}
              size="large"
              hoverable
              highlighted={canPlay && isLegal}
              disabled={canPlay && !isLegal}
              onClick={canPlay && isLegal ? () => playCard(card.id) : undefined}
            />
          )
        })}
      </div>
    </div>
  )
}
