import { useEffect, useState } from 'react'
import { useSocket } from '../../context/SocketContext'
import styles from '../../styles/Profile.module.css'
import { fmtSigned, signClass } from './format'
import { DEFAULT_CURRENCY, fmtMoney } from '../../lib/currency'
import ReplayModal from './ReplayModal'
import { useT } from '../../lib/i18n'

// One game's recorded hands (and, for buli games, each buli's settlement).
export default function GameDetail({ gameId }) {
  const t = useT()
  const { request } = useSocket()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [replayHand, setReplayHand] = useState(null)

  useEffect(() => {
    request('profile:game', { gameId }).then(setData, (e) => setError(e.message))
  }, [gameId])

  if (error) return <p className={styles.error}>{t(error)}</p>
  if (!data) return <p className={styles.muted}>{t('Betöltés…')}</p>

  const { players, hands, results, buli, myPid } = data
  const name = (pid) => {
    const p = players.find((x) => x.pid === pid)
    return p ? (pid === myPid ? `${p.name} (${t('te')})` : p.name) : '?'
  }
  const bulis = buli ? [...new Set(results.filter((r) => r.unit === 'buli').map((r) => r.unit_no))] : []

  return (
    <div className={styles.detail}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th></th><th>#</th>{buli && <th>Buli</th>}<th>{t('Felvevő')}</th><th>{t('Bemondás')}</th>
            {players.map((p) => <th key={p.pid} className={styles.num}>{p.pid === myPid ? t('Te') : p.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {hands.map((h, i) => (
            <tr key={i}>
              <td>
                {h.replay && (
                  <button className={styles.replayBtn} title={t('Visszajátszás')} onClick={() => setReplayHand(h)}>▶</button>
                )}
              </td>
              <td>{h.n}</td>
              {buli && <td>{h.buliIndex}.</td>}
              <td>{name(h.declarerId)}</td>
              <td>{h.contract}{h.conceded ? ` · ${t('bedobva')}` : ''}{h.empty ? ` · ${t('üres')}` : ''}</td>
              {players.map((p) => {
                const v = h.changes?.[p.pid]
                return <td key={p.pid} className={`${styles.num} ${signClass(v, styles)}`}>{v != null && v !== 0 ? fmtSigned(v) : ''}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {replayHand && <ReplayModal hand={replayHand} players={players} myPid={myPid} onClose={() => setReplayHand(null)} />}

      {bulis.map((b) => (
        <div key={b} className={styles.settle}>
          <h4>{t('{n}. buli elszámolása', { n: b })}</h4>
          <table className={styles.table}>
            <thead>
              <tr><th>{t('Játékos')}</th><th className={styles.num}>{t('Buli pont')}</th><th className={styles.num}>{t('Büntetés')}</th><th className={styles.num}>{t('Prémium')}</th><th className={styles.num}>{t('Nettó pont')}</th><th className={styles.num}>{t('Pénz')}</th></tr>
            </thead>
            <tbody>
              {results.filter((r) => r.unit === 'buli' && r.unit_no === b).map((r) => (
                <tr key={r.pid}>
                  <td>{name(r.pid)}</td>
                  <td className={styles.num}>{r.detail?.buliPoints ?? ''}</td>
                  <td className={styles.num}>{r.detail?.penalty ? fmtSigned(r.detail.penalty) : ''}</td>
                  <td className={styles.num}>{r.detail?.premium ? fmtSigned(r.detail.premium) : ''}</td>
                  <td className={`${styles.num} ${signClass(r.points, styles)}`}>{fmtSigned(r.points)}</td>
                  <td className={`${styles.num} ${signClass(r.money, styles)}`}>{fmtMoney(r.money, data.currency || DEFAULT_CURRENCY, { signed: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}
