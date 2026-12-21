import { useRouter } from 'next/router'
import { useGame } from '../context/GameContext'
import CornerMenu from './CornerMenu'

// Rules + language in the top-right corner on every page — except at the game
// table, whose top bar carries its own copy (CornerMenu inline).
export default function FloatingCorner() {
  const router = useRouter()
  const { state } = useGame()
  const atTable = router.pathname === '/game/[roomCode]' && state.roomCode && state.phase !== 'LOBBY'
  if (atTable) return null
  return <CornerMenu />
}
