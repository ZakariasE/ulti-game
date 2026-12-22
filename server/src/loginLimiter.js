// Brakes on password guessing: failed logins are counted over a rolling
// 15-minute window, in memory (a server restart clears them).
//  - the same name from the same address: 5 failures (the main brake);
//  - the same name from anywhere: 20 (an attacker spread over many addresses;
//    kept higher so a stranger can't lock you out of your account cheaply);
//  - the same address across names: 30 (one attacker trying many accounts).
// A blocked attempt is refused before the password is checked. A successful
// login clears that name's count for that address.
const WINDOW_MS = 15 * 60 * 1000
const LIMITS = { nameIp: 5, name: 20, ip: 30 }
const BLOCKED_MSG = 'Túl sok sikertelen belépési kísérlet. Próbáld újra később.'

function createLimiter({ now = () => Date.now(), limits = LIMITS, windowMs = WINDOW_MS } = {}) {
  const fails = new Map() // key → [timestamps]

  const recent = (key) => {
    const cutoff = now() - windowMs
    const list = (fails.get(key) || []).filter((t) => t > cutoff)
    if (list.length) fails.set(key, list)
    else fails.delete(key)
    return list
  }
  const keys = (name, ip) => ({
    nameIp: `n:${name}|${ip}`,
    name: `n:${name}`,
    ip: `i:${ip}`,
  })

  return {
    // Throws if this attempt is over a limit.
    check(name, ip) {
      const k = keys(name, ip)
      for (const kind of Object.keys(limits)) {
        if (recent(k[kind]).length >= limits[kind]) throw new Error(BLOCKED_MSG)
      }
    },
    fail(name, ip) {
      const t = now()
      for (const key of Object.values(keys(name, ip))) fails.set(key, [...recent(key), t])
      if (fails.size > 50000) for (const key of [...fails.keys()]) recent(key) // prune stale entries
    },
    succeed(name, ip) {
      fails.delete(keys(name, ip).nameIp)
    },
  }
}

// The client's address for a socket. Behind Railway's proxy the real address is
// the last x-forwarded-for entry (added by the proxy itself; earlier entries
// can be forged by the client).
function socketIp(socket) {
  const fwd = socket.handshake.headers['x-forwarded-for']
  if (fwd) return String(fwd).split(',').pop().trim()
  return socket.handshake.address || 'unknown'
}

module.exports = { createLimiter, socketIp, BLOCKED_MSG, LIMITS, WINDOW_MS }
