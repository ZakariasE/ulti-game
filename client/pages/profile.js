import Head from 'next/head'
import Link from 'next/link'
import { Fragment, useEffect, useState } from 'react'
import { useSocket } from '../context/SocketContext'
import MoneyChart from '../components/profile/MoneyChart'
import GameDetail from '../components/profile/GameDetail'
import AdvancedStats from '../components/profile/AdvancedStats'
import CustomSounds from '../components/profile/CustomSounds'
import { fmtSigned, signClass, fmtDate } from '../components/profile/format'
import { CURRENCIES, DEFAULT_CURRENCY, fmtMoney } from '../lib/currency'
import styles from '../styles/Profile.module.css'
import { useT } from '../lib/i18n'

const pct = (won, of) => (of ? `${won}/${of} (${Math.round((won / of) * 100)}%)` : '—')

export default function Profile() {
  const t = useT()
  const { user, connected, request, updateSettings } = useSocket()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null) // expanded game id
  const [tab, setTab] = useState('overview') // 'overview' | 'advanced' | 'sounds'
  // Display currency for money totals (remembered per browser).
  const [currency, setCurrencyState] = useState(null)
  useEffect(() => {
    const saved = localStorage.getItem('ulti:currency')
    setCurrencyState(CURRENCIES.includes(saved) ? saved : DEFAULT_CURRENCY)
  }, [])
  const setCurrency = (c) => { localStorage.setItem('ulti:currency', c); setCurrencyState(c) }

  useEffect(() => {
    if (!connected || !user || !currency) return
    request('profile:get', { currency }).then(setData, (e) => setError(e.message))
  }, [connected, user, currency])
  const cur = data?.totals?.currency || currency || DEFAULT_CURRENCY
  const money = (v) => fmtMoney(v, cur, { signed: true })
  const otherCurrencies = data ? Object.entries(data.totals.byCurrency || {}).filter(([, v]) => v) : []

  return (
    <>
      <Head><title>{`Ulti — ${t('Profil')}`}</title></Head>
      <div className={styles.page}>
        <header className={styles.header}>
          <Link href="/" className={styles.back}>← {t('Vissza a lobbiba')}</Link>
          <h1>{user ? user.username : t('Profil')}</h1>
        </header>

        {user === null && (
          <div className={styles.panel}><p>{t('A statisztikákhoz jelentkezz be a')} <Link href="/" className={styles.link}>{t('lobbiban')}</Link>.</p></div>
        )}
        {error && <div className={styles.panel}><p className={styles.error}>{t(error)}</p></div>}
        {user && !data && !error && <p className={styles.muted}>{t('Betöltés…')}</p>}

        {user && (
          <section className={styles.panel}>
            <h2>{t('Beállítások')}</h2>
            <label className={styles.setting}>
              <input type="checkbox" checked={!!user.hideHand}
                onChange={(e) => updateSettings({ hideHand: e.target.checked }).catch((err) => setError(err.message))} />
              {t('Lapjaim elrejtése a kimaradó osztó elől (4 fő)')}
            </label>
            <p className={styles.muted}>{t('Alapértelmezés minden leosztásra; az asztalnál leosztásonként felülbírálhatod.')}</p>
          </section>
        )}

        {data && (
          <nav className={styles.tabs} role="tablist">
            <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? styles.tabOn : ''} onClick={() => setTab('overview')}>{t('Áttekintés')}</button>
            <button role="tab" aria-selected={tab === 'advanced'} className={tab === 'advanced' ? styles.tabOn : ''} onClick={() => setTab('advanced')}>{t('Részletes statisztika')}</button>
            <button role="tab" aria-selected={tab === 'sounds'} className={tab === 'sounds' ? styles.tabOn : ''} onClick={() => setTab('sounds')}>{t('Saját hangok')}</button>
            {tab === 'overview' && (
              <label className={styles.curPick}>{t('Pénznem')}
                <select value={cur} onChange={(e) => setCurrency(e.target.value)}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            )}
          </nav>
        )}

        {data && tab === 'advanced' && <AdvancedStats currency={cur} />}
        {data && tab === 'sounds' && <CustomSounds userId={user.id} />}

        {data && tab === 'overview' && (
          <>
            <section className={styles.tiles}>
              <Tile label={t('Egyenleg')} value={money(data.totals.money)} cls={signClass(data.totals.money, styles)} big
                sub={(otherCurrencies.length > 1 || (otherCurrencies.length === 1 && otherCurrencies[0][0] !== cur))
                  ? `${otherCurrencies.map(([c, v]) => fmtMoney(v, c, { signed: true })).join(' · ')} — ${t('átváltva a buli végén érvényes árfolyamon')}`
                  : null} />
              <Tile label={t('Nettó pont')} value={fmtSigned(data.totals.points)} cls={signClass(data.totals.points, styles)} />
              <Tile label={t('Játszmák')} value={data.totals.games} />
              <Tile label={t('Bulik')} value={data.totals.bulis} />
              <Tile label={t('Leosztások')} value={data.totals.hands} />
              <Tile label={t('Felvevőként nyert')} value={pct(data.totals.declaredWon, data.totals.declared)} />
            </section>

            {data.timeline.length > 0 && (
              <section className={styles.panel}>
                <h2>{t('Egyenleg alakulása')}</h2>
                <MoneyChart timeline={data.timeline} currency={cur} />
              </section>
            )}

            <section className={styles.panel}>
              <h2>{t('Ellenfeleid')}</h2>
              {data.opponents.length ? (
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>{t('Ellenfél')}</th>
                      <th className={styles.num}>{t('Játszma')}</th>
                      <th className={styles.num}>{t('Leosztás')}</th>
                      <th className={styles.num}>{t('Te felvevőként')}</th>
                      <th className={styles.num}>{t('Ő felvevőként')}</th>
                      <th className={styles.num}>{t('Pont')}</th>
                      <th className={styles.num}>{t('Pénz')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.opponents.map((o) => (
                      <tr key={o.key} className={o.key === 'guests' ? styles.guestRow : ''}>
                        <td>{o.key === 'guests' ? t('Vendégek') : o.name}</td>
                        <td className={styles.num}>{o.games}</td>
                        <td className={styles.num}>{o.hands}</td>
                        <td className={styles.num}>{pct(o.myWon, o.myDeclared)}</td>
                        <td className={styles.num}>{o.key === 'guests' ? '—' : pct(o.theirWon, o.theirDeclared)}</td>
                        <td className={`${styles.num} ${signClass(o.points, styles)}`}>{fmtSigned(o.points)}</td>
                        <td className={`${styles.num} ${signClass(o.money, styles)}`}>{money(o.money)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className={styles.muted}>{t('Még nincs rögzített játszmád.')}</p>}
              <p className={styles.note}>{t('Pont és pénz: amit tőlük nyertél (+) vagy nekik fizettél (−). A vendégek egy sorban szerepelnek.')}</p>
            </section>

            <section className={styles.panel}>
              <h2>{t('Játszmák')}</h2>
              {data.games.length ? (
                <table className={`${styles.table} ${styles.games}`}>
                  <thead>
                    <tr>
                      <th>{t('Dátum')}</th><th>{t('Játékosok')}</th><th>{t('Típus')}</th>
                      <th className={styles.num}>{t('Tét')}</th><th className={styles.num}>{t('Pont')}</th><th className={styles.num}>{t('Pénz')}</th>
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
                          <td>{g.buli ? t('buli · {n} lezárt', { n: g.bulis }) : t('{n} leosztás', { n: g.hands })}</td>
                          <td className={styles.num}>{fmtMoney(g.stake, g.currency || DEFAULT_CURRENCY)}</td>
                          <td className={`${styles.num} ${signClass(g.points, styles)}`}>{fmtSigned(g.points)}</td>
                          <td className={`${styles.num} ${signClass(g.money, styles)}`} title={g.currency && g.currency !== cur ? money(g.moneyConv) : undefined}>{fmtMoney(g.money, g.currency || DEFAULT_CURRENCY, { signed: true })}</td>
                        </tr>
                        {open === g.id && (
                          <tr className={styles.detailRow}><td colSpan={6}><GameDetail gameId={g.id} /></td></tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              ) : <p className={styles.muted}>{t('Még nincs rögzített játszmád. A buliban játszott leosztások a buli végén kerülnek ide.')}</p>}
            </section>
          </>
        )}
      </div>
    </>
  )
}

function Tile({ label, value, cls = '', big = false, sub = null }) {
  return (
    <div className={`${styles.tile} ${big ? styles.tileBig : ''}`}>
      <span className={styles.tileLabel}>{label}</span>
      <span className={`${styles.tileValue} ${cls}`}>{value}</span>
      {sub && <span className={styles.tileSub}>{sub}</span>}
    </div>
  )
}
