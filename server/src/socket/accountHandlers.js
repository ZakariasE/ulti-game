// Account events (register / login / logout). The signed-in user lives on
// socket.data.user — set from the handshake token on connect (see index.js) or
// by these handlers — and is what rooms use to link a seat to an account.
const auth = require('../auth')
const profile = require('../stats/profile')
const advanced = require('../stats/advanced')

function registerAccountHandlers(io, socket) {
  socket.on('auth:register', async ({ username, password } = {}, ack) => {
    try {
      const { user, token } = await auth.register(username, password)
      socket.data.user = user
      if (typeof ack === 'function') ack({ user, token })
    } catch (err) {
      if (typeof ack === 'function') ack({ error: _msg(err) })
    }
  })

  socket.on('auth:login', async ({ username, password } = {}, ack) => {
    try {
      const { user, token } = await auth.login(username, password)
      socket.data.user = user
      if (typeof ack === 'function') ack({ user, token })
    } catch (err) {
      if (typeof ack === 'function') ack({ error: _msg(err) })
    }
  })

  // The signed-in player's statistics / one game's details.
  socket.on('profile:get', async (payload, ack) => {
    if (typeof ack !== 'function') return
    if (!socket.data.user) return ack({ error: 'Jelentkezz be a profilodhoz' })
    try {
      ack({ user: socket.data.user, ...(await profile.getProfile(socket.data.user.id, payload && payload.currency)) })
    } catch (err) {
      ack({ error: _msg(err) })
    }
  })

  socket.on('profile:game', async ({ gameId } = {}, ack) => {
    if (typeof ack !== 'function') return
    if (!socket.data.user) return ack({ error: 'Jelentkezz be a profilodhoz' })
    try {
      ack(await profile.getGame(socket.data.user.id, Number(gameId)))
    } catch (err) {
      ack({ error: _msg(err) })
    }
  })

  socket.on('profile:advanced', async (filters = {}, ack) => {
    if (typeof ack !== 'function') return
    if (!socket.data.user) return ack({ error: 'Jelentkezz be a profilodhoz' })
    try {
      ack(await advanced.getAdvanced(socket.data.user.id, filters, filters && filters.currency))
    } catch (err) {
      ack({ error: _msg(err) })
    }
  })

  socket.on('auth:logout', (_payload, ack) => {
    socket.data.user = null
    if (typeof ack === 'function') ack({ ok: true })
  })
}

// Validation errors are user-facing Hungarian text; anything else (DB down…) is not.
function _msg(err) {
  if (err && /^[A-ZÁÉÍÓÖŐÚÜŰ]/.test(err.message) && !/ECONN|relation|syntax/i.test(err.message)) return err.message
  console.error('[auth]', err)
  return 'Szerverhiba — próbáld újra később'
}

module.exports = { registerAccountHandlers }
