const { randomInt } = require('crypto')

const SUITS = ['makk', 'zold', 'piros', 'tok']
const RANKS = ['asz', 'kiraly', 'felso', 'also', '10', '9', '8', '7']

function createDeck() {
  const deck = []
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ id: `${suit}_${rank}`, suit, rank })
    }
  }
  return deck
}

// Fisher–Yates with a cryptographically secure RNG: Math.random's generator
// can in principle be reconstructed from its outputs, which would let someone
// predict deals.
function shuffle(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return deck
}

function deal(shuffledDeck) {
  // 10 cards to each of 3 players, 2 card talon
  const hands = [
    shuffledDeck.slice(0, 10),
    shuffledDeck.slice(10, 20),
    shuffledDeck.slice(20, 30),
  ]
  const talon = shuffledDeck.slice(30, 32)
  return { hands, talon }
}

// Félkezes: 5 cards to each player, the remaining 17 held back for the second
// deal (declarer +7, defenders +5) once the winning bid is known.
function dealFelkezes(shuffledDeck) {
  const hands = [
    shuffledDeck.slice(0, 5),
    shuffledDeck.slice(5, 10),
    shuffledDeck.slice(10, 15),
  ]
  const reserve = shuffledDeck.slice(15) // 17 cards
  return { hands, reserve }
}

module.exports = { SUITS, RANKS, createDeck, shuffle, deal, dealFelkezes }
