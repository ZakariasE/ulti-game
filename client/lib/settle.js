// Fewest payments that settle a set of net balances (positive = is owed,
// negative = owes; must sum to 0).
//
// The minimum number of payments is (players with a non-zero balance) minus
// (the most groups they can be split into that each sum to zero): a group of k
// settles in k−1 payments, and no fewer is possible. With at most a handful of
// players we simply try every split, then settle each group by matching the
// biggest debtor with the biggest creditor.
//
// balances: { id: number }  →  [{ from, to, amount }]
const EPS = 1e-6

export function settle(balances) {
  const ids = Object.keys(balances).filter((id) => Math.abs(balances[id]) > EPS)
  const groups = bestSplit(ids, balances)
  const out = []
  for (const g of groups) out.push(...settleGroup(g, balances))
  return out
}

// The split of `ids` into the largest number of zero-sum groups.
function bestSplit(ids, bal) {
  if (ids.length === 0) return []
  const [first, ...rest] = ids
  let best = null
  // The group containing `first`: try every subset of the rest alongside it,
  // keeping those that sum to zero, and recurse on what's left.
  const m = rest.length
  for (let mask = 0; mask < 1 << m; mask++) {
    const group = [first]
    const left = []
    rest.forEach((id, i) => ((mask >> i) & 1 ? group : left).push(id))
    const sum = group.reduce((s, id) => s + bal[id], 0)
    if (Math.abs(sum) > EPS) continue
    const split = [group, ...bestSplit(left, bal)]
    if (!best || split.length > best.length) best = split
  }
  return best || [ids] // unreachable when the balances sum to 0
}

function settleGroup(ids, bal) {
  const left = Object.fromEntries(ids.map((id) => [id, bal[id]]))
  const out = []
  for (;;) {
    const open = ids.filter((id) => Math.abs(left[id]) > EPS)
    if (open.length < 2) break
    const debtor = open.reduce((a, b) => (left[b] < left[a] ? b : a))
    const creditor = open.reduce((a, b) => (left[b] > left[a] ? b : a))
    const amount = Math.min(-left[debtor], left[creditor])
    out.push({ from: debtor, to: creditor, amount })
    left[debtor] += amount
    left[creditor] -= amount
  }
  return out
}
