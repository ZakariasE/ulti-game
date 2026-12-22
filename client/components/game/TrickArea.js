import { useGame } from '../../context/GameContext'
import CardComponent from './CardComponent'
import styles from '../../styles/TrickArea.module.css'
import { useT } from '../../lib/i18n'

// Where each seat's card lands (offset from the table centre, px + tilt) and the
// direction it slides in from / sweeps back to.
export const SEAT_GEOMETRY = {
  bottom:   { x: 0,    y: 62,  r: 2,   dx: 0,    dy: 260 },
  topLeft:  { x: -86,  y: -38, r: -9,  dx: -300, dy: -180 },
  topRight: { x: 86,   y: -38, r: 8,   dx: 300,  dy: -180 },
  left:     { x: -118, y: 4,   r: -11, dx: -340, dy: 0 },
  top:      { x: 0,    y: -66, r: 4,   dx: 0,    dy: -240 },
  right:    { x: 118,  y: 4,   r: 10,  dx: 340,  dy: 0 },
}

// 4 players: the trick has its own box between the top seat and the caption
// (container units, see .center4). The top and bottom cards stay inside it,
// moving closer together when the felt is short, so the card of the player
// opposite never lands on their hand.
const SEAT_GEOMETRY_4 = {
  ...SEAT_GEOMETRY,
  top:    { ...SEAT_GEOMETRY.top, y: 'max(-66px, calc(54px - 50cqh))' },
  bottom: { ...SEAT_GEOMETRY.bottom, y: 'min(62px, calc(50cqh - 54px))' },
}
const px = (v) => (typeof v === 'number' ? `${v}px` : v)

// The cards of the current trick, each in front of the player who played it.
// A finished trick lingers, then sweeps toward the winner's seat.
export default function TrickArea({ positions = {}, four = false }) {
  const t = useT()
  const { state } = useGame()
  const { currentTrick, completedTricks, lastTrickWinnerId, phase } = state
  const GEO = four ? SEAT_GEOMETRY_4 : SEAT_GEOMETRY
  const winnerGeo = lastTrickWinnerId ? GEO[positions[lastTrickWinnerId]] : null

  return (
    <div className={styles.area}>
      {currentTrick.map(({ playerId, card }) => {
        const g = GEO[positions[playerId]] || GEO.bottom
        const style = {
          '--x': `${g.x}px`, '--y': px(g.y), '--r': `${g.r}deg`,
          '--fx': `${g.dx}px`, '--fy': `${g.dy}px`,
          '--tx': `${winnerGeo ? winnerGeo.x + winnerGeo.dx * 0.55 : g.x}px`,
          '--ty': winnerGeo ? `calc(${px(winnerGeo.y)} + ${winnerGeo.dy * 0.55}px)` : px(g.y),
        }
        return (
          <div key={card.id} className={`${styles.played} ${winnerGeo ? styles.sweep : ''}`} style={style}>
            <CardComponent card={card} />
          </div>
        )
      })}
      {currentTrick.length === 0 && completedTricks.length === 0 && phase === 'PLAYING' && (
        <p className={styles.empty}>{t('Várakozás az első lapra…')}</p>
      )}
    </div>
  )
}
