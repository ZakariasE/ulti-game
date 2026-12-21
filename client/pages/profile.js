import Head from 'next/head'
import Link from 'next/link'
import { Fragment, useEffect, useState } from 'react'
import { useSocket } from '../context/SocketContext'
import MoneyChart from '../components/profile/MoneyChart'
import GameDetail from '../components/profile/GameDetail'
import AdvancedStats from '../components/profile/AdvancedStats'
import { fmtSigned, signClass, fmtDate } from '../components/profile/format'
import styles from '../styles/Profile.module.css'

const pct = (won, of) => (of ? `${won}/${of} (${Math.round((won / of) * 100)}%)` : '—')

export default function Profile() {
  const { user, connected, request } = useSocket()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null) // expanded game id
  const [tab, setTab] = useState('overview') // 'overview' | 'advanced'

  useEffect(() => {
    if (!connected || !user) return
    request('profile:get', {}).then(setData, (e) => setError(e.message))
  }, [connected, user])

  return (
    <>
      <Head><title>Ulti — Profil</title></Head>
      <div className={styles.page}>
        <header className={styles.header}>
          <Link href="/" className={styles.back}>← Vissza a lobbiba</Link>
          <h1>{user ? user.username : 'Profil'}</h1>
        </header>

        {user === null && (
          <div className={styles.panel}><p>A statisztikákhoz jelentkezz be a <Link href="/" className={styles.link}>lobbiban</Link>.</p></div>
        )}
        {error && <div className={styles.panel}><p className={styles.error}>{error}</p></div>}
        {user && !data && !error && <p className={styles.muted}>Betöltés…</p>}

        {data && (
          <nav className={styles.tabs} role="tablist">
            <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? styles.tabOn : ''} onClick={() => setTab('overview')}>Áttekintés</button>
            <button role="tab" aria-selected={tab === 'advanced'} className={tab === 'advanced' ? styles.tabOn : ''} onClick={() => setTab('advanced')}>Részletes statisztika</button>
          </nav>
        )}

        {data && tab === 'advanced' && <AdvancedStats />}

        {data && tab === 'overview' && (
          <>
            <section className={styles.tiles}>
              <Tile label="Egyenleg" value={fmtSigned(data.totals.money)} cls={signClass(data.totals.money, styles)} big />
              <Tile label="Nettó pont" value={fmtSigned(data.totals.points)} cls={signClass(data.totals.points, styles)} />
              <Tile label="Játszmák" value={data.totals.games} />
              <Tile label="Bulik" value={data.totals.bulis} />
              <Tile label="Leosztások" value={data.totals.hands} />
              <Tile label="Felvevőként nyert" value={pct(data.totals.declaredWon, data.totals.declared)} />
            </section>

            {data.timeline.length > 0 && (
              <section className={styles.panel}>
                <h2>Egyenleg alakulása</h2>
                <MoneyChart timeline={data.timeline} />
              </section>
            )}

            <section className={styles.panel}>
              <h2>Ellenfelek</h2>
              {data.opponents.length ? (
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Ellenfél</th>
                      <th className={styles.num}>Játszma</th>
                      <th className={styles.num}>Leosztás</th>
                      <th className={styles.num}>Te felvevőként</th>
                      <th className={styles.num}>Ő felvevőként</th>
                      <th className={styles.num}>Pont</th>
                      <th className={styles.num}>Pénz</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.opponents.map((o) => (
                      <tr key={o.key} className={o.key === 'guests' ? styles.guestRow : ''}>
                        <td>{o.name}</td>
                        <td className={styles.num}>{o.games}</td>
                        <td className={styles.num}>{o.hands}</td>
                        <td className={styles.num}>{pct(o.myWon, o.myDeclared)}</td>
                        <td className={styles.num}>{o.key === 'guests' ? '—' : pct(o.theirWon, o.theirDeclared)}</td>
                        <td className={`${styles.num} ${signClass(o.points, styles)}`}>{fmtSigned(o.points)}</td>
                        <td className={`${styles.num} ${signClass(o.money, styles)}`}>{fmtSigned(o.money)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className={styles.muted}>Még nincs rögzített játszmád.</p>}
              <p className={styles.note}>Pont és pénz: amit tőlük nyertél (+) vagy nekik fizettél (−). A vendégek egy sorban szerepelnek.</p>
            </section>

            <section className={styles.panel}>
              <h2>Játszmák</h2>
              {data.games.length ? (
                <table className={`${styles.table} ${styles.games}`}>
                  <thead>
                    <tr>
                      <th>Dátum</th><th>Játékosok</th><th>Típus</th>
                      <th className={styles.num}>Tét</th><th className={styles.num}>Pont</th><th className={styles.num}>Pénz</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.games.map((g) => (
                      <Fragment key={g.id}>
                        <tr className={styles.clickable} onClick={() => setOpen(open === g.id ? null : g.id)}>
                          <td>{fmtDate(g.lastAt)}</td>
                          <td>{g.players.map((p, i) => (
                            <span key={i} className={p.me ? styles.me : p.guest ? styles.guest : ''}>{i ? ', ' : ''}{p.name}</span>
                          ))}</td>
                          <td>{g.buli ? `buli · ${g.bulis} lezárt` : `${g.hands} leosztás`}</td>
                          <td className={styles.num}>{g.stake}</td>
                          <td className={`${styles.num} ${signClass(g.points, styles)}`}>{fmtSigned(g.points)}</td>
                          <td className={`${styles.num} ${signClass(g.money, styles)}`}>{fmtSigned(g.money)}</td>
                        </tr>
                        {open === g.id && (
                          <tr className={styles.detailRow}><td colSpan={6}><GameDetail gameId={g.id} /></td></tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              ) : <p className={styles.muted}>Még nincs rögzített játszmád. A buliban játszott leosztások a buli végén kerülnek ide.</p>}
            </section>
          </>
        )}
      </div>
    </>
  )
}

function Tile({ label, value, cls = '', big = false }) {
  return (
    <div className={`${styles.tile} ${big ? styles.tileBig : ''}`}>
      <span className={styles.tileLabel}>{label}</span>
      <span className={`${styles.tileValue} ${cls}`}>{value}</span>
    </div>
  )
}
