import { useEffect, useState } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import { sideNet } from '../../lib/bids'
import styles from '../../styles/RoundResult.module.css'
import own from '../../styles/Elszamolas.module.css'

// Final settlement screen (opened per player from the buli result): turns the
// declaredScores standings into pairwise money owed at the table's stake.
// net_i = Σ_{j≠i}(S_i − S_j) × stake, PLUS the individual-kontra side-ledger
// (sidePairs — genuinely pairwise, added directly). Zero-sum.
// The stake can be changed here (shared by the table; account history follows
// it). Lezárás leaves the game for good — after that nobody can start another
// buli.
export default function Elszamolas({ roomCode, onClose }) {
  const { state } = useGame()
  const { emit } = useSocket()
  const { players, declaredScores, sidePairs, options, myPlayerId, buli, closedIds = [] } = state
  const stake = options?.stake ?? 1
  const [stakeInput, setStakeInput] = useState(String(stake))
  const [confirmClose, setConfirmClose] = useState(false)
  useEffect(() => { setStakeInput(String(stake)) }, [stake])

  const S = (id) => declaredScores?.[id] ?? 0
  const n = players.length
  const sum = players.reduce((s, p) => s + S(p.id), 0)
  const sideOf = (id) => sideNet(sidePairs, id) // raw side balance (unscaled)
  const net = (id) => (n * S(id) - sum + sideOf(id)) * stake

  // Directed side amount a owes b (raw), from the sorted-key sidePairs map.
  const sideAOwesB = (a, b) => {
    const [k0, k1] = [a.id, b.id].sort()
    const v = (sidePairs || {})[`${k0}|${k1}`] || 0
    return a.id === k0 ? v : -v
  }
  const pairs = []
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i]
      const b = players[j]
      const aToB = ((S(b.id) - S(a.id)) + sideAOwesB(a, b)) * stake
      if (aToB > 0) pairs.push({ from: a, to: b, amount: aToB })
      else if (aToB < 0) pairs.push({ from: b, to: a, amount: -aToB })
    }
  }
  const name = (p) => (p.id === myPlayerId ? 'Te' : p.name)
  const anySide = players.some((p) => sideOf(p.id) !== 0)
  const fmt = (v) => {
    const r = Number(Number(v).toFixed(2))
    return r > 0 ? `+${r.toLocaleString('hu-HU')}` : r.toLocaleString('hu-HU')
  }

  const parsed = Number(String(stakeInput).replace(',', '.'))
  const stakeValid = stakeInput !== '' && Number.isFinite(parsed) && parsed >= 0
  const stakeChanged = stakeValid && parsed !== stake

  function saveStake(e) {
    e.preventDefault()
    if (stakeChanged) emit('buli:stake', { roomCode, stake: parsed })
  }

  const buliCount = buli?.index || 1
  const othersClosed = players.filter((p) => p.id !== myPlayerId && closedIds.includes(p.id))

  return (
    <div className={own.screen}>
      <div className={`${styles.modal} ${own.sheet}`}>
        <h2>Elszámolás</h2>
        <p>{buliCount > 1 ? `${buliCount} buli összesítve` : 'A buli eredménye'} · tét: {stake} / pont</p>

        <table className={styles.scoreTable}>
          <thead>
            <tr><th>Játékos</th><th>Pont</th>{anySide && <th>Kontra</th>}<th>Egyenleg</th></tr>
          </thead>
          <tbody>
            {players.map((p) => {
              const m = net(p.id)
              const sd = sideOf(p.id)
              return (
                <tr key={p.id}>
                  <td>{name(p)}</td>
                  <td>{S(p.id)}</td>
                  {anySide && <td className={sd > 0 ? styles.pos : sd < 0 ? styles.neg : ''}>{sd ? (sd > 0 ? `+${sd}` : sd) : ''}</td>}
                  <td className={m >= 0 ? styles.pos : styles.neg}>{fmt(m)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <div>
          <div className={styles.partiTitle}>Ki kinek fizet</div>
          {pairs.length ? pairs.map((pr, i) => (
            <div key={i} className={styles.partiLine}>
              <strong>{name(pr.from)}</strong> → <strong>{name(pr.to)}</strong>: {Number(pr.amount.toFixed(2)).toLocaleString('hu-HU')}
            </div>
          )) : <div className={styles.partiLine}>Senki nem tartozik (döntetlen).</div>}
        </div>

        <form className={own.stakeRow} onSubmit={saveStake}>
          <label htmlFor="stake">Tét / pont</label>
          <input id="stake" className={own.stakeInput} value={stakeInput} inputMode="decimal"
            onChange={(e) => setStakeInput(e.target.value)} />
          <button type="submit" className={own.smallBtn} disabled={!stakeChanged}>Módosítás</button>
        </form>

        {othersClosed.length > 0 && (
          <p className={own.note}>{othersClosed.map((p) => p.name).join(', ')} már lezárta a játékot.</p>
        )}

        {confirmClose ? (
          <div className={own.actions}>
            <span className={own.confirmText}>Lezárod? Több buli nem indítható.</span>
            <button className={styles.btn} onClick={() => setConfirmClose(false)}>Mégse</button>
            <button className={`${styles.btn} ${own.closeBtn}`} onClick={() => emit('game:close', { roomCode })}>Lezárom</button>
          </div>
        ) : (
          <div className={own.actions}>
            <button className={styles.btn} onClick={onClose}>Vissza</button>
            <button className={`${styles.btn} ${own.closeBtn}`} onClick={() => setConfirmClose(true)}>Lezárás</button>
          </div>
        )}
      </div>
    </div>
  )
}
