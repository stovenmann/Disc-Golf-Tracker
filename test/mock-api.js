/* Stand-in for the scorecard's Cloudflare API (worker/index.js), for the browser checks.
   make_harness.py loads it before the app. It answers the page's fetch() calls to /api/ the way
   the Worker does:
   - GET /api/docs/<collection> sends an ETag and answers 304 when nothing changed;
   - PUT and DELETE save or remove one document;
   - POST /api/maps stores an image and answers {id, url, sizeBytes, contentType}.
   Map images themselves aren't served: <img> requests go to the test server and show broken,
   as they always have here.
   Query params:
     seed=<name>         starting data (see SEEDS)
     lat=<ms>            how long a write takes (default 60)
     read=<ms>           how long a read takes (default 20)
     up=<ms>             how long an upload takes (default 800)
     fail=1              every save, delete and upload fails as if the signal dropped (reads still
                         work, as in the original checks); switch with __mock.setFail(true|false)
     offline=1           every request fails, reads included: no signal at all;
                         switch with __mock.setOffline(true|false)
     signedout=401       every request answers as Cloudflare does when sign-in has lapsed;
     signedout=redirect  "redirect" sends its redirect to the sign-in page instead;
                         switch with __mock.setSignedOut("" | "401" | "redirect")
     server=503          every request gets the Worker's answer when its sign-in settings are
                         missing ("not set up yet"); server=500 gets its answer to a crash;
                         switch with __mock.setServer("" | "503" | "500")
     nomock=1            no API at all, like a page opened outside Cloudflare
   Every request is recorded in window.__mock.log. All data is made up. */
(function () {
  "use strict";
  const q = new URLSearchParams(location.search);
  // short enough that a save and the refresh after it both land while a finger is still on a
  // button in "A tap made while a save lands still counts"
  const LAT = Number(q.get("lat") || 60);
  const READ = Number(q.get("read") || 20);
  const UP = Number(q.get("up") || 800);
  let FAIL = q.get("fail") === "1";
  let OFFLINE = q.get("offline") === "1";
  let SIGNED_OUT = q.get("signedout") || "";
  let SERVER = q.get("server") || "";
  // the Worker's own words for each (worker/index.js)
  const SERVER_SAYS = {
    503: { code: "not_configured", message: "Sign-in isn't set up on the server yet." },
    500: { code: "server_error", message: "Something went wrong on the server. Try again." },
  };
  const day = 86400000, now = Date.now();
  const iso = (daysAgo) => new Date(now - daysAgo * day).toISOString();
  const aid = (ch) => ch.repeat(32);
  const nine = (v) => Array(9).fill(v);
  const blank = () => nine(null);

  const maple = { name: "Maple Hollow", pars: nine(3), mapUrl: "", mapAssets: [aid("a"), aid("b")], createdAt: iso(40) };
  const roundOn = (extra) => Object.assign({ courseId: "c_maple", courseName: "Maple Hollow", pars: nine(3) }, extra);
  // an 18-hole course: the front nine is par 29, the back nine par 30
  const OAK = [3, 3, 4, 3, 3, 3, 4, 3, 3, 3, 4, 3, 3, 3, 5, 3, 3, 3];
  const oak = { name: "Oak Bend", pars: OAK, mapUrl: "", mapAssets: [], createdAt: iso(60) };
  const onOak = (extra) => Object.assign({ courseId: "c_oak", courseName: "Oak Bend", pars: OAK.slice() }, extra);
  // a player's card on Oak Bend: each hole's par plus its difference, null where it wasn't played
  const oakCard = (diffs) => OAK.map((p, h) => (diffs[h] == null ? null : p + diffs[h]));
  const zeros = (n) => Array(n).fill(0), nulls = (n) => Array(n).fill(null);
  // the same course from its long tees: holes 2, 9 and 12 play one higher, par 62
  const OAK_LONG = OAK.map((p, h) => ([1, 8, 11].includes(h) ? p + 1 : p));
  const disc = (brand, mold, plastic, type, speed, glide, turn, fade, inBag, note) =>
    ({ brand, mold, plastic, type, speed, glide, turn, fade, inBag, note: note || "", createdAt: iso(5) });
  function bagOf() {
    return {
      d_aviar: disc("Innova", "Aviar", "DX", "putter", 2, 3, 0, 1, true),
      d_judge: disc("Dynamic Discs", "Judge", "Classic", "putter", 2, 4, 0, 1, true),
      d_zone: disc("Discraft", "Zone", "ESP", "putter", 4, 3, 0, 3, true),
      d_roc: disc("Innova", "Roc3", "Champion", "midrange", 5, 4, 0, 3, true),
      d_truth: disc("Dynamic Discs", "Truth", "Lucid", "midrange", 5, 5, 0, 2, true),
      d_hex: disc("Axiom", "Hex", "Neutron", "midrange", 5, 5, -1, 1, true),
      d_volt: disc("MVP", "Volt", "Neutron", "fairway", 8, 5, -0.5, 2, true),
      d_heat: disc("Discraft", "Heat", "ESP", "driver", 9, 6, -3, 1, true),
      d_firebird: disc("Innova", "Firebird", "Champion", "fairway", 9, 3, 0, 4, false),
      d_wraith: disc("Innova", "Wraith", "Star", "driver", 11, 5, -1, 3, false, "Too much for me"),
    };
  }

  const SEEDS = {
    empty: {},
    // a course that already has two map images
    maps: { courses: { c_maple: maple } },
    // a round in progress: holes 1-5 scored for both players
    midround: {
      courses: { c_maple: maple },
      rounds: {
        r_mid: roundOn({
          players: ["Steven", "Pat"],
          scores: { 0: [3, 4, 2, 3, 3, null, null, null, null], 1: [4, 3, 3, 3, 5, null, null, null, null] },
          status: "active", date: iso(0), createdAt: iso(0),
        }),
      },
    },
    // four players thru 5 holes, the second leading and two tied: for the standings
    four: {
      courses: { c_maple: maple },
      rounds: {
        r_four: roundOn({
          players: ["Steven", "Pat", "Robin", "Jules"],
          scores: {
            0: [3, 3, 3, 3, 3, null, null, null, null],
            1: [3, 2, 3, 3, 2, null, null, null, null],
            2: [4, 3, 3, 4, 4, null, null, null, null],
            3: [3, 4, 4, 3, 4, null, null, null, null],
          },
          status: "active", date: iso(0), createdAt: iso(0),
        }),
      },
    },
    // six players thru 4 holes: more standings tiles than fit across a phone
    sixmid: {
      courses: { c_maple: maple },
      rounds: {
        r_sixmid: roundOn({
          players: ["Steven", "Pat", "Robin", "Jules", "Casey", "Morgan"],
          scores: {
            0: [3, 2, 3, 3, null, null, null, null, null],
            1: [3, 3, 3, 4, null, null, null, null, null],
            2: [4, 3, 2, 3, null, null, null, null, null],
            3: [3, 3, 4, 4, null, null, null, null, null],
            4: [2, 3, 3, 3, null, null, null, null, null],
            5: [4, 4, 3, 4, null, null, null, null, null],
          },
          status: "active", date: iso(0), createdAt: iso(0),
        }),
      },
    },
    // six players, nothing scored: enough rows to scroll on a phone
    six: {
      courses: { c_maple: maple },
      rounds: {
        r_six: roundOn({
          players: ["Steven", "Pat", "Robin", "Jules", "Casey", "Morgan"],
          scores: { 0: blank(), 1: blank(), 2: blank(), 3: blank(), 4: blank(), 5: blank() },
          status: "active", date: iso(0), createdAt: iso(0),
        }),
      },
    },
    // a 9-hole course and an 18-hole one, for picking a front or back 9 at tee-off
    eighteen: { courses: { c_maple: maple, c_oak: oak } },
    // a back 9 in progress: holes 10-13 scored for both players
    backnine: {
      courses: { c_oak: oak },
      rounds: {
        r_back: onOak({
          nine: "back", players: ["Steven", "Pat"],
          scores: { 0: oakCard(nulls(9).concat([0, 0, 1, 0])), 1: oakCard(nulls(9).concat([0, 1, 0, 0])) },
          status: "active", date: iso(0), createdAt: iso(0),
        }),
      },
    },
    // Steven: two 18s on Oak Bend (+3, -1); a front 9 picked at tee-off (E, with Pat at +2); a back 9
    // that was simply finished after holes 10-18 (+2); a 9-hole round on Maple Hollow (-1); and an
    // Oak Bend round given up after 5 holes
    ninestats: {
      courses: { c_maple: maple, c_oak: oak },
      rounds: {
        r_a: onOak({ players: ["Steven"], scores: { 0: oakCard([1, 0, 0, 1, 0, 0, 0, 1, 0].concat(zeros(9))) }, status: "done", date: iso(30), createdAt: iso(30) }),
        r_b: onOak({ players: ["Steven"], scores: { 0: oakCard([0, -1].concat(zeros(16))) }, status: "done", date: iso(20), createdAt: iso(20) }),
        r_c: onOak({
          nine: "front", players: ["Steven", "Pat"],
          scores: { 0: oakCard(zeros(9).concat(nulls(9))), 1: oakCard([1, 0, 0, 1, 0, 0, 0, 0, 0].concat(nulls(9))) },
          status: "done", date: iso(15), createdAt: iso(15),
        }),
        r_d: onOak({ players: ["Steven"], scores: { 0: oakCard(nulls(9).concat([1, 0, 0, 1, 0, 0, 0, 0, 0])) }, status: "done", date: iso(10), createdAt: iso(10) }),
        r_e: roundOn({ players: ["Steven"], scores: { 0: [2, 3, 3, 3, 3, 3, 3, 3, 3] }, status: "done", date: iso(5), createdAt: iso(5) }),
        r_f: onOak({ players: ["Steven"], scores: { 0: oakCard(zeros(5).concat(nulls(13))) }, status: "done", date: iso(2), createdAt: iso(2) }),
      },
    },
    // Steven second of three, with the made-up bag: holes 1-2 scored, his discs logged on both
    throws: {
      courses: { c_maple: maple },
      discs: bagOf(),
      rounds: {
        r_throws: roundOn({
          players: ["Pat", "Steven", "Robin"],
          scores: { 0: [3, 3].concat(nulls(7)), 1: [3, 2].concat(nulls(7)), 2: [4, 3].concat(nulls(7)) },
          throws: {
            0: [{ id: "d_heat", mold: "Heat" }, { id: "d_truth", mold: "Truth" }, { id: "d_aviar", mold: "Aviar" }],
            1: [{ id: "d_volt", mold: "Volt" }, { id: "d_judge", mold: "Judge" }],
          },
          status: "active", date: iso(0), createdAt: iso(0),
        }),
      },
    },
    // Steven's history on Maple Hollow, discs logged: three finished rounds (holes 1-2), plus rounds
    // that mustn't count (another course, one he didn't play); a new round there is under way
    history: {
      courses: { c_maple: maple, c_oak: oak },
      discs: bagOf(),
      rounds: {
        r_h1: roundOn({
          // hole 4: 4 strokes but only 2 discs logged (penalties), so its last disc didn't hole out
          players: ["Steven"], scores: { 0: [3, 2, null, 4].concat(nulls(5)) },
          throws: {
            0: [{ id: "d_heat", mold: "Heat" }, { id: "d_truth", mold: "Truth" }, { id: "d_aviar", mold: "Aviar" }],
            1: [{ id: "d_volt", mold: "Volt" }, { id: "d_judge", mold: "Judge" }],
            3: [{ id: "d_hex", mold: "Hex" }, { id: "d_judge", mold: "Judge" }],
          },
          status: "done", date: iso(20), createdAt: iso(20),
        }),
        // hole 6: an ace with a disc deleted from the bag since, kept by the name it had
        r_h2: roundOn({
          players: ["Steven"], scores: { 0: [4, 3, null, null, null, 1].concat(nulls(3)) },
          throws: {
            0: [{ id: "d_heat", mold: "Heat" }, { id: "d_hex", mold: "Hex" }, { id: "d_aviar", mold: "Aviar" }, { id: "d_aviar", mold: "Aviar" }],
            1: [{ id: "d_volt", mold: "Volt" }, { id: "d_truth", mold: "Truth" }, { id: "d_judge", mold: "Judge" }],
            5: [{ id: "d_gone", mold: "Teebird" }],
          },
          status: "done", date: iso(10), createdAt: iso(10),
        }),
        r_h3: roundOn({
          players: ["Pat", "Steven"], scores: { 0: [3].concat(nulls(8)), 1: [2].concat(nulls(8)) },
          throws: { 0: [{ id: "d_volt", mold: "Volt" }, { id: "d_judge", mold: "Judge" }] },
          status: "done", date: iso(5), createdAt: iso(5),
        }),
        r_oak: onOak({ players: ["Steven"], scores: { 0: oakCard([2].concat(nulls(17))) }, status: "done", date: iso(4), createdAt: iso(4) }),
        r_pat: roundOn({ players: ["Pat"], scores: { 0: [1].concat(nulls(8)) }, status: "done", date: iso(3), createdAt: iso(3) }),
        r_now: roundOn({ players: ["Steven", "Pat"], scores: { 0: blank(), 1: blank() }, status: "active", date: iso(0), createdAt: iso(0) }),
      },
    },
    // Oak Bend with short and long tees. Steven's finished rounds: one from before the course was
    // split (no tee saved), one Short, one Long; and a Long round under way
    tees: {
      courses: { c_maple: maple, c_oak: Object.assign({}, oak, { longPars: OAK_LONG }) },
      discs: bagOf(),
      rounds: {
        r_t1: onOak({
          players: ["Steven"], scores: { 0: oakCard([1, 1].concat(zeros(16))) },
          throws: { 0: [{ id: "d_volt", mold: "Volt" }, { id: "d_truth", mold: "Truth" }, { id: "d_judge", mold: "Judge" }, { id: "d_judge", mold: "Judge" }] },
          status: "done", date: iso(20), createdAt: iso(20),
        }),
        r_t2: onOak({
          tee: "short", players: ["Steven"], scores: { 0: oakCard([-1].concat(zeros(17))) },
          throws: { 0: [{ id: "d_hex", mold: "Hex" }, { id: "d_judge", mold: "Judge" }] },
          status: "done", date: iso(15), createdAt: iso(15),
        }),
        r_t3: onOak({
          tee: "long", pars: OAK_LONG.slice(), players: ["Steven"], scores: { 0: OAK_LONG.map((p, h) => (h ? p : p + 2)) },
          throws: { 0: [{ id: "d_heat", mold: "Heat" }] },
          status: "done", date: iso(10), createdAt: iso(10),
        }),
        r_tnow: onOak({
          tee: "long", pars: OAK_LONG.slice(), players: ["Steven", "Pat"], scores: { 0: nulls(18), 1: nulls(18) },
          status: "active", date: iso(0), createdAt: iso(0),
        }),
      },
    },
    // a deeper history for course stats. Steven on Oak Bend from Short: seven full rounds, a front 9 and
    // one given up after 5 holes; one from Long; a round with no full 18 on Maple Hollow; and a round
    // from Short under way, two holes in. Pat played two of them.
    deep: {
      courses: { c_maple: maple, c_oak: Object.assign({}, oak, { longPars: OAK_LONG }) },
      discs: bagOf(),
      rounds: (() => {
        const d = (id, mold) => ({ id: "d_" + id, mold });
        // strokes against par by hole number; holes not named are par
        const card = (over, n) => oakCard(Array.from({ length: 18 }, (_, h) => (h < (n || 18) ? over[h + 1] || 0 : null)));
        const short = (days, over, more) => onOak(Object.assign({ tee: "short", players: ["Steven"], scores: { 0: card(over) }, status: "done", date: iso(days), createdAt: iso(days) }, more));
        return {
          r_s1: short(70, { 1: 1, 2: 1, 5: 2, 10: 1, 15: 1 }, { players: ["Pat", "Steven"], scores: { 0: card({}), 1: card({ 1: 1, 2: 1, 5: 2, 10: 1, 15: 1 }) } }),
          r_s2: short(60, { 1: 1, 5: 1, 10: 1, 15: 1, 16: -1 }),
          r_s3: short(50, { 1: 1, 5: 2, 10: 1, 12: 1 }),
          r_s4: short(40, { 5: 1, 10: 1, 15: 1 }, { throws: { 4: [d("volt", "Volt"), d("truth", "Truth"), d("judge", "Judge"), d("judge", "Judge")] } }),
          r_s5: short(30, { 10: 1, 3: -1 }, { throws: { 4: [d("volt", "Volt"), d("truth", "Truth"), d("judge", "Judge")] } }),
          r_s6: short(20, { 5: 1, 10: 1, 3: -1, 17: 1 }, { throws: { 4: [d("heat", "Heat"), d("hex", "Hex"), d("judge", "Judge")] } }),
          r_s7: short(10, { 10: 1, 3: -1 }, { players: ["Steven", "Pat"], scores: { 0: card({ 10: 1, 3: -1 }), 1: card({ 5: 2 }) }, throws: { 4: [d("volt", "Volt"), d("truth", "Truth"), d("judge", "Judge")] } }),
          r_front: short(8, {}, { nine: "front", scores: { 0: card({ 5: 1 }, 9) } }),
          r_early: short(3, {}, { scores: { 0: card({ 2: 1 }, 5) } }),
          r_long: onOak({ tee: "long", pars: OAK_LONG.slice(), players: ["Steven"], scores: { 0: OAK_LONG.map((p, h) => (h === 4 ? p + 2 : p)) }, status: "done", date: iso(6), createdAt: iso(6) }),
          r_maple: roundOn({ players: ["Steven"], scores: { 0: [3, 4].concat(nulls(7)) }, status: "done", date: iso(15), createdAt: iso(15) }),
          r_live: short(0, {}, { players: ["Steven", "Pat"], scores: { 0: card({ 2: 1 }, 2), 1: card({}, 2) }, status: "active" }),
        };
      })(),
    },
    // Steven against Pat on Oak Bend: four full rounds from Short, a back 9, and one Pat stopped after
    // 7 holes; one from Long; nine holes on Maple Hollow with Robin too; one Steven wasn't in; and the
    // three of them two holes into a round from Short
    versus: {
      courses: { c_maple: maple, c_oak: Object.assign({}, oak, { longPars: OAK_LONG }) },
      rounds: (() => {
        // strokes against par by hole number, for the holes from..to; holes not named are par
        const card = (over, from, to) => oakCard(Array.from({ length: 18 }, (_, h) => (h + 1 >= (from || 1) && h + 1 <= (to || 18) ? over[h + 1] || 0 : null)));
        const rd = (days, cards, more) => onOak(Object.assign({ tee: "short", players: ["Steven", "Pat"], scores: cards, status: "done", date: iso(days), createdAt: iso(days) }, more));
        return {
          r_v1: rd(60, { 0: card({ 1: 1, 5: 1, 10: 1 }), 1: card({ 1: 1, 2: 1 }) }),
          r_v2: rd(50, { 0: card({ 1: 1, 2: 1, 8: 1, 12: 1 }), 1: card({ 5: 1, 10: 2 }) }, { players: ["Pat", "Steven"] }),
          r_v3: rd(40, { 0: card({ 3: -1, 10: 1 }), 1: card({ 2: 1, 8: 1, 9: 1 }) }),
          r_v4: rd(30, { 0: card({ 5: 1 }), 1: card({ 1: 1 }) }),
          r_vback: rd(20, { 0: card({ 10: 1, 15: 1 }, 10), 1: card({}, 10) }, { nine: "back" }),
          r_vlong: rd(15, { 0: OAK_LONG.map((p, h) => (h === 2 ? p + 1 : p)), 1: OAK_LONG.slice() }, { tee: "long", pars: OAK_LONG.slice() }),
          r_vmaple: roundOn({ players: ["Steven", "Pat", "Robin"], scores: { 0: nine(3), 1: [4].concat(Array(8).fill(3)), 2: [2].concat(Array(8).fill(3)) }, status: "done", date: iso(12), createdAt: iso(12) }),
          r_vpart: rd(10, { 0: card({ 10: 1 }), 1: card({ 2: 1, 5: -1 }, 1, 7) }),
          r_vothers: rd(5, { 0: card({}), 1: card({ 1: 3 }) }, { players: ["Pat", "Robin"] }),
          r_vlive: rd(0, { 0: card({}, 1, 2), 1: card({}, 1, 2), 2: card({}, 1, 2) }, { players: ["Steven", "Pat", "Robin"], status: "active" }),
        };
      })(),
    },
    // a round to share: four players on Oak Bend from Short, with Pat five back after hole 8 and winning by
    // two, and three earlier rounds there to compare with; a back 9 alone; a round Kim left after 5 holes;
    // one the whole group stopped after 6; and two who tied
    share: {
      courses: { c_oak: Object.assign({}, oak, { longPars: OAK_LONG }) },
      discs: bagOf(),
      rounds: (() => {
        const d = (id, mold) => ({ id: "d_" + id, mold }), hex = d("hex", "Hex"), volt = d("volt", "Volt"), judge = d("judge", "Judge");
        // strokes against par by hole number, for holes 1 to n; holes not named are par
        const card = (over, n) => oakCard(Array.from({ length: 18 }, (_, h) => (h < (n || 18) ? over[h + 1] || 0 : null)));
        const rd = (days, players, cards, more) => onOak(Object.assign({ tee: "short", players, scores: Object.assign({}, cards), status: "done", date: iso(days), createdAt: iso(days) }, more));
        return {
          r_h1: rd(90, ["Steven", "Pat", "Robin"], [card({ 1: 1, 5: 1, 9: 1 }), card({ 2: 1, 12: 1 }), card({ 4: 1, 5: 2, 9: 1, 10: 1, 15: 1 })]),
          r_h2: rd(60, ["Steven", "Pat", "Robin"], [card({ 5: 1, 3: -1 }), card({ 2: 1, 5: 1 }), card({ 4: 1, 5: 1, 10: 2 })]),
          r_h3: rd(40, ["Pat", "Steven"], [card({ 8: 1 }), card({ 12: 2, 15: 1 })]),
          r_part: rd(30, ["Steven", "Kim"], [card({ 5: 1 }), card({ 2: 1 }, 5)]),
          r_stop: rd(25, ["Steven", "Robin"], [card({ 3: -1 }, 6), card({ 1: 1 }, 6)]),
          r_tie: rd(20, ["Robin", "Steven"], [card({ 1: 1, 4: 1 }), card({ 10: 1, 18: 1 })]),
          r_back: rd(10, ["Steven"], [card({ 12: 1, 15: -2 }).map((s, h) => (h < 9 ? null : s))], { nine: "back" }),
          r_big: rd(0.2, ["Steven", "Pat", "Robin", "Kim"], [
            card({ 3: -1, 6: -1, 10: 1, 12: 2, 13: 1, 17: -1 }), card({ 2: 1, 5: 1, 8: 1, 11: -1, 14: -1, 16: -1, 18: -1 }),
            card({ 1: 1, 4: 1, 5: 2, 9: 1, 10: 1, 12: 1, 15: 1 }), card({ 2: 1, 5: 2, 7: 2, 12: 1, 14: -1, 15: 2 })],
            { throws: { 0: [hex, judge, judge], 2: [volt, hex, judge], 5: [hex, judge], 11: [volt, hex, hex, judge, judge] } }),
        };
      })(),
    },
    // a made-up bag: ten discs, two on the shelf, two putters at the same spot on the chart
    bag: { discs: bagOf() },
    // one full round at +5 and one round finished early after 3 holes at -2
    partial: {
      courses: { c_maple: maple },
      rounds: {
        r_full: roundOn({ players: ["Steven"], scores: { 0: [4, 3, 4, 3, 3, 4, 3, 3, 5] }, status: "done", date: iso(12), createdAt: iso(12) }),
        r_part: roundOn({ players: ["Steven"], scores: { 0: [2, 3, 2, null, null, null, null, null, null] }, status: "done", date: iso(2), createdAt: iso(2) }),
      },
    },
  };

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const seed = SEEDS[q.get("seed") || "empty"] || {};
  const store = { courses: new Map(), rounds: new Map(), discs: new Map() };
  const versions = { courses: 0, rounds: 0, discs: 0 };
  const EPOCH = Math.floor(Math.random() * 1e12); // each page load is a different "database", as on the Worker
  Object.keys(seed).forEach((c) => Object.entries(seed[c]).forEach(([id, d]) => store[c].set(id, clone(d))));
  const maps = new Map();
  const log = [];
  const t0 = performance.now();
  const stamp = () => Math.round(performance.now() - t0);

  window.__mock = {
    store, maps, log, installed: false,
    peek: (coll, id) => (store[coll].has(id) ? clone(store[coll].get(id)) : null),
    setFail: (v) => { FAIL = !!v; },
    setOffline: (v) => { OFFLINE = !!v; },
    setSignedOut: (v) => { SIGNED_OUT = v ? String(v) : ""; },
    setServer: (v) => { SERVER = v ? String(v) : ""; },
  };
  if (q.get("nomock") === "1") return; // behave like a page with no server behind it
  window.__mock.installed = true;

  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return realFetch(input, init);
    return answer(url, init || {});
  };
  const json = (status, body, headers) =>
    new Response(JSON.stringify(body), { status, headers: Object.assign({ "content-type": "application/json; charset=utf-8" }, headers || {}) });
  function header(init, name) {
    const h = init.headers;
    if (!h) return null;
    if (h instanceof Headers) return h.get(name);
    for (const k in h) if (k.toLowerCase() === name) return h[k];
    return null;
  }
  function answer(url, init) {
    const method = String(init.method || "GET").toUpperCase();
    const parts = url.pathname.split("/").filter(Boolean); // ["api", "docs", coll, id]
    const upload = parts[1] === "maps" && method === "POST";
    const delay = upload ? UP : method === "GET" ? READ : LAT;
    return new Promise((resolve, reject) => setTimeout(() => {
      const entry = { t: stamp(), method, path: url.pathname };
      log.push(entry);
      if (OFFLINE || (FAIL && method !== "GET")) { entry.ev = "dropped"; reject(new TypeError("mock: network dropped")); return; }
      if (SIGNED_OUT === "redirect") {
        entry.ev = "redirect";
        resolve(new Response(null, { status: 302, headers: { location: "https://example.cloudflareaccess.com/cdn-cgi/access/login" } }));
        return;
      }
      if (SIGNED_OUT) { entry.ev = "signed_out"; resolve(json(401, { code: "signed_out", message: "Sign in again to save." })); return; }
      if (SERVER) { entry.ev = "server_" + SERVER; resolve(json(Number(SERVER), SERVER_SAYS[SERVER])); return; }
      if (parts[1] === "docs") {
        const coll = parts[2];
        if (!store[coll]) { resolve(json(404, { code: "not_found", message: "No such collection." })); return; }
        if (parts.length === 3 && method === "GET") {
          const tag = '"' + EPOCH + "-v" + versions[coll] + '"';
          if (header(init, "if-none-match") === tag) { entry.ev = "unchanged"; resolve(new Response(null, { status: 304, headers: { etag: tag } })); return; }
          entry.ev = "snapshot";
          const docs = [...store[coll].entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, d]) => ({ id, data: clone(d) }));
          resolve(json(200, { docs, version: versions[coll] }, { etag: tag }));
          return;
        }
        const id = decodeURIComponent(parts[3] || "");
        if (method === "PUT") {
          store[coll].set(id, clone(JSON.parse(init.body)));
          versions[coll]++;
          entry.ev = "set";
          entry.body = JSON.parse(init.body);
          resolve(json(200, { ok: true }));
          return;
        }
        if (method === "DELETE") {
          store[coll].delete(id);
          versions[coll]++;
          entry.ev = "delete";
          resolve(json(200, { ok: true }));
          return;
        }
      }
      if (parts[1] === "maps") {
        if (upload) {
          const id = (maps.size + 1).toString(16).padStart(32, "0");
          const body = init.body;
          maps.set(id, body);
          entry.ev = "upload";
          resolve(json(200, { id, url: "/api/maps/" + id, sizeBytes: (body && body.size) || 0, contentType: (body && body.type) || "image/png" }));
          return;
        }
        if (method === "DELETE") { maps.delete(parts[2]); entry.ev = "map-delete"; resolve(json(200, { ok: true })); return; }
      }
      resolve(json(404, { code: "not_found", message: "No such address." }));
    }, delay));
  }
})();
