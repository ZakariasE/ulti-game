import { useEffect, useState } from 'react'
import { useSocket } from '../../context/SocketContext'
import { fmtSigned, signClass } from './format'
import styles from '../../styles/Profile.module.css'
import adv from '../../styles/AdvancedStats.module.css'
import { useT } from '../../lib/i18n'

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
  const t = useT()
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
          <label>{t('Szerep')}</label>
          <Seg value={role} onChange={setRole} options={[['all', t('Mind')], ['declarer', t('Felvevő')], ['defender', t('Védő')]]} />
          <label>{t('Kör')}</label>
          <Seg value={round} onChange={setRound} options={[['all', t('Mind')], ['felkez', 'Félkéz'], ['teljes', t('Teljes kéz')]]} />
          <label>{t('Bemondás')}</label>
          <select className={adv.select} value={contract} onChange={(e) => setContract(e.target.value)}>
            <option value="">{t('Mind')}</option>
            {(data?.contractTypes || []).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>

        <div className={adv.cardFilter}>
          <div className={adv.cardHead}>
            <label>{t('Lapok a kezemben')}</label>
            <Seg value={scope} onChange={setScope} options={[['start', t('A játék kezdetén')], ['five', t('Félkezes 5 lap')]]} />
            <span className={adv.hint}>{t('Kattints: ✓ van nálam → ✗ nincs nálam → mindegy')}</span>
            {cardList.length > 0 && <button className={adv.clear} onClick={() => setCards({})}>{t('Törlés')}</button>}
          </div>
          <div className={adv.grid}>
            {SUIT_ROWS.map(([suit, label]) => (
              <div key={suit} className={adv.gridRow}>
                <span className={`${adv.suitLabel} ${adv['s_' + suit]}`}>{t(label)}</span>
                {RANKS.map(([rank, short]) => {
                  const state = cards[`${suit}|${rank}`]
                  return (
                    <button key={rank}
                      className={`${adv.chip} ${state === true ? adv.has : state === false ? adv.hasNot : ''}`}
                      title={`${t(SUIT_NAME[suit])} ${t(RANK_NAME[rank])}`}
                      aria-pressed={state !== undefined}
                      onClick={() => cycle(suit, rank)}>
                      {state === true ? '✓ ' : state === false ? '✗ ' : ''}{t(short)}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
          {cardList.length > 0 && (
            <p className={adv.summary}>
              {cardList.map((c) => `${c.has ? '' : t('nincs:') + ' '}${t(SUIT_NAME[c.suit])} ${t(RANK_NAME[c.rank])}`).join(' · ')}
            </p>
          )}
        </div>
      </section>

      {error && <p className={styles.error}>{t(error)}</p>}
      {data && (
        <div className={`${adv.results} ${loading ? adv.dim : ''}`}>
          <p className={styles.muted}>
            {t('{n} leosztás felel meg a szűrőnek', { n: data.matched })}
            {data.skippedNoCards > 0 && ` · ${t('{n} kihagyva (nincs róla lapadat, vagy a szűrt lap ott nem értelmezhető — pl. adu adu nélküli bemondásban)', { n: data.skippedNoCards })}`}
          </p>

          <section className={adv.tiles}>
            {[['declarer', t('Felvevőként')], ['defender', t('Védőként')]].map(([r, label]) => {
              const x = data.roles[r]
              return (
                <div key={r} className={styles.tile}>
                  <span className={styles.tileLabel}>{label} — {t('nyert')}</span>
                  <span className={styles.tileValue}>{pct(x.won, x.n) ?? '—'}{x.n ? '%' : ''}</span>
                  <span className={adv.tileSub}>
                    {x.won} {t('nyert')} · {x.lost} {t('vesztett')}{x.empty ? ` · ${x.empty} ${t('üres')}` : ''} · <span className={signClass(x.points, styles)}>{fmtSigned(x.points)} {t('pont')}</span>
                  </span>
                </div>
              )
            })}
          </section>

          <section className={styles.panel}>
            <h2>{t('Bemondások szerint')}</h2>
            <StatTable rows={data.byContract} />
          </section>

          <section className={styles.panel}>
            <h2>{t('Mondások szerint')}</h2>
            <StatTable rows={data.bySaying} />
            <p className={styles.note}>{t('Egy bemondás több mondásból állhat (pl. Ulti + Parti) — itt mindegyik külön számít. Védőként „nyert” = a felvevő elbukta.')}</p>
          </section>
        </div>
      )}

      {k && (
        <section className={styles.panel}>
          <h2>{t('Kötelező mondások')}</h2>
          {k.bulis ? (
            <>
              <div className={adv.tiles}>
                <div className={styles.tile}>
                  <span className={styles.tileLabel}>{t('Ulti teljesítve')}</span>
                  <span className={styles.tileValue}>{pct(k.ulti.done, k.bulis)}%</span>
                  <span className={adv.tileSub}>{k.ulti.done} / {k.bulis} buli</span>
                </div>
                <div className={styles.tile}>
                  <span className={styles.tileLabel}>{t('Betli / 40-100 teljesítve')}</span>
                  <span className={styles.tileValue}>{pct(k.betli.done, k.bulis)}%</span>
                  <span className={adv.tileSub}>{k.betli.done} / {k.bulis} buli · {t('betlivel')} {k.betli.viaBetli}, {t('40-100-zal')} {k.betli.via40100}</span>
                </div>
                <div className={styles.tile}>
                  <span className={styles.tileLabel}>{t('Mindkettő')}</span>
                  <span className={styles.tileValue}>{pct(k.both, k.bulis)}%</span>
                  <span className={adv.tileSub}>{k.both} / {k.bulis} buli</span>
                </div>
              </div>
              <table className={styles.table} style={{ marginTop: 12 }}>
                <thead><tr><th>{t('A teljesítő leosztás (felvevőként)')}</th><th className={styles.num}>{t('Nyert')}</th><th className={styles.num}>{t('Vesztett')}</th><th className={styles.num}>{t('Más játszotta le')}</th></tr></thead>
                <tbody>
                  <tr><td>Ulti</td><td className={styles.num}>{k.ulti.won}</td><td className={styles.num}>{k.ulti.lost}</td><td className={styles.num}>{k.ulti.other}</td></tr>
                  <tr><td>Betli / 40-100</td><td className={styles.num}>{k.betli.won}</td><td className={styles.num}>{k.betli.lost}</td><td className={styles.num}>{k.betli.other}</td></tr>
                </tbody>
              </table>
              <p className={styles.note}>{t('Lezárt, kötelező mondásos bulik alapján; a fenti szűrők erre nem vonatkoznak. „Más játszotta le”: félkézben bemondtad (ez számít), de teljes kézben valaki überelt.')}</p>
            </>
          ) : <p className={styles.muted}>{t('Még nincs lezárt, kötelező mondásos bulid.')}</p>}
        </section>
      )}
    </div>
  )
}

function StatTable({ rows }) {
  const t = useT()
  if (!rows.length) return <p className={styles.muted}>{t('Nincs a szűrőnek megfelelő leosztás.')}</p>
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>{t('Típus')}</th>
          <th className={styles.num}>{t('Felvevőként')}</th>
          <th className={styles.num}>{t('Pont')}</th>
          <th className={styles.num}>{t('Védőként')}</th>
          <th className={styles.num}>{t('Pont')}</th>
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
