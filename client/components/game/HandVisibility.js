import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import styles from '../../styles/GameTable.module.css'
import { useT } from '../../lib/i18n'

// 4 players, I play this hand: can the sitting-out dealer see my cards? A
// toggle for this hand only (the default is a profile setting). The server
// decides and enforces it; this just shows its answer (hand:visibility).
export default function HandVisibility({ roomCode }) {
  const t = useT()
  const { state } = useGame()
  const { emit } = useSocket()
  const vis = state.myHandVisibility
  if (!vis) return null
  const dealer = state.players.find((p) => p.id === state.sittingOutId)
  return (
    <div className={`${styles.handVis} ${vis.hidden ? styles.handVisHidden : ''}`}>
      <span>
        {vis.hidden
          ? t('{name} (osztó) nem látja a lapjaidat', { name: dealer?.name || '?' })
          : t('{name} (osztó) látja a lapjaidat', { name: dealer?.name || '?' })}
      </span>
      <button type="button" onClick={() => emit('hand:hide', { roomCode, hidden: !vis.hidden })}
        title={t('Csak erre a leosztásra — az alapértelmezést a profilodban állíthatod')}>
        {vis.hidden ? t('Megmutatom') : t('Elrejtem')}
      </button>
    </div>
  )
}
