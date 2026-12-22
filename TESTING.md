# Testing

The server has a test suite on Node's built-in runner (`node:test` +
`node:assert`) — no test framework to install. It needs no network and no
database server: accounts and statistics run on an in-memory PGlite.

```sh
npm ci
npm test                              # from the repo root (= the server workspace)
cd server && node --test src/game/__tests__/scoring.test.js   # one file
node --test --test-name-pattern="betli" "src/**/__tests__/*.test.js"
SIM_HANDS=20000 SIM_SEED=7 npm test   # a longer random simulation
```

`npm test` runs every `server/src/**/__tests__/*.test.js` file, in parallel.
The client is checked with `cd client && npx next build`.

## Where things are

| Folder | What |
| --- | --- |
| `server/src/game/__tests__/` | rules, bidding, kontra, scoring, whole hands (`playthrough`), random `simulation`, currency, and `bugs.test.js` |
| `server/src/socket/__tests__/` | over a real socket.io server: auth & seat authorisation, information leaks, play / buli / reconnect |
| `server/src/stats/__tests__/` | the statistics recorder, profile, advanced stats, exchange rates |
| `server/src/__tests__/` | accounts (`auth.js`), and `helpers/` shared by all of the above |

Add a test next to the code it covers, in that folder's `__tests__/`, named
`something.test.js`.

## Writing a hand with the helpers

`helpers/table.js` drives the real engine (`game/GameState.js`). Players are
`a`, `b`, `c` (and `d`); by default the last seat deals, so `a` bids and leads
first, and with four players `d` sits the first hand out.

```js
const T = require('../../__tests__/helpers/table')
const { G, C } = T

test('piros ulti, played out', () => {
  const s = T.newGame()                       // options: T.newGame({ players: 4, options: { felkezes: true } })
  T.deal(s, {                                 // a stacked deck: list the cards that matter,
    a: 'piros_asz piros_10 piros_kiraly piros_felso piros_also piros_9 piros_8 piros_7 makk_asz makk_10',
    talon: 'zold_7 zold_8',                   //   the rest is filled in (seeded)
  })
  T.declare(s, C.ulti({ red: true }))         // a puts the talon back, declares; the others pass
  T.play(s, 'piros_asz')                      // cards are played by whoever holds them
  T.mehet(s)                                  // close the post-trick-1 kontra talk, if any
  T.playOut(s)                                // the rest: first legal card each time
  assert.equal(s.roundResult.components.find((c) => c.key === 'ulti').won, true)
})
```

- **Cards** are ids `suit_rank`: suits `makk zold piros tok`, ranks
  `asz kiraly felso also 10 9 8 7`. A typo throws.
- **Contracts**: `C.parti()`, `C.ulti()`, `C.fourAces()`, `C.fortyHundred()`,
  `C.twentyHundred()`, `C.durchmars({ open: true })`,
  `C.trump(['ulti', 'four_aces'], { red: true })`, `C.betli()`, `C.redBetli()`,
  `C.openBetli()`, `C.ntDurchmars()`, `C.openDurchmars()`. In félkez, name the
  trump: `C.ulti({ suit: 'zold' })`.
- **Bidding step by step**: `T.bid(s, ['discard', 'talon'], ['declare', C.parti()], 'rob', ['discard', 'talon'], ['declare', C.betli()], 'pass', 'pass', 'pass')` —
  each action is taken by whoever is due. Félkez: `T.felkezDeclare(s, C.parti({ suit: 'tok' }), { hozam: ['ulti'] })`.
- **Play options**: `T.play(s, 'zold_asz', { trump: 'tok', marriages: { a: ['tok'] }, kontra: { b: ['parti'] } })`.
- **Who is due**: `T.bidder(s)`, `T.toPlay(s)`, `T.holder(s, 'piros_7')`, `T.handIds(s, 'a')`.
- **Random but reproducible**: `T.dealSeeded(s, 42)`; `helpers/rng.js` has
  `seededRandom`, `withRandom(rng, fn)` (the engine shuffles with
  `Math.random`) and `seedMathRandom(seed)` for socket tests.
- **Scoring only**: `scoring.test.js` calls `calculateRoundScore` with
  synthetic tricks — quicker than playing a hand when only the arithmetic matters.

## Over the wire

`helpers/sockets.js` starts the real server (`src/index.js`) on a free port
with one socket.io client per seat:

```js
let srv
test.before(async () => { seedMathRandom(1); srv = await S.startServer() })
test.after(() => srv.close())

test('a hand', async () => {
  const t = await S.table(srv, 3)               // 3 clients seated, game started
  await S.act(t, S.bidderId(t.state), 'bid:discard', { cardIds: t.state.talonInHand.cardIds })
  await S.playHand(t, { contract: C.parti() })  // the whole hand, cards from each player's play:turnStart
  await S.nextHand(t)
})
```

`t.state` is the server's own game state, `t.pid.a` the first client's player
id, `c.events` every event a client received. `S.refused(t, client, event)`
expects a `game:error` and an unchanged state. The 2-second trick pause is
skipped in tests.

## The simulation and the invariants

`simulation.test.js` plays ~2400 random hands (3/4 players, base game,
félkez, buli, kötelező): every player picks at random among the moves the
rules allow (`helpers/agent.js`). After every move it checks
(`checkInvariants`): all 32 cards present exactly once; the right player is
due and has a legal card; the sitter holds nothing; a refused move leaves the
state exactly as it was. After every hand: deltas and running scores sum to
zero. A failure names the configuration and the seed; rerun with `SIM_SEED`.

## Known bugs

`bugs.test.js` (and one test in `socket/__tests__/leaks.test.js`) assert the
correct behaviour for bugs that are not fixed yet. They are marked `todo`, so
they are reported (`⚠`) but do not fail the run. When you fix one, it starts
passing — then remove its `todo`.
