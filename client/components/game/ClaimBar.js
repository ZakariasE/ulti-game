import { useState } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import styles from '../../styles/ClaimBar.module.css'
import { useT } from '../../lib/i18n'

const BETLI = new Set(['betli', 'heart_betli', 'open_betli'])

// "Nincs több ütés": the declarer claims all remaining tricks; both defenders
// must agree, then the round ends immediately with the declarer winning.
// "Kimutattom" (Betli): the same flow, but the declarer shows they take no more
// tricks — accepted, the betli is won. Offered any time between tricks (even
// during the post-trick-1 kontra negotiation); the hand is hidden on refusal.
// "Bedobom": the declarer throws in.
//   • Parti-less contracts concede immediately as a loss.
//   • Parti contracts open a negotiation (no card is played): each defender
//     answers rendben / csak százzal; if either demands százzal, the declarer
//     chooses rendben (concede with 100) or lejátszom (cancel, play continues).
export default function ClaimBar({ roomCode }) {
  const t = useT()
  const { state, dispatch } = useGame()
  const { emit } = useSocket()
  const {
    phase, declaration, declarerId, myPlayerId, currentTrick, completedTricks,
    claim, claimVote, concede, concedeVote,
  } = state
  const [confirming, setConfirming] = useState(false) // declarer's initial Bedobom confirm

  // handOver: the last trick just ended (2s freeze before the result screen).
  if (phase !== 'PLAYING' || !declaration || state.handOver) return null
  if (state.sittingOutId === myPlayerId) return null // 4 players: sitting this hand out
  const amDeclarer = declarerId === myPlayerId

  // ── Bedobás negotiation (parti contracts) ──────────────────────────────────
  if (concede) {
    const opts = concede.options || { hundred: true, ellen: false }
    if (concede.stage === 'defenders') {
      if (amDeclarer) {
        return <div className={styles.bar}><span className={styles.waiting}>{t('Várakozás az ellenfelek válaszára…')}</span></div>
      }
      const vote = (v) => {
        dispatch({ type: 'SET_CONCEDE_VOTE', vote: v })
        emit('concede:respond', { roomCode, choice: v })
      }
      // Rendben, plus one button per demand the defenders may make (and a combined
      // one when 100 and an ulti demand both apply). Ellen ulti and csendes ulti
      // never come together (a declared ellen ulti supersedes the csendes one).
      const choices = [['ok', t('Rendben'), styles.yes]]
      if (opts.hundred) choices.push(['hundred', t('Csak százzal'), styles.no])
      if (opts.ellen) choices.push(['ellen', t('Csak ellen ultival'), styles.no])
      if (opts.csendes) choices.push(['csendes', t('Csak csendes ultival'), styles.no])
      if (opts.hundred && opts.ellen) choices.push(['hundred+ellen', t('Százzal és ellen ultival'), styles.no])
      if (opts.hundred && opts.csendes) choices.push(['hundred+csendes', t('Százzal és csendes ultival'), styles.no])
      return (
        <div className={`${styles.bar} ${styles.vote}`}>
          <span>{t('A felvevő bedobná a kezet. Elfogadod?')}</span>
          {choices.map(([v, label, cls]) => (
            <button
              key={v}
              className={`${cls} ${concedeVote === v ? styles.chosen : ''} ${concedeVote && concedeVote !== v ? styles.dim : ''}`}
              disabled={!!concedeVote}
              onClick={() => vote(v)}
            >
              {concedeVote === v ? `✓ ${label}` : label}
            </button>
          ))}
          {concedeVote && <span className={styles.waiting}>{t('a másik játékosra várunk…')}</span>}
        </div>
      )
    }

    // stage === 'declarer': at least one defender made a demand.
    if (amDeclarer) {
      const d = concede.demands || { hundred: true }
      const ulti = d.ellen ? 'ellen ultival' : d.csendes ? 'csendes ultival' : null
      const what = t(d.hundred && ulti ? `százzal és ${ulti}` : ulti || 'százzal')
      return (
        <div className={styles.bar}>
          <span className={styles.confirm}>{t('Az ellenfelek csak {what} fogadják el. Rendben, vagy lejátszod?', { what })}</span>
          <button className={styles.no} onClick={() => emit('concede:decide', { roomCode, playOn: false })}>{t('Rendben')} ({what})</button>
          <button className={styles.cancel} onClick={() => emit('concede:decide', { roomCode, playOn: true })}>{t('Lejátszom')}</button>
        </div>
      )
    }
    return <div className={styles.bar}><span className={styles.waiting}>{t('Várakozás a felvevő döntésére…')}</span></div>
  }

  // ── Claim: "nincs több ütés" ───────────────────────────────────────────────
  // A defender voting on a pending claim.
  if (claim && !amDeclarer) {
    function vote(v) {
      dispatch({ type: 'SET_CLAIM_VOTE', vote: v })
      emit('claim:respond', { roomCode, agree: v === 'yes' })
    }
    return (
      <div className={`${styles.bar} ${styles.vote}`}>
        <span>{claim.kind === 'betli'
          ? t('A felvevő kimutatta: nem visz több ütést (kimutattom). Elfogadod?')
          : t('A felvevő az összes maradék ütést kéri (nincs több ütés). Elfogadod?')}</span>
        <button
          className={`${styles.yes} ${claimVote === 'yes' ? styles.chosen : ''} ${claimVote === 'no' ? styles.dim : ''}`}
          disabled={!!claimVote}
          onClick={() => vote('yes')}
        >
          {claimVote === 'yes' ? `✓ ${t('Elfogadva')}` : t('Elfogadom')}
        </button>
        <button
          className={`${styles.no} ${claimVote === 'no' ? styles.chosen : ''} ${claimVote === 'yes' ? styles.dim : ''}`}
          disabled={!!claimVote}
          onClick={() => vote('no')}
        >
          {claimVote === 'no' ? `✗ ${t('Elutasítva')}` : t('Elutasítom')}
        </button>
        {claimVote && <span className={styles.waiting}>{t('a másik játékosra várunk…')}</span>}
      </div>
    )
  }

  if (amDeclarer && claim) {
    return <div className={styles.bar}><span className={styles.waiting}>{t('Várakozás az ellenfelek válaszára…')}</span></div>
  }

  // Only the declarer has controls beyond this point.
  if (!amDeclarer) return null

  // The declarer may offer the claim between tricks. The finished trick's 3
  // cards stay on the table until the next lead, so a full trick counts as
  // "between tricks" too.
  const isBetli = declaration.scoring.some((k) => BETLI.has(k))
  const betweenTricks = currentTrick.length === 0 || currentTrick.length === 3
  const canOffer = betweenTricks && completedTricks.length >= 1 && completedTricks.length < 10

  // Bedobás is available any time the declarer is at play (even before the
  // opening lead). Parti contracts open the negotiation — BUT only once play has
  // begun; before any card is played the declarer just throws in and loses (no
  // rendben / csak százzal cycle). Others always concede at once.
  const beforeAnyCard = completedTricks.length === 0 && currentTrick.length === 0
  // The server decides whether a negotiation is needed (see _concedeOptions:
  // 100 with a defender jelentés, csendes ulti while the trump 7 is unplayed, a
  // declared ellen ulti); this mirrors it only to pick the confirm text.
  const hasEllenUlti = !!state.kontra?.ellen_ulti?.ellen
  const defJelentes = state.players
    .filter((p) => p.id !== declarerId && p.id !== state.sittingOutId)
    .some((p) => (state.marriagesByPlayer?.[p.id] || []).length > 0)
  const trump = state.trumpSuit
  const sevenPlayed = [...completedTricks.flatMap((tr) => tr.cards || []), ...currentTrick]
    .some((c) => c.card?.suit === trump && c.card?.rank === '7')
  const csendesOpen = !!trump && !declaration.scoring.includes('ulti') && !hasEllenUlti && !sevenPlayed
  const negotiate = hasEllenUlti || (!beforeAnyCard && ((declaration.hasParti && defJelentes) || csendesOpen))
  const startBedobas = () => {
    emit('concede:start', { roomCode })
    setConfirming(false)
  }
  const confirmText = negotiate
    ? t('Biztosan bedobod? Az ellenfelek dönthetnek a feltételekről.')
    : t('Biztosan bedobod? Elveszíted a leosztást.')

  return (
    <div className={styles.bar}>
      {canOffer && (
        <button className={styles.claim} onClick={() => emit('claim:start', { roomCode })}>{isBetli ? t('Kimutattom') : t('Nincs több ütés')}</button>
      )}
      {confirming ? (
        <>
          <span className={styles.confirm}>{confirmText}</span>
          <button className={styles.no} onClick={startBedobas}>{t('Igen')}</button>
          <button className={styles.cancel} onClick={() => setConfirming(false)}>{t('Mégse')}</button>
        </>
      ) : (
        <button className={styles.concede} onClick={() => setConfirming(true)}>{t('Bedobom')}</button>
      )}
    </div>
  )
}
