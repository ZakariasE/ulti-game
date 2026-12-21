import { useEffect } from 'react'
import { useGame } from '../../context/GameContext'
import styles from '../../styles/ErrorToast.module.css'
import { useT } from '../../lib/i18n'

// Surfaces server-side `game:error` messages that were otherwise swallowed.
export default function ErrorToast() {
  const t = useT()
  const { state, dispatch } = useGame()

  useEffect(() => {
    if (!state.error) return
    const timer = setTimeout(() => dispatch({ type: 'CLEAR_ERROR' }), 5000)
    return () => clearTimeout(timer)
  }, [state.error])

  if (!state.error) return null
  return (
    <div className={styles.toast} onClick={() => dispatch({ type: 'CLEAR_ERROR' })}>
      ⚠ {t(state.error)}
    </div>
  )
}
