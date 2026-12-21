import { useGame } from '../../context/GameContext'
import styles from '../../styles/HistoryModal.module.css'
import { useT } from '../../lib/i18n'

const fmt = (n) => (n > 0 ? `+${n}` : `${n}`)

// Points history: one row per hand (contract, each saying's result, every
// player's change and running total), plus buli settlement rows.
export default function HistoryModal({ onClose }) {
  const t = useT()
  const { state } = useGame()
  const { history, players, myPlayerId, options } = state
  const buliMode = !!options?.buli?.on
  const name = (id) => (id === myPlayerId ? t('Te') : players.find((p) => p.id === id)?.name || '?')
  const rows = history || []

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <h2>{t('Pontok története')}</h2>
          <button className={styles.close} onClick={onClose} aria-label={t('Bezárás')}>×</button>
        </div>
        {buliMode && <p className={styles.note}>{t('Buliban csak a felvevő pontja számít (nyers pont).')}</p>}
        {rows.length === 0 ? (
          <p className={styles.note}>{t('Még nincs lejátszott leosztás.')}</p>
        ) : (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('Bemondás')}</th>
                  {players.map((p) => <th key={p.id} className={styles.num}>{name(p.id)}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((h, i) => (h.type === 'settlement' ? (
                  <tr key={i} className={styles.settle}>
                    <td></td>
                    <td>Buli #{h.buliIndex} {t('elszámolás')} <span className={styles.sub}>({t('prémium / büntetés')})</span></td>
                    {players.map((p) => (
                      <td key={p.id} className={styles.num}>
                        <span className={h.changes[p.id] > 0 ? styles.pos : h.changes[p.id] < 0 ? styles.neg : styles.zero}>
                          {h.changes[p.id] ? fmt(h.changes[p.id]) : '—'}
                        </span>
                        <span className={styles.total}>{h.totals[p.id] ?? 0}</span>
                      </td>
                    ))}
                  </tr>
                ) : (
                  <tr key={i}>
                    <td className={styles.n}>{h.n}</td>
                    <td>
                      <div>
                        <strong>{name(h.declarerId)}</strong>: {h.contract}
                        {h.felkez && <span className={styles.tag}>félkez</span>}
                        {h.redeal && <span className={styles.tag}>×{h.redeal}</span>}
                        {h.conceded && <span className={styles.tag}>{t('bedobva')}</span>}
                        {h.empty && <span className={styles.tag}>{t('üres')}</span>}
                      </div>
                      <div className={styles.sayings}>
                        {h.sayings.map((s, j) => (
                          <span key={j} className={s.delta >= 0 ? styles.pos : styles.neg}>
                            {s.label}{s.kontra > 1 ? ` ×${s.kontra}` : ''} {s.ellen ? (s.won ? '✗' : '✓') : (s.won ? '✓' : '✗')} {fmt(s.delta)}
                          </span>
                        ))}
                      </div>
                    </td>
                    {players.map((p) => {
                      const c = h.changes[p.id]
                      return (
                        <td key={p.id} className={styles.num}>
                          <span className={c > 0 ? styles.pos : c < 0 ? styles.neg : styles.zero}>{c ? fmt(c) : '—'}</span>
                          <span className={styles.total}>{h.totals[p.id] ?? 0}</span>
                        </td>
                      )
                    })}
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
