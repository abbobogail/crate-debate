// Run with: node --test tests/*.test.js
const test = require("node:test"), assert = require("node:assert");
const E = require("../engine.js"), C = require("../catalog.js");

const shuffle = (a, r) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const tierFor = (n, total) => E.TIERS[Math.min(2, Math.floor((n / total) * 3))];
// Plays a ranking for someone whose true order is `taste`.
function playOut(s, taste, onDuel = () => {}) {
  while (s.step !== "done") {
    if (s.step === "tier") s = E.setTier(s, tierFor(taste.indexOf(s.item), taste.length));
    else { onDuel(s.a, s.b); s = E.pick(s, taste.indexOf(s.a) < taste.indexOf(s.b) ? "a" : "b"); }
  }
  return s;
}

test("the final order always matches the person's taste", () => {
  const r = rng(7);
  for (let n = 0; n < 1000; n++) {
    const taste = shuffle([...Array(1 + Math.floor(r() * 25)).keys()].map(String), r);
    const s = playOut(E.start({ ids: shuffle(taste, r) }), taste);
    assert.deepEqual(E.entries(s).map((e) => e.id), taste);
    assert.equal(E.progress(s), 1);
  }
});

test("combining two ranked albums skips tiers and never repeats a match-up", () => {
  const r = rng(11);
  for (let n = 0; n < 500; n++) {
    const taste = shuffle([...Array(20).keys()].map(String), r);
    const albums = [taste.filter((x) => x < 10), taste.filter((x) => x >= 10)];
    const carry = Object.fromEntries(taste.map((id, i) => [id, tierFor(i, 20)]));
    const s = E.start({ ids: shuffle(taste, r), carry, known: albums });
    assert.notEqual(s.step, "tier");
    const done = playOut(s, taste, (a, b) => assert.notEqual(albums[0].includes(a), albums[0].includes(b)));
    assert.deepEqual(E.entries(done).map((e) => e.id), taste);
  }
});

test("adding to a finished list keeps its order", () => {
  const existing = [{ id: "x", tier: "loved" }, { id: "y", tier: "loved" }, { id: "z", tier: "meh" }];
  const s = playOut(E.start({ ids: ["n"], existing }), ["x", "n", "y", "z"]);
  assert.deepEqual(E.entries(s).map((e) => e.id).filter((i) => i !== "n"), ["x", "y", "z"]);
});

test("skips, ties and contradicting old lists all finish cleanly", () => {
  let s = E.start({ ids: ["a", "b", "c"] });
  s = E.setTier(E.setTier(E.setTier(s, "loved"), null), "loved");
  s = E.pick(s, "tie");
  assert.deepEqual(E.entries(s).map((e) => e.id), ["a", "c"]);
  s = E.start({ ids: ["a", "b", "c"], carry: { a: "liked", b: "liked", c: "liked" }, known: [["a", "b", "c"], ["c", "b", "a"]] });
  for (let i = 0; i < 20 && s.step !== "done"; i++) s = E.pick(s, "a");
  assert.equal(s.step, "done");
  assert.equal(E.entries(s).length, 3);
});

test("scores stay in their tier's range and go down the list", () => {
  const list = Array.from({ length: 30 }, (_, i) => ({ id: String(i), tier: E.TIERS[Math.floor(i / 10)] }));
  const v = [...E.scores(list).values()];
  assert.equal(v[0], 10); assert.equal(v[10], 7.9); assert.equal(v[20], 4.9);
  for (let i = 1; i < v.length; i++) assert.ok(v[i] <= v[i - 1]);
});

test("different editions of a release count as one, remixes don't", () => {
  const al = (collectionName) => C.album({ collectionName, collectionId: 1, artistName: "Beyoncé", artworkUrl100: "https://is1-ssl.mzstatic.com/image/x/100x100bb.jpg" });
  assert.equal(al("Renaissance").id, al("RENAISSANCE (Deluxe Edition)").id);
  assert.notEqual(al("Renaissance").id, al("Renaissance (Remixes)").id);
  assert.equal(al("Renaissance").art, "https://is1-ssl.mzstatic.com/image/x/600x600bb.jpg");
  assert.equal(C.isAlbum({ wrapperType: "collection", collectionId: 1, collectionName: "Hit - Single" }), false);
});
