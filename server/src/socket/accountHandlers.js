// Account events (register / login / logout). The signed-in user lives on
// socket.data.user — set from the handshake token on connect (see index.js) or
// by these handlers — and is what rooms use to link a seat to an account.
const auth = require('../auth')
const { socketIp } = require('../loginLimiter')
const profile = require('../stats/profile')
const advanced = require('../stats/advanced')
const { applyHideDefault } = require('./handlers')
const sounds = require('../sounds')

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
      const { user, token } = await auth.login(username, password, socketIp(socket))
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

  // Profile settings (signed in): { hideHand } — also applied to seats held now.
  socket.on('profile:settings', async (settings = {}, ack) => {
    if (typeof ack !== 'function') return
    if (!socket.data.user) return ack({ error: 'Jelentkezz be a profilodhoz' })
    try {
      const user = await auth.updateSettings(socket.data.user.id, settings || {})
      // Every connection of this account (other tabs / devices) gets the new settings.
      for (const s of io.sockets.sockets.values()) if (s.data.user && s.data.user.id === user.id) s.data.user = user
      socket.data.user = user
      applyHideDefault(io, user.id, user.hideHand)
      ack({ user })
    } catch (err) {
      ack({ error: _msg(err) })
    }
  })

  // Custom announcement sounds (see sounds.js). Upload/delete need an account;
  // anyone may ask which sounds the players at their table have.
  socket.on('sound:upload', async ({ key, data, duration } = {}, ack) => {
    if (typeof ack !== 'function') return
    if (!socket.data.user) return ack({ error: 'Jelentkezz be a saját hangokhoz' })
    try {
      await sounds.save(socket.data.user.id, key, data, duration)
      ack({ sounds: (await sounds.listFor([socket.data.user.id]))[socket.data.user.id] || {} })
    } catch (err) {
      ack({ error: _msg(err) })
    }
  })

  socket.on('sound:delete', async ({ key } = {}, ack) => {
    if (typeof ack !== 'function') return
    if (!socket.data.user) return ack({ error: 'Jelentkezz be a saját hangokhoz' })
    try {
      await sounds.remove(socket.data.user.id, key)
      ack({ sounds: (await sounds.listFor([socket.data.user.id]))[socket.data.user.id] || {} })
    } catch (err) {
      ack({ error: _msg(err) })
    }
  })

  socket.on('sound:list', async ({ userIds } = {}, ack) => {
    if (typeof ack !== 'function') return
    try {
      ack({ sounds: await sounds.listFor(userIds) })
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
