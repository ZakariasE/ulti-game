import { useEffect, useState } from 'react'
import { useSocket } from '../../context/SocketContext'
import { fmtSigned, signClass } from './format'
import styles from '../../styles/Profile.module.css'
import adv from '../../styles/AdvancedStats.module.css'

const SUIT_ROWS = [
  ['adu', 'Adu'], ['makk', 'Makk'], ['zold', 'Zöld'], ['tok', 'Tök'], ['piros', 'Piros'],
]
const RANKS = [['asz', 'Ász'], ['10', '10'], ['kiraly', 'Király'], ['felso', 'Felső'], ['also', 'Alsó'], ['9', '9'], ['8', '8'], ['7', '7']]
const RANK_NAME = { asz: 'ász', 10: '10', kiraly: 'király', felso: 'felső', also: 'alsó', 9: '9', 8: '8', 7: '7' }
const SUIT_NAME = { adu: 'adu', makk: 'makk', zold: 'zöld', tok: 'tök', piros: 'piros' }

const pct = (a, n) => (n ? Math.round((a / n) * 100) : null)

// Win-rate cell: "62% (13/21)" with a thin bar.
function Rate({ won, n }) {
  const p = pct(won, n)
  if (p == null) return <span className={adv.none}>—</span>
  return (
    <span className={adv.rate}>
      <span className={adv.bar}><span style={{ width: `${p}%` }} /></span>
      <strong>{p}%</strong> <span className={adv.frac}>{won}/{n}</span>
    </span>
  )
}

function Seg({ value, onChange, options }) {
  return (
    <div className={adv.seg} role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? adv.segOn : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  )
}

export default function AdvancedStats() {
  const { request } = useSocket()
  const [role, setRole] = useState('all')
  const [round, setRound] = useState('all')
  const [contract, setContract] = useState('')
  const [scope, setScope] = useState('start')
  const [cards, setCards] = useState({}) // "suit|rank" → true (holds) | false (doesn't hold)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const cardList = Object.entries(cards).map(([k, has]) => {
    const [suit, rank] = k.split('|')
    return { suit, rank, has }
  })
  const filterKey = JSON.stringify({ role, round, contract, scope, cardList })

  useEffect(() => {
    let live = true
    setLoading(true)
    request('profile:advanced', { role, round, contract, scope, cards: cardList })
      .then((d) => { if (live) { setData(d); setError('') } }, (e) => live && setError(e.message))
      .finally(() => live && setLoading(false))
    return () => { live = false }
  }, [filterKey])

  // Click cycles: not used → must hold (✓) → must not hold (✗) → not used.
  function cycle(suit, rank) {
    const k = `${suit}|${rank}`
    setCards((prev) => {
      const next = { ...prev }
      if (!(k in prev)) next[k] = true
      else if (prev[k] === true) next[k] = false
      else delete next[k]
      return next
    })
  }

  const k = data?.kotelezo
  return (
    <div className={adv.wrap}>
      <section className={`${styles.panel} ${adv.filters}`}>
        <div className={adv.filterRow}>
          <label>Szerep</label>
          <Seg value={role} onChange={setRole} options={[['all', 'Mind'], ['declarer', 'Felvevő'], ['defender', 'Védő']]} />
          <label>Kör</label>
          <Seg value={round} onChange={setRound} options={[['all', 'Mind'], ['felkez', 'Félkéz'], ['teljes', 'Teljes kéz']]} />
          <label>Bemondás</label>
          <select className={adv.select} value={contract} onChange={(e) => setContract(e.target.value)}>
            <option value="">Mind</option>
            {(data?.contractTypes || []).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>

        <div className={adv.cardFilter}>
          <div className={adv.cardHead}>
            <label>Lapok a kezemben</label>
            <Seg value={scope} onChange={setScope} options={[['start', 'A játék kezdetén'], ['five', 'Félkezes 5 lap']]} />
            <span className={adv.hint}>Kattints: ✓ van nálam → ✗ nincs nálam → mindegy</span>
            {cardList.length > 0 && <button className={adv.clear} onClick={() => setCards({})}>Törlés</button>}
          </div>
          <div className={adv.grid}>
            {SUIT_ROWS.map(([suit, label]) => (
              <div key={suit} className={adv.gridRow}>
                <span className={`${adv.suitLabel} ${adv['s_' + suit]}`}>{label}</span>
                {RANKS.map(([rank, short]) => {
                  const state = cards[`${suit}|${rank}`]
                  return (
                    <button key={rank}
                      className={`${adv.chip} ${state === true ? adv.has : state === false ? adv.hasNot : ''}`}
                      title={`${SUIT_NAME[suit]} ${RANK_NAME[rank]}`}
                      aria-pressed={state !== undefined}
                      onClick={() => cycle(suit, rank)}>
                      {state === true ? '✓ ' : state === false ? '✗ ' : ''}{short}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
          {cardList.length > 0 && (
            <p className={adv.summary}>
              {cardList.map((c) => `${c.has ? '' : 'nincs: '}${SUIT_NAME[c.suit]} ${RANK_NAME[c.rank]}`).join(' · ')}
            </p>
          )}
        </div>
      </section>

      {error && <p className={styles.error}>{error}</p>}
      {data && (
        <div className={`${adv.results} ${loading ? adv.dim : ''}`}>
          <p className={styles.muted}>
            {data.matched} leosztás felel meg a szűrőnek
            {data.skippedNoCards > 0 && ` · ${data.skippedNoCards} kihagyva (nincs róla lapadat, vagy a szűrt lap ott nem értelmezhető — pl. adu adu nélküli bemondásban)`}
          </p>

          <section className={adv.tiles}>
            {[['declarer', 'Felvevőként'], ['defender', 'Védőként']].map(([r, label]) => {
              const x = data.roles[r]
              return (
                <div key={r} className={styles.tile}>
                  <span className={styles.tileLabel}>{label} nyert</span>
                  <span className={styles.tileValue}>{pct(x.won, x.n) ?? '—'}{x.n ? '%' : ''}</span>
                  <span className={adv.tileSub}>
                    {x.won} nyert · {x.lost} vesztett{x.empty ? ` · ${x.empty} üres` : ''} · <span className={signClass(x.points, styles)}>{fmtSigned(x.points)} pont</span>
                  </span>
                </div>
              )
            })}
          </section>

          <section className={styles.panel}>
            <h2>Bemondások szerint</h2>
            <StatTable rows={data.byContract} />
          </section>

          <section className={styles.panel}>
            <h2>Mondások szerint</h2>
            <StatTable rows={data.bySaying} />
            <p className={styles.note}>Egy bemondás több mondásból állhat (pl. Ulti + Parti) — itt mindegyik külön számít. Védőként „nyert” = a felvevő elbukta.</p>
          </section>
        </div>
      )}

      {k && (
        <section className={styles.panel}>
          <h2>Kötelező mondások</h2>
          {k.bulis ? (
            <>
              <div className={adv.tiles}>
                <div className={styles.tile}>
                  <span className={styles.tileLabel}>Ulti teljesítve</span>
                  <span className={styles.tileValue}>{pct(k.ulti.done, k.bulis)}%</span>
                  <span className={adv.tileSub}>{k.ulti.done} / {k.bulis} buli</span>
                </div>
                <div className={styles.tile}>
                  <span className={styles.tileLabel}>Betli / 40-100 teljesítve</span>
                  <span className={styles.tileValue}>{pct(k.betli.done, k.bulis)}%</span>
                  <span className={adv.tileSub}>{k.betli.done} / {k.bulis} buli · betlivel {k.betli.viaBetli}, 40-100-zal {k.betli.via40100}</span>
                </div>
                <div className={styles.tile}>
                  <span className={styles.tileLabel}>Mindkettő</span>
                  <span className={styles.tileValue}>{pct(k.both, k.bulis)}%</span>
                  <span className={adv.tileSub}>{k.both} / {k.bulis} buli</span>
                </div>
              </div>
              <table className={styles.table} style={{ marginTop: 12 }}>
                <thead><tr><th>A teljesítő leosztás (felvevőként)</th><th className={styles.num}>Nyert</th><th className={styles.num}>Vesztett</th><th className={styles.num}>Más játszotta le</th></tr></thead>
                <tbody>
                  <tr><td>Ulti</td><td className={styles.num}>{k.ulti.won}</td><td className={styles.num}>{k.ulti.lost}</td><td className={styles.num}>{k.ulti.other}</td></tr>
                  <tr><td>Betli / 40-100</td><td className={styles.num}>{k.betli.won}</td><td className={styles.num}>{k.betli.lost}</td><td className={styles.num}>{k.betli.other}</td></tr>
                </tbody>
              </table>
              <p className={styles.note}>Lezárt, kötelező mondásos bulik alapján; a fenti szűrők erre nem vonatkoznak. „Más játszotta le”: félkézben bemondtad (ez számít), de teljes kézben valaki überelt.</p>
            </>
          ) : <p className={styles.muted}>Még nincs lezárt, kötelező mondásos bulid.</p>}
        </section>
      )}
    </div>
  )
}

function StatTable({ rows }) {
  if (!rows.length) return <p className={styles.muted}>Nincs a szűrőnek megfelelő leosztás.</p>
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>Típus</th>
          <th className={styles.num}>Felvevőként</th>
          <th className={styles.num}>Pont</th>
          <th className={styles.num}>Védőként</th>
          <th className={styles.num}>Pont</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.type}>
            <td>{r.type}</td>
            <td className={styles.num}><Rate won={r.declarer.won} n={r.declarer.n} /></td>
            <td className={`${styles.num} ${signClass(r.declarer.points, styles)}`}>{r.declarer.n ? fmtSigned(r.declarer.points) : ''}</td>
            <td className={styles.num}><Rate won={r.defender.won} n={r.defender.n} /></td>
            <td className={`${styles.num} ${signClass(r.defender.points, styles)}`}>{r.defender.n ? fmtSigned(r.defender.points) : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
