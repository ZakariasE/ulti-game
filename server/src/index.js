const express = require('express')
const http = require('http')
const { Server } = require('socket.io')
const { registerHandlers } = require('./socket/handlers')
const { registerAccountHandlers } = require('./socket/accountHandlers')
const auth = require('./auth')
const db = require('./db')
const sounds = require('./sounds')

const app = express()
const server = http.createServer(app)

// In development, accept any localhost origin (Next.js may pick 3000, 3001, 3002...).
// In production, lock down to CLIENT_URL.
const corsOrigin = process.env.CLIENT_URL
  ? process.env.CLIENT_URL
  : (origin, callback) => {
      if (!origin || /^https?:\/\/localhost:\d+$/.test(origin)) {
        callback(null, true)
      } else {
        callback(new Error('Not allowed by CORS'))
      }
    }

// Health check — Render (and other hosts) ping this to confirm the server is up.
app.get('/', (req, res) => res.status(200).send('Ulti server OK'))

// A player's custom announcement clip. The URL carries ?v=<upload time>, so
// each version can be cached for good.
app.get('/sounds/:userId/:key', async (req, res) => {
  try {
    const clip = await sounds.get(Number(req.params.userId), req.params.key)
    if (!clip) return res.status(404).end()
    res.set('Content-Type', clip.mime)
    res.set('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache')
    res.send(Buffer.from(clip.data))
  } catch (err) {
    console.error('[sounds]', err)
    res.status(500).end()
  }
})

const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST'],
  },
  // Room for a 1 MB custom sound upload (sound:upload) plus framing.
  maxHttpBufferSize: 1.5e6,
})

// Signed-in players send their session token in the handshake; a bad or
// expired token just connects as a guest.
io.use(async (socket, next) => {
  try {
    socket.data.user = await auth.userFromToken(socket.handshake.auth && socket.handshake.auth.token)
  } catch (err) {
    console.error('[auth] handshake', err)
    socket.data.user = null
  }
  next()
})

io.on('connection', (socket) => {
  console.log(`[connect] ${socket.id}${socket.data.user ? ` (${socket.data.user.username})` : ''}`)
  socket.emit('auth:state', { user: socket.data.user || null })
  registerAccountHandlers(io, socket)
  registerHandlers(io, socket)
  socket.on('disconnect', () => console.log(`[disconnect] ${socket.id}`))
})

// Set up the schema at boot (also awaited lazily by every query).
db.init().catch((err) => console.error('[db] init failed', err))

const PORT = process.env.PORT || 3001
server.listen(PORT, () => console.log(`Server running on port ${PORT}`))
