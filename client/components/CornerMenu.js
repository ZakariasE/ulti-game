import { useState } from 'react'
import { useLang, useT } from '../lib/i18n'
import RulesModal from './rules/RulesModal'
import styles from '../styles/Rules.module.css'

// Rules + language switch. `inline` sits inside the game table's top bar;
// otherwise it floats in the top-right corner of the page.
export default function CornerMenu({ inline = false }) {
  const { lang, setLang } = useLang()
  const t = useT()
  const [showRules, setShowRules] = useState(false)
  return (
    <>
      <div className={inline ? styles.cornerInline : styles.corner}>
        <button className={styles.rulesBtn} onClick={() => setShowRules(true)}>{t('Szabályok')}</button>
        <div className={styles.langSwitch} role="radiogroup" aria-label={t('Nyelv')}>
          {[['hu', 'HU'], ['en', 'EN']].map(([l, label]) => (
            <button key={l} role="radio" aria-checked={lang === l} className={lang === l ? styles.langOn : ''} onClick={() => setLang(l)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
    </>
  )
}
