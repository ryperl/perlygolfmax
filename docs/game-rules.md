# Game starts and net handicap rules

All nine round game kinds use saved round inputs. Starting holes belong to
playing groups, not independent games. The Games editor shows these saved starts;
changes go through the existing authorized full or public Quick-round setup.
Ordinary public internal-game editing does not grant general setup permission.
Saved scoring locks starts and explicit handicap/circuit rules. Money games are
the exception for handicap rules: see "Settings after scoring" below.

## Supported games

| Game | Explicit net choice | Starting-hole behavior |
| --- | --- | --- |
| Individual Stableford | Allowance / group SO | Group navigation |
| Team Stableford | Allowance / group SO | Group navigation |
| Ball Drop | Full CH / group SO, net balls | Group navigation |
| Round Skins | Full CH / group SO | One-foursome carry circuit |
| Round Stroke Play | Full CH / group SO | Group navigation |
| Churchie | Full CH / group SO, High/Low | Version-3 circuit |
| Wolf | Full CH / group SO, net balls | Group circuit |
| Nassau | Full CH / group SO, net balls | Explicit circuit |
| Match Play | Full CH / group SO, net balls | Group circuit |
| Dots | New rotating High/Low: Full CH / group SO | Group circuit |
| Nines | Full CH / group SO | Per hole, no carry |
| Sixes / 3s | Full CH / group SO | Group circuit, no carry |

The Stableford rows describe the two formats of one game kind, not additional
game kinds. Linked Dots consumes the explicitly linked Wolf's saved comparisons;
it has no separate handicap selector and never overrides the base game.
Gross modes remain gross. Event-wide Skins and overall net Stroke Play retain
their existing full-handicap calculations. KP remains a distance competition.
Overall Stableford consumes the selected round game's legitimate points.
Competition teams remain separate from playing groups; each member's SO uses
their own saved playing group, even for cross-group Ball Drop teams.

**Ball Drop 3 Net** counts the lowest three net balls from three different
golfers on each hole, summed relative to each golfer's personal par, lowest
first. Net uses full CH or SO off the saved group low. A hole waits for all four
saved dispositions; pickup, `X7` and DNF cannot supply a ball, so a hole with
fewer than three numeric scores is unavailable. The other formats (1 Net + 1
Gross, 2 Net, 2 Gross) still count two balls.

**Nines** is played by one saved playing group of exactly three golfers. Each
hole awards 9 points: 5 for the best score, 3 for second and 1 for the worst.
Tied golfers share the points of the places they occupy, so every hole totals 9:
4/4/1 when two tie for best, 5/2/2 when two tie for worst, 3/3/3 when all three
tie. A pickup, `X7` or DNF ranks below every numeric score; several of them tie
for last. A hole scores only once all three golfers have saved a disposition.
Gross needs no handicap; net uses full captured CH or SO off the group's lowest
captured CH, with personal tees. Missing net inputs are unavailable, never
scratch. An optional stake per point settles once for the group with
`(3 x points - total points) x stake`; blank plays for points only. Nines locks
with the other money games after the first saved score, except its stake, score
basis and handicap rule, which can still change and recalculate played holes. It
stays unavailable
if the saved group no longer holds the same three golfers.

A Dots game may link to the group's Nines game, the same way Dots links to Wolf
version 2. Dots keeps its own specials and unit values; Nines points are the
base. The two settle once, together, at the Nines stake per point:
`(3 x (Nines points + Dots) - total) x stake`. Linked Dots has no stake of its
own. Every golfer is their own side on every hole, so specials follow
individual Dots rules: no Assassin and no automatic High/Low Sweep (manual
Sweep and Category Sweep still work), each special pays only its earner, and a
Walk or Pickup awards both opponents. Only one Dots game may link to a Nines
game; a missing, duplicated or changed link makes the combined settlement
unavailable rather than settling either game alone.

**Sixes** and **3s** are also their own game, for groups that play High/Low
without Dots specials. Both are one game kind (`sixes`, version 1) for one saved
foursome; the Game type list shows them as two entries. Sixes changes partners
every six played holes and 3s every three, in the group's actual circuit. Setup
chooses the first-team method (tee flip or approach rank, as below), gross or
net (full captured CH or SO off the saved group's lowest CH, with personal
tees), whether **High/Low Sweep** is on, and an optional stake per point. Golfers
choose the actual P1–P4 order in score entry on the group's first played hole;
it is saved once as an immutable receipt on the group-first golfer's card, the
same as rotating Dots version 3. Missing order leaves results pending, never
inferred; an order recovered after scores exist is marked late by the server.

Each hole, High compares each pair's higher ball and Low each pair's lower
ball. Every winning teammate earns 1 point per contest. Ties push with no carry.
With High/Low Sweep on, a pair that wins both contests earns 1 extra point each
(High 1 + Low 1 + Sweep 1 = 3). A pickup, `X7` or DNF loses High to an
all-numeric pair while its partner's numeric ball still plays Low; a contest
neither pair can play is unavailable for that hole, never a penalty. A hole
waits for all four saved dispositions. Missing net inputs are unavailable,
never scratch. The stake settles once for the group with
`(4 x points - total points) x stake`; blank plays for points only. Setup locks
with the other money games after the first saved score, except the stake, High/Low
Sweep, score basis and handicap rule. Version 1 has nothing
else: specials come from Dots, either a separate Dots game or a Dots game linked
to Sixes. Existing rotating Dots games keep scoring exactly as before, and Dots
still offers rotating Sixes and 3s as an all-in-one setup.

A Dots game can link to a Sixes or 3s game in the same saved foursome, like
Dots linked to Wolf. Each hole's sides are the Sixes game's current partners
from its saved P1–P4 order; holes waiting for the order stay pending, never
guessed. Specials keep partnered rules: they are shared with the current
partner, a Walk or Pickup awards the actual opponents, and Assassin is allowed.
Sixes owns the High/Low Sweep (on or off in its own setup), so a linked Dots
game may not add an automatic Sweep; manual Sweep and Category Sweep still work.
Sixes points and Dots specials settle once at the Sixes stake; the linked Dots
game has no stake of its own. Only one Dots game may link to a Sixes game; a
missing, duplicated or changed link makes the combined settlement unavailable
rather than settling either game alone.

New version-3 Sixes and 3s (formerly Modified Sixes) may explicitly enable
net High/Low alongside gross specials. Partners change every three or six
played holes.
High compares each pair's higher numeric ball; Low compares its lower ball.
Each contest gives one dot to each winning teammate. Ties push with no carry,
deduction or stake multiplier. Version-2 High/Low additionally awards one
automatic **High/Low Sweep** dot to each teammate when the same pair wins both
contests: High 1 + Low 1 + Sweep 1 = 3 each. Split wins, pushes, missing scores
and unavailable lanes never earn this bonus. A pickup loses High to an
all-numeric pair; its partner's numeric Low still competes. Missing numeric
Low is unavailable, never a penalty score. Missing scores/order stay pending.
Base and special dots remain separate sources and settle only once. Existing
version-2 games retain their saved semantics: six-hole rotations remain
specials-only, and High/Low version 1 has no automatic sweep. Explicit unstarted
version-2-to-3 upgrades are supported; started games and order receipts are never
implicitly converted.

## First teams and setup

Setup explains the format and group, first-team method, applicable net rules,
gross special dots and a review summary. Actual player positions are chosen in
score entry on the group's first played hole, not assigned by the setup preview.

- **Tee flip:** first + second versus third + fourth; subsequent blocks use
  1+3/2+4, then 1+4/2+3.
- **Approach ranking:** rank closest through farthest; closest + farthest versus
  the middle two, then 1+3/2+4, then 1+2/3+4.

Both methods preserve their three- or six-played-hole period and actual circuit.
The conditional canonical first-card receipt fixes order and origin through raw
edits, clears, corrections and retries. Missing order leaves results pending
without blocking raw scoring; recovery after saved scoring is server-marked.

**Manual Sweep** remains a separate scorer-declared bonus. **Category Sweep**
remains the automatic same-golfer Long Drive/Blue Plate bonus. Neither replaces
the new automatic High/Low Sweep, and scorers must not enter an automatic bonus
again as a manual one. Individual round-only King bonuses remain separate from
shared hole points and are already included in the displayed special total.

## Dots player description

Dots setup and saved results include a collapsed **How Dots works** description.
It follows the selected specials and distinguishes entered shot facts, calls and
category winners from automatic saved-score awards. Players enter each earned
special once; the app handles current-partner sharing and settlement.
Dots linked to Nines is described as every golfer playing alone, with one
combined settlement at the Nines stake. Dots linked to Sixes or 3s is described
with current-partner sharing and one combined settlement at that game's stake.
Saved results follow the round's rule markers: a round without them is described
with the original exact-par String (no Birdie String replacement) and no Category Sweep.

When both Long Drive and Blue Plate are enabled, the same golfer winning both
on the same par-5 hole earns one automatic **Category Sweep** dot for themselves
and each current teammate. Different winners, carried ownership and second
qualifiers do not create or multiply the bonus. Players must not repeat it as
Other or Manual Sweep.

Birdie, Eagle, String, Birdie String, Assassin and King of the Hill are calculated
when selected, using saved gross scores and declared facts. Net High/Low and its
versioned automatic Sweep are explained separately; saved legacy High/Low
without an automatic Sweep is not described as having one. Manual Sweep remains
an explicitly entered, separate agreed bonus. The description changes no rules,
saved scores, permissions or network reads.

## Course Handicap and SO

`handicapRule: "full-course-v1"` uses full captured Course Handicap (CH) in stroke
and match games. Stableford retains its configured allowance and existing exact
unrounded-CH allowance calculation. New UI definitions default to this choice.

`handicapRule: "group-low-v1"` uses the full calculated CH first, then subtracts
the lowest CH across the **entire saved playing group**, not a selected match
pair or competition team. Stableford's allowance does not apply to this choice.
For fictional CH values `[11, 4, 8, 3]`, SO is `[8, 1, 5, 0]`.

CH is calculated once for the captured 9- or 18-hole layout and each golfer's
personal/default tee. SO is allocated using that same personal tee. Nine-hole CH
is not halved again. Plus and zero handicaps remain distinct; missing CH makes
the affected group-low input unavailable, never zero. Full mode does not require
another golfer's CH. Corrected input revisions recompute derived results while
preserving original captures, raw cards, score locks and audit receipts.

All Dots and Churchie specials remain **personal gross**: String, Birdie String,
Birdie, Eagle, Sandy, Hogan, Seve, Poley and called Paree/Murphy/Poley Murphy.
A raw 5 on personal par 4 is not a String qualifier even if SO supplies a stroke
and the base High/Low comparison uses net 4. Distance and category qualifications
also remain unchanged. Score entry shows CH and applicable whole-group SO,
not a hole's received-stroke count.

When Dots is linked to Wolf version 2, Nines, Sixes or 3s, the scorecard opens on
both games combined, as the Board and Games totals do. A hole stays pending until
both games have it. Each game can still be chosen alone. The Board opens on the
combined total too, unless several groups play and a field-wide game is listed
first.

Scorecard stroke dots follow the selected game's effective SO when applicable,
including an explicitly linked Wolf context. Full/gross and strokes-only views
retain CH dots. The full saved group supplies the minimum even in an individual
card. Personal tee allocation, gross score marks and counting-ball roles remain
unchanged; unavailable SO never becomes scratch.

Poley Murphy's explicit called checkbox opts into a score-derived **exact
personal gross par** target. It does not infer a call or a long putt from strokes.
Birdie is not a made Poley Murphy; ordinary Poley still permits par or birdie.
Unplayed remains pending, pickup/DNF misses. Legacy manual calls remain manual
until explicit opt-in, preserving their identities and existing multipliers.

Compatible owner input corrections apply without deleting retained special
claims. A claim that no longer qualifies is withheld and flagged for review;
unrelated known specials and Churchie High/Low remain available. Related totals
remain provisional, not final settlement. Invalid manual success is not
silently changed into an opponent-awarding failure. Correction award audits
include standalone Churchie version 3 and never rewrite original receipts.

## Starting holes and carries

Group circuits wrap through the captured layout from the saved starting hole.
Changing the start affects the group's navigation and all circuit-based games.
It is a conditional round-setup write, not an independent game-settings write.
Quick-round starting-hole choices are visible for each group without opening
its roster editor. Organizer round setup retains the same shared choice.

New Wolf games choose **First Wolf, Second Wolf, Third Wolf and Fourth Wolf**
in score entry on the saved group's first tee, before the declaration, not in
round/game setup. Shotgun starts use the shared saved starting hole.
`orderMode: "first-tee-v1"` stores one immutable order receipt on the canonical
group-first card. Raw scoring remains possible without it; Wolf stays pending.
Other groups do not block order entry. Late recovery is server-marked, and raw
edits, clears and retries preserve the saved order and final-hole comeback
receipts. Unmarked saved Wolf games retain their original setup rotation.

New or explicitly changed Skins carryovers require the **entire round** to be
one saved group containing exactly four golfers. The configuration uses
`carryOrder: "shared-group-v1"` and awards carries in that foursome's actual
circuit. There are no separate per-group Skins contests. Noncarry Skins remains
round-wide. Multi-group rounds are ineligible for new carries even if all their
groups start on the same hole. Final unclaimed carries remain unawarded.

New Nassau uses `playOrder: "shared-group-v1"`. Front still consists of printed
holes 1–9 and Back of 10–18; each segment is traversed in actual played order.
Overall follows the entire shared circuit. Automatic and manual presses remain
independent bets within their parent segment, and new proofs bind the selected
rules and whole-group CH where required.

Nassau with the turn press (`turnPress: "one-down-v1"`, off by default) splits
its nines by the group's starting hole instead: Front is the first nine holes
played and Back the second, so a group starting on 10 plays 10–18 as Front.
Nassau saved without the flag keeps printed nines and never offers it.

Singles setup uses Golfer/Opponent, then the selected names throughout entry
and results. Team matches show their members and custom team names. Saved
strokes calculate the normal outcome automatically; optional concede/halve
actions do not replace raw strokes and save through the existing hole write.

## How each game scores

These descriptions moved here from the agent rule files in
`.github/instructions/`, which keep the guardrails.

### Ball Drop, Skins and Nassau

**Ball Drop** uses an explicit foursome. Each hole takes the minimum valid
combination of balls from different golfers: two balls for 1 Net + 1 Gross,
2 Net and 2 Gross, or three for 3 Net (described above). Balls are summed
relative to each golfer's personal par. Teams rank lowest total first.

**Skins** compares individual numeric gross or net strokes across the whole
round. A unique lowest score wins the skin. The golfer with the most skins ranks
first.

**Nassau** formats are singles, three pairwise individual matches, 1v2 best
ball, and 2v2 best ball or aggregate. Without a `handicapRule`, net is off the
match's lowest captured CH; with one, it uses full CH or whole-group SO.

**Nassau turn press** (opt-in rule). When a match's first nine ends with one
side exactly 1 down, that side may press the second nine, once, before its
first hole is scored. All square, 1 up or 2 or more down: no turn press.

- The second-nine bet becomes twice its configured stake, still twice after a
  stake edit. Its presses, automatic or manual, copy that doubled stake. Front
  and Overall do not change: $5-$5-$10 becomes $5-$10-$10.
- Each pairwise match decides alone. Match Play has no turn press.
- The receipt is saved on the second nine's first hole, on the canonical
  group-first card. Its proof records the first-nine result without stakes.
- If a corrected first-nine score no longer fits the receipt, it is kept for
  review and not counted, and the game's money is unavailable until then, as
  with a stale press.

**Dots on a Nassau.** A Dots game may link to a Nassau in the same playing
group (one Dots game per Nassau). It plays the Nassau's golfers and current
sides, keeps its own specials and units, and settles on its own line, never
inside the Nassau bets. Each dot is worth one of two prices, chosen in setup:

- **Half the Front stake** (default): the same all round. On a $5-$5-$10 Nassau
  a dot is $2.50, also when the turn press doubles the back nine. Half an odd
  stake rounds down to the cent; the leftover cent stays unallocated.
- **A set price**, such as $1. Zero plays for dots only.

Who earns and who pays depends on the format:

| Format | Dots sides | Settles with |
| --- | --- | --- |
| Singles | Each golfer alone | The other golfer |
| Three pairwise matches | Each golfer alone | Both other golfers |
| 1v2 | Each golfer keeps their own dots | Each opponent; the pair never settles with each other |
| 2v2 (best ball, aggregate) | The Nassau teams; dots are shared with the partner | Everyone, as partnered Dots (N = 4) |

A Walk, Pickup or failed call awards the golfer's opponents. A Nassau plays no
High/Low, so an automatic Sweep is refused (manual and Category Sweep work),
and Assassin needs partners, so only 2v2 allows it. The price stays editable
after the first score; the golfers and link stay locked, and while the Dots
game is linked, the Nassau may rearrange its sides but not change its golfers.
Deleting the Nassau deletes its Dots game in the same save.

### Wolf

**Legacy Wolf (version 1)** uses an explicit foursome order and the group's
starting hole and best ball. Without a `handicapRule`, net is off the lowest
captured CH; with one, it uses full CH or whole-group SO.

- A partnered win or loss transfers 2 points each way (+2 / -2 per player).
- Blind Wolf, declared after the drives, transfers 6 to or from the Wolf against
  2 from or to each opponent.
- PIG, declared before the drives, transfers 9 against 3 each.

**New Wolf (version 2)** earns points without deductions.

- Partnered High and Low each earn 1 point per winning teammate.
- Solo Blind Wolf earns 2 per player on the winning side; PIG earns 3.
- A picked partner may decline the Wolf. They then play alone against the other
  three, the Wolf included, on Low only, for 2 per player on the winning side,
  like Blind Wolf. It counts as the decliner's solo turn, not the Wolf's, and
  the rotation does not change. Linked Dots use the same sides and multiplier.

### Churchie

Churchie has one rule version, version 3. Versions 1 and 2 were retired on
2026-12-13; their saved games no longer load.

Churchie ranks the golfers 1 (closest approach) to 4 (farthest), or uses
tee order. Partners rotate in blocks of three played holes: 1+4 against 2+3,
then 1+3 against 2+4, then 1+2 against 3+4, repeating after nine holes.

- Stakes of 1, 2 and 3 follow the playing circuit.
- Net compares each pair's highest and lowest numeric strokes on each golfer's
  personal tee, using full CH or whole-group SO.
- High and Low carry independently across the turn. Sweep is worth its units
  times the current stake.
- Earned dots credit both partners in full, never netted.
- Specials use the Dots catalog and qualifications below; Murphy presses
  multiply its configured units.
- A pickup or DNF loses High to an all-numeric pair; the partner's numeric Low
  still competes.

### Dots specials

All qualifications use personal gross score and par.

- Hogan, Seve, Sandy, Paree, Murphy, Haz Par and Chippy allow gross par or
  better. On a par 3, Hogan and Seve drop the fairway condition.
- Sandy counts every time, from fairway or greenside bunkers, including when a
  separately called Paree is on the same hole.
- Poley allows a long par or birdie putt. A called Poley Murphy keeps its long
  par requirement.
- A Birdie does not imply Hogan, but a qualifying manual Hogan may stack with
  it.
- A Hogan may stack with a Murphy called for birdie: the chip reaches the green
  in regulation (3 on a par 5, 2 on a par 4) and one putt makes birdie. If that
  putt misses and the golfer makes par, the Murphy fails but the Hogan stands,
  and so does a Dime or Super Dime. A
  Murphy called for par has missed the green, so it never goes with a Hogan.
- Super Dime replaces Dime. Eagle never also earns Birdie.
- **String** pays on the third consecutive hole of gross par or better, then on
  every further qualifying hole in the run. **Birdie String** is the same with
  birdie or better. Rounds without `stringRules=2` keep exact-par String. When
  both qualify, only the configured Birdie String is awarded, and the underlying
  String run continues for a later par.
- **King** needs every eligible category-hole award, owned directly or through a
  carry. It is an individual 1x bonus.
- **Assassin** needs both approach qualifiers, or both longest drives, on one
  side of a 2-v-2 match. An Assassin won on Long Drive shows as **Long Drive Assassin**;
  it is the same award with the same dots, and saved rounds show the new name.

### Tilt (event-wide, demo only)

Tilt is an event-wide points competition, like event-wide Skins, not a round
game. Phase 1 is the scoring engine (`src/domain/tilt*.ts`) and a demo in the
fictional clubhouse (`#preview?view=tilt`). Nothing is saved, synchronized or
offered to real events yet.

Each hole scores on net (default) or gross score relative to the golfer's
personal par: double bogey or worse -4 (0 with negative points off), bogey 0,
par 2, birdie 4, eagle 8, albatross or better 16. Hole points are those base
points times the golfer's multiplier entering the hole, so negative points are
multiplied too. A net birdie raises the next hole's multiplier by 1, an eagle
by 2 and an albatross by 3; par or worse resets it to 1x. An optional cap of
3x, 4x or 5x limits the multiplier.

- Pickup, `X7` and DNF count as a net double bogey: -4 times the multiplier,
  then 1x. There is no separate pickup score.
- Net uses the allowance (default 100%) of captured Course Handicap, exact
  halves rounded up, with strokes by personal-tee stroke index. A missing net
  input makes the golfer's round unavailable, never scratch.
- The multiplier follows the group's actual playing order. An unplayed hole
  stops the chain: later saved holes wait, never guessed.
- Between rounds the multiplier resets or carries over; carry over is the
  default in a multi-round event. It follows configured round order. A round
  the golfer did not play passes the carry through; an unfinished round makes
  the next round's start unknown, so it waits.
- Rounds counted are all (default) or the best N. A round without saved scores
  counts as 0, or with Best N may be excluded so it can never be one of the N.
- The payout pool (default $500) pays places by whole percentages that total
  100 (default 50/30/20). Golfers tied for a place split the combined money of
  the places they occupy, in whole cents; leftover cents stay unallocated.
  With tiebreakers, equal totals compare most birdies or better across the
  event, then the best final-round score, then the final round's points on
  holes 10 to 18; golfers still level split. This is the one leaderboard that
  breaks ties, because the organizer chose it.
- An optional daily prize pays the best single-round score; ties split it.
- Scoring settings lock at the first saved score. Payout stays editable.
- Payouts are projected until every golfer completes every round. Nothing
  finalizes an event or moves money.

#### Tilt alongside or instead of event-wide Skins

Tilt and event-wide Skins are independent event competitions, each chosen per
event. Running both means two purse pots. Replacing Skins means turning
event-wide Skins off and removing its pot; saved scores are unaffected and
either competition can be switched back on. Neither changes round games, KP or
the overall competition.

Saving Tilt (phase 2) adds a versioned event configuration with revision-checked
writes and audit receipts, a `tilt` purse source with its own tie policy so the
pool pays through the existing purse, older-client negotiation (426 before any
change), and a scorecard adapter from saved rounds.

## Settings after scoring

After the first saved score, golfers, partner order, rotation and playing group
stay locked. Money games keep their stake, specials and unit counts, Sweep rules
and handicap rule editable; results recalculate for every played hole. A special
switched off mid-round is removed from every played hole. Its saved claims stay
on the cards, so switching it back on restores them. A Nassau or Match Play game
with a manual press on its current sides keeps its score basis and handicap rule.

Nassau and Match Play sides may be rearranged with golfers from the game's
playing group; the format and group stay locked. Every played hole is then
scored with the new sides. A concession, halve or manual press saved for the
earlier sides is kept on the card but no longer counted, and is listed for
review. The match is never left unavailable because of it, and a new decision
can be saved for the new sides.

Earned Wolf may change its Wolf order with the same four golfers. Every played
hole is then scored with the new rotation. A saved choice still counts when its
hole has the same Wolf as before; otherwise it is kept on the card, not counted,
and listed for review, and that hole is declared again. The final two holes keep
the saved comeback Wolf. A first-tee order must first be chosen on the tee; after
a change the rotation is the one saved in the game settings. Legacy Wolf stays
locked.

Sixes and 3s may change their P1–P4 order the same way. Every played hole is
scored with the new teams from the same first hole; the rotation length and the
first-teams method stay locked. Nothing per hole needs review, since teams are
never stored on a hole. Nines has no sides or order to change.

Rotating Dots and Churchie may change their P1–P4 order too. Every
played hole is paired with the new order and shared awards follow the new
partners; claims stay with the golfer who earned them. Fixed-partner Dots and
linked Dots keep their order locked.

## Protocol and legacy compatibility

The API advertises `gameHandicapRules: 1` in round scores. Current score, game,
purse and tester transports negotiate `gameHandicaps=1`, including digest pages,
staged publications and lean acknowledgements. Unknown or duplicate versions
require an update. Full and lean decoders validate markers, captured group-low
values and transmitted results without substituting different totals.

Updated clients additionally negotiate `gameCalculations=2`; the API advertises
`gameCalculationsVersion: 2` and narrow `pullyMurphyTargets` support. This covers
signed full-plus Wolf allocation, circuit Nassau presses, isolated special
review and score-derived Poley Murphy. Compatible unaffected old reads remain
available; affected old reads and business writes require an update before
mutation. New full-net Wolf writes require version-2 support even before
captured inputs could become plus. Full/lean numerical authority is preserved.

Opt-in 3s High/Low separately negotiates `dotsHighLow=1` and
requires the advertised `dotsHighLowVersion: 1`. Older affected requests must
update before reading or publishing new definitions/results. Full and lean
decoders retain separate transmitted base contests, special totals and combined
standings; lean reconstruction never replaces a transmitted numerical value.

New rotating version-3 games require the composite `dotsRules=3` and
`dotsHighLow=2` negotiation, advertised Dots rules version 3 and High/Low
capability 2. This binds both first-team methods and automatic High/Low Sweep
calculations. Unaffected legacy projections retain their supported capability
versions; affected old reads, writes and staged publications fail with 426
before mutation. Original saved rules, scores, captures and audits are retained.

Nines negotiates `nines=1` or `nines=2` on every request that also sends
`dotsRules=3`. The API advertises the `nines` game kind only to those clients.
Older clients reading or writing a round that contains Nines receive 426 before
any change; rounds without Nines read exactly as before. `nines=2` adds Dots
linked to Nines, advertised as `ninesLinkedDots: true` on round scores. A
`nines=1` client still reads plain Nines but receives 426 for any round with
Dots linked to Nines.

The Sixes game negotiates `sixes=1` or `sixes=2` on every request that also
sends `nines=2&ballDrop=2`. The API advertises the `sixes` game kind only to
those clients. Older clients reading or writing a round that contains a Sixes
game, or a score carrying a Sixes order receipt, receive 426 before any change;
rounds without Sixes read exactly as before. Rotating Dots Sixes and 3s are
unaffected. `sixes=2` adds Dots linked to Sixes, advertised as
`sixesLinkedDots: true` on round scores. A `sixes=1` client still reads plain
Sixes but receives 426 for any round with Dots linked to Sixes.

Ball Drop 3 Net negotiates `ballDrop=2` on every request that also sends
`nines=2`, and the API advertises `ballDropThreeNet: true` on round scores.
Older clients reading or writing a round that contains a 3 Net game receive
426 `BALL_DROP_CLIENT_UPDATE_REQUIRED` before any change; rounds without it read
exactly as before. Setup offers 3 Net only when the capability is advertised.

First-tee Wolf order separately negotiates `wolfOrders=1`, with advertised
`wolfOrderVersion: 1`. Affected old reads and score, game, correction and purse
publications fail before mutation. No general setup permission is added.

Dots linked to a Nassau negotiates `nassauDots=1`, and the API advertises
`nassauDots: true` on round scores. Older clients reading or writing a round
with one receive 426 `NASSAU_DOTS_CLIENT_UPDATE_REQUIRED` before any change;
rounds without one read exactly as before. Game templates never hold linked
Dots, so template routes need no marker for it.

A Hogan with a Murphy called for birdie negotiates `hoganMurphy=1`, and the API
advertises `hoganBirdieMurphy: true` on round scores. Older clients reading or
writing a round that holds the pair receive 426
`HOGAN_MURPHY_CLIENT_UPDATE_REQUIRED` before any change, including round
corrections and Handicap Index refreshes; rounds without it read exactly as
before. The same capability lets a Dime stand beside a birdie Murphy
that missed but made par. Older clients can read that, so it needs no 426.

A Wolf partner who declined negotiates `wolfDecline=1`, and the API advertises
`wolfPartnerDecline: true` on round scores. Older clients reading or writing a
round that holds one receive 426 `WOLF_DECLINE_CLIENT_UPDATE_REQUIRED` before
any change, including round corrections and Handicap Index refreshes; rounds
without one read exactly as before.

Unmarked saved definitions retain their original rules: Stableford allowance,
full-CH stroke games, off-low Churchie/Wolf, and match-participant-low
Nassau/Match Play. Unmarked Nassau retains printed-order rules and original
proofs. Churchie versions 1 and 2 are the one exception: they were retired, not
migrated, so a saved game of either fails closed instead of loading.

Unmarked saved multi-group Skins carries remain readable and unchanged.
An unchanged old echo or raw score save does not migrate them. A new or edited
carry configuration must explicitly adopt the one-foursome rule before
publication. Affected unsupported reads/writes fail with HTTP 426 before a
business mutation; immutable inactive upload parts may be retained for retry,
but cannot publish an unsupported configuration. Existing permission, quota,
revision, idempotency, correction and audit checks remain authoritative.
