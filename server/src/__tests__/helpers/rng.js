// Seeded randomness for tests.
//
// The engine shuffles with Math.random (deck.js) and seats players with it
// (randomizeSeating), so tests make it deterministic by swapping Math.random
// for a seeded generator for the duration of a call — no production change.

// mulberry32: tiny, fast, good enough for card games. Returns floats in [0, 1).
function seededRandom(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Run fn with Math.random replaced by `rng` (a () => float function), then put
// the real one back — even if fn throws. Works for sync and async fn.
function withRandom(rng, fn) {
  const real = Math.random
  Math.random = rng
  let out
  try {
    out = fn()
  } catch (err) {
    Math.random = real
    throw err
  }
  if (out && typeof out.then === 'function') return out.finally(() => { Math.random = real })
  Math.random = real
  return out
}

// Replace Math.random for the rest of this test file (sockets: the server
// shuffles inside event handlers, outside any withRandom call). Returns a
// restore function.
function seedMathRandom(seed) {
  const real = Math.random
  Math.random = seededRandom(seed)
  return () => { Math.random = real }
}

// Helpers on top of an rng.
const pick = (rng, list) => list[Math.floor(rng() * list.length)]
function sample(rng, list, n) {
  const copy = [...list]
  const out = []
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0])
  return out
}
// A random subset (each element kept with probability p).
const subset = (rng, list, p = 0.5) => list.filter(() => rng() < p)

module.exports = { seededRandom, withRandom, seedMathRandom, pick, sample, subset }
