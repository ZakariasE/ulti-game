import { useEffect, useState } from 'react'
import styles from '../../styles/FitToScreen.module.css'

// The table never scrolls: it always fills the window exactly. It lays out on
// a canvas of at least MIN_W × MIN_H (the size the table is designed for) and,
// in smaller windows (tablets, small laptops), is scaled down evenly to fit.
// In bigger windows the canvas is simply the window, at 1:1.
// Fixed-position overlays inside (result sheets, trump choice…) are placed
// against the scaled canvas, so they still cover the whole screen.
export const MIN_W = 1280
export const MIN_H = 820

function measure() {
  if (typeof window === 'undefined') return { s: 1, w: MIN_W, h: MIN_H }
  const vw = window.innerWidth
  const vh = window.innerHeight
  const s = Math.min(1, vw / MIN_W, vh / MIN_H)
  return { s, w: vw / s, h: vh / s }
}

export default function FitToScreen({ children }) {
  const [fit, setFit] = useState(null) // null until mounted (no window on the server)
  useEffect(() => {
    const update = () => setFit(measure())
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  const style = fit
    ? { width: fit.w, height: fit.h, transform: fit.s < 1 ? `scale(${fit.s})` : undefined }
    : { width: '100%', height: '100%' }
  return (
    <div className={styles.viewport}>
      <div className={styles.canvas} style={style}>{children}</div>
    </div>
  )
}
