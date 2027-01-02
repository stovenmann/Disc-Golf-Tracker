# Redesign: opponents, friends' history and a new look

Agreed with Steve on 2026-11-07. Build it in the order at the end. Slice 1 (the Clubhouse look) is
built and live as artifact version 10; slices 2 to 4 are not built.

The screens are on a private Claude design canvas: https://claude.ai/artifact/JaLgtx8yW6VySAYkPytgTH.
The canvas's source is in `design/canvas/`: one `.dc.html` file per screen plus `canvas.json`.
These files need the canvas runtime to render, so they are a reference, not pages to open. Each
screen's `theme()` holds the exact colours and fonts of all three looks that were compared. Every
name and number on the canvas is sample data.

## Decisions

- **Look: A · Clubhouse.** Cream scorecard paper, bottle green and brass, serif headings and
  numerals (Libre Caslon Text), Inter for everything else. Tokens, from `design/canvas/Main.dc.html`:
  - Colours: background `#F3EEE2`, surface `#FBF8F1`, ink `#1C2A21`, secondary ink `#4C574F`,
    muted `#686D61`, lines `#E0D8C7`, accent and under par `#1F4A34` (text on it `#F8F3E7`),
    soft fill `#E7ECE2`, brass `#83673A`, over par `#984A2C`.
  - Score mix: par `#D3CAB4`, bogey `#C68B69`.
  - Shapes: radius 14px, pill buttons.
  - Scores: under par is a filled circle; over par, or a hole lost, is an outlined square. Shape
    carries the meaning, not colour alone.
- **Dark mode (confirmed 2026-11-07):** Clubhouse cream is the default, whatever the phone's own
  setting. A switch in Settings turns on the Twilight colours (row B on the canvas) with the
  Clubhouse fonts, not Twilight's. The choice is kept on the phone, not in the saved data.
- **Formats, chosen at tee-off:**
  - *Classic:* lowest total strokes wins.
  - *Match play:* each hole is won, lost or halved; the card shows the match status
    ("Steven 2 up with 12 to play").
  - *Best disc:* doubles. Two-player teams both throw and play the better disc, posting one team
    score per hole. Also record whose disc was played on each hole.
- **Players are a roster on one phone.** Steven keeps score for everyone; friends don't open
  the app.
- **Tabs: Play · Rounds · Players · Courses.** Players replaces Stats:
  - Your page: trend, scoring mix, toughest holes, rivals.
  - Each friend's page: your head-to-head record by format, your record as best disc partners,
    the last five meetings, and their own form.
- Bests and averages count complete rounds only. This is already in `index.html`.

## Added along the way

- **Standings during a round** (asked for by Steve, built 2026-11-30). A leaderboard sits under the
  course name on the scorecard and stays pinned at the top while the card scrolls.
  - One tile per player, ranked by score to par so far (lowest first), with the holes played
    under it. Ties share a place ("T3"). The leader's tile is filled in the accent colour,
    unless everyone is level.
  - Players with nothing scored yet have no place and sit at the end; a player alone has no
    place at all.
  - With more players than fit across the phone (five or more), the row swipes sideways, and
    long names are shortened.
  - It re-ranks on every tap, without redrawing the card.
  - Steve chose this layout (A) over a ranked list (B) from mock-ups made in the real app with
    made-up players. The ranking is by score to par, not strokes, so a player with a hole still
    to enter isn't put ahead on fewer strokes.
- **Share a round by email** (asked for by Steve, built 2027-01-02).
  - An open round in Rounds has Share round beside Delete round. It shows the email as it will look,
    with one button, Copy for email. Steve pastes it into his own mail app; the app sends nothing.
  - Steve chose the full report over a quick recap, from mock-ups, and no separate version for texts.
    It has the result, how it went (who came back, where the lead changed for good, the swing, each
    nine), the scorecard in nines, a line on each player, highlights, and his record against each.
  - It includes how each player did against their usual there, from 2 earlier full rounds on the same
    course, tees and nine. Records and comparisons stop at the round shared, so an old one reads as it
    did that day.
  - Places and the story compare players who scored the same holes: everyone who finished, or the
    whole group when they all stopped together.
  - His discs (his choice), his disc notes and the app's address are never in it.
  - Copying selects the page on screen and copies that, because on iPhones the newer clipboard calls
    lose the formatting in some apps. The email uses only tables and styles on each tag. Checked by
    pasting into a plain editable page in Edge, not yet in a real mail app.
- **You vs a friend** (an idea of Claude's that Steve chose from a mock-up, built 2027-01-01).
  - On Steven's own Stats page, under Your courses, You vs lists everyone he's played with, with his
    record against each. Tapping one opens them on every course: won and lost, strokes better or worse
    a round, holes won and lost, the record by course, and every round together.
  - On one course: the holes each of them gains on, then every hole with strokes gained or lost as a
    bar from the middle, Steven's best first, and holes won and lost. Tapping a hole shows both of
    their scores on it, every time they both played it.
  - During a round, a hole's card adds a line for each partner he has history with there: "Against
    Pat here: won 1, lost 0, tied 4."
  - Only rounds they were both in count. The record counts rounds both finished, 9s included; hole by
    hole counts every hole they both scored. Short and long tees stay apart.
  - Friends are found by name until the roster (slice 2). Names that differ only by capitals or
    spaces are one person; "Pat" and "Patrick" are two.
- **Course stats and hole history** (asked for by Steve, built 2026-12-31).
  - On Stats, Course bests became Your courses: each course and its tees, with rounds, average and
    best. Tapping one opens that course, for whichever player is picked. A course with no full round
    is listed too, for its holes.
  - A course shows its rounds, best (with its date) and average; a short summary; its own trend; and
    hole by hole, with a Short / Long switch when both have been played.
  - Hole by hole opens on Every round (Steve's choice): a grid of the score on each hole, oldest to
    newest, the hole and its average staying put while the last 20 rounds scroll between them.
    Averages is one tap away: each hole's average against par as a bar from the par line, hardest
    first, and whether it's better or worse lately.
  - Tapping a hole in either view opens its card: average, best, last 3, rounds; scores over time;
    results by tee disc; and every round with the discs thrown. It steps hole to hole.
  - During a round, the "You here" line opens the same card for that hole. Steve chose a card over
    opening in place, which pushed the score buttons off the screen. It adds his pace: his score so
    far against his average on the same holes. Stepping in the card doesn't move the scorecard.
  - What counts: rounds, best, average and trend use full rounds only. Hole by hole uses every
    finished round that scored the hole, so 9s and rounds given up early count there.
  - Better or worse lately compares the last 3 with the ones before, from 6 rounds on. For a hole,
    a change under 0.3 strokes reads "same".
  - The summary says only what the rounds can support: the (up to three) costliest holes; front
    against back 9 and the best score on every hole, once every hole has been played.
- **Short and long tees** (asked for by Steve, built 2026-12-21).
  - The course editor has Tees: One set, or Short & long. With both, every hole shows its short and
    long par side by side, each its own button. Long starts as a copy of Short. Steve chose this
    layout (B) over switching between two grids (A), from mock-ups made with Bellevue's pars.
  - New round asks for the tees when the course has both; Short is picked to begin with. The round
    plays those pars, and its tees are named on the scorecard, in Rounds and in Stats.
  - Steve's rule: every round recorded before its course was split counts as Short. Nothing in those
    rounds is rewritten: a round with no tee saved reads as Short while its course has both, and it
    keeps the pars it was played with.
  - Course bests, the hole history line and each disc's top holes keep Short and Long apart. Steve
    chose this over sharing history between holes with the same par.
  - If a course goes back to one set, its Long rounds stay marked Long.
  - Data: courses add `longPars` (as long as `pars`, which holds the short ones); rounds add `tee`
    (`short` or `long`), only on a course with both.
- **Discs in past rounds** (asked for by Steve, built 2026-12-20). Opening a finished round in
  Rounds shows, under each hole where Steven logged discs, a line spanning the row: the discs in
  order ("Heat → Truth → Aviar"), plus "· +2 without a disc" when he took strokes he didn't log.
  Below the table, the round's tally: "Your discs: Judge ×2, Aviar ×1, ...", most thrown first. A
  disc deleted from My Bag since still shows by the name it had. Nothing shows in rounds where he
  logged no discs.
- **Hole memory and disc results** (from the backlog Claude suggested; Steve picked these two,
  built 2026-12-20).
  - Under each hole's heading on the scorecard, one quiet line from Steven's finished rounds on
    the same course: "You here · avg 3.0 · best 2 · 3 rounds · last tee Volt". The round being
    played doesn't count. Nothing shows when he isn't playing or hasn't played the hole there.
    Courses with A and B baskets mix both pins in the average.
  - A disc's card in My Bag gets "Your throws", from the discs logged in any round: how many
    times and in how many rounds; off the tee, with his average against par on those holes;
    holed out with it (the last disc on a hole whose score equals the discs logged, so a hole
    with unlogged penalty strokes doesn't count); and the three holes he tees off with it most.
    A disc not thrown yet says how to start.
- **Discs per throw** (asked for by Steve, built 2026-12-18). Optional, and only on Steven's row:
    nothing changes for anyone else.
  - Under his row on the scorecard, a strip of the discs in his bag. He taps the disc after each
    throw: that logs it and adds a stroke to his score. The line above shows the hole's discs in
    order ("River → Buzzz → Pure") with Undo.
  - + still adds a stroke with no disc (a penalty). Undo takes back the last disc and a stroke.
    Taking his score below the discs logged drops the last ones.
  - The chips start with up to three discs thrown on the nearest other holes (marked), then the
    bag, fastest first. The order is set when the hole is shown and never changes while it's
    played, so a chip doesn't move under a finger.
  - Shown only when a player is named Steven and My Bag has discs in it. Until the roster (slice
    2) says who "me" is, Steven is found by name.
  - Steve chose this (B, tap as you throw) over filling in discs after the hole (A), from
    mock-ups made with his own bag.
  - Data: rounds add `throws: {<hole index>: [{id, mold}, ...]}`, Steven's only. The mold is
    kept so a disc deleted later still shows by name.
- **Front and back 9s** (asked for by Steve, built 2026-12-18).
  - On an 18-hole course, New round offers All 18, Front 9 or Back 9. A 9 is saved on the round
    as `nine` (`front` or `back`). Its scorecard shows only those nine holes (a back 9 runs 10 to
    18), its header gives the nine and its par, and it finishes after its ninth hole.
  - A finished round on an 18 with exactly holes 1-9 or 10-18 scored also counts as that nine,
    so rounds finished early after nine holes before this change count too.
  - Rounds names the nine, shows only its holes, and doesn't call a complete 9 "thru 9".
  - Stats keeps 18s and 9s apart: a switch at the top (18 holes, 9 holes) when there is more
    than one kind, each with its own tiles, trend and course bests. Front and back bests are
    listed apart. Rounds on 9-hole courses count with the 9s, no longer mixed with 18s.
- **My Bag** (asked for by Steve, built 2026-12-13). A fifth tab, Bag, between Stats and Courses.
  When slice 4's Players tab replaces Stats there are still five.
  - It opens on a bag chart: speed up the side, stability (turn + fade) across, one pill per
    disc. Filled pills are in the bag, outlined ones on the shelf. Pills that would touch in a
    row are stacked. It's drawn for a right-hand backhand.
  - Below it, the discs by slot, drivers on top: distance drivers, fairway drivers, midrange,
    putt & approach, then the shelf. Inside each, the fastest disc comes first, as on the chart.
    Each section starts collapsed, showing its count and the molds in it, and opens with a tap
    to show the four numbers. An open section stays open while the app is open (Steve asked for
    this on 2026-12-13).
  - Tapping a disc, in the chart or the list, opens its card: a drawing of its flight, the four
    numbers, and a note that saves as it's typed. From there it moves to the shelf and back, or
    is edited or deleted.
  - Discs are added one at a time, or by pasting a list, one disc per line:
    `maker - mold - plastic - slot - speed/glide/turn/fade`. Only the mold and the four numbers
    are needed. A line saying "Not in the bag" or "Shelf" puts the discs after it on the shelf.
    Discs already saved are left out, matched one for one on maker, mold and plastic.
  - Discs save through the same outbox as rounds, so a note typed with no signal waits on the
    phone until it can save.
  - Steve chose this layout (B, the chart) over a list with a small flight drawing per disc (A),
    from mock-ups made with his own bag.
  - Data: `discs/<id>`: `{brand, mold, plastic, type, speed, glide, turn, fade, inBag, note,
    createdAt}`, where `type` is `putter`, `midrange`, `fairway` or `driver`. The Worker's
    `discs` collection sits in the same table as rounds and courses, so no database change was
    needed.

## Build order

Each slice:
- Write checks in `test/tests.js` first wherever there is logic.
- Run the whole suite until it passes.
- Commit and push.
- Publish (move `live` up to `main`) only when Steve says so.

1. **Clubhouse look on the existing screens.** Colours, fonts, the icon tab bar, the new
   scorecard layout. No change to saved data. **Done 2026-11-07; published as artifact version 10 (commit
   `f35161f`).** Where it
   differs from the canvas, and why:
   - The tabs are already in the final order (Play · Rounds · Stats · Courses). Stats sits where
     Players will go in slice 4.
   - Settings is a sliders button at the top of Play. It opens a sheet that holds the
     Clubhouse/Twilight switch.
   - The scorecard title is the course name, with the date and par above it. The format name
     takes the title in slice 3.
   - The hole grid marks each hole as scored, current or not yet played. Match results (won,
     lost, halved) come in slice 3.
   - Pause stays a one-tap button beside Map, and Finish early and Discard sit under the
     hole buttons. The canvas puts all three behind a "…" menu. Keeping them one tap away
     left every behaviour and check unchanged; the menu can follow if Steve wants it.
   - The course map viewer keeps a dark background in both looks, so maps read well.
   **Then, before slice 2: move the app to Cloudflare** (decided 2026-11-07). It gets its own
   address, the Home Screen icon and full screen. The plan and its build order are in
   `CLOUDFLARE.md`. Slices 2 to 4 are built on Cloudflare.
2. **Player roster.** Add a `players` collection. Match the names in existing rounds to roster
   entries, case-insensitively ("steven" and "Steven" are one person). Keep the original names on
   every round, so the change only adds. Take a copy of the saved data before it runs on the
   live app.
3. **Formats:** Classic, Match play, and Best disc with teams and "disc played".
4. **Players tab:** your page and the friend pages, as on the canvas.

Data shape to settle in slice 2 (a sketch, not a decision):
- `players/<id>`: `{name, isMe, createdAt}`.
- Rounds add:
  - `playerIds`;
  - `format` (`classic`, `match` or `bestdisc`);
  - for best disc, `teams` (`[[id, id], [id, id]]`), team scores keyed by team, and
    `discs` (the player whose disc was played, per team and hole).

## Working notes

- Development needs only Python 3 and a browser. Nothing else is installed (no Node, no `gh`).
- The live app runs on Cloudflare, deployed from the `live` branch, behind Steve's sign-in (see
  `CLOUDFLARE.md`). Its address isn't written in this public repo.
- The old version is the private artifact https://claude.ai/artifact/BGtnTbuWtkc7EapWecrqLc,
  last published from `index.html` at commit `f35161f` (version 10). It is left untouched.
- Claude Code's browser pane isn't signed in to the app or to claude.ai, so a session can't view
  the live app or the canvas. The test harness in `test/` is where changes get checked.
