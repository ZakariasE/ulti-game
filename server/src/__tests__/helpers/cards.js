// Card helpers. Card ids are `${suit}_${rank}` exactly as the engine uses them:
// suits makk | zold | piros | tok, ranks asz | kiraly | felso | also | 10 | 9 | 8 | 7.
const { createDeck, SUITS, RANKS } = require('../../game/deck')

const ALL_IDS = createDeck().map((c) => c.id)

// 'makk_asz' → { id, suit, rank }. Throws on a typo so a test can't silently
// use a card that doesn't exist.
function card(id) {
  if (!ALL_IDS.includes(id)) throw new Error(`No such card: ${id}`)
  const [suit, rank] = id.split('_')
  return { id, suit, rank }
}

// 'makk_asz zold_7' or ['makk_asz', 'zold_7'] → array of ids (validated).
function ids(spec) {
  const list = Array.isArray(spec) ? spec : String(spec).trim().split(/\s+/).filter(Boolean)
  list.forEach(card)
  return list
}

const cards = (spec) => ids(spec).map(card)

// Every card of one suit, high → low in trump order.
const suit = (s) => ['asz', '10', 'kiraly', 'felso', 'also', '9', '8', '7'].map((r) => `${s}_${r}`)

module.exports = { ALL_IDS, SUITS, RANKS, card, cards, ids, suit }
