# Ulti Game — Claude Code Notes

## Commit Policy

After every meaningful change, commit and push. Do not batch unrelated changes into one commit. Each commit should be atomic and describe what changed and why.

## Project Overview

A web-based multiplayer implementation of **Ulti**, the Hungarian trick-taking card game, for **3 or 4 players** connected via room codes or an invite link (`/?join=CODE`, no login required).

### 4 players

Same rules; each hand is played by 3. The **dealer sits out** (`state.sittingOutId`) and
the dealer rotates every hand, so the sitter rotates too. **Sitter view:** the sitter may
watch the **three active hands** (never the talon), filtered on the **server** per player
at send time: the host's table option `options.sitterView` (lobby, default on; off = no
cards ever go to the sitter), then each player's hide setting — the profile default
(`users.hide_hand` → `state.hideHandDefault[pid]`, set when an account takes the seat or
changes it via `profile:settings`) overridden by this hand's toggle (`hand:hide {hidden}` →
`state.hideHandThisHand`, reset in `prepareNextRound`). `isHandHidden` / `sitterView` /
`handVisibilityFor` in `GameState.js`; `_sendSitterView` emits `sitter:hand {playerId,
hand|null, hidden}` to the sitter only (from `_sendHand` and on every toggle), and
`hand:visibility {hidden, byDefault}|null` tells each active player whether the dealer sees
them. Resync: `revealedHands` (visible only) + `sitterHidden` + `myHandVisibility`. Client:
hidden hands stay card backs tagged *elrejtette a lapjait*; `HandVisibility` (under my
seat) shows the state + *Elrejtem / Megmutatom*. Rule reveals (terített, bemutatott ulti,
claim) still show cards to everyone. Tests: `server/src/game/__tests__/sitterView.test.js`
(real socket.io clients; checks every event for card ids). Scores/buli/kötelező/premium cover
all 4 players (premium: +P 1st, −P last, middle 0). **Buli length auto** (lobby field left
blank → `handsPerBuli: null`): **18** hands with 3 players, **24** with 4 (resolved at
`game:start` / `startBuli`).

Engine: every hand assigns `p.handSeat` (0..2, anticlockwise from the player after the
dealer; `null` for the sitter; with 3 players `handSeat === seatIndex`) and
`state.handDealerSeat` in `_assignHandSeats` (called by `applyDeal`). **All bidding and
trick seat math uses `handSeat` and `HAND_N` (3), never `seatIndex` / `players.length`**;
`_handPlayers(state)` lists the hand's players. `seatIndex` is the real table seat (dealer
rotation, draw screen, opponent layout). Client: opponents render clockwise from me
(prev / across / next); the sitter is tagged *oszt — kimarad* and has no action bars.

---

## Base Game Rules

The core 3-player game (all house-rule options off). Edit this section whenever rules change; house-rule variants are in the **House Rules** section below.

### Deck

32-card Hungarian Tell pattern deck. Four suits:
- **Makk** (Acorns)
- **Zöld** (Leaves)
- **Piros** (Hearts) — doubles all point values when trump or bid in hearts
- **Tök** (Bells)

Eight ranks per suit: Ász (Ace), Király (King), Felső (Over), Alsó (Under), 10, 9, 8, 7.

### Card Ranking

**With trumps:** A > 10 > K > O > U > 9 > 8 > 7 *(Ten beats King)*
**Without trumps (Betli/Durchmars):** A > K > O > U > 10 > 9 > 8 > 7

### Card Points (trump games only)

- Aces and Tens = 10 points each (8 cards × 10 = 80 pts)
- Winning the last trick = 10 points
- Total available = 90 points
- The talon's point cards (Aces/Tens) count toward the **defenders'** total when scoring the Parti (they show as a separate `talon` term in the defenders' breakdown)

### Deal

10 cards to each of 3 players, 2 cards form the face-down talon. Deal order is anticlockwise.

### Bidding

1. The player to the dealer's right is dealt **12 cards** (their 10 + the 2-card talon).
2. That player **must discard 2** (forming a new face-down talon) and **declare an opening contract** (at least Simple).
3. Going anticlockwise, each other player may **pass**, or **"rob"** — pick up the 2-card talon, then in one step choose the 2 to discard **and** declare a **higher** contract.
   **Talon flash:** when someone picks up the talon *another* player put down, that player
   (only) is shown the 2 cards again — until they close it or bidding ends
   (`bidding.talonBy` / `talonFlash` in `applyRob`; `talon:taken {byId, cards}` to them
   alone; `talonTaken` in the resync snapshot; client `TalonFlash` in the action strip).
4. Bidding ends only when **all three players pass in succession** after the last bid — **unless no higher bid is possible**: in a teljes-kéz (normal) round, once no declaration can out-rank the standing bid (incl. its félkez ×4 and kontra), bidding closes immediately (`canOutbidTeljes` in `bidding.js`, `_outbidPossible`). The félkez 5-card round still goes round (kontra is possible there). The high bidder gets a final turn to rob their **own** talon and raise; if they pass too, bidding closes.
5. The highest bidder is the **declarer**; the other two are **defenders**.
6. The final talon on the table counts toward the **defenders'** card points when scoring (its Aces/Tens go to the defense). The declarer (who put it down) can view it during play (`talon:info` → `TalonPeek`).

### Declarations = bundles of components

A bid is a **declaration**: a set of scoring components plus a **color** (Normal or Red = Hearts, which doubles the trump components). Each component is scored **independently** (won/lost) at round end; the round delta is the sum.

**Trump components** (base points per defender; ×2 if Red):

| Component | Base | Win condition |
|---|---|---|
| Parti | 1 | Declarer's total (own tricks + own marriages) **exceeds** the defenders' total. **Reaching 100** doubles the Parti stake for whichever side wins it. |
| Ulti | 4 | Win the last trick with the 7 of trumps |
| 4 Aces (Négy Ász) | 4 | Declarer wins all four aces in tricks |
| 40-100 | 4 | Card points ≥ 100 incl. an announced 40 (K+O in trump) |
| 20-100 | 8 | Card points ≥ 100 incl. an announced 20 (K+O non-trump) |
| Durchmars | 6 | Declarer wins all 10 tricks. **Terített (open)** doubles ONLY the durchmars part (6→12; red 12→24) and reveals **every player's hand** after trick 1 — an `open` flag on the trump declaration (partners in a bundle are not doubled by it). |

**No-trump standalone contracts** (flat; cannot combine): Betli 5, Heart Betli 10, Open Betli 20, Durchmars 12, Open Durchmars 24. The no-trump Durchmars has **no color** (no suit). Betli = win zero tricks; Durchmars = win all tricks. "Open" reveals **every player's hand** after trick 1.

**Terített reveal (all `open` contracts — terített betli / trump durchmars / no-trump durchmars):** once **trick 1 is complete AND any post-trick-1 kontra negotiation has resolved (Mehet)**, the server emits `hands:revealed { hands: {pid→cards} }` with every player's remaining cards. Clients render each opponent's cards **face-up (larger) in place of the card backs** (`OpponentArea`, `revealedHands` in `GameContext`) and **strip each played card** as `card:played` arrives. `_revealAllHands` (gated to `declaration.open` + `trickCount===1`) in `handlers.js`, called from both the no-kontra `_afterPlay` path and the `kontra:nego` resolution. In the bid UI, **Terített durchmars is its own button** (selects durchmars + terített; color row still picks trump/piros/Színtelen).

**Early termination:** a pure Betli or a pure Durchmars (trump or no-trump) ends the **instant its goal becomes impossible** — Betli the moment the declarer wins a trick, Durchmars the moment a defender wins one — and is scored as a loss without playing out the remaining tricks. (A Durchmars combined with other trump components plays on.)

**Bedobás (concede):** the declarer may **throw in** at any point once play has begun (even before the opening lead) via a *Bedobom* button (no card is played). The hand ends immediately, the defenders win, and **every component is scored as a loss** using whatever **kontra** levels were reached before the concede (a lost Ulti still doubles). The **2-card required-ulti premium and the kötelező saying acknowledgement both still stand** on a concede (they reward the committed félkez bid, not the play).

- **Before any card is played** (`!play.openingLeadDone`), a bedobás counts as the **defenders' next kontra step — only where that step is theirs to say**: an un-kontrázott lane gets kontra (×1→×2); after a félkez **rekontra** (declarer last) it gets szubkontra (×2); a lane the **defenders** raised last (e.g. a félkez kontra ×4) gets **nothing extra** — the declarer just loses at that level. Per lane (individual betli lines each judged on their own `lastParty`); ellen lanes untouched — in `applyConcede`.
- **Nothing to demand** (e.g. a parti-less contract with no csendes / ellen option): *Bedobom* concedes immediately (`startConcede` → `applyConcede`). A second *Bedobom* while a negotiation is open is refused.
- **Parti contract, before any card is played** (`!play.openingLeadDone`): *Bedobom* concedes immediately as a plain loss — **no negotiation** (there is nothing to play for yet). `startConcede` short-circuits to `applyConcede(hundred:false)` and returns `{resolved:true}` (`concede:start` → `round:completed`). The client sends `play:concede` directly here (its `negotiate` guard = `hasParti && !beforeAnyCard`).
- **Parti contract, once play has begun:** *Bedobom* instead opens a **negotiation** (still no card played this turn) — `applyConcede` is never called unilaterally here:
  1. `startConcede(state, declarer)` sets `play.concede = { stage:'defenders', responses:{} }` (`concede:start` → broadcast `concede:pending {stage:'defenders'}`).
  2. Each defender answers **rendben** (`ok`) or **csak százzal** (`hundred`) via `concede:respond {choice}` → `respondConcede`. Independent per defender (client keeps a local `concedeVote`, like the claim vote); resolves only once both have answered.
  3. If **both** said `ok` → plain concede (`applyConcede(hundred:false)`). If **either** said `hundred` → `stage:'declarer'` (`concede:pending {stage:'declarer'}`) and the declarer decides via `concede:decide {playOn}` → `decideConcede`: **Rendben** (`playOn:false`) → concede with 100 (`applyConcede(hundred:true)` → `conceded100`, parti paid as if defenders reached 100); **Lejátszom** (`playOn:true`) → `play.concede=null`, `concede:cancelled` broadcast, **play continues as if nothing happened**.

**What the defenders may demand** (`_concedeOptions`; no option ⇒ the concede is
immediate): **csak százzal** — a parti contract once play has begun **and** the defenders
announced a jelentés (without one they can't reach 100); **csak csendes ultival** — a
trump contract with no declared ulti and no ellen ulti, once play has begun, while the
trump 7 is unplayed (public info: offered even if the declarer holds it). Accepted →
`applyConcede(…, csendes)` → `play.concededCsendes` → `calculateRoundScore({
concededCsendes })` adds a made defense csendes ulti (normal csendes value, not doubled).
Choices are `'ok'` or the demands joined by `+` (`'hundred+csendes'`; legacy `'both'` =
hundred+ellen) — `_parseConcedeChoice`. So a 40-100 bedobás mid-hand negotiates while the
trump 7 is out; a betli never does.

**Ellen ulti on a bedobás:** if an ellen ulti is declared, *Bedobom* always opens
the negotiation (any contract, even before the first card). Defenders may also
answer **csak ellen ultival** (or *százzal és ellen ultival* when both apply). After
a plain **rendben** concede the ellen ulti is **void** (not paid); if demanded and the
declarer accepts, it is paid as a defense win; *lejátszom* plays on. Ellen négy ász is
still paid on any concede. `_concedeOptions` → `play.concede = { stage, responses,
options:{hundred,ellen}, demands }`; `respondConcede` choice `ok|hundred|ellen|both`;
`applyConcede(state, id, hundred, ellenUlti)` → `play.concededEllenUlti` →
`calculateRoundScore({ concededEllenUlti })`. The client always sends `concede:start`;
the server decides whether to negotiate (`concede:pending` carries `options`/`demands`).

`applyConcede(state, id, hundred)` sets `play.conceded`/`conceded100`; `calculateRoundScore({ conceded, conceded100 })` forces every component lost (parti doubled only when `conceded100`) but still adds the `ulti_bonus`; `_markKotelezo` runs at hand end as usual. Server: `startConcede`/`respondConcede`/`decideConcede` in `GameState.js` (state on `play.concede`). Client: `ClaimBar` renders the whole negotiation (declarer confirm + defender rendben/csak-százzal vote + declarer rendben/lejátszom); `concede`/`concedeVote` staging in `GameContext`.

**Nincs több ütés / Kimutattom (claim):** any time **between tricks** after trick 1
(whoever leads next — even while the post-trick-1 kontra negotiation is open), the
declarer may claim. Their hand is shown to the defenders; **both** must accept.
Trump / no-trump-durchmars contracts: *Nincs több ütés* — every remaining card goes
to the declarer (`applyClaimAll`, trump 7 placed last so an Ulti resolves). **Betli**:
*Kimutattom* — the declarer takes no further trick, so the betli is won
(`applyShowBetli`, synthetic tricks to a defender). Accepted → scored with the
kontra levels reached so far; if the claim lands mid-negotiation, raises a defender
already submitted are committed (`_flushKontraNego`). Refused → the hand is hidden
again and play continues; no limit on retries. Card play is blocked while a claim is
pending. `startClaim`/`respondClaim` (`play.claim = {kind:'all'|'betli', responses}`),
`claim:start`/`claim:respond`, `claim:pending {kind}`; client `ClaimBar` (the finished
trick stays on the table, so 3 cards in `currentTrick` also count as between tricks).

**Quick félkez parti:** if the winning bid is a **pure Parti won in the 5-card félkez round** (only the parti component — no hozám / no teljes-kéz outbid, so `felkezesBid && scoring==['parti']`), the first trick is played and then, **if neither defender kontrázott the parti** (its kontra level is still 1, whether from bidding or the first trick's cards), the declarer **auto-wins the parti** and the round ends after that single trick. If either defender kontrázott, it plays out normally. `_isQuickPartiWin` (checked at trick 1 in `applyTrickEnd`) sets `play.quickPartiWin` → `calculateRoundScore({ forcePartiWon:true })`.

**Combination rules:**
- Combinable: Ulti, 40-100, 20-100, 4 Aces, Durchmars (any subset).
- Betli never combines.
- At most **one** of {40-100, 20-100}.
- **Parti** is bundled only when *every* component is a parti-bearer (Ulti / 4 Aces). Mixing a parti-bearer with a non-parti component drops the parti — e.g. `40-100 + Ulti = 4+4 = 8`, not 9. `Ulti + 4 Aces = 4+4+1 = 9`.
- Trump Durchmars may be declared standalone (6, or 12 in red; **terített** 12 / red-terített 24) or combined with other trump components (the terített flag still doubles only the durchmars part). The no-trump Durchmars (12 / terített 24) is a separate contract.

**Bid ranking** uses the **full declaration value, parti included** (×2 for Red): an Ulti is 4+1 = 5, a clean Betli is 5, a 40-100 is 4. So an **Ulti (5) outranks a 40-100 (4)** by value. **Ties break by component count** — the bid with **fewer scoring components** wins, so a clean **Betli [betli] (1 comp) outranks Ulti [ulti,parti] (2 comps)** even though both are worth 5 (and Heart Betli 10 still outranks Heart Ulti 8+2). Equal value **and** equal component count ⇒ neither out-ranks the other (cannot outbid). This tie-break is a **pure component count** — in cross-round félkez comparisons it must not re-compare raw value (a félkez zöld Parti [effective 4] and a teljes 40-100 [4] tie and cannot outbid each other). `rankValue` (same-round) and `fewerComponents` (the tie-break) in `bidding.js`/`bids.js`; `effectiveRankValue(decl, felkFactor)` applies the round factor and is compared in `applyDeclare`/`beatsDeclaration`.

**Hidden trump:** you bid only Normal or Red. For a Normal declaration the concrete trump (Makk/Zöld/Tök) is chosen **when the declarer leads the first card**, and revealed then. Red = Hearts, known upfront.

**Marriages (jelentés):** **every player** may announce held marriages (K+O) on **their own first card** — announced by default, opt out per suit. A jelentés adds **40** (trump suit) or **20** (other) to the announcing side's card points (that side must win ≥1 trick). Only the **value** (20/40) is announced publicly — never the suit. The server enforces this: every event / resync carries marriages through `publicMarriages` (values only). Jelentések can **only** be announced in contracts that carry a **Parti**; in Parti-less contracts (Betli, Durchmars, 40-100, 20-100, …) they cannot be announced. For **40-100 / 20-100** the required 40 (trump K+O) / 20 (a non-trump K+O) is **implied by the contract** and auto-counted for the declarer, not announced. The **Parti** is won when the declarer's total (trick points + own marriages) **exceeds the defenders' total** (their points + their marriages).

**Payout:** per component — on win each defender pays `base × kontra`; on loss the declarer pays each defender. **A lost Ulti is doubled** (win +N per defender, lose −2N) — `lossMult` in `scoring.js`.

**Csendes ulti (silent ulti):** in a **trump contract that did NOT declare ulti**
(parti / 40-100 / négy ász / 20-100 / trump durchmars — anything with a trumpSuit
and no `ulti` component), the **trump 7 winning the last trick** scores a silent
ulti — **half** a declared ulti's value — even though it was never announced.
**Either the declarer or a defender** may attempt it; the row is **always scored
declarer-vs-defenders** (declarer wins or pays). An **attempt** = the trump 7 is
played **in the last (10th) trick specifically**; it's **defeated** if a higher
trump beats it there (even the attacker's own teammate beating them counts), and a
defeated attempt **pays double** (like a lost ulti). Value = ulti base incl. red
doubling (**4 / 8**) × **0.5 if the bid was won in teljes kéz** (→ 2 / 4) or **×1 if
won in félkez** with or without hozám (→ 4 / 8, half the hozám-ulti's 8/16) × redeal.
Declarer ledger: own 7 wins → **+value**; own 7 beaten → **−2×value**; a defender's
7 wins → **−value**; a defender's 7 beaten → **+2×value**. Only scored when all 10
tricks were played (incl. via a claim, which already puts the declarer's 7 last).
Shown as its own breakdown row (`csendes_ulti`, label **Csendes ulti** on success /
**Elbukott csendes ulti** on a defeated attempt). `_csendesUlti` in `scoring.js`; no
kontra applies (it was never declared).

### Kontra (per component)

Each component can be doubled **independently**. In teljes kéz (10-card play) the
timing is:
- **Card-timed next step (×2):** each lane's **next** kontra step in teljes kéz is made
  on the **1st card of whichever side is due** — a fresh lane: the defenders' Kontra;
  a chain carried from the félkez bidding: the next step (e.g. after a félkez kontra the
  declarer may Rekontra on the **opening lead**; after a félkez rekontra the defenders
  may Szubkontra on their 1st card). Only **one** card-timed step per lane
  (`playRaised` flag). If the **declarer** is due on a félkez-carried lane
  (`fromBidding`, last raised by the defenders) and skips the opening-lead rekontra,
  they get a **second chance at the end of trick 1** (the negotiation includes it —
  `_negoActive`). A carried lane the **defenders** let pass on their 1st card stays
  **frozen**.
  `eligibleKontra`/`applyKontra`/`_cardKontraDue`.
- **Escalation (rekontra, szubkontra, …):** decided in a **post-trick-1
  negotiation**, NOT by card timing. After the first trick, before the second
  begins, the **declarer** may Rekontra any subset (or say **Mehet**); then the
  **defenders** may Szubkontra (each on their own eligible lanes) or Mehet; this
  alternates until a side says Mehet, at which point **kontra is locked for the
  rest of the hand** and trick 2 begins. State: `play.kontraNego = { turn, acted }`
  and `play.kontraLocked`; `respondKontraNego`/`kontraNegoOptions`/`kontraNegoPending`
  in `GameState.js`; the negotiation only covers lanes raised (or ellen declared)
  card-timed in this play (`playRaised`), and opens only if there is one. Card play is
  blocked while it is open.
  Client: `KontraNegoBar` + `kontra:nego` socket event (`{ lanes }`, empty = Mehet).

You may kontra all components or just individual ones.

**Individual (per-defender) kontra** — when both defenders' lines stand at the
same level it looks and acts like a **normal kontra** everywhere in the UI (one
combined declarer button, one level tag, banners without per-defender names, no
"egyéni kontra" note in the score report); names appear only when the lines differ.
For **Betli** (all iterations) and the
**no-trump Durchmars** (plain + terített) kontra is **per defender**: each
defender kontras on their **own line** (they cannot kontra for each other), the
declarer may answer each line separately, and the two lines score independently
(different pairwise amounts). Internally the kontra map is keyed by **lane** —
component keys for uniform contracts, **defender ids** for individual ones
(`_kontraLanes`, `isIndividualKontra`). In **non-buli** this just yields
per-defender `deltas`. In **buli** the standing (`declarerRaw`) tracks the
**common kontra level** — the level BOTH defenders share (their minimum) — so when
**both defenders kontra equally it behaves exactly like a normal (uniform)
kontra** of the whole contract (goes into the standing, no side-ledger). Only each
defender's **excess beyond the common level** (`base×(level−commonLevel)`) goes to
a persistent **side-ledger** (`state.sidePairs`, `"a|b"→amount a owes b`) that is
folded in only at **Elszámolás** and shown above the names in the scoreboard — the
excess never affects the buli standing/premium. (`calculateRoundScore` returns
`sidePairs`; `applyRoundEnd` accumulates it in buli mode.)

> Kontra is **per-component** everywhere. In the base game (and the reopened
> teljes-kéz round) the **initial** kontra happens **during play** on the defender's
> 1st card; every **escalation** is handled in the **post-trick-1 negotiation**
> (see above). In the **félkezes
> 5-card round** it happens **during bidding**: on your turn you may pass, **kontra
> any subset** of the standing bid's components, or outbid. That per-component
> kontra chain is **carried into play** (seeded into `play.kontra`) and can
> continue there per-component. Alternates defenders → declarer → defenders; an
> outbid clears it. **Kontra PROTECTS the standing bid:** the value a rival must
> beat **includes the standing bid's kontra multiplier**, so a kontrázott red
> parti (2 × ×4 félkez × ×4 kontra = 32) cannot be taken over by a plain teljes
> red durchmars (12) or even a terített one (24). A fresh outbid carries no kontra
> yet, so the new bid is compared un-kontrázott. (`effectiveRankValue(decl,
> felkFactor, kontra)` folds in the kontra; individual-kontra contracts use the
> common/min level.)
>
> **Multiplier depends on when the kontra is made:** a kontra made while still in
> the **5-card félkez round quadruples (×4)** the component; a kontra made in
> **teljes kéz (10 cards — i.e. during play) doubles (×2)**. So a component can be,
> e.g., ulti ×4 (kontra'd in the 5-card round) then ×8 (rekontra'd in play).
> Because ×4 breaks `level == 2^step`, kontra state is `{ level (scoring
> multiplier), step (escalation count, drives timing + Kontra/Rekontra/… naming),
> lastParty }`. `scoring.js` multiplies by `level`; timing/naming use `step`.

### Ellen mondások (defender counter-sayings)

Two defender-side claims — **ellen ulti** and **ellen négy ász** — declared at the
same moment a defender would kontra (félkez bidding turn, or the defender's 1st
card in teljes). They live in the same per-lane kontra maps (`bidding.kontra` /
`play.kontra`) as ordinary kontra, keyed `ellen_ulti` / `ellen_negy_asz` and marked
`ellen:true`, but are **owned by the defense**.

- **Availability:** trump contracts only (needs the trump suit), and **only for a
  component the declarer did NOT bid** — if the declarer declared ulti, the
  defenders simply kontra it (ellen ulti is unavailable); same for négy ász. The
  two are declared **independently** (separate buttons/lanes). **Ellen négy ász obeys
  the room's Négy ász option** (`options.fourAces`): when it is off it is neither
  offered nor accepted, at any timing (`_availableEllenLanes`).
- **Goal (defense-SIDE):** ellen ulti succeeds if **either** defender wins the last
  trick with the trump 7; ellen négy ász if the two defenders **combined** capture
  all four aces in tricks. Scored **declarer-vs-BOTH-defenders** uniformly (feeds
  `declarerRaw`, so buli tracks it exactly like csendes ulti — no side-ledger).
- **Value:** **2× what the declarer would get for saying that component at the same
  moment** (×2 red): said in the **félkez 5-card round** → ×4 like a félkez component
  (32 / red 64; lane flag `felkez`); said in **teljes kéz against a félkez bid** → ×2
  like a hozámondás add-on (16 / red 32); against a **teljes-kéz bid** → 8 / red 16. The 2× is baked into the scoring base at kontra level 1; the
  `level` then escalates through the same ladder. A **failed ellen ulti loss-doubles**
  (the defense pays the declarer 2×, like a lost declared ulti); **ellen négy ász
  does not**.
- **Declaring ellen ulti supersedes csendes ulti** (the same trump-7-last-trick
  event is captured by the ellen_ulti row, so the automatic csendes row is
  suppressed). An ellen mondás also disables the quick-félkez-parti shortcut (it
  must play out).
- **Termination:** on a **concede (bedobás)** the defenders **win** ellen négy ász;
  ellen ulti only if they demanded it (*csak ellen ultival*) and the declarer
  accepted — after a plain *rendben* it is void (see Bedobás). On a **claim (nincs több ütés)** the
  declarer sweeps every remaining trick/card, so ellen ulti **fails** and ellen
  négy ász **wins only if the defense had already captured all four aces** before
  the claim — this falls out of the normal card evaluation (`applyClaimAll` fills
  all 10 tricks to the declarer). A hand that ends early *without* a concede (e.g. a
  standalone durchmars losing a trick) leaves an ellen mondás unscored.
- **Escalation ladder** reuses the existing negotiation/bidding kontra machinery: a
  defender declares (level 1, `lastParty:'defenders'`); then at the point the
  declarer would rekontra they may **kontra ellen ulti / kontra ellen négy ász** (or
  Mehet); then the defenders may rekontra the ellen mondás (or Mehet); alternating
  until a side says Mehet. In teljes this is the **post-trick-1 `kontraNego`**; in
  félkez it is the **5-card bidding kontra** chain (seeded into `play.kontra`).
  `_availableEllenLanes` + `eligibleEllen` (teljes, defender's 1st card) gate
  declaration; `applyKontra` / `applyBiddingKontra` create the lane; `_openKontraNego`
  / `_negoDueLanes` / `kontraNegoLanesFor` treat an ellen lane as active from level 1;
  `eligibleKontra` excludes ellen lanes. Scoring rows in `scoring.js`
  (`ellen_ulti` / `ellen_negy_asz`). Client: ellen buttons in `BidPanel` (félkez) and
  `KontraBar` (teljes 1st card), escalation in `KontraNegoBar`, display in
  `RoundResult`. **No kötelező credit** (defender claims, not the declarer's sayings).

### Trick-Taking Rules

1. Must follow the led suit if possible.
2. If void in led suit, must play a trump if possible (trump games only).
3. Must beat the current highest card in the trick if possible.
4. Declarer leads the first trick.
5. Play proceeds anticlockwise.
6. **Ulti declarer keeps the trump 7:** when the declaration includes `ulti`, the declarer may play the trump 7 only when it is their **only legal card** (never as a lead or ruff while they hold another option). Defenders and non-ulti contracts are unaffected. `_holdsBackUlti7` in `_getLegalCardIds`; `PlayerHand` also hides it on a hidden-trump opening lead (the legal list is sent before the trump is picked).
7. **Last card plays itself:** when it is a player's turn and they hold exactly **one** card, the server plays it after ~700 ms (`autoPlayCard` in `GameState.js`, `_scheduleAutoPlay` in `handlers.js`, hooked into `_promptNextTurn`). It waits while a claim, bedobás or kontra negotiation is open (re-armed when a claim is refused / the declarer plays on), re-checks when it fires (a player who clicked first wins), and goes through `applyPlayCard`, so history/replay see an ordinary card.

### Scoring

- Cumulative scores tracked across rounds.
- Dealer rotates anticlockwise each round.
- All score changes are applied at end of round.

---

## House Rules (options)

When a room is **created**, the host picks options in a modal (`GameOptionsModal`).
They are normalized in `createGameState` and stored on `state.options`
(`felkezes`, `redealDouble`, `buli:{on,handsPerBuli,premium}`, `kotelezo:{on,ultiPenalty,betliPenalty}`,
`stake`), echoed to all clients, and shown in the waiting room. All four toggles
are independent, except **Kötelező** is only selectable when Félkezes **and** Buli
are both on. Lobby defaults (client `GameOptionsModal`): Félkezes **on** (redeal
dupla); Buli **on**, 18 hands/buli, premium 50; Kötelező **on** (Ulti 220 /
Betli-40-100 110); stake 1. (Server `normalizeOptions` still treats a missing
flag as off, so tests passing `{}` get the base game.) Base (non-house-rule) play
is unchanged when everything is off.

### Félkezes ("half-hand")

A two-stage deal + bidding. A bid **won in the 5-card round** is worth **×4** (a
normal Parti = 4, red = 8); a bid won in the reopened round is a **normal** bid.

1. **Deal 5** cards to each player; the other 17 are held back (`state.reserve`).
2. **First (5-card) bidding round** (`bidding.mode='felkezes'`, one `BID` phase):
   - Each turn: **declare, pass, or kontra**. The opener may pass too.
   - **Named trump:** in Félkezes every trump goal names its concrete suit
     (Makk/Zöld/Tök/Piros) **at declaration** — no hidden trump. Piros = red (×2).
   - **Pre-bid redeal:** if the bidding goes **two full go-arounds with no bid**
     (2n passes), redeal and multiply the whole-hand value. The k-th redeal sets
     `redealMultiplier` to **2^k** (dupla: ×2, ×4, ×8…) or, with the lobby
     **tripla** option (`options.redealDouble=false`), the **k-th odd prime**
     (×3, ×5, ×7, ×11…) — `_redealMultiplierFor`, `state.redealCount`; resets when a
     hand is actually played. The multiplier is
     applied **only at scoring** (shown as `×2 (dupla)` / `×4 (négyszeres)` / …
     in the round-over breakdown as its **own line item**: component rows show
     their pre-redeal value, then a *Részösszeg* row and a `×N (dupla/…)` row with
     the points the redeal added; the flat ulti bónusz follows, unmultiplied) — it is **not** reflected in the bidding
     display or rank, since it doubles every bid equally.
   - **Per-component bidding-kontra.** On your turn you may **pass**, **kontra any
     subset** of the standing bid's components, or **outbid**. A kontra here is
     **×4** per level (vs ×2 in play — see the Kontra section), alternating
     defenders → declarer. The chain is seeded into `play.kontra` and continues in
     play. Bids compare by **effective value** = `rank × 4 (5-card only) ×
     standing kontra` — **kontra protects the standing bid** (a rival must beat
     its kontra-inflated value); an outbid clears the kontra and the new bid
     carries none.
   - **Closing:** bidding ends when the current **high bidder (declarer) passes**
     on their own turn — they always get the final say (raise/kontra/pass). Plain:
     declare → pass → pass → declarer passes.
   - **Required-ulti reveal:** announcing a *qualifying* required Ulti reveals the
     announcer's 5 cards to everyone until the second deal (kötelező games). Only
     an ulti with **≤3 trump cards** in the 5-card hand AND from a player who
     **hasn't already satisfied** their ulti requirement this buli reveals — a 4-5
     trump ulti, or any ulti after the requirement is met, shows nothing.
3. **Second deal:** the winner gets +7 (→12), each defender +5 (→10); the winner
   discards 2 (their talon).
4. **Reopened bidding round** (`bidding.mode='normal'`): plays out **exactly like
   the base 10-card game** — others may rob the talon and outbid, and the
   **declarer can change**. **Trump is hidden here** (base-game behavior): a bid
   made in this round names only Normal/Red; the concrete minor trump is chosen at
   the **opening lead**, *not* at declaration (only the 5-card round names its suit
   upfront). A bid made here is a **normal (×1)** bid, but it must still exceed the
   standing bid's effective value (so a teljes red 40-100 [8] beats a félkez Parti
   [4] but not a félkez Ulti [16]). **No bidding-kontra in this round** (kontra
   resumes/continues in play). Robbing combines **discard + declaration** into one
   step (pick 2 to put down + your bid, confirm once).
   - **Hozámondás (add-on saying):** when the félkez winner sets their talon
     (POST_DEAL_DISCARD) they may **expand** their bid with add-on components
     (`ulti / 4 aces / 40-100 / 20-100 / durchmars`), all sharing the félkez bid's
     **color/trump** (enforced by rebuilding on that trump — you can't add a
     different suit/color). Each add-on scores **×2** (not ×4); original félkez
     components keep ×4. The bundle is re-validated, so **the parti drops if any
     add-on is a non-parti-bearer** (durchmars / 40-100 / 20-100) — e.g. félkez
     piros parti (8) + piros ulti = 8+16=**24**; + piros 40-100 = **16** (parti
     gone); + piros ulti + 40-100 = **32**. The expanded bid becomes the standing
     bid for the reopened round (its higher value must be beaten). Add-ons are
     per-component kontrázható in play (×2). Always on in félkez; no toggle. The
     **durchmars add-on may be terített** (`hozamOpen` on `bid:discard` →
     `expandDeclaration(base, addOns, { open })`): it then doubles the durchmars
     part (6→12) and reveals every hand after trick 1 (terített reveal, above).
     (`expandDeclaration`/`effectiveRankValue` in `bidding.js`; `declaration.hozam`
     lists the add-ons.) It is **said out loud** like any other saying: a
     `{action:'hozam', components, open}` entry in `bidding.history` (→ `recentActions`;
     `bid:resolved` carries it as `hozam` when that discard closes the bidding), shown as a
     bubble *Hozzámondok egy ultit, egy 40-100-at és egy durchmarsot* (`hozamSaying` in
     `lib/bids.js`, recorded clips for every word).
5. **Play.** Kontra is **per-component** (exactly like the base game): a defender
   kontra on their 1st card, the declarer's rekontra on their 2nd card, etc. Any
   kontra from the 5-card round is already seeded here and continues.
6. **Scoring** = component × per-component kontra level × 4 (**only if won in the
   5-card round**) × 2^k (redeals).

### Buli (a "party" of hands)

A chain of `handsPerBuli` hands (but see the early end below). Scoring differs:
- Only the **declarer's own RAW** result (one unit, per defender) is tracked per
  hand in `declaredScores` — a won zöld parti in félkezes is **4, not 8**. The
  pairwise ×2 is applied **only at Elszámolás**. Defender results are not
  accumulated. Kept across chained bulis.
- At buli end: apply the **kötelező penalties first**, then rank the
  **penalty-adjusted** points (points + penalties) → **+premium to 1st, −premium
  to last** (middle 0). So a player who leads on raw buli points but missed a
  required saying can drop to last and lose the premium. **Ties split the
  premium:** a 2-way tie for 1st (or last) splits +premium (−premium) between the
  two; a full 3-way tie pays nothing. Stays zero-sum.
- **Early auto-end:** in kötelező games the buli **ends as soon as every player has
  satisfied BOTH required sayings** (`buli.kotelezo[p].ulti && .betli` for all),
  even if `handsPerBuli` hasn't been reached — it settles at the end of the hand
  that completes the last outstanding saying (`kotelezoAllDone` in `applyRoundEnd`,
  checked after `_markKotelezo`).
- **Settlement is deferred:** `_settleBuli` (at round end) only **computes** the
  premiums/penalties and marks `buli.over` — it does **not** fold them into
  `declaredScores` yet, so the last hand's SCORING screen still shows
  pre-settlement totals. `commitBuliSettlement(state)` folds them in (idempotent
  via `buli.settled`) when moving to the buli-over screen.
- Then a **`BULI_OVER`** screen (columns: buli pont, **büntetés**, **prémium**,
  összesen) offers **Következő buli** (chain, keeping totals) or **Elszámolás**.
  Like the next-hand button, **Következő buli requires ALL connected players to
  agree** (`buli:next` uses a `_readyForBuli` set and emits `round:ready`).

### Kötelező mondások (required sayings, per player, Félkezes + Buli)

Each player must, during the buli, declare **one Ulti** and **one Betli or 40-100**.
Unmet at buli end costs **−220** (Ulti) / **−110** (Betli/40-100), individually.

- **Mandatory kontra on the completing betli.** When a player declares (in the
  FÉLKEZ 5-card round) the **betli that COMPLETES their required Betli/40-100**
  (only a literal betli — *not* a 40-100 — and only if they hadn't satisfied it
  yet this buli), the **two defenders must kontra (their own line) or outbid** —
  they may not pass until their line is doubled (betli kontra is individual, so
  each defender's own lane). A further betli once already satisfied is **not**
  mandatory. `_isMandatoryBetli` sets `state.bidding.mandatoryBetli` on every
  (out)bid; `applyBidPass` blocks a defender's pass while their lane is ×1;
  cleared at the second deal; the client disables Passz + shows a hint.
  **Kontra is pre-selected** for a defender who must kontra (`BID_STATE` stages their own lane, so
  one press of Kontrázok), and **when the first defender kontras, the second defender's line is
  kontra'd automatically** and their turn is skipped (`_autoMandatoryKontra` in
  `applyBiddingKontra`; logged as its own `kontra` history entry with `auto:true`).
  `biddingSnapshot.recentActions` (last 4) lets the client announce both.
- **Credit is for *saying* it in the FÉLKEZ (5-card) round.** For the **Ulti**
  specifically, credit requires holding **≤3 trump cards** of the named suit in
  the 5-card hand — a 4-5 trump ulti does **not** satisfy the requirement (and
  doesn't reveal). Once satisfied, later ultis don't change it (sticky
  `buli.kotelezo`). (The Betli/40-100 saying has no trump-count gate.) A saying
  declared in **teljes kéz** (reopened round or a
  hozámondott add-on) does **not** earn credit, so **outbidding someone's félkez
  ulti in teljes kéz gives the outbidder nothing** (only the original félkez
  declarer is credited). You keep the credit if another player **outbids** you
  (you still said it in félkez) and if you only **hozámond** (add on — the félkez
  ulti is already recorded and only ever kept). You **lose** it if you switch your
  *own* bid away: in félkez to a bid without that ulti, or in teljes kéz by
  **picking your talon back up** to re-bid (forfeits the ulti even if the new bid
  contains one — a self-switch to a different-colour bundle needs a talon pickup,
  so it loses it). Tracked per hand on `state.bidding` (`saidUlti`/`saidBetli`,
  recorded only while `mode==='felkezes'`; `ultiLocked` = picked own talon up) via
  `_recordKotelezoSaid`; folded into the sticky `buli.kotelezo` by `_markKotelezo(state)`.
- **Premium is separate from credit.** It goes to the declarer who **plays a
  committed FÉLKEZ ulti** (bid won in the 5-card round, ulti original — not
  hozámondott) holding **fewer than 3** (≤2) of the trump suit in their 5-card
  hand: **+10** (**+20** red), folded in as its own **`ulti_bonus` component**
  (flat declarer premium — in `declarerRaw`, not the pairwise `deltas`), shown as a
  round-over row. `_requiredUltiBonus` gates on `play.felkezesBid` + non-hozám ulti,
  so it never goes to someone who outbid a félkez ulti in teljes kéz.

### Table settings (⚙, during the game)

A ⚙ button in the top bar (and next to *Házirend* in the waiting room) opens
`TableSettings`: everyone sees the settings; the **host** may change the **stake + currency**,
**újraosztás dupla / tripla** (`redealDouble`, félkezes only) and **Négy ász** (`fourAces`)
— only **between bulis**: in the lobby, on the last hand's result (`buli.over`) and on the
`BULI_OVER` screen; a game without buli: between hands (SCORING). Any other time the panel is
read-only with a note. The other house rules are listed read-only (fixed at room creation).
`table:settings {stake?, currency?, redealDouble?, fourAces?}` → `applyTableSettings` /
`settingsEditable` in `GameState.js` (client mirror `lib/houseRules.js`) → broadcast
`table:settings {options, changed, byId}` → `TABLE_SETTINGS` (a silent *Új beállítások: …*
plaque). `buli:stake` is an alias. Tests: `tableSettings.test.js`.

### Elszámolás (settlement)

Opened **per player** from the `BULI_OVER` screen as its own full screen (`Elszamolas.js`).
- **Only the table host** (whoever opened the room — `isHost` on their player; passed to the next
  player if they leave the lobby) may **start the game**, change the stake and close the table;
  the server enforces it (`_requireHost` in `handlers.js`), others see a note instead.
- **Tét / pont + pénznem** (host): the same `table:settings {stake, currency}` as the ⚙ panel
  (see *Table settings*); sets `state.options.stake` / `.currency` for the whole table and
  rewrites the game's recorded account money and currency (`updateStake` in
  `stats/recorder.js`: money = points × stake — one stake for the whole game).
- **Lezárás** (host, with a confirm) → `game:close`: closes the table for **everyone** — every
  seat gets `game:left` (client `LEFT_GAME` → start screen) and the room is deleted
  (`rooms.closeRoom`), so it can't be rejoined. Stats were already recorded at each buli's end.

The numbers: a pure client computation from `declaredScores`, the
individual-kontra **side-ledger** (`sidePairs`), and the lobby **stake** — each
player's net = (Σ_{j≠i}(Sᵢ − Sⱼ) + sideNetᵢ) × stake (zero-sum), plus a "who pays
whom" list with the **fewest payments** that settle those nets (`client/lib/settle.js`:
split into the most zero-sum groups, k−1 payments per group; same totals as paying
every pair separately). The side-ledger is added **directly** (it is genuinely pairwise), not
through the all-pairs expansion.

---

## Architecture / Code Map

### Language (HU / EN)
`client/lib/i18n`: Hungarian UI strings are the keys — wrap them as `t('…')` (`useT()` in
components) or `tr('…')` (reducer / lib code), with `{name}`-style interpolation; `en.js` maps
them to English, `hu.js` maps the remaining English server errors to Hungarian. Ulti's own terms
(Parti, Betli, Kontra, Buli, Félkéz, Talon, Jelentés…) are **not** translated. Server errors are
translated where shown (`ErrorToast`, lobby / auth / profile errors). The choice lives in
`localStorage['ulti:lang']`; the HU/EN switch and the **Szabályok / Rules** button are in the
top-right corner (`CornerMenu`; inside the top bar at the table). Rules text:
`components/rules/content.js` (both languages — keep in step with this file). **New UI text
must go through `t()` and get an `en.js` entry.**

### Layout
- **Monorepo** (npm workspaces): `server/` (Node/Express/Socket.io) + `client/` (Next.js/React).
- **Server** runs on **port 3001 via nodemon** — a reload **wipes in-memory games**, so
  always start a **fresh room** to test. Games live only in memory (`RoomManager`).
- **Client** sanity-check: `cd client && npx next build`. No DB, no auth.
- **Testing approach:** node simulations that drive `GameState.js` directly (require the
  module, build a state with `createGameState`, call the `apply*` functions, assert on
  `state.*`). Fast and deterministic; use these before/after logic changes. The client is
  verified with a build + live play.

### Server (`server/src/`)
- **`game/GameState.js`** — the whole engine (pure functions mutating a `state` object). Key fns:
  - `createGameState(roomCode, players, options)` → `normalizeOptions`; sets top-level
    `options`, `scores`, `declaredScores`, `buli`, `reserve`, `redealMultiplier`.
  - `applyDeal` — base: 10 each + 2 talon (first bidder gets 12); félkezes: 5 each + 17 `reserve`.
  - Bidding: `applyDeclare`, `applyBidPass`, `applyBidDiscard`, `applyRob`,
    `applyBiddingKontra`/`biddingKontraOptions` (félkez per-component bidding kontra), `_redealFelkezes`, `_felkezesSecondDeal`,
    `_resolveBidding` → `_startPlay`. Helper `_felkezFactor(round)` = 4 for `'felkezes'` else 1.
  - Play: `applyFirstLead` (opening lead names the trump), `applyPlayCard`, `_getLegalCardIds`,
    `_autoRecordContractMarriage` (auto 40/20 for 40-100/20-100), claims (`startClaim`,
    `respondClaim`, "nincs több ütés").
  - Kontra — per-component in **every mode**, state `{ level, step, lastParty }`
    (`level` = scoring multiplier, `step` = escalation count for timing/naming).
    Play-time (×2): the **initial** defender kontra is card-timed
    (`eligibleKontra`/`applyKontra`, gated to `step===0`); all **escalation** is the
    post-trick-1 negotiation (`_openKontraNego`/`respondKontraNego`/`kontraNegoOptions`/
    `kontraNegoPending`, `_negoDueLanes`), which sets `play.kontraLocked` on resolve.
    Félkez 5-card **bidding** (×4): `biddingKontraOptions` (which components
    my side may double now) + `applyBiddingKontra` (turn-based). `_startPlay` seeds
    `play.kontra` from `bidding.kontra`, so the chain continues into play. `scoring.js`
    multiplies by `level`.
  - Round end: `applyRoundEnd` — computes `_requiredUltiBonus` and passes it into
    `calculateRoundScore` (which adds the `ulti_bonus` component), then **branches on
    buli**. Buli tracks only `result.declarerRaw` (already incl. the bonus) into
    `declaredScores`/`buli.points`; non-buli adds pairwise `result.deltas` to `scores`.
    An **üres** hand (declarer
    net 0 → `result.empty`) does **not** increment `buli.handsPlayed` (dealer still
    shifts, hand replayed). Kötelező credit: `_recordKotelezoSaid` (called from
    `applyDeclare`/hozám discard/`applyRob`-own-talon) tracks per-hand said-flags;
    `_markKotelezo(state)` folds them into `buli.kotelezo` at hand end. `_settleBuli`
    (penalties first, then premium ± with tie-splitting on the penalty-adjusted
    score; computes only — does not touch `declaredScores`), `commitBuliSettlement`
    (folds the settlement into `declaredScores` at the buli-over screen, idempotent),
    `startBuli`, `prepareNextRound`
    (clears round-scoped fields, resets `redealMultiplier`/`felkezesReveal`/`felkezesFives`/`reserve`).
  - Snapshots: `biddingSnapshot` (hides concrete minor trump; includes `currentHighBid.round`),
    `buliSnapshot`, `publicDeclaration`, `handCounts`.
- **`game/scoring.js`** — `calculateRoundScore({..., felkezesBid, redealMultiplier, ultiBonus})` → `{ components[],
  deltas{pid}, declarerRaw, cardTotal, partiDetail, declarerId, color }`. Per-component
  `mult = (hozam ? 2 : felkezesBid ? 4 : 1)` and a **separate** `redealMult = redealMultiplier`;
  `payout = base × kontraLevel × (hundred?2:1) × mult × redealMult`; a **lost Ulti** uses `payout ×
  lossMult(2)`; `deltas[declarer] = Σ amount × nDef`. `ultiBonus>0` adds a flat `ulti_bonus` component
  (not in `deltas`). Each component carries `mult`/`redealMult`/`hozam`/`lossMult` for display. The
  **redeal multiplier is kept out of `mult`** so the round-over breakdown can show it as its own
  labelled term — `×2 (dupla)` / `×4 (négyszeres)` / `×8 (nyolcszoros)` (`redealWord` in
  `RoundResult.js`). It applies **only at scoring**, never in bidding: the "Jelenlegi bemondás"
  value and all rank comparisons exclude it (it doubles every bid equally, so ranks never change). **`declarerRaw = Σ component.delta`** (per-defender total —
  what buli tracks, and what the round-over **"Összesen (felvevő)"** row shows — not pairwise `deltas`).
- **`game/bidding.js`** — declaration build/validate/rank (server mirror of `client/lib/bids.js`).
  `expandDeclaration(baseDecl, addOns)` (hozámondás: rebuild on the same trump, set `hozam`) and
  `effectiveRankValue(decl, felkFactor)` (value-to-beat: original ×felkFactor, add-ons ×2, parti excl.).
- **`game/deck.js`** — deck + deal helpers. **`socket/handlers.js`** — all events (below).
  **`rooms/RoomManager.js`** — room lifecycle.

### Accounts, rejoin & statistics
- **Accounts are optional** — guests type a name. `server/src/auth.js`: username + password
  (scrypt), stateless HMAC tokens (`AUTH_SECRET`; random per boot if unset in production →
  everyone logged out on redeploy). **Failed logins are rate-limited** (`loginLimiter.js`, in memory, rolling 15 min): 5 per name+address, 20 per name, 30 per address; a blocked attempt is refused before the password is checked. Client keeps the token in `localStorage['ulti:token']`
  and sends it in the socket handshake (`lib/socket.js` `auth` callback) → `socket.data.user`.
  Events (`socket/accountHandlers.js`, ack-style via `request()` in `SocketContext`):
  `auth:register|login|logout`, `auth:state` (server→client on connect), `profile:get`,
  `profile:game`. A signed-in player's seat carries `userId` and their account name.
- **Database** (`server/src/db`): Postgres via `DATABASE_URL`; without it an embedded PGlite in
  `server/.data/pglite` (local dev, gitignored; nodemon ignores it). Schema in `db/schema.js`
  (idempotent, applied at boot): `users`, `games`, `game_players`, `hands`, `results`,
  `pair_results`.
- **Player ids are stable per room** (`p_…`, not the socket id). Each socket joins a socket.io
  room named after its player id, so `io.to(playerId)` reaches the seat; handlers resolve the
  acting seat with `_seat(socket, roomCode)` — never use `socket.id` as a player id.
  **Rejoin:** `room:rejoin {roomCode, token}` reclaims the seat by per-tab seat token
  (`sessionStorage['ulti:seat:CODE']`) or by account (any device); the server replies
  `room:rejoined` with `resyncSnapshot(state, pid)` (`socket/resync.js`, field names = client
  state) → client `RESYNC`, plus a `play:turnStart` mid-play. The game page rejoins on load and
  on every reconnect. A replaced old tab gets `room:replaced`. Rooms with nobody connected
  live 30 min; leaving a lobby on purpose frees the seat (`leaveRoom`). **When adding client
  state that matters mid-hand, add it to `resyncSnapshot` too.**
- **Statistics** (`stats/recorder.js`, called from `_roundCompleted`; idempotent): only games
  with ≥1 account. **Non-buli:** every hand (deltas = points, × stake = money). **Buli:** nothing
  until a buli ends, then its hands + settlement in one transaction — per buli
  `n·Sᵢ − ΣS + that buli's side-ledger` (`buli.sideStart`), × stake, which sums to the
  Elszámolás; an **unfinished buli is never recorded**. `pair_results` = who paid whom per
  unit (per-opponent stats; guests lumped as *Vendégek*). Read side: `stats/profile.js` →
  `pages/profile.js`.
- **Replays** (`hands.replay`, trimmed JSON v1 built by `_buildReplay` in `GameState.js`; ~1 KB
  per hand): `seats` (hand-seat order), `five` (félkez 5-card hands), `start` (hands at play
  start — omitted when all 10 tricks were played; rebuild with `replayStartHands`), `talon`,
  `bids`, `decl`, `tricks` (`[leadSeat, [cardIds], winSeat]`), final `kontra`, `marriages`,
  `events` (kontra / nego raise / mehet / claim / bedobás with trick `t` + card `i`). Inputs come
  from `state.handLog` (snapshots in `applyDeal` / `_startPlay`) and `play.events`
  (`_logEvent`); kept in `state._replays` (off the broadcast history) until recorded.
  Viewer: `components/profile/ReplayModal.js` (▶ on each hand in a game's detail).
- **Currency:** `options.currency` (lobby + Elszámolás; 13 ECB currencies, default HUF —
  `server/src/game/currency.js` ↔ `client/lib/currency.js`, keep in sync). Every money row in
  `results` / `pair_results` stores its `currency` and `fx_day` (the ECB rate day when it was
  recorded; `stats/fx.js` fetches the daily ECB XML into `fx_rates`, 12 h cache, newest stored day
  as fallback). The profile (`profile:get {currency}`) converts each row into the viewer's display
  currency at its own day's rate (`fx.converter`) and also returns `totals.byCurrency`. Client
  formats money with `fmtMoney(v, currency)`.
- **Advanced stats** (*Részletes statisztika* tab, `profile:advanced` → `stats/advanced.js`):
  declarer / defender win rates, per contract type and per saying, filterable by role, round
  (félkez / teljes), contract type and cards held (✓ must hold / ✗ must not; *Adu* = the
  hand's trump; at play start or in the félkez 5 cards — hands without that data are skipped
  and counted). Kötelező: per finished kötelező buli, % ulti / betli-40-100 / both satisfied,
  how B was met, and how the satisfying hand went (unfiltered).

### State shape (server `state`, largely mirrored to clients)
- `phase`: `LOBBY | DEALING | BIDDING | PLAYING | SCORING | BULI_OVER`.
- `options`: `{ felkezes, fourAces (Négy ász biddable; default on), sitterView (4 players: sitter may watch hands; default on), buli:{on,handsPerBuli,premium}, kotelezo:{on,ultiPenalty,betliPenalty}, stake }`.
- `bidding`: `{ mode:'felkezes'|'normal', phase:'BID'|'DISCARD'|'DECLARE'|'ROB_OFFER'|'POST_DEAL_DISCARD'|'DONE',
  currentBidderSeat, currentHighBid:{playerId, round, declaration}, kontra:{ [comp]:{level,step,lastParty} } (per-component bidding kontra; ×4/level),
  saidUlti/saidBetli/ultiLocked{pid} (kötelező credit tracking), consecutivePasses, history }`. Closing = **the current high bidder passes on their turn**.
- `play`: `{ declarerId, defenderIds, declaration (may carry `hozam:[...]` add-ons ×2), felkezesBid (bool → drives ×4),
  kontra{comp:{level,step,lastParty}} (per-component, all modes; seeded from bidding.kontra; play kontra ×2/level),
  cardsPlayed{pid}, marriages, currentTrick, completedTricks, declarerFive, openingLeadDone, claim }`.
- Top-level: `history` — the end-of-buli **receipt** (`BuliReceipt`, *Nyugta* button on the
  buli-over screen) is built from it: one row per hand of that buli, only the declarer's cell
  filled (raw points), a right-aligned **U / B** where that hand first satisfied a kötelező
  saying (`history[].kotelezo = { pid: 'U'|'B'|'UB' }`, diffed around `_markKotelezo`), plus
  a total row. `history` (points log: `{type:'hand', n, declarerId, contract, sayings[], changes, totals, …}` per hand via `_logHand` in `applyRoundEnd`, plus `{type:'settlement'}` rows from `commitBuliSettlement`; sent with `round:completed` / `buli:completed` / `game:started`, shown by `HistoryModal` — opened by clicking the `BuliScoreboard`, or the *Pontok története* button in non-buli games), `scores` (non-buli), `declaredScores` (buli, RAW), `buli:{index,handsPlayed,points,kotelezo,over,history}`,
  `reserve`, `redealMultiplier`, `felkezesReveal`, `felkezesFives`, `talonInHand`, `roundResult`.

### Socket events
- **client→server:** `room:create` (w/ options), `room:join`, `game:start`, `bid:declare`,
  `bid:pass`, `bid:discard` (`{cardIds, hozam?, hozamOpen?}` — hozám add-ons at POST_DEAL_DISCARD; `hozamOpen` = terített durchmars add-on), `bid:rob`, `bid:kontra` (félkez per-component bidding kontra; `{components}`), `play:firstLead`,
  `card:play`, `claim:start`, `claim:respond`, `play:concede` (old name, same as `concede:start` — never skips the defenders),
  `concede:start`/`concede:respond` (`{choice:'ok'|'hundred'}`)/`concede:decide` (`{playOn}`) — parti bedobás negotiation, `round:continue`, `buli:next`, `hand:hide` (`{hidden}` — 4 players: hide my hand from the sitter this hand), `profile:settings` (`{hideHand}`, ack), `table:settings` (host, between bulis).
- **server→client:** `room:created/joined`, `game:started`, `hand:dealt`, `talon:held`,
  `bid:state`, `bid:resolved`, `felkezes:redeal/reveal/playkontra`, `declarer:trump/marriages/revealed`,
  `hands:revealed` (`{hands:{pid→cards}}` — terített all-hand reveal after trick 1),
  `sitter:hand` (`{playerId, hand|null, hidden}` — sitter only), `hand:visibility` (`{hidden, byDefault}|null`),
  `marriage:announced`, `kontra:updated`, `opening:info` (declarer only), `play:turnStart`,
  `card:played`, `trick:completed`, `round:completed`, `buli:completed`, `round:ready`, `claim:pending/result`,
  `concede:pending` (`{stage:'defenders'|'declarer'}`)/`concede:cancelled` (parti bedobás negotiation), `game:error`/`room:error`.
- Robbing sends **`bid:discard` then `bid:declare` back-to-back** (combined discard+declare UI).

### Client (`client/`)
- **`context/GameContext.js`** — reducer + big `state`. Notable staging fields: `pendingKontra`
  (per-component play kontra), `pendingBidKontra` (per-component félkez **bidding** kontra),
  `pendingDiscard` (combined discard+declare), `pendingHozam` (hozámondás add-ons at POST_DEAL_DISCARD),
  `pendingMarriages`. Bidding mirror: `biddingMode`, `biddingPhase`, `currentHighBid` (incl `round`),
  `biddingKontra` (per-component bidding kontra map), `redealMultiplier`. `declaredScores`, `buli`.
  Event→dispatch wiring is in **`pages/game/[roomCode].js`**.
- **Components (`components/game`):** `GameTable` (info bar shows the standing bid during bidding),
  `BidPanel` (bidding + the combined discard+declare when phase is `DISCARD`; the
  per-component **bidding-kontra** chips + `Kontrázok` in the félkez 5-card round via
  `TOGGLE_BID_KONTRA`/`bid:kontra`; and the **hozámondás** add-on chips + combined
  talon confirm at `POST_DEAL_DISCARD` via `TOGGLE_HOZAM`/`bid:discard {hozam}`),
  `PlayerHand` (play + discard
  selection via `TOGGLE_DISCARD`; opening-lead gate uses `effectiveTrump = trumpSuit||pendingTrump`),
  `KontraBar` (per-component play kontra; shows carried-over bidding kontra levels),
  `MarriageBar`, `TrumpChoice` (concrete-suit pick before the opening lead; shown for any
  hidden-trump Normal contract, incl. the reopened félkez round), `RoundResult` (buli mode shows `declarerRaw`), `BuliScoreboard`,
  `BuliResult`/`BULI_OVER`, `Elszamolas` (client-only settlement). Lobby: `GameOptionsModal`, `WaitingRoom`.
- **Chat** (free text, any seat, any phase): `chat:send {roomCode, text}` → `addChatMessage`
  (`server/src/game/chat.js`: trimmed, ≤200 chars, max 5 per 5 s per seat, last 100 kept on
  `state.chat`, in `resyncSnapshot`) → broadcast `chat:message {id, playerId, name, text, ts}`.
  Client: `CHAT_MESSAGE` appends to `state.chat` and adds a 6 s speech bubble (`kind:'chat'`,
  never trick-bound, never spoken); `components/game/Chat.js` = the 💬 top-bar `ChatButton`
  (unread badge; lobby messages don't count) + the floating log (Esc closes), shown inline in
  `WaitingRoom`. Not stored in the database.
- **Spoken announcements** (`lib/voice.js`, hooked in `Announcements`): every new announcement
  is spoken once — a seat's bubble line, else the plaque text; your own actions only if
  enabled. Lines made only of known words (`PHRASES`) play recorded clips from
  `public/sounds/hu/*.mp3` back to back (regenerate with `client/scripts/gen-voice-clips.py`);
  anything else (names, redeal notice…) or a picked system voice uses `speechSynthesis`.
  Queued (max 3 waiting), silent until the first user gesture. Settings per device in
  `localStorage['ulti:voice']`; `VoiceControl` (speaker button in the top bar) is just a
  mute / unmute toggle — volume, voice and "own actions" keep their saved values.
  **New bubble wording → add a clip + `PHRASES` entry**, or it falls back to the system voice.
- **Look & layout (brown felt card room):** theme tokens live in `styles/globals.css`
  (`--felt`, `--gold`, `--cream`, `--paper`/`--ink` for score sheets…); fonts via
  `next/font` in `_app.js` (Playfair Display serif + Inter, scoped by the `.app-fonts`
  wrapper). `GameTable` = top bar (contract · trump chip · stake · `BuliScoreboard`) +
  an oval felt table with opponent `Seat`s placed by count (3p: `topLeft`/`topRight`;
  4p: `left`/`top`/`right`) + `TrickArea` (each card lands in front of its player —
  `SEAT_GEOMETRY`; finished trick sweeps to the winner) + my row (seat · fanned hand ·
  trick pile) with all action bars in one **action strip** above the hand. Hovering a
  trick pile on my side shows every trick in it; an **opponent's** pile shows only the
  hand's **latest** trick, and only while that player is the one who took it (`TrickPile`). Announcements
  carrying `playerId`+`bubble` render as **speech bubbles at that seat**; the rest as a
  central plaque. During bidding each seat shows its latest action (`lastBids`). Bubbles said during play (kontra, jelentés,
  Mehet…) stay up until their trick is swept (`untilTrick` on the announcement, pruned in
  `PLAY_TURN_START`; between tricks = the next trick); others last 3 s. A seat's live
  bubbles are merged into one (`bubbleFor` — e.g. a kontra and a jelentés on the same card);
  *Mehet* in the post-trick-1 negotiation is a bubble too (`kontra:mehet`), and each
  defender's negotiated raise is credited to the defender who asked for it. Every raised
  kontra lane / ellen mondás stays on show as a tag in the top bar (`laneTags` — *Parti:
  Kontra*, *Ulti: Rekontra*, *Ellen ulti*; per-defender lanes named only when they differ). A bemutatott
  ulti (original 5 cards) and a claim reveal show **at the top-centre of the felt**
  (`centerReveal`); during bidding (3 players) the reveal and the bid panel share one column
  (`revealStack`: cards on top, panel at the bottom), with 4 players the bemutatott ulti goes
  in the top corner on the revealer's side (`revealCornerLeft/Right`) and the 4-player bid
  panel fits between the side seats. Terített hands show at each opponent's seat. 4 players:
  the trick has its own size-container box below the top seat (`center4`, container-unit
  offsets in `TrickArea`) so the opposite card never lands on that hand; the buli scoreboard
  goes compact (short label, U / B badges) so the top bar stays one line; each player is one
  line (name · points · ↔ side balance · badges), level with the *Buli #x* label.
  **No scrolling:** `FitToScreen` lays the table out on a canvas of at least 1280×820 and
  scales it down evenly in smaller windows (tablets ~1024×700); the page is exactly the
  window height and the felt shrinks to make room for the action strip and hand. Result /
  history / receipt modals are paper score sheets. Desktop only; animations respect
  `prefers-reduced-motion`.
- **`lib/bids.js`** — declaration helpers (mirror of `server/game/bidding.js`; keep in sync).
  **`lib/cards.js`** — card id ↔ image mapping.

### Key invariants (easy to break)
- **A refused action changes nothing.** Every `apply*` validates fully before it mutates
  (multi-lane kontra checks every lane first; a hozámondás is validated before the talon
  moves; the opening lead sets the trump only for the legality check, `checkFirstLead`).
  Card handlers call `checkFirstLead` / `checkPlayCard` **before** committing the kontra
  that rides on the card. Bidding / play actions in the wrong phase throw *Not in bidding* /
  *Not in play* (`_requireBidding` / `_requirePlay`). No card while a bedobás is negotiated.
  Tests: `refusedActions.test.js`.
- **×4 is tied to `currentHighBid.round === 'felkezes'`** → `state.play.felkezesBid`. A bid won in
  the reopened (teljes kéz) round is a **normal ×1** bid. Cross-round outbids compare **effective
  value** (`rank × _felkezFactor × kontra`).
- **Buli scoring is RAW** (one unit per defender); the pairwise ×2 is applied **only in Elszámolás**.
- **Félkezes opening lead:** in the **5-card round** trump is named at declaration, so the
  client gates on `effectiveTrump = trumpSuit||pendingTrump`, not `pendingTrump` (else the
  declarer can't lead → freeze). In the **reopened round** trump is hidden and picked via
  `TrumpChoice` at the opening lead, exactly like the base game.
- **Kontra is per-component in every mode.** Base game / reopened round: during **play**
  (`eligibleKontra`/`applyKontra`, card timing, **×2**). Félkez 5-card round: during
  **bidding** (`biddingKontraOptions`/`applyBiddingKontra`, turn timing, **×4**), then seeded
  into `play.kontra` and continued in play. Both `state.bidding.kontra` and `state.play.kontra`
  are per-component `{ [comp]: { level, step, lastParty } }` maps — keep them in the same
  shape. **`level` is the scoring multiplier; `step` drives timing + Kontra/Rekontra/… naming**
  (don't use `log2(level)` for step — a ×4 kontra breaks that).

## Tech Stack

- **Frontend:** Next.js (React), Socket.io client
- **Backend:** Node.js, Express, Socket.io
- **Monorepo:** npm workspaces (`/server`, `/client`)
- **Rooms:** 6-character alphanumeric room codes, no auth

## Credits

- Card images: Hungarian playing cards (Tell pattern) from
  [tomasdrus/hungarian-playing-cards](https://github.com/tomasdrus/hungarian-playing-cards),
  stored in `client/public/cards/` (medium size). Filenames are
  `{suit}-{rank}.png` where suit ∈ {acorn, leaf, bell, heart} and
  rank ∈ {ace, king, ober, unter, ten, nine, eight, seven}, plus `back.png`.
  The mapping to internal ids lives in `client/lib/cards.js`.
