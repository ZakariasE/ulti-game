import { useState } from 'react'
import { useSocket } from '../../context/SocketContext'
import styles from '../../styles/GameOptionsModal.module.css'
import lobby from '../../styles/Lobby.module.css'
import { useT } from '../../lib/i18n'

// Login / registration. Accounts are optional — guests just type a name.
export default function AuthModal({ initialMode = 'login', onClose }) {
  const t = useT()
  const { authenticate } = useSocket()
  const [mode, setMode] = useState(initialMode)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const isRegister = mode === 'register'

  async function submit(e) {
    e.preventDefault()
    if (isRegister && password !== password2) return setError(t('A két jelszó nem egyezik'))
    setBusy(true)
    setError('')
    try {
      await authenticate(mode, username, password)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.overlay} onClick={onClose}>
      <form className={styles.modal} style={{ maxWidth: 360 }} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>{isRegister ? t('Regisztráció') : t('Bejelentkezés')}</h2>
        <div className={lobby.field}>
          <label className={lobby.label}>{t('Felhasználónév')}</label>
          <input className={lobby.input} value={username} onChange={(e) => setUsername(e.target.value)}
            autoComplete="username" maxLength={20} autoFocus />
        </div>
        <div className={lobby.field}>
          <label className={lobby.label}>{t('Jelszó')}</label>
          <input className={lobby.input} type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={isRegister ? 'new-password' : 'current-password'} />
        </div>
        {isRegister && (
          <div className={lobby.field}>
            <label className={lobby.label}>{t('Jelszó újra')}</label>
            <input className={lobby.input} type="password" value={password2} onChange={(e) => setPassword2(e.target.value)}
              autoComplete="new-password" />
          </div>
        )}
        {error && <p className={lobby.error}>{t(error)}</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.btnSecondary} onClick={onClose}>{t('Mégse')}</button>
          <button type="submit" className={styles.btnPrimary} disabled={busy || !username || !password}>
            {isRegister ? t('Regisztrálok') : t('Belépek')}
          </button>
        </div>
        <p className={lobby.switchMode}>
          {isRegister ? t('Van már fiókod?') : t('Még nincs fiókod?')}{' '}
          <button type="button" className={lobby.linkBtn} onClick={() => { setMode(isRegister ? 'login' : 'register'); setError('') }}>
            {isRegister ? t('Bejelentkezés') : t('Regisztráció')}
          </button>
        </p>
      </form>
    </div>
  )
}
