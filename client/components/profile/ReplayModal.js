import { useEffect, useState } from 'react'
import CardComponent from '../game/CardComponent'
import { sortHand, SUIT_NAMES } from '../../lib/cards'
import { cardFromId, replayStartHands, bidText, eventText, eventWhen, laneText } from '../../lib/replay'
import { kontraLevelName } from '../../lib/bids'
import { fmtSigned, signClass } from './format'
import styles from '../../styles/Replay.module.css'
import { useT } from '../../lib/i18n'

// Step through a recorded hand: step 0 = the hands as play began; step k = after
// trick k (its three cards on the table).
export default function ReplayModal({ hand, players, myPid, onClose }) {
  const t = useT()
  const r = hand.replay
  const tricks = r.tricks || []
  const [step, setStep] = useState(0)
  const last = tricks.length

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowRight') setStep((s) => Math.min(last, s + 1))
      else if (e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1))
      else if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [last])

  const nameOf = (pid) => {
    const p = players.find((x) => x.pid === pid)
    return pid === myPid ? t('Te') : p ? p.name : '?'
  }
  const seatName = (seat) => nameOf(r.seats[seat])
  const declSeat = r.seats.indexOf(hand.declarerId)
  const mode = r.decl?.noTrump ? 'notrump' : 'trump'
  const start = replayStartHands(r)

  // Cards already played before this step (all tricks up to and incl. `step`).
  const played = new Set()
  tricks.slice(0, step).forEach(([, cards]) => cards.forEach((c) => played.add(c)))
  const current = step > 0 ? tricks[step - 1] : null
  const pts = { 0: 0, 1: 0, 2: 0 }
  tricks.slice(0, step).forEach(([, , w]) => { pts[w]++ })

  const kontra = Object.entries(r.kontra || {}).filter(([, [, st]]) => st > 0)
  const trump = r.decl?.trump

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <header className={styles.head}>
          <div>
            <span className={styles.kicker}>{t('{n}. leosztás · visszajátszás', { n: hand.n })}</span>
            <h3>{hand.contract}</h3>
            <span className={styles.sub}>
              {t('Felvevő')}: <strong>{seatName(declSeat)}</strong>
              {trump && <> · adu: {SUIT_NAMES[trump]}</>}
              {hand.felkez && ` · ${t('félkézben')}`}
              {kontra.map(([lane, [, st]]) => (
                <span key={lane} className={styles.kontraTag}>{laneText(lane, seatName)}: {kontraLevelName(2 ** st)}</span>
              ))}
            </span>
          </div>
          <button className={styles.close} onClick={onClose} aria-label={t('Bezárás')}>×</button>
        </header>

        <div className={styles.body}>
          <div className={styles.table}>
            {[0, 1, 2].map((seat) => {
              const remaining = sortHand(start[seat].filter((c) => !played.has(c)).map(cardFromId), mode)
              const marr = (r.marriages || {})[seat]
              return (
                <div key={seat} className={`${styles.seatRow} ${current && current[2] === seat ? styles.winner : ''}`}>
                  <div className={styles.seatName}>
                    <strong>{seatName(seat)}</strong>
                    <span className={seat === declSeat ? styles.roleDecl : styles.role}>{seat === declSeat ? t('felvevő') : t('védő')}</span>
                    {marr && marr.length > 0 && <span className={styles.role}>{t('jelentés')}: {marr.map((m) => m[1]).join(', ')}</span>}
                    <span className={styles.tricksWon}>{pts[seat]} {t('ütés')}</span>
                  </div>
                  <div className={styles.cards}>
                    {remaining.map((c) => <CardComponent key={c.id} card={c} size="small" />)}
                    {!remaining.length && <span className={styles.empty}>—</span>}
                  </div>
                </div>
              )
            })}

            <div className={styles.trick}>
              {current ? (
                <>
                  <div className={styles.trickCards}>
                    {current[1].map((c, i) => (
                      <div key={c} className={`${styles.trickCard} ${(current[0] + i) % 3 === current[2] ? styles.trickWin : ''}`}>
                        <CardComponent card={cardFromId(c)} />
                        <span>{seatName((current[0] + i) % 3)}</span>
                      </div>
                    ))}
                  </div>
                  <p className={styles.trickText}>{t('{n}. ütés · vitte:', { n: step })} <strong>{seatName(current[2])}</strong></p>
                </>
              ) : (
                <p className={styles.trickText}>{t('A játék kezdete — {name} hív.', { name: seatName(declSeat) })}</p>
              )}
            </div>

            <div className={styles.controls}>
              <button onClick={() => setStep(0)} disabled={step === 0} aria-label={t('Elejére')}>⏮</button>
              <button onClick={() => setStep(step - 1)} disabled={step === 0} aria-label={t('Vissza')}>◀</button>
              <span>{step} / {last} {t('ütés')}</span>
              <button onClick={() => setStep(step + 1)} disabled={step === last} aria-label={t('Előre')}>▶</button>
              <button onClick={() => setStep(last)} disabled={step === last} aria-label={t('Végére')}>⏭</button>
            </div>
          </div>

          <aside className={styles.side}>
            {r.felkez && r.five && (
              <section>
                <h4>{t('Félkezes 5 lap')}</h4>
                {[0, 1, 2].map((seat) => (
                  <div key={seat} className={styles.mini}>
                    <span>{seatName(seat)}</span>
                    <div>{sortHand(r.five[seat].map(cardFromId), mode).map((c) => <CardComponent key={c.id} card={c} size="tiny" />)}</div>
                  </div>
                ))}
              </section>
            )}
            <section>
              <h4>Talon</h4>
              <div className={styles.mini}><div>{(r.talon || []).map((c) => <CardComponent key={c} card={cardFromId(c)} size="tiny" />)}</div></div>
            </section>
            <section>
              <h4>{t('Licit')}</h4>
              <ol className={styles.log}>
                {(r.bids || []).map((b, i) => <li key={i}><strong>{seatName(b[0])}</strong> {bidText(b, seatName)}</li>)}
              </ol>
            </section>
            {(r.events || []).length > 0 && (
              <section>
                <h4>{t('Játék közben')}</h4>
                <ol className={styles.log}>
                  {r.events.map((e, i) => <li key={i}><em>{eventWhen(e)}</em> {eventText(e, seatName)}</li>)}
                </ol>
              </section>
            )}
            <section>
              <h4>{t('Eredmény')}</h4>
              <ul className={styles.log}>
                {(hand.sayings || []).map((sv, i) => (
                  <li key={i}>{t(sv.label)}: <span className={sv.won ? styles.pos : styles.neg}>{t(sv.ellen ? (sv.won ? 'a védők elbukták' : 'a védők teljesítették') : (sv.won ? 'teljesítve' : 'bukott'))}</span> <span className={signClass(sv.delta, styles)}>{fmtSigned(sv.delta)}</span></li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      </div>
    </div>
  )
}
