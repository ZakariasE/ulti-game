import { Fragment, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useLang, useT } from '../../lib/i18n'
import { RULES } from './content'
import styles from '../../styles/Rules.module.css'

// **term** → <strong>term</strong>
function rich(text) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>)
}

export default function RulesModal({ onClose }) {
  const { lang } = useLang()
  const t = useT()
  const sections = RULES[lang] || RULES.hu

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Rendered at the top of the page (inside .app-fonts, for the fonts): opened
  // from the table's top bar it would otherwise be capped by that bar's
  // stacking level and covered by the table's overlays.
  return createPortal(
    <div className={styles.overlay} onClick={onClose}>
      <article className={styles.modal} onClick={(e) => e.stopPropagation()} aria-label={t('Szabályok')}>
        <header className={styles.head}>
          <h2>{t('Szabályok')}</h2>
          <button className={styles.close} onClick={onClose} aria-label={t('Bezárás')}>×</button>
        </header>
        <nav className={styles.toc}>
          {sections.map((s, i) => <a key={i} href={`#rule-${i}`}>{s.title}</a>)}
        </nav>
        <div className={styles.body}>
          {sections.map((s, i) => (
            <section key={i} id={`rule-${i}`}>
              <h3>{s.title}</h3>
              {s.items.map((it, j) => {
                if (typeof it === 'string') return <p key={j}>{rich(it)}</p>
                if (it.list) return <ul key={j}>{it.list.map((li, k) => <li key={k}>{rich(li)}</li>)}</ul>
                if (it.table) return (
                  <table key={j}>
                    <thead><tr>{it.table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                    <tbody>{it.table.rows.map((r, k) => <tr key={k}>{r.map((c, m) => <td key={m}>{m === 0 ? <strong>{c}</strong> : c}</td>)}</tr>)}</tbody>
                  </table>
                )
                return null
              })}
            </section>
          ))}
        </div>
      </article>
    </div>,
    document.querySelector('.app-fonts') || document.body,
  )
}
