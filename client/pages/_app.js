import { Playfair_Display, Inter } from 'next/font/google'
import { SocketProvider } from '../context/SocketContext'
import { GameProvider } from '../context/GameContext'
import { I18nProvider } from '../lib/i18n'
import FloatingCorner from '../components/FloatingCorner'
import '../styles/globals.css'

// latin-ext covers Hungarian ő / ű.
const serif = Playfair_Display({ subsets: ['latin', 'latin-ext'], variable: '--font-playfair', display: 'swap' })
const sans = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-inter', display: 'swap' })

export default function App({ Component, pageProps }) {
  return (
    <div className={`app-fonts ${serif.variable} ${sans.variable}`}>
      <I18nProvider>
        <SocketProvider>
          <GameProvider>
            <Component {...pageProps} />
            <FloatingCorner />
          </GameProvider>
        </SocketProvider>
      </I18nProvider>
    </div>
  )
}
