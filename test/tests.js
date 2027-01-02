/* Acceptance checks for the scorecard. Each one loads test/harness.html (the app plus the
   runtime test double) in a phone-sized iframe with a seed, acts on it, and checks the result.
   Serve test/ on localhost, open tests.html (add ?only=<words> to run some), read the list
   or window.__results. */
"use strict";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
window.__results = results;

function openApp(query) {
  return new Promise((resolve) => {
    const old = document.getElementById("app-frame");
    if (old) old.remove();
    const f = document.createElement("iframe");
    f.id = "app-frame";
    f.width = 375;
    f.height = 667;
    f.src = "harness.html?" + query;
    // Python's test server now and then resets a connection mid-page, and a half-loaded frame
    // never fires onload: load it again rather than hang the whole run
    let tries = 0;
    const retry = setInterval(() => {
      if (++tries > 3) { clearInterval(retry); return; }
      f.src = "harness.html?" + query + "&reload=" + tries;
    }, 10000);
    f.onload = async () => {
      clearInterval(retry);
      const win = f.contentWindow, doc = f.contentDocument;
      for (let i = 0; i < 60 && !win.eval("state.loaded"); i++) await wait(50);
      await wait(250);
      resolve({
        win, doc,
        mock: win.__mock,
        $: (s) => doc.querySelector(s),
        $$: (s) => [...doc.querySelectorAll(s)],
        click(s) {
          const el = doc.querySelector(s);
          if (!el) throw new Error("nothing on screen matches " + s);
          el.click();
        },
        js: (code) => win.eval(code),
        toast: () => (doc.querySelector("#toastbox").textContent || "").trim(),
        holeShown: () => { const h = doc.querySelector(".holehead .hnum"); return h ? h.textContent : null; },
      });
    };
    document.getElementById("stage").appendChild(f);
  });
}
function expect(label, actual, wanted) {
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    throw new Error(`${label}: got ${JSON.stringify(actual)}, wanted ${JSON.stringify(wanted)}`);
  }
}
function expectTrue(label, value) {
  if (!value) throw new Error(label);
}
const plus = (p) => `[data-act="score"][data-p="${p}"][data-d="1"]`;
const checks = [];
const check = (name, fn) => checks.push({ name, fn });

/* ---------- 1. course editor ---------- */
check("Editing a course keeps its map images", async () => {
  const a = await openApp("seed=maps");
  a.click('[data-act="tab"][data-tab="courses"]');
  a.click('[data-act="editcourse"]');
  expect("thumbnails shown in the editor", a.$$("#modal .mthumbrow img").length, 2);
  a.click('#modal [data-act="cyclepar"][data-i="3"]');
  a.click('#modal [data-act="savecourse"]');
  await wait(900);
  const c = a.mock.peek("courses", "c_maple");
  expect("hole 4 par after save", c.pars[3], 4);
  expect("map images after save", c.mapAssets.length, 2);
});

/* ---------- 2. redraws on save ---------- */
check("A save doesn't redraw the scorecard or move the screen", async () => {
  const a = await openApp("seed=six");
  const main = a.$("main");
  main.scrollTop = 99999;
  const scrolledTo = main.scrollTop;
  expectTrue("the six-player card should scroll on a 375×667 screen", scrolledTo > 0);
  const btn = a.$(plus(5));
  btn.click();
  await wait(1500);
  expect("stored score for player 6, hole 1", a.mock.peek("rounds", "r_six").scores[5][0], 3);
  expectTrue("the + button was replaced after the save", a.doc.contains(btn));
  expect("scroll position after the save", main.scrollTop, scrolledTo);
});

check("A tap made while a save lands still counts", async () => {
  const a = await openApp("seed=six");
  const tap = (type, el) => {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new a.win.PointerEvent(type, { bubbles: true, pointerId: 7, clientX: r.left + 24, clientY: r.top + 24 }));
  };
  a.click(plus(1));            // first tap: par (3); its save fires 700 ms later
  await wait(650);
  tap("pointerdown", a.$(plus(1)));
  await wait(250);             // the save and its echo land while the finger is down
  tap("pointerup", a.$(plus(1)));
  await wait(1500);
  expect("stored score for player 2, hole 1", a.mock.peek("rounds", "r_six").scores[1][0], 4);
});

check("Changing holes scrolls back to the top; the hole strip follows", async () => {
  const a = await openApp("seed=six");
  const main = a.$("main");
  main.scrollTop = 99999;
  a.click('[data-act="nexthole"]');
  expect("hole shown", a.holeShown(), "Hole 2");
  expect("scroll position after Next", main.scrollTop, 0);
  a.click('[data-act="gohole"][data-i="8"]');
  const strip = a.$(".holestrip"), cur = a.$(".holestrip .cur");
  const s = strip.getBoundingClientRect(), c = cur.getBoundingClientRect();
  expectTrue("hole 9 chip is visible in the strip", c.left >= s.left - 1 && c.right <= s.right + 1);
});

/* ---------- 3. resume ---------- */
check("Reopening mid-round shows the next unplayed hole", async () => {
  const a = await openApp("seed=midround");
  expect("hole shown on open", a.holeShown(), "Hole 6");
});

check("Pause stays paused", async () => {
  const a = await openApp("seed=midround");
  a.click(plus(0));
  a.click('[data-act="exitround"]');
  await wait(1500);
  expect("screen 1.5 s after Pause", a.holeShown(), null);
  expectTrue("the round is listed as in progress", a.$('[data-act="resume"]'));
});

check("Resume picks up at the next unplayed hole", async () => {
  const a = await openApp("seed=midround");
  a.click('[data-act="exitround"]');
  a.click('[data-act="resume"]');
  expect("hole shown after Resume", a.holeShown(), "Hole 6");
});

/* ---------- 4. map uploads ---------- */
check("Adding three map images at once keeps all three", async () => {
  const a = await openApp("seed=maps");
  a.click('[data-act="tab"][data-tab="courses"]');
  a.click('[data-act="maps"]');
  a.click('#mapview [data-act="mapadd"]');
  const files = [1, 2, 3].map((n) => new a.win.File([new Uint8Array([137, 80, 78, 71, n])], `map${n}.png`, { type: "image/png" }));
  await a.js("handleMapFiles")(files);
  await wait(1200);
  expect("map images stored on the course", a.mock.peek("courses", "c_maple").mapAssets.length, 5);
  expect("thumbnails in the viewer", a.$$("#mapview .mthumb").length, 5);
});

check("Adding images in the course editor keeps old and new", async () => {
  const a = await openApp("seed=maps");
  a.click('[data-act="tab"][data-tab="courses"]');
  a.click('[data-act="editcourse"]');
  a.click('#modal [data-act="mapadd"]');
  const files = [1, 2].map((n) => new a.win.File([new Uint8Array([137, 80, 78, 71, n])], `map${n}.png`, { type: "image/png" }));
  await a.js("handleMapFiles")(files);
  expect("thumbnails in the editor", a.$$("#modal .mthumbrow img").length, 4);
  a.click('#modal [data-act="savecourse"]');
  await wait(900);
  expect("map images stored on the course", a.mock.peek("courses", "c_maple").mapAssets.length, 4);
});

/* ---------- 5. stats ---------- */
check("Rounds finished early don't count toward bests or averages", async () => {
  const a = await openApp("seed=partial");
  a.click('[data-act="tab"][data-tab="stats"]');
  const tiles = a.$$(".tile").map((t) => t.querySelector(".k").textContent + " " + t.querySelector(".v").textContent);
  expect("tiles", tiles, ["Rounds 1", "Best vs par +5", "Avg vs par +5.0"]);
  const best = a.$$(".bestlist li").map((li) => li.textContent.replace(/\s+/g, " ").trim());
  expect("course bests", best.length, 1);
  expectTrue("course best is the full round, got " + best[0], best[0].includes("32 (+5)"));
  expectTrue("Stats says a round finished early was left out", /finished early/i.test(a.$("main").textContent));
});

check("Round history marks a round finished early", async () => {
  const a = await openApp("seed=partial");
  a.click('[data-act="tab"][data-tab="history"]');
  const cards = a.$$("main .card").map((c) => c.textContent.replace(/\s+/g, " "));
  expect("rounds listed", cards.length, 2);
  expectTrue("the 3-hole round says thru 3, got " + cards[0], /thru 3/.test(cards[0]));
  expectTrue("the full round has no thru note", !/thru/.test(cards[1]));
});

/* ---------- 6. weak signal ---------- */
check("A failed save keeps the score on screen and saves once back online", async () => {
  const a = await openApp("seed=midround&fail=1");
  a.click(plus(0));                         // hole 6 is shown; enter a 3
  await wait(1600);
  expect("score on screen after the failed save", a.$("#sv-0").firstChild.textContent, "3");
  expect("stored score while offline", a.mock.peek("rounds", "r_mid").scores[0][5], null);
  a.mock.setFail(false);
  a.win.dispatchEvent(new a.win.Event("online"));
  await wait(1200);
  expect("stored score once back online", a.mock.peek("rounds", "r_mid").scores[0][5], 3);
});

check("A failed save is retried without another tap", async () => {
  const a = await openApp("seed=midround&fail=1");
  a.click(plus(0));
  await wait(1300);                         // first attempt has failed
  a.mock.setFail(false);
  await wait(3500);                         // first retry is due about 2 s after the failure
  expect("stored score after the retry", a.mock.peek("rounds", "r_mid").scores[0][5], 3);
});

check("Finishing without signal says so, and saves once back online", async () => {
  const a = await openApp("seed=midround&fail=1");
  a.click('[data-act="finish"]');
  a.click('#modal [data-act="dofinish"]');
  await wait(1200);
  expectTrue("toast should not claim it saved, got: " + a.toast(), !/Round saved/.test(a.toast()));
  expect("stored status while offline", a.mock.peek("rounds", "r_mid").status, "active");
  a.mock.setFail(false);
  a.win.dispatchEvent(new a.win.Event("online"));
  await wait(1200);
  expect("stored status once back online", a.mock.peek("rounds", "r_mid").status, "done");
});

check("Scores not yet saved survive closing the app", async () => {
  let a = await openApp("seed=midround&fail=1");
  a.click(plus(0));
  a.click(plus(1));
  await wait(300);                          // closed before any save could land
  a = await openApp("seed=midround");      // reopened with signal; the store never got them
  await wait(1200);
  expect("hole shown after reopening (hole 6 is now scored)", a.holeShown(), "Hole 7");
  const r = a.mock.peek("rounds", "r_mid");
  expect("stored scores for hole 6 after reopening", [r.scores[0][5], r.scores[1][5]], [3, 3]);
});

/* ---------- 7. normal paths still work ---------- */
check("A new round can be started, scored and finished", async () => {
  const a = await openApp("seed=maps");
  a.click('[data-act="newround"]');
  a.click('[data-act="pickcourse"]');
  a.click('[data-act="startround"]');
  expect("hole shown", a.holeShown(), "Hole 1");
  a.click(plus(0));
  a.click(plus(0));
  a.click('[data-act="finish"]');
  a.click('#modal [data-act="dofinish"]');
  await wait(1200);
  const id = a.js("state.rounds[0].id");
  const r = a.mock.peek("rounds", id);
  expect("stored round", { status: r.status, hole1: r.scores[0][0] }, { status: "done", hole1: 4 });
  expectTrue("toast says it saved, got: " + a.toast(), /Round saved/.test(a.toast()));
});

check("Discarding a round removes it for good", async () => {
  const a = await openApp("seed=midround");
  a.click(plus(0));
  a.click('[data-act="discard"]');
  a.click('#modal [data-act="dodiscard"]');
  await wait(1500);
  expect("stored round", a.mock.peek("rounds", "r_mid"), null);
  expect("screen", a.holeShown(), null);
  expect("in-progress list", a.$$('[data-act="resume"]').length, 0);
});

check("A viewer who can't write gets the view-only notice, not endless retries", async () => {
  const a = await openApp("seed=midround");
  // the platform rejects writes below a viewer's level with invalid_argument
  a.js(`DB = { doc: () => ({ set: () => Promise.reject({ code: "invalid_argument", message: "below write level" }), delete: () => Promise.reject({ code: "invalid_argument", message: "below write level" }) }) }`);
  a.click(plus(0));
  await wait(1200);
  expectTrue("view-only banner shown", /view-only/i.test(a.$("main").textContent));
  expect("changes left queued on the device", localStorage.getItem("dg.outbox.v1"), null);
});

check("The app starts with no server to save to (a plain page)", async () => {
  const a = await openApp("nomock=1");
  expect("API stand-in installed", a.mock.installed, false);
  expect("data status", a.js("state.dbStatus"), "local");
  expectTrue("no error toast, got: " + a.toast(), !/broke/i.test(a.toast()));
  a.click('[data-act="newround"]');
  expectTrue("setup screen shown", a.$('[data-act="startround"]'));
});

/* ---------- 8. on Cloudflare (CLOUDFLARE.md) ---------- */
check("Signed out mid-round: scores stay on the phone and save after signing in", async () => {
  const a = await openApp("seed=midround");
  a.mock.setSignedOut("401");               // Cloudflare's sign-in has run out
  a.click(plus(0));                         // hole 6: enter a 3; its save is refused
  await wait(1200);
  expect("score on screen", a.$("#sv-0").firstChild.textContent, "3");
  expect("stored score while signed out", a.mock.peek("rounds", "r_mid").scores[0][5], null);
  expectTrue("the top bar says signed out, got: " + a.$("#syncnote").textContent, /signed out/i.test(a.$("#syncnote").textContent));
  expectTrue("a Sign in button is offered", a.$('[data-act="signin"]'));
  a.mock.setSignedOut("");                  // signed in again
  a.win.dispatchEvent(new a.win.Event("online"));
  await wait(800);
  expect("stored score once signed in", a.mock.peek("rounds", "r_mid").scores[0][5], 3);
  expectTrue("the signed-out note is gone, got: " + a.$("#syncnote").textContent, !/signed out/i.test(a.$("#syncnote").textContent));
});

check("Cloudflare's redirect to its sign-in page counts as signed out, not as no signal", async () => {
  const a = await openApp("seed=midround");
  a.mock.setSignedOut("redirect");
  a.click(plus(0));
  await wait(1200);
  expectTrue("the top bar says signed out, got: " + a.$("#syncnote").textContent, /signed out/i.test(a.$("#syncnote").textContent));
  expect("stored score while signed out", a.mock.peek("rounds", "r_mid").scores[0][5], null);
});

check("Opened with no signal, the app still shows the round this phone last saw", async () => {
  let a = await openApp("seed=midround");   // a normal visit keeps a copy on the phone
  expect("hole shown on the first visit", a.holeShown(), "Hole 6");
  a = await openApp("seed=midround&offline=1"); // reopened with no signal at all
  expect("hole shown with no signal", a.holeShown(), "Hole 6");
  expect("rounds on screen", a.js("state.rounds.length"), 1);
});

check("A copy kept from another server is never shown as current", async () => {
  let a = await openApp("seed=maps");       // this phone keeps a copy with no rounds in it
  expect("rounds on the first server", a.js("state.rounds.length"), 0);
  a = await openApp("seed=midround");       // a different server (a recreated database) has one
  expect("hole shown from the new server", a.holeShown(), "Hole 6");
});

check("Map images load from the scorecard's own address", async () => {
  const a = await openApp("seed=maps");
  a.click('[data-act="tab"][data-tab="courses"]');
  a.click('[data-act="maps"]');
  expect("map viewer image", a.$("#mapimg").getAttribute("src"), "/api/maps/" + "a".repeat(32));
  a.click('#mapview [data-act="mapclose"]');
  a.click('[data-act="editcourse"]');
  expect("editor thumbnails", a.$$("#modal .mthumbrow img").map((i) => i.getAttribute("src")),
    ["/api/maps/" + "a".repeat(32), "/api/maps/" + "b".repeat(32)]);
});

check("A server that answers with a problem says so, not \"no connection\"", async () => {
  // what Steve saw at the first deploy: the sign-in settings hadn't reached the server
  const a = await openApp("seed=midround");
  a.mock.setServer("503");
  a.click(plus(0));
  await wait(1500);                              // the save fires after 700 ms and is refused
  expect("top bar", a.$("#syncnote").textContent, "server problem — kept on this phone");
  expectTrue("the toast doesn't blame the signal: " + a.toast(), !/no connection/i.test(a.toast()));
  expectTrue("the toast gives the server's own words: " + a.toast(), /Sign-in isn't set up on the server yet/.test(a.toast()));
  expectTrue("the banner gives the server's own words", /Sign-in isn't set up on the server yet/.test(a.$("#main").textContent));
  expect("the score stays on screen", a.js("state.rounds.find(r => r.id === 'r_mid').scores[0][5]"), 3);
  a.mock.setServer("");                          // fixed in the dashboard
  await wait(3500);                              // the first retry comes about 2 s after the refusal
  expect("stored score for player 1, hole 6", a.mock.peek("rounds", "r_mid").scores[0][5], 3);
  expect("top bar once the server is fixed", a.$("#syncnote").textContent, "");
  expectTrue("the banner is gone once the server is fixed", !/isn't set up/.test(a.$("#main").textContent));
  // opened while the server has a problem: the screen says so instead of looking empty
  const b = await openApp("seed=maps&server=500");
  expect("top bar on opening", b.$("#syncnote").textContent, "server problem — kept on this phone");
  expectTrue("the banner on opening", /Something went wrong on the server/.test(b.$("#main").textContent));
});

/* ---------- 9. Home Screen and full screen ---------- */
// The manifest and icons live in public/ beside the page; make_harness.py copies them next to
// the harness, so they resolve against the page the way they will on Cloudflare.
function loadImage(url) {
  return new Promise((ok, bad) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => bad(new Error("no image at " + url));
    img.src = url;
  });
}
function cornerColour(img) {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0);
  const d = g.getImageData(2, 2, 1, 1).data;
  return "#" + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
}
const metaOf = (a, name) => { const m = a.$(`meta[name="${name}"]`); return m ? m.getAttribute("content") : null; };

check("Added to the Home Screen, it shows the basket icon and the name Disc Golf", async () => {
  const a = await openApp("seed=empty");
  const link = a.$('link[rel="apple-touch-icon"]');
  expectTrue("the page names a Home Screen icon", link);
  const img = await loadImage(new URL(link.getAttribute("href"), a.doc.baseURI).href);
  expect("icon size", [img.naturalWidth, img.naturalHeight], [180, 180]);
  expect("icon background (bottle green)", cornerColour(img), "#1F4A34");
  expect("name under the icon", metaOf(a, "apple-mobile-web-app-title"), "Disc Golf");
  const tab = a.$('link[rel="icon"]');
  expectTrue("the browser tab shows the basket too", tab);
  await loadImage(new URL(tab.getAttribute("href"), a.doc.baseURI).href);
});

check("Opened from the Home Screen, it runs full screen like an app", async () => {
  const a = await openApp("seed=empty");
  expect("full screen on an iPhone", metaOf(a, "apple-mobile-web-app-capable"), "yes");
  expect("full screen on other phones", metaOf(a, "mobile-web-app-capable"), "yes");
  expectTrue("the page reaches under the notch and the home bar", /viewport-fit=cover/.test(metaOf(a, "viewport") || ""));
  const link = a.$('link[rel="manifest"]');
  expectTrue("the page names a web-app manifest", link);
  // Cloudflare's sign-in turns away a manifest fetched without the sign-in cookie
  expect("the manifest is fetched signed in", link.getAttribute("crossorigin"), "use-credentials");
  const at = new URL(link.getAttribute("href"), a.doc.baseURI);
  const res = await fetch(at.href, { credentials: "include" });
  expectTrue("the manifest is served", res.ok);
  const m = await res.json();
  expect("display", m.display, "standalone");
  expect("name", m.name, "Disc Golf Scorecard");
  expect("short name", m.short_name, "Disc Golf");
  const home = new URL("./", at).href;
  expect("opens on the scorecard's own page", new URL(m.start_url, at).href, home);
  expect("stays inside the scorecard", new URL(m.scope, at).href, home);
  expect("splash colour (Clubhouse cream)", String(m.background_color).toUpperCase(), "#F3EEE2");
  const sizes = [];
  for (const i of m.icons || []) {
    const img = await loadImage(new URL(i.src, at).href);
    expect(i.src + " size", img.naturalWidth + "x" + img.naturalHeight, i.sizes);
    expect(i.src + " background (bottle green)", cornerColour(img), "#1F4A34");
    sizes.push(i.sizes);
  }
  expect("icon sizes in the manifest", sizes.sort(), ["192x192", "512x512"]);
  // with the page under the notch, the bars pad themselves clear of it and of the home bar
  const rules = [...a.doc.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch (e) { return []; } });
  const css = (sel) => { const r = rules.find((x) => x.selectorText === sel); return r ? r.style.cssText : ""; };
  expectTrue("the top bar clears the notch", /safe-area-inset-top/.test(css("header.topbar")));
  expectTrue("the tab bar clears the home bar", /safe-area-inset-bottom/.test(css("nav.tabs")));
});

check("The phone's status bar takes the look's colour, Clubhouse or Twilight", async () => {
  const bar = (a) => metaOf(a, "theme-color");
  const page = (a) => a.win.getComputedStyle(a.doc.body).backgroundColor;
  const rgb = (a, colour) => {
    const s = a.doc.createElement("i");
    s.style.color = colour;
    a.doc.body.appendChild(s);
    const c = a.win.getComputedStyle(s).color;
    s.remove();
    return c;
  };
  const cream = "rgb(243, 238, 226)", twilight = "rgb(14, 21, 17)";
  // iOS draws its own bar, tinted with this colour, so the clock stays readable in both looks
  let a = await openApp("seed=empty");
  expect("status bar style", metaOf(a, "apple-mobile-web-app-status-bar-style"), "default");
  expectTrue("the page names a status bar colour", bar(a));
  expect("page in Clubhouse", page(a), cream);
  expect("status bar in Clubhouse", rgb(a, bar(a)), cream);
  a.click('[data-act="settings"]');
  a.click('#modal [data-act="setlook"][data-look="twilight"]');
  expect("page after choosing Twilight", page(a), twilight);
  expect("status bar after choosing Twilight", rgb(a, bar(a)), twilight);
  a = await openApp("seed=empty");          // Twilight is kept on this phone
  expect("page on reopening", page(a), twilight);
  expect("status bar on reopening", rgb(a, bar(a)), twilight);
  a.click('[data-act="settings"]');
  a.click('#modal [data-act="setlook"][data-look="clubhouse"]');
  expect("status bar back in Clubhouse", rgb(a, bar(a)), cream);
});

/* ---------- 10. standings during a round ---------- */
const minus = (p) => `[data-act="score"][data-p="${p}"][data-d="-1"]`;
// the leaderboard as shown: one entry per tile, left to right
const board = (a) => a.$$("#standings .stile").map((t) => ({
  place: (t.querySelector(".sp") || { textContent: "" }).textContent,
  name: t.querySelector(".snm").textContent,
  toPar: t.querySelector(".stp").textContent,
  thru: t.querySelector(".sst").textContent,
  lead: t.classList.contains("lead"),
}));
const col = (rows, key) => rows.map((r) => r[key]);

check("The standings rank players by score to par, and ties share a place", async () => {
  const a = await openApp("seed=four");
  expect("hole shown", a.holeShown(), "Hole 6");
  const b = board(a);
  expect("order", col(b, "name"), ["Pat", "Steven", "Robin", "Jules"]);
  expect("places", col(b, "place"), ["1", "2", "T3", "T3"]);
  expect("scores to par", col(b, "toPar"), ["−2", "E", "+3", "+3"]);
  expect("holes played", col(b, "thru"), ["thru 5", "thru 5", "thru 5", "thru 5"]);
  expect("the leader is marked", col(b, "lead"), [true, false, false, false]);
});

check("The standings follow each score as it's entered", async () => {
  const a = await openApp("seed=four");
  a.click(minus(2));                 // Robin: a 2 on the par 3 sixth, +2 now, alone in third
  let b = board(a);
  expect("order after Robin's birdie", col(b, "name"), ["Pat", "Steven", "Robin", "Jules"]);
  expect("places after Robin's birdie", col(b, "place"), ["1", "2", "3", "4"]);
  expect("Robin's line", [b[2].toPar, b[2].thru], ["+2", "thru 6"]);
  a.click(minus(0));
  a.click(minus(0));                 // Steven: an ace, -2, level with Pat at the top
  b = board(a);
  expect("places after Steven's ace", col(b, "place"), ["T1", "T1", "3", "4"]);
  expect("names after Steven's ace", col(b, "name").slice(0, 2).sort(), ["Pat", "Steven"]);
  expect("both leaders are marked", col(b, "lead"), [true, true, false, false]);
  // the save goes out 0.7 s after the last tap, later on a slow first load: wait for it, then
  // for the refresh that follows it, and the board stays as it was
  for (let i = 0; i < 50 && a.mock.peek("rounds", "r_four").scores[0][5] !== 1; i++) await wait(100);
  expect("stored ace", a.mock.peek("rounds", "r_four").scores[0][5], 1);
  await wait(400);
  expect("places after the saves", col(board(a), "place"), ["T1", "T1", "3", "4"]);
});

check("The standings stay on screen while scoring, and every player gets a full tile", async () => {
  const a = await openApp("seed=sixmid");
  const main = a.$("main");
  main.scrollTop = 99999;
  expectTrue("the six-player card should scroll on a 375×667 screen", main.scrollTop > 0);
  const pin = a.$(".standpin").getBoundingClientRect(), top = main.getBoundingClientRect().top;
  expect("standings top, scrolled to the bottom", Math.round(pin.top - top), 0);
  const tiles = a.$$("#standings .stile").map((t) => Math.round(t.getBoundingClientRect().width));
  expect("tiles", tiles.length, 6);
  expectTrue("every tile is at least 76 px wide, got " + tiles.join(", "), tiles.every((w) => w >= 76));
  const row = a.$("#standings");
  expectTrue("the row swipes sideways for the players that don't fit", row.scrollWidth > row.clientWidth);
});

check("The standings show nobody ahead before a score, or when all are level", async () => {
  const a = await openApp("seed=six");
  let b = board(a);
  expect("places before a score", col(b, "place"), ["", "", "", "", "", ""]);
  expect("scores before a score", col(b, "toPar"), ["E", "E", "E", "E", "E", "E"]);
  expect("leaders before a score", b.filter((r) => r.lead).length, 0);
  a.click(plus(0));
  a.click(plus(1));                  // two pars: level, so nobody leads yet
  b = board(a);
  expect("places after two pars", col(b, "place"), ["T1", "T1", "", "", "", ""]);
  expect("leaders after two pars", b.filter((r) => r.lead).length, 0);
});

check("Playing alone, the standings show the score with no place", async () => {
  const a = await openApp("seed=maps");
  a.click('[data-act="newround"]');
  a.click('[data-act="pickcourse"]');
  a.click('[data-act="startround"]');
  a.click(plus(0));
  a.click(plus(0));                  // a 4 on a par 3
  const b = board(a);
  expect("one tile", b.length, 1);
  expect("playing alone", [b[0].place, b[0].toPar, b[0].thru, b[0].lead], ["", "+1", "thru 1", false]);
});

/* ---------- 11. My Bag ---------- */
const openBag = (a) => a.click('[data-act="tab"][data-tab="bag"]');
// set an input's value the way typing does, so the page hears it
function typeInto(a, sel, value) {
  const el = a.$(sel);
  if (!el) throw new Error("nothing on screen matches " + sel);
  el.value = value;
  el.dispatchEvent(new a.win.Event("input", { bubbles: true }));
}
const until = async (fn, ms) => { for (let t = 0; t < (ms || 5000) && !fn(); t += 100) await wait(100); };
const storedDiscs = (a) => [...a.mock.store.discs.values()];
const discRow = (fields) => Object.assign({ brand: "", mold: "", plastic: "", type: "", speed: 0, glide: 0, turn: 0, fade: 0, inBag: true, note: "" }, fields);

check("A pasted list of discs is read: brand, mold, plastic, slot, numbers, bag or shelf", async () => {
  const a = await openApp("seed=empty");
  const text = [
    "In the bag",
    "Innova - Aviar - Putt/Approach - 2/3/0/1",
    "Discraft - Zone - ESP - Putt/Approach - 4/3/0/3",
    "Innova - Roc3 - Midrange 5/4/0/3",
    "MVP - Volt - Neutron - 8/5/-0.5/2",
    "(lost and found) Dynamic Discs - Escape - Fairway Driver - 9/5/-1/2",
    "Westside – Hatchet – Tournament – Fairway – 9/6/−2/1",
    "Wraith 11/5/-1/3",
    "",
    "Shelf",
    "Innova - Firebird - Driver - 9/3/0/4 - backup",
    "just some words",
  ].join("\n");
  const out = JSON.parse(a.js("JSON.stringify(parseDiscList(" + JSON.stringify(text) + "))"));
  expect("discs read", out.discs, [
    discRow({ brand: "Innova", mold: "Aviar", type: "putter", speed: 2, glide: 3, turn: 0, fade: 1 }),
    discRow({ brand: "Discraft", mold: "Zone", plastic: "ESP", type: "putter", speed: 4, glide: 3, turn: 0, fade: 3 }),
    discRow({ brand: "Innova", mold: "Roc3", type: "midrange", speed: 5, glide: 4, turn: 0, fade: 3 }),
    discRow({ brand: "MVP", mold: "Volt", plastic: "Neutron", type: "fairway", speed: 8, glide: 5, turn: -0.5, fade: 2 }),
    discRow({ brand: "Dynamic Discs", mold: "Escape", type: "fairway", speed: 9, glide: 5, turn: -1, fade: 2, note: "lost and found" }),
    discRow({ brand: "Westside", mold: "Hatchet", plastic: "Tournament", type: "fairway", speed: 9, glide: 6, turn: -2, fade: 1 }),
    discRow({ mold: "Wraith", type: "driver", speed: 11, glide: 5, turn: -1, fade: 3 }),
    discRow({ brand: "Innova", mold: "Firebird", type: "driver", speed: 9, glide: 3, turn: 0, fade: 4, inBag: false, note: "backup" }),
  ]);
  expect("lines left out", out.skipped, ["just some words"]);
});

check("Pasting a list adds every disc; pasting it again adds only the new ones", async () => {
  const a = await openApp("seed=empty");
  openBag(a);
  const list = [
    "In my bag",
    "Innova - Aviar - Putt/Approach - 2/3/0/1",
    "Discraft - Zone - ESP - Putt/Approach - 4/3/0/3",
    "Not in the bag",
    "Innova - Firebird - Driver - 9/3/0/4",
    "hello",
  ];
  const paste = (lines) => {
    a.click('[data-act="bagpaste"]');
    typeInto(a, "#bagtext", lines.join("\n"));
    a.click('#modal [data-act="bagread"]');
    return a.$("#bagpreview").textContent.replace(/\s+/g, " ");
  };
  let p = paste(list);
  expectTrue("preview counts, got: " + p, /3 discs found: 2 in the bag, 1 on the shelf/.test(p));
  expectTrue("preview names the line it couldn't read, got: " + p, /hello/.test(p));
  expect("add button", a.$('#modal [data-act="bagadd"]').textContent.trim(), "Add 3 discs");
  a.click('#modal [data-act="bagadd"]');
  await until(() => a.mock.store.discs.size === 3);
  expect("stored molds", storedDiscs(a).map((d) => d.mold).sort(), ["Aviar", "Firebird", "Zone"]);
  expect("Firebird is on the shelf", storedDiscs(a).find((d) => d.mold === "Firebird").inBag, false);
  expect("rows on screen", a.$$('#main [data-act="bagdisc"].disc').length, 3);
  p = paste(list.concat(["Innova - Roc3 - Midrange - 5/4/0/3"]));
  expectTrue("preview leaves out what's already there, got: " + p, /3 you already have will be left out/.test(p));
  expect("add button the second time", a.$('#modal [data-act="bagadd"]').textContent.trim(), "Add 1 disc");
  a.click('#modal [data-act="bagadd"]');
  await until(() => a.mock.store.discs.size === 4);
  expect("stored after the second paste", a.mock.store.discs.size, 4);
});

check("The bag chart puts each disc at its speed and turn + fade, with no overlaps", async () => {
  const a = await openApp("seed=bag");
  openBag(a);
  const card = a.$(".chart").getBoundingClientRect();
  const rows = a.$$(".chart .crow");
  expect("one row per speed, fastest first", rows.map((r) => r.querySelector(".cs").textContent), ["11", "9", "8", "5", "4", "2"]);
  let pills = 0;
  rows.forEach((r) => {
    const ps = [...r.querySelectorAll(".pill")].map((p) => ({ el: p, d: a.mock.peek("discs", p.getAttribute("data-id")), box: p.getBoundingClientRect() }));
    pills += ps.length;
    ps.forEach((p) => {
      expect(p.d.mold + "'s row", String(p.d.speed), r.querySelector(".cs").textContent);
      expectTrue(p.d.mold + " sits inside the chart", p.box.left >= card.left - 0.5 && p.box.right <= card.right + 0.5);
      expect(p.d.mold + " outlined when on the shelf", p.el.classList.contains("shelf"), !p.d.inBag);
    });
    ps.forEach((p, i) => ps.slice(i + 1).forEach((q) => {
      const apart = p.box.right <= q.box.left || q.box.right <= p.box.left || p.box.bottom <= q.box.top || q.box.bottom <= p.box.top;
      expectTrue(p.d.mold + " and " + q.d.mold + " overlap", apart);
      const sp = p.d.turn + p.d.fade, sq = q.d.turn + q.d.fade;
      const cp = (p.box.left + p.box.right) / 2, cq = (q.box.left + q.box.right) / 2;
      if (sp !== sq) expectTrue(p.d.mold + " and " + q.d.mold + " in turn + fade order", (sp < sq) === (cp < cq));
      else expectTrue(p.d.mold + " and " + q.d.mold + " share a spot", Math.abs(cp - cq) < 1);
    }));
  });
  expect("every disc on the chart", pills, 10);
});

// a section of the bag list, by slot ("driver", "fairway", "midrange", "putter" or "shelf")
const slot = (a, key) => a.$('#main .bagslot[data-slot="' + key + '"]');
const slotOpen = (a, key) => slot(a, key).querySelector(".slothead").getAttribute("aria-expanded") === "true";
const slotMolds = (a, key) => [...slot(a, key).querySelectorAll(".disc .mold")].map((m) => m.textContent);
const shown = (el) => !!el && el.getClientRects().length > 0;

check("The bag list runs drivers to putters, fastest first, with the shelf last", async () => {
  const a = await openApp("seed=bag");
  openBag(a);
  expect("overline", a.$(".phead .over").textContent, "8 in the bag · 2 on the shelf");
  expect("sections", a.$$("#main .bagslot .stitle").map((h) => h.textContent),
    ["Distance drivers · 1", "Fairway drivers · 1", "Midrange · 3", "Putt & approach · 3", "On the shelf · 2"]);
  expect("putters, fastest first", slotMolds(a, "putter"), ["Zone", "Aviar", "Judge"]);
  expect("midranges, least stable first at the same speed", slotMolds(a, "midrange"), ["Hex", "Truth", "Roc3"]);
  expect("shelf, fastest first", slotMolds(a, "shelf"), ["Wraith", "Firebird"]);
  const volt = slot(a, "fairway").querySelector(".disc");
  expect("Volt's numbers", [...volt.querySelectorAll(".fn")].map((n) => n.textContent), ["8", "5", "−0.5", "2"]);
  expect("Volt's maker and plastic", volt.querySelector(".sub").textContent, "MVP · Neutron");
});

check("Every bag section starts collapsed, opens and closes, and stays open while you work in it", async () => {
  let a = await openApp("seed=bag");
  openBag(a);
  ["driver", "fairway", "midrange", "putter", "shelf"].forEach((k) => {
    expect(k + " collapsed when the tab opens", slotOpen(a, k), false);
    expect(k + "'s discs hidden", [...slot(a, k).querySelectorAll(".disc")].some(shown), false);
  });
  expect("a collapsed section names its discs", slot(a, "midrange").querySelector(".smolds").textContent, "Hex · Truth · Roc3");
  a.click('#main .slothead[data-slot="midrange"]');
  expect("midrange open after a tap", slotOpen(a, "midrange"), true);
  expect("its discs shown", [...slot(a, "midrange").querySelectorAll(".disc")].every(shown), true);
  expect("the others still collapsed", ["driver", "fairway", "putter", "shelf"].map((k) => slotOpen(a, k)), [false, false, false, false]);
  a.click('#main .disc[data-id="d_hex"]');
  a.click('#modal [data-act="bagshelf"]');       // a change redraws the list: what was open stays open
  a.click('#modal [data-act="closemodal"]');
  expect("midrange still open after a change", slotOpen(a, "midrange"), true);
  expect("Truth and Roc3 still shown", slotMolds(a, "midrange"), ["Truth", "Roc3"]);
  a.click('[data-act="tab"][data-tab="play"]');
  openBag(a);
  expect("still open after visiting another tab", slotOpen(a, "midrange"), true);
  a.click('#main .slothead[data-slot="midrange"]');
  expect("midrange closed after a second tap", slotOpen(a, "midrange"), false);
  a.click('#main .slothead[data-slot="shelf"]');
  a = await openApp("seed=bag");                 // opening the app again: all collapsed
  openBag(a);
  expect("shelf collapsed on reopening", slotOpen(a, "shelf"), false);
});

check("A disc's note is written on its card and saved", async () => {
  const a = await openApp("seed=bag");
  openBag(a);
  a.click('#main .disc[data-id="d_truth"]');
  expect("card title", a.$("#modal h3").textContent, "Truth");
  typeInto(a, "#discnote", "Turnover line on hole 7");
  await until(() => a.mock.peek("discs", "d_truth").note === "Turnover line on hole 7");
  expect("stored note", a.mock.peek("discs", "d_truth").note, "Turnover line on hole 7");
  a.click('#modal [data-act="closemodal"]');
  a.click('#main .disc[data-id="d_truth"]');
  expect("note on reopening", a.$("#discnote").value, "Turnover line on hole 7");
  expectTrue("the note shows in the list", /Turnover line/.test(a.$('#main .disc[data-id="d_truth"]').textContent));
});

check("Moving a disc to the shelf and back saves and moves it", async () => {
  const a = await openApp("seed=bag");
  openBag(a);
  a.click('.chart .pill[data-id="d_hex"]');                 // a disc opens from the chart too
  expect("card title", a.$("#modal h3").textContent, "Hex");
  a.click('#modal [data-act="bagshelf"]');
  await until(() => a.mock.peek("discs", "d_hex").inBag === false);
  expect("stored on the shelf", a.mock.peek("discs", "d_hex").inBag, false);
  expect("overline", a.$(".phead .over").textContent, "7 in the bag · 3 on the shelf");
  expectTrue("Hex is listed on the shelf", slotMolds(a, "shelf").includes("Hex"));
  expect("button now puts it back", a.$('#modal [data-act="bagshelf"]').textContent.trim(), "Put in bag");
  a.click('#modal [data-act="bagshelf"]');
  await until(() => a.mock.peek("discs", "d_hex").inBag === true);
  expect("stored back in the bag", a.mock.peek("discs", "d_hex").inBag, true);
});

check("A disc can be added, edited and deleted", async () => {
  const a = await openApp("seed=bag");
  openBag(a);
  a.click('[data-act="bagnew"]');
  typeInto(a, "#dbrand", "Kastaplast");
  typeInto(a, "#dmold", "Berg");
  typeInto(a, "#dplastic", "K1");
  a.click('#modal [data-act="dtype"][data-type="putter"]');
  typeInto(a, "#dspeed", "1");
  typeInto(a, "#dglide", "1");
  typeInto(a, "#dturn", "0");
  typeInto(a, "#dfade", "2");
  typeInto(a, "#dnote", "Approach only");
  a.click('#modal [data-act="bagsave"]');
  await until(() => storedDiscs(a).some((d) => d.mold === "Berg"));
  const [id] = [...a.mock.store.discs.entries()].find(([, d]) => d.mold === "Berg");
  const berg = a.mock.peek("discs", id);
  expect("stored disc", [berg.brand, berg.plastic, berg.type, berg.speed, berg.glide, berg.turn, berg.fade, berg.inBag, berg.note],
    ["Kastaplast", "K1", "putter", 1, 1, 0, 2, true, "Approach only"]);
  a.click('#main .disc[data-id="' + id + '"]');
  a.click('#modal [data-act="bagedit"]');
  expect("form starts with its mold", a.$("#dmold").value, "Berg");
  typeInto(a, "#dfade", "1.5");
  a.click('#modal [data-act="bagsave"]');
  await until(() => a.mock.peek("discs", id).fade === 1.5);
  expect("stored after the edit", a.mock.peek("discs", id).fade, 1.5);
  a.click('#main .disc[data-id="' + id + '"]');
  a.click('#modal [data-act="bagedit"]');
  a.click('#modal [data-act="bagdel"]');
  a.click('#modal [data-act="dobagdel"]');
  await until(() => !a.mock.store.discs.has(id));
  expect("stored after delete", a.mock.peek("discs", id), null);
  expect("gone from the list", a.$$('#main .disc[data-id="' + id + '"]').length, 0);
});

check("A disc with no name, or numbers that can't be right, isn't saved", async () => {
  const a = await openApp("seed=bag");
  openBag(a);
  const fill = (mold, turn) => {
    a.click('[data-act="bagnew"]');
    typeInto(a, "#dmold", mold);
    typeInto(a, "#dspeed", "7");
    typeInto(a, "#dglide", "5");
    typeInto(a, "#dturn", turn);
    typeInto(a, "#dfade", "1");
    a.click('#modal [data-act="bagsave"]');
  };
  fill("", "-1");
  expectTrue("asks for a name, got: " + a.toast(), /name/i.test(a.toast()));
  expectTrue("the form stays open", a.$("#dmold"));
  a.click('#modal [data-act="closemodal"]');
  fill("Teebird", "-9");
  expectTrue("says which number, got: " + a.toast(), /turn/i.test(a.toast()));
  a.click('#modal [data-act="closemodal"]');
  await wait(1200);
  expect("nothing new stored", a.mock.store.discs.size, 10);
});

check("A disc note written with no signal is kept and saves once back online", async () => {
  const a = await openApp("seed=bag&fail=1");
  openBag(a);
  a.click('#main .disc[data-id="d_roc"]');
  typeInto(a, "#discnote", "Flex shots");
  await wait(1600);
  expect("stored note while offline", a.mock.peek("discs", "d_roc").note, "");
  a.mock.setFail(false);
  a.win.dispatchEvent(new a.win.Event("online"));
  await until(() => a.mock.peek("discs", "d_roc").note === "Flex shots");
  expect("stored note once back online", a.mock.peek("discs", "d_roc").note, "Flex shots");
});

check("A disc note not yet saved survives closing the app", async () => {
  let a = await openApp("seed=bag&fail=1");
  openBag(a);
  a.click('#main .disc[data-id="d_heat"]');
  typeInto(a, "#discnote", "Big anhyzer");
  await wait(300);                          // closed before the save could land
  a = await openApp("seed=bag");           // reopened with signal; the store never got it
  await until(() => a.mock.peek("discs", "d_heat").note === "Big anhyzer");
  expect("stored note after reopening", a.mock.peek("discs", "d_heat").note, "Big anhyzer");
});

check("Five tabs fit across a phone, and Bag opens My Bag", async () => {
  const a = await openApp("seed=empty");
  const tabs = a.$$("#tabs button");
  expect("tabs", tabs.map((t) => t.textContent.trim()), ["Play", "Rounds", "Stats", "Bag", "Courses"]);
  tabs.forEach((t) => expectTrue(t.textContent.trim() + " fits its tab", t.scrollWidth <= t.clientWidth + 1));
  expectTrue("all five in one row", tabs.every((t) => Math.abs(t.getBoundingClientRect().top - tabs[0].getBoundingClientRect().top) < 1));
  expect("the tab bar doesn't scroll sideways", a.$("#tabs").scrollWidth <= a.$("#tabs").clientWidth + 1, true);
  openBag(a);
  expect("title", a.$(".phead h1").textContent, "My Bag");
  expectTrue("an empty bag offers to paste a list", a.$('#main [data-act="bagpaste"]'));
  expectTrue("and to add a disc", a.$('#main [data-act="bagnew"]'));
});

/* ---------- 12. front and back 9s ---------- */
const strip = (a) => a.$$(".holestrip button").map((b) => b.textContent);
const statTiles = (a) => a.$$(".tile").map((t) => t.querySelector(".k").textContent + " " + t.querySelector(".v").textContent);
// each course best as "name | score": the two sit side by side with no space between them
const bests = (a) => a.$$(".bestlist li").map((li) => li.querySelector(".nm").firstChild.textContent + " | " + li.querySelector(".b").textContent.replace(/\s+/g, " ").trim());

check("On an 18-hole course a front or back 9 can be picked at tee-off", async () => {
  const a = await openApp("seed=eighteen");
  a.click('[data-act="newround"]');
  a.click('[data-act="pickcourse"][data-id="c_maple"]');
  expect("nothing to pick on a 9-hole course", a.$$('[data-act="picknine"]').length, 0);
  a.click('[data-act="pickcourse"][data-id="c_oak"]');
  expect("choices", a.$$('[data-act="picknine"]').map((b) => b.textContent.trim()), ["All 18", "Front 9", "Back 9"]);
  expect("picked to begin with", a.$('[data-act="picknine"][aria-pressed="true"]').textContent.trim(), "All 18");
  a.click('[data-act="picknine"][data-nine="back"]');
  a.click('[data-act="startround"]');
  expect("first hole", a.holeShown(), "Hole 10");
  expect("holes in the strip", strip(a), ["10", "11", "12", "13", "14", "15", "16", "17", "18"]);
  const over = a.$(".phead .over").textContent;
  expectTrue("header says Back 9 and its par, got " + over, /Back 9/.test(over) && /Par 30/.test(over));
  expectTrue("no going back before hole 10", a.$('[data-act="prevhole"]').disabled);
  for (let i = 0; i < 8; i++) a.click('[data-act="nexthole"]');
  expect("last hole", a.holeShown(), "Hole 18");
  expectTrue("hole 18 finishes the round", a.$('.navrow [data-act="finish"]'));
  const id = a.js("state.rounds[0].id");
  await until(() => a.mock.peek("rounds", id));
  expect("stored as a back 9", a.mock.peek("rounds", id).nine, "back");
});

check("A back 9 played through finishes as a back 9, not 'thru 9'", async () => {
  const a = await openApp("seed=eighteen");
  a.click('[data-act="newround"]');
  a.click('[data-act="pickcourse"][data-id="c_oak"]');
  a.click('[data-act="picknine"][data-nine="back"]');
  a.click('[data-act="startround"]');
  for (let i = 0; i < 9; i++) {
    a.click(plus(0));                       // par on every hole
    if (i < 8) a.click('[data-act="nexthole"]');
  }
  a.click('.navrow [data-act="finish"]');
  a.click('#modal [data-act="dofinish"]');
  const id = a.js("state.rounds[0].id");
  await until(() => (a.mock.peek("rounds", id) || {}).status === "done");
  const card = a.$("main .card").textContent.replace(/\s+/g, " ");
  expectTrue("the round says Back 9, got " + card, /Back 9/.test(card));
  expectTrue("and isn't marked thru, got " + card, !/thru/.test(card));
  const rows = a.$$("table.sc tr");
  expect("scorecard rows: heading, holes 10-18, total", rows.length, 11);
  expect("first hole on the scorecard", rows[1].querySelector("td").textContent, "10");
  expect("par on the total row", rows[10].querySelectorAll("td")[1].textContent, "30");
});

check("A back 9 reopened mid-way goes to its next unplayed hole", async () => {
  const a = await openApp("seed=backnine");
  expect("hole shown on open", a.holeShown(), "Hole 14");
  expect("holes in the strip", strip(a)[0], "10");
  a.click('[data-act="exitround"]');
  const line = a.$("main .card").textContent.replace(/\s+/g, " ");
  expectTrue("in progress, of nine holes, got " + line, /Back 9/.test(line) && /thru 4\/9/.test(line));
});

check("A round finished after exactly the front or back nine counts as that nine", async () => {
  const a = await openApp("seed=ninestats");
  a.click('[data-act="tab"][data-tab="history"]');
  const cards = a.$$("main .card").map((c) => c.textContent.replace(/\s+/g, " "));
  expect("rounds listed", cards.length, 6);
  expect("back 9s", cards.filter((c) => /Back 9/.test(c)).length, 1);
  expect("front 9s", cards.filter((c) => /Front 9/.test(c)).length, 1);
  const thru = cards.filter((c) => /thru/.test(c));
  expect("only the round given up after 5 holes says thru", thru.length, 1);
  expectTrue("it says thru 5, got " + thru[0], /thru 5/.test(thru[0]));
});

check("Stats keep 18-hole and 9-hole rounds apart", async () => {
  const a = await openApp("seed=ninestats");
  a.click('[data-act="tab"][data-tab="stats"]');
  expect("switch", a.$$('[data-act="statsholes"]').map((b) => b.textContent.trim()), ["18 holes", "9 holes"]);
  expect("18 holes to begin with", a.$('[data-act="statsholes"][aria-pressed="true"]').textContent.trim(), "18 holes");
  expect("18-hole tiles", statTiles(a), ["Rounds 2", "Best vs par −1", "Avg vs par +1.0"]);
  expect("18-hole course bests", bests(a).length, 1);
  expectTrue("Oak Bend's best 18, got " + bests(a)[0], /^Oak Bend \| 58 \(−1\)/.test(bests(a)[0]));
  expectTrue("the round given up is left out and said so", /1 round finished early isn't counted/.test(a.$("main").textContent));
  a.click('[data-act="statsholes"][data-n="9"]');
  expect("9-hole tiles", statTiles(a), ["Rounds 3", "Best vs par −1", "Avg vs par +0.3"]);
  const b = bests(a);
  expect("9-hole course bests", b.length, 3);
  expectTrue("Maple Hollow, got " + b[0], /^Maple Hollow \| 26 \(−1\)/.test(b[0]));
  expectTrue("Oak Bend's back 9, got " + b[1], /^Oak Bend · Back 9 \| 32 \(\+2\)/.test(b[1]));
  expectTrue("Oak Bend's front 9, got " + b[2], /^Oak Bend · Front 9 \| 29 \(E\)/.test(b[2]));
  expect("trend points", a.$$("#chartwrap .pt").length, 3);
  a.click('[data-act="statsplayer"][data-p="Pat"]');
  expect("Pat has only 9s", a.$$('[data-act="statsholes"]').map((x) => x.textContent.trim()), ["9 holes"]);
  expect("Pat's tiles", statTiles(a), ["Rounds 1", "Best vs par +2", "Avg vs par +2.0"]);
});

/* ---------- 13. discs per throw, on Steven's row only ---------- */
// the discs logged on the hole shown, as "Hex → Truth"; the names sit side by side on screen
const seq = (a) => a.$$("#tseq span:not(.ar):not(.thint)").map((s) => s.textContent).join(" → ");
const myScore = (a) => a.$("#sv-1").firstChild.textContent;

check("Only Steven's row offers his discs, and only when he has some", async () => {
  let a = await openApp("seed=throws");
  expect("hole shown", a.holeShown(), "Hole 3");
  expect("one disc strip", a.$$("#throws").length, 1);
  const rows = a.$$(".scard .prow");
  expect("it sits under Steven's row", rows[1].nextElementSibling && rows[1].nextElementSibling.id, "throws");
  expect("discs offered: the bag, not the shelf", a.$$('#throws [data-act="throw"]').length, 8);
  expectTrue("a hint before the first throw", /Tap the disc after each throw/.test(a.$("#tseq").textContent));
});

check("No disc strip when Steven has no discs in My Bag", async () => {
  const a = await openApp("seed=four");                // Steven playing, but no discs
  expect("no strip without discs", a.$$("#throws").length, 0);
});

check("No disc strip in a round Steven isn't playing", async () => {
  const a = await openApp("seed=throws");
  a.click('[data-act="exitround"]');
  a.click('[data-act="newround"]');
  a.click('[data-act="rmplayer"][data-i="0"]');
  typeInto(a, "#playerInput", "Pat");
  a.click('[data-act="addplayer"]');
  a.click('[data-act="pickcourse"]');
  a.click('[data-act="startround"]');
  expect("a round without Steven", a.$$(".scard .prow").length, 1);
  expect("no strip for anyone else", a.$$("#throws").length, 0);
});

check("Tapping a disc logs the throw and adds a stroke to Steven's score", async () => {
  const a = await openApp("seed=throws");
  ["d_hex", "d_truth", "d_aviar", "d_aviar"].forEach((id) => a.click('#throws [data-act="throw"][data-id="' + id + '"]'));
  expect("logged", seq(a), "Hex → Truth → Aviar → Aviar");
  expect("Steven's score", myScore(a), "4");
  expect("Pat's score untouched", a.$("#sv-0").firstChild.textContent, "·");
  await until(() => ((a.mock.peek("rounds", "r_throws").throws || {})[2] || []).length === 4);
  const r = a.mock.peek("rounds", "r_throws");
  expect("stored discs", r.throws[2], [{ id: "d_hex", mold: "Hex" }, { id: "d_truth", mold: "Truth" }, { id: "d_aviar", mold: "Aviar" }, { id: "d_aviar", mold: "Aviar" }]);
  expect("stored score", r.scores[1][2], 4);
  expect("nothing logged for the others", [r.scores[0][2], r.scores[2][2]], [null, null]);
});

check("Penalty strokes, Undo and minus keep Steven's discs and score in step", async () => {
  const a = await openApp("seed=throws");
  a.click('#throws [data-act="throw"][data-id="d_hex"]');
  a.click('#throws [data-act="throw"][data-id="d_truth"]');
  a.click(plus(1));                                    // a penalty: a stroke with no disc
  expect("after a penalty", [seq(a), myScore(a)], ["Hex → Truth", "3"]);
  a.click('#throws [data-act="throwundo"]');           // takes back the last disc and a stroke
  expect("after Undo", [seq(a), myScore(a)], ["Hex", "2"]);
  a.click('[data-act="score"][data-p="1"][data-d="-1"]');
  expect("minus down to the discs logged keeps them", [seq(a), myScore(a)], ["Hex", "1"]);
  a.click('#throws [data-act="throw"][data-id="d_aviar"]');
  a.click('[data-act="score"][data-p="1"][data-d="-1"]');
  expect("minus below the discs logged drops the last", [seq(a), myScore(a)], ["Hex", "1"]);
  await until(() => ((a.mock.peek("rounds", "r_throws").throws || {})[2] || []).length === 1 && a.mock.peek("rounds", "r_throws").scores[1][2] === 1);
  const r = a.mock.peek("rounds", "r_throws");
  expect("stored", [r.throws[2], r.scores[1][2]], [[{ id: "d_hex", mold: "Hex" }], 1]);
});

check("The disc chips put recent discs first and stay put while you tap", async () => {
  const a = await openApp("seed=throws");
  const names = () => a.$$('#throws [data-act="throw"]').map((b) => b.textContent.trim());
  expect("recent first (last hole's, then the one before), then the bag fastest first",
    names(), ["Judge", "Volt", "Aviar", "Heat", "Hex", "Truth", "Roc3", "Zone"]);
  expect("recent ones marked", a.$$("#throws .tchip.recent").map((b) => b.textContent.trim()), ["Judge", "Volt", "Aviar"]);
  const before = a.$$('#throws [data-act="throw"]');
  a.click('#throws [data-act="throw"][data-id="d_heat"]');
  a.click('#throws [data-act="throw"][data-id="d_roc"]');
  const after = a.$$('#throws [data-act="throw"]');
  expect("same order after tapping", names(), ["Judge", "Volt", "Aviar", "Heat", "Hex", "Truth", "Roc3", "Zone"]);
  expectTrue("the chips under the finger weren't replaced", before.every((b, i) => b === after[i]));
  a.click('[data-act="nexthole"]');
  a.click('[data-act="prevhole"]');                    // back on hole 3: its own discs don't reorder it
  expect("same order on coming back", names(), ["Judge", "Volt", "Aviar", "Heat", "Hex", "Truth", "Roc3", "Zone"]);
});

check("A finger tap on a disc logs it once", async () => {
  const a = await openApp("seed=throws");
  const el = a.$('#throws [data-act="throw"][data-id="d_zone"]');
  const r = el.getBoundingClientRect(), at = { bubbles: true, pointerId: 9, clientX: r.left + 10, clientY: r.top + 10 };
  el.dispatchEvent(new a.win.PointerEvent("pointerdown", at));
  el.dispatchEvent(new a.win.PointerEvent("pointerup", at));
  expect("logged by the touch itself (some phones never send the click)", seq(a), "Zone");
  el.click();                                          // the click other phones send after the touch
  expect("logged once", seq(a), "Zone");
  expect("one stroke", myScore(a), "1");
});

check("Going back to a hole shows the discs logged on it", async () => {
  const a = await openApp("seed=throws");
  a.click('[data-act="gohole"][data-i="1"]');
  expect("hole 2's discs", seq(a), "Volt → Judge");
  a.click('[data-act="gohole"][data-i="0"]');
  expect("hole 1's discs", seq(a), "Heat → Truth → Aviar");
  expect("hole 1's score", myScore(a), "3");
});

/* ---------- 14. hole memory and disc results ---------- */
const memo = (a) => (a.$("#holememo") ? a.$("#holememo").textContent.replace(/\s+/g, " ").trim() : null);
const discRows = (a) => a.$$("#dstats [data-k]").map((x) => x.getAttribute("data-k") + ": " + x.textContent.replace(/\s+/g, " ").trim());

check("Each hole shows Steven's history on it: average, best, rounds and last tee disc", async () => {
  const a = await openApp("seed=history");
  expect("hole shown", a.holeShown(), "Hole 1");
  expect("hole 1", memo(a), "You here · avg 3.0 · best 2 · 3 rounds · last tee Volt");
  a.click('[data-act="nexthole"]');
  expect("hole 2", memo(a), "You here · avg 2.5 · best 2 · 2 rounds · last tee Volt");
  a.click('[data-act="nexthole"]');
  expect("nothing on a hole he hasn't played here", memo(a), null);
});

check("Hole memory counts only Steven's finished rounds on the same course", async () => {
  let a = await openApp("seed=history");
  a.click(plus(0));                                   // a score in the round under way doesn't count yet
  a.click('[data-act="nexthole"]');
  a.click('[data-act="prevhole"]');                   // back on hole 1, drawn afresh
  expect("this round left out", memo(a), "You here · avg 3.0 · best 2 · 3 rounds · last tee Volt");
  a = await openApp("seed=history");
  a.click('[data-act="exitround"]');
  a.click('[data-act="newround"]');
  a.click('[data-act="rmplayer"][data-i="0"]');
  typeInto(a, "#playerInput", "Pat");
  a.click('[data-act="addplayer"]');
  a.click('[data-act="pickcourse"][data-id="c_maple"]');
  a.click('[data-act="startround"]');
  expect("nothing when Steven isn't playing", memo(a), null);
});

check("A disc's card shows how it's been thrown", async () => {
  const a = await openApp("seed=history");
  a.click('[data-act="tab"][data-tab="bag"]');
  a.click('#main .disc[data-id="d_volt"]');
  expect("Volt", discRows(a), [
    "thrown: Thrown 3 times in 3 rounds",
    "tee: Off the tee on 3 holes, averaging −0.7 vs par",
    "spots: Most off the tee: Maple Hollow #2 ×2, Maple Hollow #1 ×1",
  ]);
  a.click('#modal [data-act="closemodal"]');
  a.click('#main .disc[data-id="d_aviar"]');
  expect("Aviar", discRows(a), ["thrown: Thrown 3 times in 2 rounds", "holed: Holed out with it 2 times"]);
  a.click('#modal [data-act="closemodal"]');
  a.click('#main .disc[data-id="d_judge"]');
  expect("Judge: hole 4's penalty means it didn't hole out there", discRows(a), ["thrown: Thrown 4 times in 3 rounds", "holed: Holed out with it 3 times"]);
});

check("A disc not thrown yet says how to start", async () => {
  const a = await openApp("seed=history");
  a.click('[data-act="tab"][data-tab="bag"]');
  a.click('#main .disc[data-id="d_roc"]');
  expect("Roc3", discRows(a), ["none: Not thrown yet. Tap it under your name on the scorecard and it counts here."]);
});

check("A throw logged now shows on the disc's card at once", async () => {
  const a = await openApp("seed=history");
  a.click('#throws [data-act="throw"][data-id="d_roc"]');
  a.click('[data-act="tab"][data-tab="bag"]');
  a.click('#main .disc[data-id="d_roc"]');
  expect("Roc3", discRows(a)[0], "thrown: Thrown 1 time in 1 round");
});

/* ---------- 15. a past round's discs ---------- */
const openPast = (a, id) => { a.click('[data-act="tab"][data-tab="history"]'); a.click('[data-act="togglern"][data-id="' + id + '"]'); };
// each disc line under a hole, as "<hole>: <discs>"
const pastDiscs = (a) => a.$$("table.sc tr.drow").map((tr) => tr.previousElementSibling.querySelector("td").textContent + ": " + tr.textContent.replace(/\s+/g, " ").trim());
const pastSum = (a) => (a.$(".dsum") ? a.$(".dsum").textContent.replace(/\s+/g, " ").trim() : null);

check("A past round shows Steven's discs under each hole, and strokes he didn't log", async () => {
  const a = await openApp("seed=history");
  openPast(a, "r_h1");
  expect("holes with discs", pastDiscs(a), ["1: Heat → Truth → Aviar", "2: Volt → Judge", "4: Hex → Judge · +2 without a disc"]);
  expect("the round's discs", pastSum(a), "Your discs: Judge ×2, Aviar ×1, Heat ×1, Hex ×1, Truth ×1, Volt ×1");
});

check("With partners, the disc line is Steven's and spans the row; rounds without discs show none", async () => {
  const a = await openApp("seed=history");
  openPast(a, "r_h3");
  expect("Steven's discs, under hole 1", pastDiscs(a), ["1: Volt → Judge"]);
  expect("the line spans par and both players", a.$("table.sc tr.drow").lastElementChild.colSpan, 3);
  a.click('[data-act="togglern"][data-id="r_h3"]');
  a.click('[data-act="togglern"][data-id="r_oak"]');
  expect("a round he logged no discs in", [pastDiscs(a).length, pastSum(a)], [0, null]);
  a.click('[data-act="togglern"][data-id="r_oak"]');
  a.click('[data-act="togglern"][data-id="r_pat"]');
  expect("a round he didn't play", [pastDiscs(a).length, pastSum(a)], [0, null]);
});

check("A disc deleted from My Bag still shows by its name in past rounds", async () => {
  const a = await openApp("seed=history");
  openPast(a, "r_h2");
  expect("hole 6", pastDiscs(a).pop(), "6: Teebird");
  expectTrue("and in the round's discs, got " + pastSum(a), /Teebird ×1/.test(pastSum(a)));
});

/* ---------- 16. short and long tees ---------- */
const text = (el) => el.textContent.replace(/\s+/g, " ").trim();
const editCourse = (a, id) => { a.click('[data-act="tab"][data-tab="courses"]'); a.click('[data-act="editcourse"][data-id="' + id + '"]'); };
const splitTees = (a) => a.click('#modal [data-act="ctees"][data-tees="2"]');
const parBtn = (tee, hole) => '#modal [data-act="cyclepar"][data-tee="' + tee + '"][data-i="' + (hole - 1) + '"]';
const parsShown = (a, tee) => a.$$('#modal [data-act="cyclepar"][data-tee="' + tee + '"] .p').map((p) => Number(p.textContent));

check("A course can have short and long tees, each hole with its own par from both", async () => {
  const a = await openApp("seed=eighteen");
  const was = a.mock.peek("courses", "c_oak").pars;
  editCourse(a, "c_oak");
  expect("one set of pars to begin with", parsShown(a, "long").length, 0);
  splitTees(a);
  expect("Long starts as a copy of Short", [parsShown(a, "short"), parsShown(a, "long")], [was, was]);
  const small = a.$$('#modal [data-act="cyclepar"]').filter((b) => b.getBoundingClientRect().height < 40);
  expect("every par is big enough to tap", small.length, 0);
  expectTrue("the grid fits the phone", a.$("#modal .pargrid").scrollWidth <= a.$("#modal .pargrid").clientWidth + 1);
  a.click(parBtn("long", 2));
  a.click(parBtn("long", 3));
  a.click('#modal [data-act="savecourse"]');
  await until(() => a.mock.peek("courses", "c_oak").longPars);
  const c = a.mock.peek("courses", "c_oak");
  expect("short pars untouched", c.pars, was);
  expect("long pars", c.longPars, was.map((p, i) => (i === 1 || i === 2 ? p + 1 : p)));
  const card = a.$$("#main .card").map(text).find((t) => /Oak Bend/.test(t));
  expectTrue("both pars on the Courses tab, got " + card, /18 holes · short par 59, long par 61/.test(card));
  editCourse(a, "c_oak");
  a.click('#modal [data-act="ctees"][data-tees="1"]');
  expect("back to one set", parsShown(a, "long").length, 0);
  splitTees(a);
  expect("a change of mind keeps the long pars", parsShown(a, "long"), c.longPars);
  a.click('#modal [data-act="ctees"][data-tees="1"]');
  a.click('#modal [data-act="savecourse"]');
  await until(() => !("longPars" in a.mock.peek("courses", "c_oak")));
  expect("stored with one set again", [a.mock.peek("courses", "c_oak").pars, "longPars" in a.mock.peek("courses", "c_oak")], [was, false]);
});

check("Tapping a par keeps your place in the course editor, and what's typed", async () => {
  const a = await openApp("seed=tees");
  editCourse(a, "c_oak");
  typeInto(a, "#cname", "Oak Bend Park");
  const sheet = a.$("#modal .sheet");
  sheet.scrollTop = 160;
  const at = sheet.scrollTop;
  expectTrue("the sheet scrolls", at > 0);
  a.click(parBtn("long", 18));
  expect("scrolled where it was", a.$("#modal .sheet").scrollTop, at);
  expect("hole 18 from Long", text(a.$(parBtn("long", 18))), "L4");
  expect("the name typed is kept", a.$("#cname").value, "Oak Bend Park");
});

check("Changing the number of holes changes both tees", async () => {
  const a = await openApp("seed=tees");
  editCourse(a, "c_oak");
  a.click('#modal [data-act="choles"][data-n="9"]');
  expect("nine holes from each", [parsShown(a, "short").length, parsShown(a, "long").length], [9, 9]);
  a.click('#modal [data-act="choles"][data-n="18"]');
  expect("and eighteen again", [parsShown(a, "short").length, parsShown(a, "long").length], [18, 18]);
  a.click('#modal [data-act="choles"][data-n="9"]');
  a.click('#modal [data-act="savecourse"]');
  await until(() => a.mock.peek("courses", "c_oak").pars.length === 9);
  const c = a.mock.peek("courses", "c_oak");
  expect("stored, nine each", [c.pars.length, c.longPars.length], [9, 9]);
});

check("Splitting a course puts every round already recorded there on Short, unchanged", async () => {
  const a = await openApp("seed=ninestats");
  const stored = () => JSON.stringify([...a.mock.store.rounds.entries()]);
  const before = stored();
  editCourse(a, "c_oak");
  splitTees(a);
  a.click(parBtn("long", 1));
  a.click('#modal [data-act="savecourse"]');
  await until(() => a.mock.peek("courses", "c_oak").longPars);
  await wait(900);
  a.click('[data-act="tab"][data-tab="history"]');
  const cards = a.$$("#main .card").map(text);
  expect("Oak Bend rounds marked Short", cards.filter((c) => /^Oak Bend .*· Short/.test(c)).length, 5);
  expect("none marked Long", cards.filter((c) => /Long/.test(c)).length, 0);
  expectTrue("Maple Hollow has no tees to name", !/Short/.test(cards.find((c) => /^Maple Hollow/.test(c))));
  expectTrue("a 9 says both, got " + cards[2], cards.some((c) => /· Short · Back 9 · par 30/.test(c)));
  expect("the saved rounds weren't rewritten", stored(), before);
  a.click('[data-act="tab"][data-tab="stats"]');
  expectTrue("best 18, got " + bests(a)[0], /^Oak Bend · Short \| 58 \(−1\)/.test(bests(a)[0]));
});

check("Teeing off from Long plays the long pars and saves the round as Long", async () => {
  const a = await openApp("seed=tees");
  a.click('[data-act="exitround"]');
  a.click('[data-act="newround"]');
  a.click('[data-act="pickcourse"][data-id="c_maple"]');
  expect("no tees to pick on a course with one set", a.$$('[data-act="picktee"]').length, 0);
  a.click('[data-act="pickcourse"][data-id="c_oak"]');
  expect("choices", a.$$('[data-act="picktee"]').map(text), ["Short par 59", "Long par 62"]);
  expect("Short to begin with", text(a.$('[data-act="picktee"][aria-pressed="true"]')), "Short par 59");
  a.click('[data-act="picktee"][data-tee="long"]');
  a.click('[data-act="picknine"][data-nine="front"]');
  a.click('[data-act="startround"]');
  const over = a.$(".phead .over").textContent;
  expectTrue("header names the tees, the nine and its par, got " + over, /· Long · Front 9 · Par 31$/.test(over));
  a.click('[data-act="nexthole"]');
  expect("hole 2 from Long", a.$(".holehead .hpar").textContent, "Par 4");
  a.click(plus(0));
  const id = a.js("state.activeRoundId");
  await until(() => ((a.mock.peek("rounds", id) || { scores: [[]] }).scores[0] || [])[1] === 4);
  const r = a.mock.peek("rounds", id);
  expect("stored", [r.tee, r.pars, r.scores[0][1]], ["long", a.mock.peek("courses", "c_oak").longPars, 4]);
});

check("A round on a course with one set of pars has no tees, and Short is saved as Short", async () => {
  const a = await openApp("seed=tees");
  const start = async (course) => {
    a.click('[data-act="exitround"]');
    a.click('[data-act="newround"]');
    a.click('[data-act="pickcourse"][data-id="' + course + '"]');
    a.click('[data-act="startround"]');
    const id = a.js("state.activeRoundId");
    await until(() => a.mock.peek("rounds", id));
    return a.mock.peek("rounds", id);
  };
  const short = await start("c_oak");
  expect("Oak Bend from Short", [short.tee, short.pars], ["short", a.mock.peek("courses", "c_oak").pars]);
  expect("Steven's history from Short: the old round and the Short one", memo(a), "You here · avg 3.0 · best 2 · 2 rounds · last tee Hex");
  const maple = await start("c_maple");
  expect("Maple Hollow", "tee" in maple, false);
  expectTrue("no tee in its header", !/Short|Long/.test(a.$(".phead .over").textContent));
});

check("Short and long rounds are kept apart in hole history, course bests and disc results", async () => {
  const a = await openApp("seed=tees");
  expect("hole 1 from Long", memo(a), "You here · avg 5.0 · best 5 · 1 round · last tee Heat");
  a.click('[data-act="exitround"]');
  expectTrue("the round in progress says Long", /· Long · thru 0\/18/.test(text(a.$("#main .card"))));
  a.click('[data-act="tab"][data-tab="stats"]');
  const b = bests(a);
  expect("a best from each", b.length, 2);
  expectTrue("Long, got " + b[0], /^Oak Bend · Long \| 64 \(\+2\)/.test(b[0]));
  expectTrue("Short, got " + b[1], /^Oak Bend · Short \| 58 \(−1\)/.test(b[1]));
  a.click('[data-act="tab"][data-tab="bag"]');
  a.click('#main .disc[data-id="d_heat"]');
  expect("Heat", discRows(a).pop(), "spots: Most off the tee: Oak Bend Long #1 ×1");
  a.click('#modal [data-act="closemodal"]');
  a.click('#main .disc[data-id="d_volt"]');
  expect("Volt, from before the split", discRows(a).pop(), "spots: Most off the tee: Oak Bend Short #1 ×1");
});

check("Going back to one set of pars leaves a Long round marked Long", async () => {
  const a = await openApp("seed=tees");
  editCourse(a, "c_oak");
  a.click('#modal [data-act="ctees"][data-tees="1"]');
  a.click('#modal [data-act="savecourse"]');
  a.click('[data-act="tab"][data-tab="history"]');
  const cards = a.$$("#main .card").map(text);
  expect("Long, then the two short rounds unmarked", cards.map((c) => (/Long/.test(c) ? "Long" : /Short/.test(c) ? "Short" : "-")), ["Long", "-", "-"]);
});

/* ---------- 17. course stats and the hole card ---------- */
const courseRows = (a) => a.$$(".bestlist li").map((li) => [li.querySelector(".nm").firstChild.textContent, text(li.querySelector(".nm .tiny")), text(li.querySelector(".b"))]);
const openCourse = (a, name) => {
  if (a.$('[data-act="exitround"]')) a.click('[data-act="exitround"]');
  a.click('[data-act="tab"][data-tab="stats"]');
  const row = a.$$('.bestlist [data-act="statscourse"]').find((b) => b.querySelector(".nm").firstChild.textContent === name);
  if (!row) throw new Error("no course called " + name + " in Stats");
  row.click();
};
const holeView = (a, v) => a.click('[data-act="holeview"][data-v="' + v + '"]');
const gridRow = (a, hole) => [...a.$('table.hg tr[data-h="' + (hole - 1) + '"]').querySelectorAll("td")].map(text);
const barRows = (a) => a.$$(".hbrow[data-h]").map((b) => [Number(b.getAttribute("data-h")) + 1, text(b.querySelector(".av")), b.querySelector(".lt") ? text(b.querySelector(".lt")).replace(/^[↓↑] /, "") : null]);
const sayings = (a) => a.$$(".insight p").map(text);
const cardNums = (a) => a.$$("#modal .hh4 > span").map((s) => s.lastChild.textContent + " " + s.querySelector("b").textContent);
const teeList = (a) => a.$$("#modal .tlist li").map(text);
const plays = (a) => a.$$("#modal .hlist li").map((li) => text(li.querySelector(".mark")) + (li.querySelector(".hd") ? " " + text(li.querySelector(".hd")) : ""));

check("Stats lists each course and its tees, and opens one", async () => {
  const a = await openApp("seed=deep");
  a.click('[data-act="exitround"]');
  a.click('[data-act="tab"][data-tab="stats"]');
  expect("courses", courseRows(a), [
    ["Oak Bend · Long", "1 round · average +2.0", "64 (+2)"],
    ["Oak Bend · Short", "7 rounds · average +2.7", "59 (E)"],
    ["Maple Hollow", "No full round yet", "–"],
  ]);
  openCourse(a, "Oak Bend · Short");
  expect("title", a.$(".phead h1").textContent, "Oak Bend");
  expect("tees on offer", a.$$('[data-act="statstee"]').map(text), ["Short", "Long"]);
  expect("tees shown", text(a.$('[data-act="statstee"][aria-pressed="true"]')), "Short");
  const tiles = statTiles(a);
  expect("rounds and average", [tiles[0], tiles[2]], ["Rounds 7", "Average +2.7"]);
  expectTrue("best, with its date, got " + tiles[1], /^Best, [A-Z][a-z]{2} \d+( ’\d\d)? E$/.test(tiles[1]));
  expect("trend for this course only", a.$$("#chartwrap .pt").length, 7);
  expectTrue("says what else counts", /2 more rounds that weren't a full 18 count hole by hole/.test(a.$("main").textContent));
  a.click('[data-act="statstee"][data-tee="long"]');
  expect("from Long", [statTiles(a)[0], statTiles(a)[2]], ["Rounds 1", "Average +2.0"]);
  a.click('[data-act="statsback"]');
  expect("back to all courses", a.$$(".bestlist li").length, 3);
});

check("A course opens on every round's score on each hole", async () => {
  const a = await openApp("seed=deep");
  openCourse(a, "Oak Bend · Short");
  expect("views, in order", a.$$('[data-act="holeview"]').map(text), ["Every round", "Averages"]);
  expect("view to begin with", text(a.$('[data-act="holeview"][aria-pressed="true"]')), "Every round");
  expect("a row for each hole", a.$$("table.hg tr[data-h]").length, 18);
  expect("hole 5: seven rounds, the front 9 and the one given up, then the average", gridRow(a, 5), ["5", "5", "4", "5", "4", "3", "4", "3", "4", "3", "+0.9"]);
  expect("hole 10 wasn't played in the last two", gridRow(a, 10), ["10", "4", "4", "4", "4", "4", "4", "4", "–", "–", "+1.0"]);
  expect("each full round's total", [...a.$("table.hg tr.tot").querySelectorAll("td")].map(text), ["Total", "+6", "+3", "+5", "+3", "E", "+2", "E", "–", "–", "+2.7"]);
  const wrap = a.$(".gridwrap"), box = () => wrap.getBoundingClientRect();
  const edge = () => { const c = a.$('table.hg tr[data-h="4"]').children; return [c[0].getBoundingClientRect().left - box().left, box().right - c[c.length - 1].getBoundingClientRect().right]; };
  expectTrue("more rounds than fit, so it scrolls", wrap.scrollWidth > wrap.clientWidth + 1);
  expectTrue("it starts at the newest", wrap.scrollLeft >= wrap.scrollWidth - wrap.clientWidth - 1);
  expectTrue("hole and average stay in view at the newest end", edge().every((d) => Math.abs(d) < 1.5));
  wrap.scrollLeft = 0;
  expectTrue("and at the oldest", edge().every((d) => Math.abs(d) < 1.5));
  expectTrue("the page itself doesn't scroll sideways", a.$("main").scrollWidth <= a.$("main").clientWidth + 1);
});

check("Averages list the hardest hole first, with bars from par and how it's going lately", async () => {
  const a = await openApp("seed=deep");
  openCourse(a, "Oak Bend · Short");
  holeView(a, "avg");
  const rows = barRows(a);
  expect("hardest first", rows.map((r) => r[0]), [10, 5, 15, 1, 2, 12, 17, 4, 6, 7, 8, 9, 11, 13, 14, 18, 16, 3]);
  expect("the seven over par", rows.slice(0, 7), [[10, "+1.0", "same"], [5, "+0.9", "better"], [15, "+0.4", "better"], [1, "+0.3", "better"], [2, "+0.2", "same"], [12, "+0.1", "same"], [17, "+0.1", "worse"]]);
  expect("level, then under", [rows[7], rows[16], rows[17]], [[4, "E", "same"], [16, "−0.1", "same"], [3, "−0.3", "same"]]);
  const bar = (hole) => a.$('.hbrow[data-h="' + (hole - 1) + '"] .hbar i').getBoundingClientRect();
  expectTrue("over par runs right from the line, under par left of it", Math.abs(bar(10).left - bar(3).right) < 1 && Math.abs(bar(5).left - bar(10).left) < 1);
  expectTrue("lengths follow the averages", bar(10).width > bar(5).width && bar(5).width > bar(15).width * 1.8 && bar(3).width > bar(16).width);
  expectTrue("no bar at par", !a.$('.hbrow[data-h="3"] .hbar i'));
  a.click('[data-act="tab"][data-tab="bag"]');
  a.click('[data-act="tab"][data-tab="stats"]');
  expect("still here after another tab", [a.$(".phead h1").textContent, barRows(a).length], ["Oak Bend", 18]);
  a.click('[data-act="tab"][data-tab="stats"]');
  expect("tapping Stats again goes back to all courses", a.$$(".bestlist li").length, 3);
});

check("Better or worse lately waits for six rounds on a hole", async () => {
  const a = await openApp("seed=empty");
  const late = (list) => a.js("lately(" + JSON.stringify(list) + ")");
  expect("five rounds", late([1, 1, 0, 0, 0]), "");
  expect("six: last three better", late([1, 1, 1, 0, 0, 0]), "better");
  expect("six: last three worse", late([0, 0, 0, 0, 1, 0]), "worse");
  expect("a small change is the same", late([0, 1, 0, 0, 0, 0, 0, 1, 0]), "same");
});

check("A course's summary says where the strokes go", async () => {
  const a = await openApp("seed=deep");
  openCourse(a, "Oak Bend · Short");
  expect("summary", sayings(a), [
    "Holes 10, 5 and 15 cost you the most: 2.3 strokes over par a round between them.",
    "Front 9 averages +1.1, back 9 +1.6.",
    "Your last 3 full rounds average 3.6 better than the ones before.",
    "Your best score on every hole adds up to 58 (−1).",
  ]);
  a.click('[data-act="statstee"][data-tee="long"]');
  expect("with one round, only what one round can say", sayings(a), ["Hole 5 costs you the most: 2.0 strokes over par a round.", "Front 9 averages +2.0, back 9 E."]);
});

check("A hole's card shows every score on it, results by tee disc, and steps hole to hole", async () => {
  const a = await openApp("seed=deep");
  openCourse(a, "Oak Bend · Short");
  a.click('table.hg tr[data-h="4"]');
  expect("heading", [text(a.$("#modal .over")), text(a.$("#modal h3"))], ["Oak Bend · Short", "Hole 5 par 3"]);
  expect("numbers", cardNums(a), ["Average 3.9", "Best 3", "Last 3 3.3", "Rounds 9"]);
  expect("a dot for each round", a.$$("#modal .hdots circle").length, 9);
  expect("off the tee", teeList(a), ["Volt ×3, averaging 3.3", "Heat ×1, averaging 4.0"]);
  expect("every round, newest first", plays(a), ["3", "4", "3 Volt → Truth → Judge", "4 Heat → Hex → Judge · +1 without a disc", "3 Volt → Truth → Judge", "4 Volt → Truth → Judge → Judge", "5", "4", "5"]);
  expect("no pace outside a round", a.$$("#modal .pace").length, 0);
  a.click('#modal [data-act="holecard"][data-h="5"]');
  expect("next hole", text(a.$("#modal h3")), "Hole 6 par 3");
  a.click('#modal [data-act="holecard"][data-h="4"]');
  a.click('#modal [data-act="holecard"][data-h="3"]');
  expect("and back", text(a.$("#modal h3")), "Hole 4 par 3");
  a.click('#modal [data-act="closemodal"]');
  holeView(a, "avg");
  a.click('.hbrow[data-h="17"]');
  expect("from Averages too", text(a.$("#modal h3")), "Hole 18 par 3");
  expect("nothing after the last hole", a.$$('#modal [data-act="holecard"]').map(text), ["‹ Hole 17"]);
});

check("Rounds from an earlier year keep their dates on one line in tight spots", async () => {
  const a = await openApp("seed=deep");
  const year = new Date().getFullYear();
  expect("this year", a.js(`fmtDateTight("${year}-06-09T12:00:00")`), "Jun 9");
  expect("an earlier year", a.js(`fmtDateTight("${year - 2}-12-24T12:00:00")`), "Dec 24 ’" + String(year - 2).slice(2));
  a.js(`state.rounds.forEach(r => { if (r.status === "done") r.date = "${year - 2}-12-" + (r.id === "r_s1" ? "01" : r.date.slice(8, 10)) + "T12:00:00"; })`);
  openCourse(a, "Oak Bend · Short");
  const lines = (el) => Math.round(el.getBoundingClientRect().height / 15);
  a.click('table.hg tr[data-h="4"]');
  const dates = a.$$("#modal .hlist li > span:first-child");
  expectTrue("dates carry the year, got " + dates[0].textContent, /’\d\d$/.test(dates[0].textContent));
  expect("each on one line", dates.filter((d) => lines(d) > 1).length, 0);
  expectTrue("the scores still line up", new Set(a.$$("#modal .hlist .mark").map((m) => Math.round(m.getBoundingClientRect().left + m.getBoundingClientRect().width / 2))).size === 1);
});

check("During a round, You here opens the hole's history and closes back to the score", async () => {
  const a = await openApp("seed=deep");
  expect("on hole 3", [a.holeShown(), memo(a)], ["Hole 3", "You here · avg 3.7 · best 3 · 9 rounds"]);
  a.click("#holememo");
  expect("heading", text(a.$("#modal h3")), "Hole 3 par 4");
  expect("pace", text(a.$("#modal .pace")), "Thru 2 you're +1. You're usually +0.6 by now.");
  const sheet = a.$("#modal .sheet"), nav = () => a.$("#modal .hhnav").getBoundingClientRect();
  expectTrue("the history is longer than the screen", sheet.scrollHeight > sheet.clientHeight + 20);
  expectTrue("its buttons sit at the very bottom, nothing under them", Math.abs(nav().bottom - sheet.getBoundingClientRect().bottom) < 1);
  sheet.scrollTop = sheet.scrollHeight;
  expectTrue("scrolled to the end too", Math.abs(nav().bottom - sheet.getBoundingClientRect().bottom) < 1);
  expectTrue("and the last round clears them", a.$("#modal .hlist li:last-child").getBoundingClientRect().bottom <= nav().top + 1);
  a.click('#modal [data-act="holecard"][data-h="3"]');
  a.click('#modal [data-act="holecard"][data-h="4"]');
  expect("looking ahead to hole 5", [text(a.$("#modal h3")), cardNums(a)[0]], ["Hole 5 par 3", "Average 3.9"]);
  a.click('#modal [data-act="closemodal"]');
  expect("the scorecard hasn't moved", [a.holeShown(), a.$("#sv-0").firstChild.textContent], ["Hole 3", "·"]);
  a.click(plus(0));
  a.click("#holememo");
  expect("pace follows the score", text(a.$("#modal .pace")), "Thru 3 you're +1. You're usually +0.2 by now.");
  expect("the round being played isn't in the history", cardNums(a).pop(), "Rounds 9");
});

check("A playing partner's course stats are theirs, with no discs", async () => {
  const a = await openApp("seed=deep");
  a.click('[data-act="exitround"]');
  a.click('[data-act="tab"][data-tab="stats"]');
  a.click('[data-act="statsplayer"][data-p="Pat"]');
  openCourse(a, "Oak Bend · Short");
  expect("whose", a.$(".phead .over").textContent, "Stats · Pat");
  expect("no Long round, so no tees to switch", a.$$('[data-act="statstee"]').length, 0);
  expect("summary", sayings(a), ["Hole 5 costs Pat the most: 1.0 strokes over par a round.", "Front 9 averages +1.0, back 9 E.", "Pat's best score on every hole adds up to 59 (E)."]);
  a.click('table.hg tr[data-h="4"]');
  expect("numbers", cardNums(a), ["Average 4.0", "Best 3", "Rounds 2"]);
  expect("scores only", [plays(a), teeList(a)], [["5", "3"], []]);
});

check("A course with no full round still opens, hole by hole", async () => {
  const a = await openApp("seed=deep");
  openCourse(a, "Maple Hollow");
  expect("tiles", statTiles(a), ["Rounds 0", "Best –", "Average –"]);
  expect("hole 2", gridRow(a, 2), ["2", "4", "+1.0"]);
  expect("a hole never played", gridRow(a, 3), ["3", "–", "–"]);
  holeView(a, "avg");
  expect("unplayed holes go last", barRows(a).map((r) => r[0]), [2, 1, 3, 4, 5, 6, 7, 8, 9]);
  expectTrue("says when better or worse starts to show, got " + text(a.$(".hbnote")), /once you've played a hole 6 times/.test(a.$(".hbnote").textContent));
  a.click('.hbrow[data-h="2"]');
  expectTrue("an empty hole says so", /Not played yet/.test(a.$("#modal").textContent));
});

/* ---------- 18. Steven against a friend ---------- */
const vsRows = (a) => a.$$(".vslist li").map((li) => [li.querySelector(".nm").firstChild.textContent, text(li.querySelector(".nm .tiny")), text(li.querySelector(".b"))]);
const openVs = (a, name) => {
  if (a.$('[data-act="exitround"]')) a.click('[data-act="exitround"]');
  a.click('[data-act="tab"][data-tab="stats"]');
  const row = a.$$('.vslist [data-act="vsopen"]').find((b) => b.querySelector(".nm").firstChild.textContent === name);
  if (!row) throw new Error("nobody called " + name + " in You vs");
  row.click();
};
const vsCourse = (a, label) => a.$$('[data-act="vscourse"]').find((b) => text(b) === label).click();
const vsHoles = (a) => a.$$(".vsrow[data-h]").map((b) => [Number(b.getAttribute("data-h")) + 1, text(b.querySelector(".av")), text(b.querySelector(".lt"))]);
const vsRounds = (a) => a.$$(".vrounds li").map((li) => [...li.children].slice(1).map(text));

check("Stats lists who Steven has played with and his record against each", async () => {
  const a = await openApp("seed=versus");
  a.click('[data-act="exitround"]');
  a.click('[data-act="tab"][data-tab="stats"]');
  expect("friends", vsRows(a), [["Pat", "7 rounds together", "3–3, 1 tied"], ["Robin", "1 round together", "0–1"]]);
  a.click('[data-act="statsplayer"][data-p="Pat"]');
  expect("only on Steven's own page", a.$$(".vslist").length, 0);
});

check("You vs a friend opens on every course, then one course at a time", async () => {
  const a = await openApp("seed=versus");
  openVs(a, "Pat");
  expect("title", a.$(".phead h1").textContent, "You vs Pat");
  expect("courses", a.$$('[data-act="vscourse"].chip').map(text), ["All courses", "Maple Hollow", "Oak Bend · Long", "Oak Bend · Short"]);
  expect("all courses to begin with", text(a.$('.chip[data-act="vscourse"][aria-pressed="true"]')), "All courses");
  expect("totals", statTiles(a), ["Won–lost, 1 tied 3–3", "Strokes better a round 0.1", "Holes won–lost 12–10"]);
  expect("by course", a.$$(".vcourses li").map(text), ["Maple Hollow1 round1–0", "Oak Bend · Long1 round0–1", "Oak Bend · Short5 rounds2–2, 1 tied"]);
  expect("rounds, newest first", vsRounds(a), [
    ["Oak Bend · ShortNot finished by both", "Not counted"],
    ["Maple HollowYou 27 · Pat 28", "Won by 1"],
    ["Oak Bend · LongYou 63 · Pat 62", "Lost by 1"],
    ["Oak Bend · Short · Back 9You 32 · Pat 30", "Lost by 2"],
    ["Oak Bend · ShortYou 60 · Pat 60", "Tied"],
    ["Oak Bend · ShortYou 59 · Pat 62", "Won by 3"],
    ["Oak Bend · ShortYou 62 · Pat 63", "Won by 1"],
    ["Oak Bend · ShortYou 62 · Pat 61", "Lost by 1"],
  ]);
  a.$$(".vcourses button").find((b) => /Long/.test(b.textContent)).click();
  expect("a course from the list", text(a.$('.chip[data-act="vscourse"][aria-pressed="true"]')), "Oak Bend · Long");
  expect("its totals", statTiles(a), ["Won–lost 0–1", "Strokes worse a round 1.0", "Holes won–lost 0–1"]);
  a.click('[data-act="vsback"]');
  expect("back to Stats", vsRows(a).length, 2);
});

check("On one course it shows the holes each of you gains on", async () => {
  const a = await openApp("seed=versus");
  openVs(a, "Pat");
  vsCourse(a, "Oak Bend · Short");
  expect("totals", statTiles(a), ["Won–lost, 1 tied 2–2", "Strokes better a round 0.2", "Holes won–lost 11–9"]);
  expectTrue("says a round wasn't finished", /1 more round one of you didn't finish counts hole by hole/.test(a.$("main").textContent));
  expect("summary", sayings(a), ["You gain the most on holes 2, 8 and 1: 1.7 strokes a round between them.", "Pat gets 2.0 back on holes 10, 5 and 15."]);
  const rows = vsHoles(a);
  expect("Steven's best holes first", rows.slice(0, 6), [[2, "+0.8", "4–0"], [8, "+0.5", "2–0"], [1, "+0.4", "2–0"], [9, "+0.3", "1–0"], [3, "+0.2", "1–0"], [12, "+0.2", "1–0"]]);
  expect("level holes between", rows.slice(6, 15).map((r) => r.slice(0, 2)), [4, 6, 7, 11, 13, 14, 16, 17, 18].map((h) => [h, "0"]));
  expect("Pat's best last", rows.slice(15), [[15, "−0.2", "0–1"], [5, "−0.8", "0–4"], [10, "−1.0", "0–4"]]);
  const bar = (h) => a.$('.vsrow[data-h="' + (h - 1) + '"] .hbar i').getBoundingClientRect(), mid = bar(2).left;
  expectTrue("yours run right, Pat's left, from one line", Math.abs(bar(10).right - mid) < 1 && Math.abs(bar(5).right - mid) < 1);
  expectTrue("to one scale", Math.abs(bar(2).width / bar(10).width - 0.8) < 0.03);
  expect("rounds there, no course named again", vsRounds(a)[1], ["Back 9You 32 · Pat 30", "Lost by 2"]);
});

check("A hole against a friend shows both of you, every time", async () => {
  const a = await openApp("seed=versus");
  openVs(a, "Pat");
  vsCourse(a, "Oak Bend · Short");
  a.click('.vsrow[data-h="9"]');
  expect("heading", [text(a.$("#modal .over")), text(a.$("#modal h3"))], ["Oak Bend · Short · you vs Pat", "Hole 10 par 3"]);
  expect("numbers", cardNums(a), ["You 4.0", "Pat 3.0", "Won–lost 0–4", "Tied 1"]);
  expect("both lines", [a.$$("#modal .hdots circle.me").length, a.$$("#modal .hdots circle.them").length], [5, 5]);
  expect("who is who", a.$$("#modal .vskey span").map(text), ["You", "Pat"]);
  const list = a.$$("#modal .hlist li").map((li) => [...li.children].slice(1).map(text));
  expect("every time, newest first", list, [["You", "Pat", ""], ["4", "3", "Pat"], ["3", "3", "Tied"], ["4", "3", "Pat"], ["5", "3", "Pat"], ["4", "3", "Pat"]]);
  a.click('#modal [data-act="holecard"][data-h="8"]');
  expect("stepping keeps you both", [text(a.$("#modal h3")), cardNums(a)[3]], ["Hole 9 par 3", "Tied 3"]);
});

check("During a round, a hole's card says how Steven does there against his partners", async () => {
  const a = await openApp("seed=versus");
  a.click("#holememo");
  expect("hole 3, and nobody he has no history with", a.$$("#modal .vsline").map(text), ["Against Pat here: won 1, lost 0, tied 4."]);
  a.click('#modal [data-act="holecard"][data-h="3"]');
  a.click('#modal [data-act="holecard"][data-h="4"]');
  expect("hole 5", a.$$("#modal .vsline").map(text), ["Against Pat here: won 0, lost 4, tied 1."]);
  a.click('#modal [data-act="closemodal"]');
  openCourse(a, "Oak Bend · Short");
  a.click('table.hg tr[data-h="4"]');
  expect("not from Stats, where nobody is playing", a.$$("#modal .vsline").length, 0);
});

check("A friend's name typed differently is one friend, and is shown as text", async () => {
  const a = await openApp("seed=versus");
  a.click('[data-act="exitround"]');
  a.js(`state.rounds.forEach(r => { r.players = r.players.map(p => (p === "Pat" ? (r.id === "r_v1" ? "pat " : r.id === "r_vpart" ? "Pat" : "Pat") : p === "Robin" ? "<b>Robin</b>" : p)); })`);
  a.click('[data-act="tab"][data-tab="stats"]');
  expect("friends", vsRows(a).map((r) => r.slice(0, 2)), [["Pat", "7 rounds together"], ["<b>Robin</b>", "1 round together"]]);
  openVs(a, "<b>Robin</b>");
  expect("title", a.$(".phead h1").textContent, "You vs <b>Robin</b>");
  expect("no markup made from a name", a.$$("#main b").filter((b) => b.textContent === "Robin").length, 0);
  expect("one course, so nothing to pick", a.$$('[data-act="vscourse"]').length, 0);
  expect("straight to hole by hole", vsHoles(a).length, 9);
  a.click('[data-act="tab"][data-tab="stats"]');
  expect("tapping Stats again goes back", vsRows(a).length, 2);
});

/* ---------- 19. sharing a round ---------- */
const openShare = async (id, query) => {
  const a = await openApp("seed=share" + (query || ""));
  a.click('[data-act="tab"][data-tab="history"]');
  if (!a.js(`!!state.expanded["${id}"]`)) a.click(`[data-act="togglern"][data-id="${id}"]`);
  a.click(`[data-act="share"][data-id="${id}"]`);
  return a;
};
const mailTables = (a) => a.$$("#mailpage table").map((t) => [...t.rows].map((tr) => [...tr.cells].map((td) => td.textContent.trim())));
// what follows a heading in the email, up to the next one
const mailPart = (a, title) => {
  const ps = a.$$("#mailpage > p"), at = ps.findIndex((p) => p.textContent === title), out = [];
  const heads = ["How it went", "Scorecard", "Player by player", "The round", "Worth a mention", "Head to head"];
  for (let i = at + 1; at >= 0 && i < ps.length && !heads.includes(ps[i].textContent); i++) out.push(ps[i].textContent);
  return out;
};
const report = (a, players, cards, more) => JSON.parse(a.js(`(() => {
  const x = roundReport(Object.assign({ courseId: "c_new", courseName: "New", pars: Array(${cards[0].length}).fill(3), players: ${JSON.stringify(players)}, scores: ${JSON.stringify(cards)}, status: "done", date: new Date().toISOString() }, ${JSON.stringify(more || {})}));
  return JSON.stringify({ headline: x.headline, story: x.story, notes: x.notes, places: x.cards.map(c => c.place + " " + c.name), made: x.cards.map(c => c.made) });
})()`));

check("Share on a finished round shows the email: the result, the story, each player and the records", async () => {
  const a = await openShare("r_big");
  expect("headline", text(a.$("#mailpage h2")), "Pat wins by two, at one under");
  const top = a.$("#mailpage > p").textContent;
  expectTrue("course, tees, full date and par: " + top, /^Oak Bend · Short · \w+day, \w+ \d+, \d{4} · par 59$/.test(top));
  expect("places", mailTables(a)[0], [["1", "Pat", "", "58", "−1"], ["2", "Steven", "", "60", "+1"], ["3", "Kim", "", "66", "+7"], ["4", "Robin", "", "67", "+8"]]);
  expect("story", mailPart(a, "How it went"), ["Pat came from 5 back after hole 9 and went ahead for good on hole 14. The swing came on holes 10 to 13, where Pat picked up 5 strokes on Steven. Steven took the front nine with 27, Pat the back with 26."]);
  expect("players", mailPart(a, "Player by player"), [
    "Pat: 4 birdies, 11 pars, 3 bogeys. Best round here yet, out of 4.",
    "Steven: 3 birdies, 12 pars, 2 bogeys, 1 double or worse. 0.8 strokes better than usual here.",
    "Kim: 1 birdie, 12 pars, 2 bogeys, 3 doubles or worse.",
    "Robin: 11 pars, 6 bogeys, 1 double or worse. 4 strokes worse than usual here."]);
  expect("notes", mailPart(a, "Worth a mention"), ["Toughest: hole 5, 1.3 over par on average.", "Easiest: hole 14, 0.5 under par on average.", "Cleanest run: Pat, 10 holes without a bogey (9 to 18)."]);
  expect("records", mailPart(a, "Head to head"), ["Pat leads Steven 3–1.", "Steven leads Robin 3–0, 1 tied."]);
});

check("The email's scorecard has every score, in nines, with under and over par marked", async () => {
  const a = await openShare("r_big");
  const [, front, back] = mailTables(a);
  expect("front", [front[0].join(" "), front[1].join(" "), front[2].join(" "), front[5].join(" ")], ["Hole 1 2 3 4 5 6 7 8 9 Out", "Par 3 3 4 3 3 3 4 3 3 29", "Pat 3 4 4 3 4 3 4 4 3 32", "Robin 4 3 4 4 5 3 4 3 4 34"]);
  expect("back", [back[0].join(" "), back[3].join(" "), back[4].join(" ")], ["Hole 10 11 12 13 14 15 16 17 18 In", "Steven 4 4 5 4 3 5 3 2 3 33", "Kim 3 4 4 3 2 7 3 3 3 32"]);
  const row = [...a.$$("#mailpage table")[2].rows[3].cells].slice(1, 10);
  const fill = (td) => a.win.getComputedStyle(td).backgroundColor;
  const [plain, under, over] = [row[1], row[7], row[2]].map(fill);
  expectTrue("three different fills", new Set([plain, under, over]).size === 3);
  expect("each hole's fill", row.map((td) => (fill(td) === under ? "under" : fill(td) === over ? "over" : "")), ["over", "", "over", "over", "", "", "", "under", ""]);
  expect("under par is bold too", row.map((td) => !!td.querySelector("b")), [false, false, false, false, false, false, false, true, false]);
});

check("The email fits a round alone, one left early, one stopped early and a tie", async () => {
  let a = await openShare("r_back");
  expect("alone", [text(a.$("#mailpage h2")), mailTables(a)[0], mailTables(a).length], ["Steven shoots 29, one under", [["Steven", "", "29", "−1"]], 2]);
  expect("its nine", mailTables(a)[1][0].join(" "), "Hole 10 11 12 13 14 15 16 17 18 Total");
  expect("no story, no rivals", [mailPart(a, "How it went"), mailPart(a, "Head to head"), mailPart(a, "The round")], [[], [], ["Steven: 1 eagle, 7 pars, 1 bogey."]]);
  expect("the eagle", mailPart(a, "Worth a mention"), ["Eagle: Steven on hole 15."]);
  a = await openShare("r_part");
  expect("one left", [text(a.$("#mailpage h2")), mailPart(a, "How it went")], ["Steven finishes at one over", ["Kim played 5 holes, at one over."]]);
  expect("no places, and how far Kim got", mailTables(a)[0], [["Steven", "", "60", "+1"], ["Kim", "thru 5", "17", "+1"]]);
  a = await openShare("r_stop");
  expect("stopped", [text(a.$("#mailpage h2")), mailPart(a, "How it went")], ["Steven wins by two, at one under after 6 holes", ["Steven led from the first hole to the last."]]);
  expect("no table for a nine nobody played", [mailTables(a).length, mailTables(a)[1][2].join(" ")], [2, "Steven 3 3 3 3 3 3 – – – 18"]);
  expect("an unfinished round isn't compared", mailPart(a, "Player by player"), ["Steven: 1 birdie, 5 pars.", "Robin: 5 pars, 1 bogey."]);
  a = await openShare("r_tie");
  expect("tie", [text(a.$("#mailpage h2")), mailTables(a)[0].map((r) => r[0])], ["Robin and Steven tie at two over", ["T1", "T1"]]);
  expect("how", mailPart(a, "How it went"), ["Robin and Steven drew level on hole 18, the last. Steven took the front nine with 29, Robin the back with 30."]);
  expect("records stop at this round", mailPart(a, "Head to head"), ["Steven leads Robin 2–0, 1 tied."]);
});

check("The email's story and highlights follow the scores", async () => {
  const a = await openApp("seed=share");
  const p = Array(9).fill(3), put = (o) => p.map((x, h) => x + (o[h + 1] || 0));
  let x = report(a, ["Pat", "Robin"], [put({ 9: -1 }), put({})]);
  expect("on the last hole", [x.headline, x.story], ["Pat wins by one, at one under", ["Pat never trailed and won it on the last hole."]]);
  x = report(a, ["Pat", "Robin"], [put({ 2: 1, 4: -1, 6: 1, 8: -1 }), put({ 8: 1 })]);
  expect("back and forth", x.story, ["Pat was 1 back after hole 7 and went ahead for good on hole 8."]);
  x = report(a, ["Pat", "Robin"], [put({ 1: -1, 3: 1, 4: 1, 6: -1, 7: -1 }), put({})]);
  expect("lead changes", x.story, ["Pat was 1 back after hole 5 and went ahead for good on hole 7.", "The lead changed hands 2 times."]);
  x = report(a, ["Pat", "Robin"], [put({ 3: 1 }), put({ 3: 1 })]);
  expect("level", [x.headline, x.story, x.notes], ["Pat and Robin tie at one over", ["Pat and Robin were level the whole way."], ["Toughest: hole 3, 1 over par on average. Nobody made par."]]);
  x = report(a, ["Pat", "Robin", "Kim"], [put({}), put({ 9: 2 }), put({})]);
  expect("two of three", [x.headline, x.story, x.places], ["Pat and Kim tie at even par", ["Pat and Kim led together the whole way."], ["T1 Pat", "T1 Kim", "3 Robin"]]);
  x = report(a, ["Pat", "Robin"], [put({ 4: -2 }), put({ 4: 1, 5: 1 })]);
  expect("an ace, and a swing over two holes", [x.notes[0], x.made[0], x.story[1]], ["Ace! Pat on hole 4.", "1 ace, 8 pars", "The swing came on holes 4 to 5, where Pat picked up 4 strokes on Robin."]);
  x = report(a, ["Pat", "Robin"], [put({}).slice(0, 4).concat(Array(5).fill(null)), put({}).slice(0, 6).concat(Array(3).fill(null))]);
  expect("nobody finished, at different holes", [x.headline, x.places, x.story], ["Stopped early", [" Pat", " Robin"], ["Pat played 4 holes, at even par.", "Robin played 6 holes, at even par."]]);
  const both = Array(18).fill(3);
  x = report(a, ["Pat", "Robin"], [both, both.map((s, h) => (h === 0 || h === 12 ? 4 : s))]);
  expect("both nines", x.story, ["Pat led from the first hole to the last.", "Pat won both nines."]);
});

check("The email holds only what mail apps keep, and nothing private", async () => {
  const a = await openApp("seed=share");
  a.js(`(() => { const r = state.rounds.find(x => x.id === "r_big"); r.players = ["Steven", "Pat", "<b>Robin</b>", "Kim", "Bartholomewalexanderson", "Alexandra W."]; r.scores[4] = r.scores[2].slice(); r.scores[5] = r.scores[3].slice(); state.discs.forEach(d => { d.note = "secret note"; }); })()`);
  a.click('[data-act="tab"][data-tab="history"]');
  a.click('[data-act="togglern"][data-id="r_big"]');
  a.click('[data-act="share"][data-id="r_big"]');
  const page = a.$("#mailpage"), all = [...page.querySelectorAll("*")];
  expect("tags", [...new Set(all.map((e) => e.tagName))].sort(), ["B", "H2", "P", "SPAN", "TABLE", "TBODY", "TD", "TR"]);
  expect("attributes", [...new Set([].concat(...all.map((e) => e.getAttributeNames())))].sort(), ["align", "bgcolor", "border", "cellpadding", "cellspacing", "style", "width"]);
  expectTrue("no colours that only exist in the app", !page.innerHTML.includes("var("));
  expect("a name is only text", [...page.querySelectorAll("table")[0].rows].map((r) => r.cells[1].textContent).includes("<b>Robin</b>"), true);
  expect("nowhere made into markup", [...page.querySelectorAll("b")].filter((b) => b.textContent === "Robin").length, 0);
  const words = page.textContent;
  expect("no discs, notes or address", ["Judge", "Hex", "Volt", "secret", "http", "workers.dev", "@"].filter((w) => words.includes(w)), []);
  // copying adds about 11 KB to this; Gmail cuts a message off at 102 KB
  expectTrue("small enough for Gmail with six players: " + page.innerHTML.length, page.innerHTML.length < 60000);
  expect("fits the phone", [page.scrollWidth <= page.clientWidth, page.querySelectorAll("table")[1].getAttribute("width"), page.querySelectorAll("table")[1].style.width], [true, "100%", ""]);
  expect("the app's own heading style stays out", a.win.getComputedStyle(page.querySelector("h2")).textTransform, "none");
});

check("Copy for email copies the whole report, and says what to do if the phone refuses", async () => {
  const a = await openShare("r_big");
  a.win.eval(`window.took = []; document.execCommand = (c) => { const s = getSelection(); took.push([c, s.toString().length, $("#mailpage").contains(s.getRangeAt(0).commonAncestorContainer), s.toString().includes("Pat wins by two") && s.toString().includes("Steven leads Robin")]); return true; };`);
  a.click('[data-act="copyreport"]');
  const took = a.win.eval("took");
  expect("copied once, the report and nothing else", [took.length, took[0][0], took[0][2], took[0][3]], [1, "copy", true, true]);
  expect("said so, with nothing left selected", [a.toast(), a.win.getSelection().toString()], ["Copied. Paste it into a new email.", ""]);
  // refused: the clipboard call gets the same report, formatted and plain
  a.win.eval(`document.execCommand = () => false; window.wrote = null;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write: async (items) => { wrote = {}; for (const t of items[0].types) wrote[t] = await (await items[0].getType(t)).text(); } } });`);
  a.click('[data-act="copyreport"]');
  await wait(200);
  const wrote = a.win.eval("wrote");
  expect("both kinds", [Object.keys(wrote).sort(), wrote["text/html"] === a.$("#mailpage").innerHTML, wrote["text/plain"].includes("Pat wins by two")], [["text/html", "text/plain"], true, true]);
  expect("said so again", a.toast(), "Copied. Paste it into a new email.");
  // refused twice: it stays selected
  a.win.eval(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write: () => Promise.reject(new Error("no")) } });`);
  a.click('[data-act="copyreport"]');
  await wait(200);
  expectTrue("told how", a.toast().includes("choose Copy"));
  expectTrue("still selected", a.win.getSelection().toString().includes("Pat wins by two"));
  a.click('#modal [data-act="closemodal"]');
  expect("closed", a.$$("#mailpage").length, 0);
});

/* ---------- runner ---------- */
(async () => {
  const only = new URLSearchParams(location.search).get("only");
  // the Cloudflare Worker's checks (worker-tests.js) run first; they need no app frame
  for (const c of (window.workerChecks || []).concat(checks)) {
    if (only && !c.name.toLowerCase().includes(only.toLowerCase())) continue;
    try { localStorage.clear(); } catch (e) { /* no storage */ }
    let ok = true, msg = "";
    try { await c.fn(); } catch (e) { ok = false; msg = (e && e.message) || String(e); }
    results.push({ name: c.name, ok, msg });
    const li = document.createElement("li");
    li.className = ok ? "pass" : "fail";
    li.textContent = (ok ? "PASS  " : "FAIL  ") + c.name + (msg ? " — " + msg : "");
    document.getElementById("out").appendChild(li);
  }
  const failed = results.filter((r) => !r.ok).length;
  document.getElementById("sum").textContent = failed ? `${failed} of ${results.length} failing` : `all ${results.length} passing`;
  window.__done = true;
})();
