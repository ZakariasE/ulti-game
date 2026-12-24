import Head from 'next/head'
import { useEffect, useRef } from 'react'
import { useRouter } from 'next/router'
import { useSocket } from '../../context/SocketContext'
import { useGame } from '../../context/GameContext'
import { seatTokenKey } from '../../lib/socket'
import WaitingRoom from '../../components/lobby/WaitingRoom'
import GameTable from '../../components/game/GameTable'
import DrawScreen from '../../components/game/DrawScreen'
import { tr } from '../../lib/i18n'

export default function GamePage() {
  const router = useRouter()
  const { roomCode } = router.query
  const { socket, emit } = useSocket()
  const { state, dispatch } = useGame()

  const inRoom = useRef(false)
  inRoom.current = state.roomCode === roomCode

  // Register all server → client events
  useEffect(() => {
    if (!socket || !roomCode) return

    // Reclaim our seat (seat token for this tab, or our account) and get the
    // whole current state — on a refresh, and after every reconnect.
    const rejoin = () => emit('room:rejoin', { roomCode, token: sessionStorage.getItem(seatTokenKey(roomCode)) })
    if (!inRoom.current) rejoin()
    const onReconnect = () => { if (inRoom.current) rejoin() }
    socket.on('connect', onReconnect)

    const handlers = {
      'room:rejoined':     (d) => {
        sessionStorage.setItem(seatTokenKey(d.roomCode), d.seatToken)
        dispatch({ type: 'RESYNC', snapshot: d })
      },
      // Not a player here (or the room is gone) → lobby with the code filled in.
      'room:rejoinFailed': () => router.push(`/?join=${roomCode}`),
      'room:replaced':     () => dispatch({ type: 'ERROR', message: tr('A játék egy másik ablakban folytatódik') }),
      'room:playerJoined': (d) => dispatch({ type: 'ROOM_PLAYER_JOINED', ...d }),
      'chat:message':      (m) => dispatch({ type: 'CHAT_MESSAGE', message: m }),
      'game:started':      (d) => dispatch({ type: 'GAME_STARTED', ...d }),
      'hand:dealt':        (d) => dispatch({ type: 'HAND_DEALT', ...d }),
      'talon:held':        (d) => dispatch({ type: 'TALON_HELD', ...d }),
      'bid:state':         (d) => dispatch({ type: 'BID_STATE', ...d }),
      'felkezes:redeal':   (d) => dispatch({ type: 'FELKEZES_REDEAL', ...d }),
      'bid:resolved':      (d) => dispatch({ type: 'BID_RESOLVED', ...d }),
      'talon:info':        (d) => dispatch({ type: 'TALON_INFO', cards: d.cards }),
      'sitter:hand':       (d) => dispatch({ type: 'SITTER_HAND', ...d }),
      'hand:visibility':   (d) => dispatch({ type: 'HAND_VISIBILITY', visibility: d }),
      'declarer:trump':    (d) => dispatch({ type: 'DECLARER_TRUMP', ...d }),
      'declarer:marriages':(d) => dispatch({ type: 'DECLARER_MARRIAGES', ...d }),
      'marriage:announced':(d) => dispatch({ type: 'MARRIAGE_ANNOUNCED', ...d }),
      'kontra:updated':    (d) => dispatch({ type: 'KONTRA_UPDATED', ...d }),
      'kontra:nego':       (d) => dispatch({ type: 'KONTRA_NEGO', ...d }),
      'table:settings':    (d) => dispatch({ type: 'TABLE_SETTINGS', ...d }),
      'talon:taken':       (d) => dispatch({ type: 'TALON_TAKEN', ...d }),
      'game:closed':       (d) => dispatch({ type: 'GAME_CLOSED', ...d }),
      'game:left':         () => {
        sessionStorage.removeItem(seatTokenKey(roomCode))
        dispatch({ type: 'LEFT_GAME' })
        router.push('/')
      },
      'kontra:mehet':      (d) => dispatch({ type: 'KONTRA_MEHET', ...d }),
      'declarer:revealed': (d) => dispatch({ type: 'DECLARER_REVEALED', ...d }),
      'hands:revealed':    (d) => dispatch({ type: 'HANDS_REVEALED', ...d }),
      'felkezes:reveal':   (d) => dispatch({ type: 'FELKEZES_REVEAL', ...d }),
      'claim:pending':     (d) => dispatch({ type: 'CLAIM_PENDING', ...d }),
      'claim:result':      (d) => dispatch({ type: 'CLAIM_RESULT', ...d }),
      'concede:pending':   (d) => dispatch({ type: 'CONCEDE_PENDING', ...d }),
      'concede:cancelled': (d) => dispatch({ type: 'CONCEDE_CANCELLED', ...d }),
      'play:turnStart':    (d) => dispatch({ type: 'PLAY_TURN_START', ...d }),
      'card:played':       (d) => dispatch({ type: 'CARD_PLAYED', ...d }),
      'trick:completed':   (d) => dispatch({ type: 'TRICK_COMPLETED', ...d }),
      'round:completed':   (d) => dispatch({ type: 'ROUND_COMPLETED', ...d }),
      'buli:completed':    (d) => dispatch({ type: 'BULI_COMPLETED', ...d }),
      'round:ready':       (d) => dispatch({ type: 'ROUND_READY', ...d }),
      'game:error':        (d) => dispatch({ type: 'ERROR', message: d.message }),
      'room:error':        (d) => dispatch({ type: 'ERROR', message: d.message }),
    }

    for (const [event, handler] of Object.entries(handlers)) {
      socket.on(event, handler)
    }

    return () => {
      socket.off('connect', onReconnect)
      for (const event of Object.keys(handlers)) socket.off(event)
    }
  }, [socket, roomCode])

  if (!roomCode) return null

  return (
    <>
      <Head><title>Ulti — {roomCode}</title></Head>
      {state.phase === 'LOBBY' ? (
        <WaitingRoom roomCode={roomCode} />
      ) : (
        <GameTable roomCode={roomCode} />
      )}
      {state.draw && <DrawScreen />}
    </>
  )
}
