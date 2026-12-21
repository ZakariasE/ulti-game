import { useGame } from '../../context/GameContext'
import styles from '../../styles/HistoryModal.module.css'
import { useT } from '../../lib/i18n'

const fmt = (n) => (n > 0 ? `+${n}` : `${n}`)

// End-of-buli receipt: one column per player, one row per hand. Only the
// declarer's cell is filled (their raw buli points); a cell gets a U / B on its
// right when that hand satisfied the player's kötelező ulti / betli.
export default function BuliReceipt({ buliIndex, onClose }) {
  const t = useT()
  const { state } = useGame()
  const { history, players, myPlayerId } = state
  const name = (id) => (id === myPlayerId ? t('Te') : players.find((p) => p.id === id)?.name || '?')
  const rows = (history || []).filter((h) => h.type === 'hand' && h.buliIndex === buliIndex)
  const totals = {}
  players.forEach((p) => { totals[p.id] = rows.reduce((s, h) => s + (h.changes[p.id] || 0), 0) })

  return (
    <div className={`${styles.overlay} ${styles.top}`} onClick={onClose}>
      <div className={`${styles.modal} ${styles.receipt}`} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <h2>Buli #{buliIndex} — {t('nyugta')}</h2>
          <button className={styles.close} onClick={onClose} aria-label={t('Bezárás')}>×</button>
        </div>
        <div className={styles.scroll}>
          <table className={`${styles.table} ${styles.receiptTable}`}>
            <thead>
              <tr>
                <th>#</th>
                {players.map((p) => <th key={p.id} className={styles.num}>{name(p.id)}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => (
                <tr key={h.n}>
                  <td className={styles.n}>{h.n}</td>
                  {players.map((p) => {
                    const c = h.changes[p.id]
                    const mark = h.kotelezo?.[p.id]
                    return (
                      <td key={p.id} className={styles.cell}>
                        <span className={c > 0 ? styles.pos : c < 0 ? styles.neg : styles.zero}>
                          {c !== undefined ? fmt(c) : ''}
                        </span>
                        {mark && <span className={styles.mark}>{mark}</span>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={styles.sumRow}>
                <td>{t('Össz.')}</td>
                {players.map((p) => (
                  <td key={p.id} className={styles.cell}>
                    <span className={totals[p.id] > 0 ? styles.pos : totals[p.id] < 0 ? styles.neg : styles.zero}>{fmt(totals[p.id])}</span>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  )
}
