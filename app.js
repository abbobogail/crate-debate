(function () {
  const app = document.getElementById("app"), toastBox = document.getElementById("toast");
  const COLORS = ["#F2B632", "#E58A6B", "#8FC1B5", "#C9A3C4", "#A9BF6E", "#8FB3DB", "#F0A6A0", "#D8C9A8"];
  const PRIORITY = { gs: 3, ga: 3, rs: 2, ra: 2, al: 1 }; // the widest list decides an item's score on the charts
  const STARTERS = ["Dance", "Electronic", "House", "Hip-Hop/Rap", "R&B/Soul", "Alternative", "Pop", "Rock"];

  let S = { people: [], items: {}, lists: [], reactions: [], comments: [], genres: [] };
  let me = Store.box.get("me", null);
  let D = null; // everything worked out from S
  const ui = { kind: "album", genre: "All", picked: {}, added: {}, game: null, color: null, who: null, after: null, term: "", results: null, error: "", saving: false };
  const crew = new URLSearchParams(location.search).get("crew") || Store.box.get("crew", "");

  /* ---------- helpers ---------- */
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const enc = encodeURIComponent;
  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  const one = (n) => n.toFixed(1);
  const person = (id) => S.people.find((p) => p.id === id) || { id, name: "Someone", color: "#D8C9A8" };
  const color = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : "#D8C9A8");
  const avatar = (p) => `<span class="avatar" aria-hidden="true" style="background:${color(p.color)}">${esc([...p.name].slice(0, 2).join(""))}</span>`;
  function safeUrl(u, host) { try { const x = new URL(u); return x.protocol === "https:" && (x.hostname === host || x.hostname.endsWith("." + host)) ? x.href : ""; } catch { return ""; } }
  function cover(item, cls = "") {
    const src = safeUrl(item && item.art, "mzstatic.com");
    return src ? `<img class="cover ${cls}" src="${esc(src)}" alt="" loading="lazy">` : `<span class="cover missing ${cls}" aria-hidden="true"></span>`;
  }
  const apple = (item) => { const u = safeUrl(item.url, "apple.com"); return u ? `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener">Listen on Apple Music</a>` : ""; };
  const go = (hash) => { if (location.hash === hash) render(true); else location.hash = hash; };
  function toast(text) { toastBox.innerHTML = `<p>${esc(text)}</p>`; clearTimeout(toast.t); toast.t = setTimeout(() => (toastBox.innerHTML = ""), 4500); }

  /* ---------- working things out ---------- */
  function derive() {
    const tag = new Map(S.genres.map((g) => [g.person + " " + g.item, g.genre]));
    const genreOf = (pid, id) => tag.get(pid + " " + id) || (S.items[id] || {}).genre || "Other";
    const by = new Map();
    for (const l of [...S.lists].sort((a, b) => (PRIORITY[a.key.slice(0, 2)] || 0) - (PRIORITY[b.key.slice(0, 2)] || 0))) {
      l.scores = Engine.scores(l.entries);
      if (!by.has(l.person)) by.set(l.person, { score: new Map(), tier: {} });
      const p = by.get(l.person);
      for (const e of l.entries) if (S.items[e.id]) { p.score.set(e.id, l.scores.get(e.id)); p.tier[e.id] = e.tier; }
    }
    D = { by, genreOf };
  }
  const myId = () => me && me.id;
  const scoresOf = (pid) => (D.by.get(pid) || { score: new Map() }).score;
  const listsOf = (pid) => S.lists.filter((l) => l.person === pid);
  const listOf = (pid, key) => S.lists.find((l) => l.person === pid && l.key === key);
  const myGenre = (item) => (S.items[item.id] && me ? D.genreOf(myId(), item.id) : item.genre);

  function votes(id, genre) {
    const out = [];
    for (const [pid, p] of D.by) if (p.score.has(id) && (!genre || D.genreOf(pid, id) === genre)) out.push({ pid, score: p.score.get(id) });
    return out.sort((a, b) => b.score - a.score);
  }
  const average = (v) => v.reduce((t, x) => t + x.score, 0) / v.length;
  function chart(kind, genre) {
    const ids = new Set([...D.by.values()].flatMap((p) => [...p.score.keys()]));
    const rows = [...ids].filter((id) => S.items[id].kind === kind).map((id) => ({ item: S.items[id], votes: votes(id, genre) })).filter((r) => r.votes.length)
      .map((r) => ({ ...r, avg: average(r.votes) })).sort((a, b) => b.avg - a.avg || b.votes.length - a.votes.length || a.item.title.localeCompare(b.item.title));
    return { ranked: rows.filter((r) => r.votes.length > 1), waiting: rows.filter((r) => r.votes.length === 1) };
  }
  function genresIn(kind) {
    const count = new Map();
    for (const [pid, p] of D.by) for (const id of p.score.keys()) if (!kind || S.items[id].kind === kind) { const g = D.genreOf(pid, id); count.set(g, (count.get(g) || 0) + 1); }
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((x) => x[0]);
  }
  // How the group scored something within one particular list, such as an artist's albums.
  function listAverage(key, id) {
    const v = S.lists.filter((l) => l.key === key && l.scores.has(id)).map((l) => ({ score: l.scores.get(id) }));
    return v.length ? average(v) : null;
  }
  const split = (v) => (v.length < 2 ? "" : v[0].score === v[v.length - 1].score ? "Everyone agrees, for once." : `${esc(person(v[0].pid).name)} gave it ${one(v[0].score)}, ${esc(person(v[v.length - 1].pid).name)} gave it ${one(v[v.length - 1].score)}.`);

  /* ---------- page pieces ---------- */
  const banner = () => (Store.shared ? "" : `<p class="banner">Preview mode: rankings save only on this device.</p>`);
  const nav = (on) => `<nav class="nav" aria-label="Main">${[["Charts", "#/"], ["Rank", "#/rank"], ["My crates", "#/crates"], ["Friends", "#/friends"]]
    .map(([t, h]) => `<a href="${h}" class="${t === "Rank" ? "rankit" : ""}" ${on === t ? 'aria-current="page"' : ""}>${t}</a>`).join("")}</nav>`;
  const page = (top, body, on, action = "") => `${banner()}${top}<main class="page">${body}</main><div class="dock">${action ? `<div class="action">${action}</div>` : ""}${nav(on)}</div>`;
  const topBar = (title, sub = "", art = "") => `<header class="top"><button class="back" data-act="back">Back</button><div class="hero">${art}<div><h1 tabindex="-1">${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ""}</div></div></header>`;
  const meButton = () => { const p = me && S.people.find((x) => x.id === me.id); return p ? `<a href="#/me" class="avatar" aria-label="You: ${esc(p.name)}" style="background:${color(p.color)}">${esc([...p.name].slice(0, 2).join(""))}</a>` : `<a href="#/join" class="btn small" style="white-space:nowrap">Join in</a>`; };
  const itemRow = (item, lead, sub, tail) => `<li><a class="item" href="#/item/${enc(item.id)}">${lead}${cover(item)}<span class="what"><b>${esc(item.title)}</b><span>${esc(sub ?? item.artist)}</span></span>${tail}</a></li>`;
  const seg = (options) => `<div class="row">${options.map(([label, act, v, on]) => `<button class="btn small" data-act="${act}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`).join("")}</div>`;
  const tick = `<span class="check" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="2.5"><path d="M3 8.5l3.5 3.5L13 4.5"/></svg></span>`;

  /* ---------- screens ---------- */
  function charts() {
    const tabs = ["All", ...genresIn(ui.kind)];
    if (!tabs.includes(ui.genre)) ui.genre = "All";
    const g = ui.genre === "All" ? null : ui.genre, { ranked, waiting } = chart(ui.kind, g), word = ui.kind + "s", top = ranked[0];
    const head = `<header class="top flush"><div class="bar"><div><p class="presents">bassheads presents</p><h1 class="brand" tabindex="-1">Crate Debate</h1></div>${meButton()}</div>
      <div style="margin-top:14px">${seg([["Albums", "kind", "album", ui.kind === "album"], ["Songs", "kind", "song", ui.kind === "song"]])}</div>
      <div class="tabs">${tabs.map((t) => `<button class="tab" data-act="genre" data-v="${esc(t)}" aria-pressed="${t === ui.genre}">${esc(t)}</button>`).join("")}</div></header>`;
    let body = "";
    if (top) body += `<section><h2 style="margin-bottom:16px">Top ${esc(g ? g + " " : "")}${word}, by the whole group</h2>
      <a href="#/item/${enc(top.item.id)}" aria-label="${esc(top.item.title)} details" class="sleeve" style="display:block"><span class="disc"></span>${cover(top.item)}<span class="sticker" style="color:var(--ink)"><b>${one(top.avg)}</b>out of 10</span></a>
      <div class="headline"><b>1</b><div><h2>${esc(top.item.title)}</h2><p class="soft">${esc(top.item.artist)}</p></div></div>
      <p style="margin-top:12px"><strong>Biggest split:</strong> ${split(top.votes)}</p><div style="margin-top:12px">${reactions(top.item.id)}</div></section>`;
    if (ranked.length > 1) body += `<ol class="list">${ranked.slice(1, 50).map((r, i) => itemRow(r.item, `<span class="rank">${i + 2}</span>`, null, `<span class="num">${one(r.avg)}</span>`)).join("")}</ol>`;
    if (waiting.length) body += `<section><h2>Needs a second opinion</h2><p class="soft" style="margin:4px 0 10px">It takes two people's rankings to chart.</p><ul class="list">${waiting.slice(0, 20).map((r) => itemRow(r.item, "", `${r.item.artist}, ranked by ${person(r.votes[0].pid).name}`, `<span class="num you">${one(r.votes[0].score)}</span>`)).join("")}</ul></section>`;
    if (!body) body = `<section class="stack"><h2>The crate's empty</h2><p>Rank an album and its songs will show up here. Once a second person ranks them, they chart.</p><a class="btn red" href="#/rank">Find something to rank</a></section>`;
    return page(head, body, "Charts");
  }

  function reactions(id) {
    const count = (k) => S.reactions.filter((r) => r.item === id && r.kind === k).length;
    const mine = (S.reactions.find((r) => r.item === id && r.person === myId()) || {}).kind;
    return seg([["deserved", "Deserved"], ["robbery", "Robbery"]].map(([k, label]) => [`${label} ${count(k)}`, "react", k + " " + id, mine === k]));
  }

  function rank() {
    const draft = Store.box.get("draft", null), mine = me ? genresIn().slice(0, 8) : [];
    const genres = [...new Set([...mine, ...STARTERS])].slice(0, 12);
    let found = "";
    if (ui.results === "loading") found = `<p class="loading">Digging</p>`;
    else if (ui.results) {
      const { artists, albums } = ui.results;
      found = (artists.length ? `<section><h2 style="margin-bottom:10px">Artists</h2><ul class="list">${artists.map((a) => `<li><a class="item" href="#/artist/${a.id}/albums"><span class="what"><b>${esc(a.name)}</b><span>${esc(a.genre)}</span></span></a></li>`).join("")}</ul></section>` : "")
        + (albums.length ? `<section><h2 style="margin-bottom:10px">Albums</h2><ul class="list">${albums.map((a) => `<li><a class="item" href="#/album/${a.apple}">${cover(a)}<span class="what"><b>${esc(a.title)}</b><span>${esc(a.artist)}, ${esc(a.year)}</span></span></a></li>`).join("")}</ul></section>` : "")
        || `<p>Nothing came up for “${esc(ui.term)}”. Check the spelling, or try the artist's name.</p>`;
    }
    return page(`<header class="top"><h1 tabindex="-1">What are you ranking?</h1><form class="search" data-form="search" style="margin-top:14px"><label class="sr" for="term">Artist or album</label><input class="field" id="term" name="term" type="search" placeholder="Artist or album" value="${esc(ui.term)}" autocomplete="off" enterkeyhint="search"><button class="btn red">Search</button></form></header>`,
      (ui.error ? `<p class="error" role="alert">${esc(ui.error)}</p>` : "")
      + (draft && me && draft.me === myId() ? `<section class="stack"><h2>Pick up where you left off</h2><p>${esc(draft.meta.title)}: ${esc(draft.meta.sub)}</p><div class="row"><button class="btn small dark" data-act="resume">Keep going</button><button class="btn small" data-act="dropDraft">Throw it out</button></div></section>` : "")
      + found + (ui.results ? "" : `<section><h2 style="margin-bottom:12px">Or rank a genre</h2><div class="row">${genres.map((g) => `<a class="btn small" href="#/genre/${enc(g)}/songs">${esc(g)}</a>`).join("")}</div></section>`), "Rank");
  }

  function album(data) {
    const { album: a, songs } = data, key = "al|" + a.id, mine = me && listOf(myId(), key);
    const rows = songs.map((s, i) => { const avg = listAverage(key, s.id), my = mine && mine.scores.get(s.id); return `<li class="item"><span class="rank">${i + 1}</span><span class="what"><b>${esc(s.title)}</b>${s.artist !== a.artist ? `<span>${esc(s.artist)}</span>` : ""}</span><span class="num">${avg === null ? "–" : one(avg)}</span><span class="num you">${my ? one(my) : "–"}</span></li>`; }).join("");
    const action = songs.length < 2 ? "" : mine ? `<div class="row"><a class="btn" href="#/list/${enc(myId())}/${enc(key)}">See your ranking</a><button class="btn red" data-act="rankAlbum" data-v="again">Rank again</button></div>` : `<button class="btn red" style="width:100%" data-act="rankAlbum">Rank these ${songs.length} songs</button>`;
    return page(topBar(a.title, `${esc(a.artist)}, ${esc(a.year)}`, cover(a, "mid")),
      `<div class="row">${apple(a)}${a.artistId ? `<a class="btn small" href="#/artist/${Number(a.artistId)}/albums">More from ${esc(a.artist)}</a>` : ""}</div>
      <section><div class="cols"><h2>Songs</h2><span>Group</span><span>You</span></div><ol class="list">${rows}</ol></section>${songs.length < 2 ? "<p>There's only one song here, so there's nothing to rank.</p>" : ""}`, "Rank", action);
  }

  // Artist and genre pages work the same way: tick what you know, then rank it.
  function collection(c) {
    const mine = me && listOf(myId(), c.key), inList = new Set(mine ? mine.entries.map((e) => e.id) : []);
    const picked = (ui.picked[c.key] = ui.picked[c.key] || new Set(c.items.filter((i) => c.carried.has(i.id)).map((i) => i.id)));
    const byId = new Map(c.items.map((i) => [i.id, i]));
    const placed = mine ? mine.entries.map((e) => byId.get(e.id) || S.items[e.id]).filter(Boolean) : [];
    const rest = c.items.filter((i) => !inList.has(i.id)).sort((a, b) => c.carried.has(b.id) - c.carried.has(a.id));
    const fresh = rest.filter((i) => picked.has(i.id)).length, word = c.kind;
    const nums = (i) => { const avg = listAverage(c.key, i.id), my = mine && mine.scores.get(i.id); return `<span class="num">${avg === null ? "–" : one(avg)}</span><span class="num you">${my ? one(my) : "–"}</span>`; };
    const sub = (i) => (c.type === "genre" ? i.artist : i.kind === "album" ? i.year : i.album);
    const row = (i, n) => `<li><a class="item" href="#/item/${enc(i.id)}"><span class="rank">${n + 1}</span>${cover(i)}<span class="what"><b>${esc(i.title)}</b><span>${esc(sub(i))}</span></span>${nums(i)}</a></li>`;
    const choose = (i) => `<li><button class="item" role="checkbox" aria-checked="${picked.has(i.id)}" data-act="tick" data-v="${esc(i.id)}">${tick}${cover(i)}<span class="what"><b>${esc(i.title)}</b><span>${esc(sub(i))}</span></span>${nums(i)}</button></li>`;
    const enough = fresh && fresh + inList.size > 1;
    const label = !enough ? `Tick ${inList.size ? `more ${word}s to add` : `at least 2 ${word}s`}` : inList.size ? `Add ${plural(fresh, word)}` : `Rank ${plural(fresh, word)}`;
    const base = c.type === "artist" ? `#/artist/${c.ref}` : `#/genre/${enc(c.ref)}`;
    const head = `<header class="top flush"><button class="back" data-act="back">Back</button><h1 tabindex="-1" style="color:var(--red);margin-top:4px">${esc(c.title)}</h1>
      <div class="tabs">${["albums", "songs"].map((k) => `<a class="tab" href="${base}/${k}" ${k === word + "s" ? 'aria-current="page"' : ""}>${k === "albums" ? "Albums" : "Songs"}</a>`).join("")}</div></header>`;
    let body = "";
    if (placed.length) body += `<section><div class="cols"><h2>Your order</h2><span>Group</span><span>You</span></div><ol class="list">${placed.map(row).join("")}</ol><button class="link" data-act="again">Rank these from scratch</button></section>`;
    if (c.type === "genre") body += `<form class="search" data-form="add"><label class="sr" for="add">Find ${word}s to add</label><input class="field" id="add" name="term" type="search" placeholder="Find ${word}s to add" autocomplete="off" enterkeyhint="search"><button class="btn dark">Find</button></form>${ui.error ? `<p class="error" role="alert">${esc(ui.error)}</p>` : ""}`;
    if (rest.length) body += `<section><div class="cols"><h2>${placed.length ? "Not in your order yet" : `Tick the ${word}s you know`}</h2>${placed.length ? "" : "<span>Group</span><span>You</span>"}</div><ul class="list">${rest.map(choose).join("")}</ul></section>`;
    else if (!placed.length) body += `<p>${c.type === "genre" ? `${word === "album" ? "Albums" : "Songs"} you've ranked elsewhere show up here when they're tagged ${esc(c.ref)}. You can also search for some to add.` : `Apple doesn't list any ${word}s for this artist.`}</p>`;
    return page(head, body, "Rank", rest.length ? `<button class="btn red" style="width:100%" data-act="rankPicked" ${enough ? "" : "disabled"}>${label}</button>` : "");
  }

  function play() {
    const g = ui.game;
    if (!g) return rank();
    const s = g.s, item = (id) => g.items[id], sameSleeve = g.meta.key.startsWith("al|");
    const head = `<header class="top"><div class="bar"><button class="back" data-act="quit">Close</button>${g.hist.length && !ui.saving ? `<button class="btn small" data-act="undo">Undo</button>` : ""}</div>
      <div class="hero">${g.meta.art ? cover({ art: g.meta.art }) : ""}<div><h2>${esc(g.meta.title)}</h2><p>${esc(g.meta.sub)}</p></div></div>
      <div class="progress" role="progressbar" aria-label="Ranking progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Engine.progress(s) * 100)}"><i style="width:${Math.round(Engine.progress(s) * 100)}%"></i></div></header>`;
    if (s.step === "done") return `${head}<main class="play"><h1 tabindex="-1">${ui.error ? "That didn't save" : "Saving your order"}</h1>${ui.error ? `<p class="error" role="alert">${esc(ui.error)}</p><button class="btn red" data-act="save">Try again</button>` : ""}</main>`;
    if (s.step === "tier") {
      const i = item(s.item), where = `${g.meta.kind === "album" ? "Album" : "Song"} ${s.asked + 1} of ${s.ask.length}`;
      return `${head}<main class="play"><h1 tabindex="-1">How do you feel about this one?</h1>
        <div class="spin">${sameSleeve ? `<div class="record"><span>${where}</span><b>${esc(i.title)}</b></div>` : `<div class="asked">${cover(i)}<div><p class="soft">${where}</p><b>${esc(i.title)}</b><p class="soft">${esc(i.artist)}</p></div></div>`}</div>
        <div class="stack"><button class="btn red" data-act="tier" data-v="loved">Loved it</button><button class="btn gold" data-act="tier" data-v="liked">Liked it</button><button class="btn" data-act="tier" data-v="meh">Meh</button><button class="link" style="align-self:center" data-act="tier" data-v="">Haven't heard it</button></div></main>`;
    }
    const sides = s.picks % 2 ? ["b", "a"] : ["a", "b"], tier = s.tiers[s.a];
    const side = (k) => { const i = item(s[k]); return `<button class="side" data-act="pick" data-v="${k}">${sameSleeve ? '<span class="wax" aria-hidden="true"></span>' : cover(i)}<span class="words"><b class="${i.title.length > 26 ? "long" : ""}">${esc(i.title)}</b>${sameSleeve ? "" : `<span>${esc(g.meta.key.startsWith("rs|") ? i.album : g.meta.key.startsWith("ra|") ? i.year : i.artist)}</span>`}</span></button>`; };
    return `${head}<main class="play"><div><h1 tabindex="-1">Which one wins?</h1><p class="soft" style="margin-top:4px">${{ loved: "You loved both of these.", liked: "You liked both of these.", meh: "You were meh on both of these." }[tier]}</p></div>
      <div class="duel">${sides.map(side).join("")}<span class="vs" aria-hidden="true">vs</span></div><button class="btn" data-act="pick" data-v="tie">Too close to call</button></main>`;
  }

  const KINDS = { al: "Songs on an album", ra: "Albums by an artist", rs: "Songs by an artist", ga: "Albums in a genre", gs: "Songs in a genre" };
  function list(pid, key) {
    const l = listOf(pid, key), mine = pid === myId();
    if (!l) return page(topBar("That list is gone"), "<p>It may have been deleted.</p>", "My crates");
    const items = l.entries.map((e) => ({ ...e, item: S.items[e.id] })).filter((e) => e.item), type = key.slice(0, 2), first = items[0] && items[0].item;
    const next = [];
    if (mine && first && type === "al" && first.artistId) next.push(`<a class="btn small" href="#/artist/${Number(first.artistId)}/songs">Place them among ${esc(first.artist)}'s songs</a>`);
    if (mine && first && type !== "ga" && type !== "gs") { const g = myGenre(first); next.push(`<a class="btn small" href="#/genre/${enc(g)}/${first.kind}s">Place them in ${esc(g)}</a>`); }
    return page(topBar(l.title, `${mine ? "Your ranking" : esc(person(pid).name) + "'s ranking"}, ${KINDS[type].toLowerCase()}`, type === "al" && first ? cover(first, "mid") : ""),
      `<ol class="list">${items.map((e, i) => itemRow(e.item, `<span class="rank">${i + 1}</span>`, type === "al" ? { loved: "Loved", liked: "Liked", meh: "Meh" }[e.tier] : e.item.artist, `<span class="score ${e.tier === "meh" ? "" : esc(e.tier)}">${one(l.scores.get(e.id))}</span>`)).join("")}</ol>
      ${next.length ? `<section class="stack"><h2>Keep it going</h2>${next.join("")}<p class="soft">Your tiers and order carry over, so you only answer what's new.</p></section>` : ""}
      ${mine ? `<button class="link" data-act="dropList" data-v="${esc(key)}">Delete this ranking</button>` : ""}`, mine ? "My crates" : "Friends");
  }
  const listLinks = (pid) => Object.entries(KINDS).map(([type, label]) => {
    const ls = listsOf(pid).filter((l) => l.key.startsWith(type + "|")).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return ls.length ? `<section><h2 style="margin-bottom:10px">${label}</h2><ul class="list">${ls.map((l) => { const first = S.items[(l.entries[0] || {}).id]; return `<li><a class="item" href="#/list/${enc(pid)}/${enc(l.key)}">${cover(first)}<span class="what"><b>${esc(l.title)}</b><span>#1: ${esc(first ? first.title : "")}</span></span><span class="num you">${l.entries.length}</span></a></li>`; }).join("")}</ul></section>` : "";
  }).join("");

  function crates() {
    const body = listLinks(myId());
    return page(`<header class="top"><div class="bar"><h1 tabindex="-1">My crates</h1>${meButton()}</div></header>`, body || `<section class="stack"><p>You haven't ranked anything yet.</p><a class="btn red" href="#/rank">Find something to rank</a></section>`, "My crates");
  }

  function friends() {
    const others = S.people.filter((p) => p.id !== myId());
    const rows = others.map((p) => { const m = me && Engine.match(scoresOf(myId()), scoresOf(p.id)); return { p, m }; }).sort((a, b) => ((b.m && b.m.percent) ?? -1) - ((a.m && a.m.percent) ?? -1));
    return page(`<header class="top"><div class="bar"><h1 tabindex="-1">Friends</h1>${meButton()}</div></header>`,
      rows.length ? `<section><div class="cols"><h2>Taste match</h2></div><ul class="list">${rows.map(({ p, m }) => `<li><a class="item" href="#/friend/${enc(p.id)}">${avatar(p)}<span class="what"><b>${esc(p.name)}</b><span>${plural(listsOf(p.id).length, "ranking")}</span></span><span class="num" style="width:auto">${m && m.percent !== null ? m.percent + "%" : '<span class="soft">Not enough yet</span>'}</span></a></li>`).join("")}</ul></section>`
        : `<p>Nobody else is here yet. Send your friends the link${Store.shared ? " and your crew code" : " once the shared version is set up"}.</p>`, "Friends");
  }

  function friend(pid) {
    const p = person(pid), m = me && pid !== myId() ? Engine.match(scoresOf(myId()), scoresOf(pid)) : null;
    let body = "";
    if (m) body += m.percent === null ? `<p>You need 3 rankings in common for a taste match. You have ${m.shared}.</p>`
      : `<section><p style="font:400 44px/1 var(--loud);color:var(--red)">${m.percent}%</p><p style="margin-top:4px">Taste match, from ${m.shared} rankings in common</p></section>`;
    const fights = m ? m.diffs.filter((d) => d.gap >= 1).slice(0, 3) : [];
    if (fights.length) body += `<section><div class="cols"><h2>Biggest disagreements</h2><span>You</span><span>Them</span></div><ul class="list">${fights.map((d) => itemRow(S.items[d.id], "", null, `<span class="num">${one(d.a)}</span><span class="num">${one(d.b)}</span>`)).join("")}</ul></section>`;
    return page(topBar(p.name, "", avatar(p)), body + (listLinks(pid) || `<p>${esc(p.name)} hasn't ranked anything yet.</p>`), "Friends");
  }

  function item(id) {
    const i = S.items[id];
    if (!i) return page(topBar("Not found"), "<p>Nobody has ranked this yet.</p>", "Charts");
    const v = votes(id), talk = S.comments.filter((c) => c.item === id), g = me ? D.genreOf(myId(), id) : i.genre;
    const albumId = i.kind === "album" ? i.apple : i.albumApple;
    return page(topBar(i.title, esc(i.artist) + (i.album ? `, ${esc(i.album)}` : ""), cover(i, "mid")),
      (v.length ? `<section><h2 style="margin-bottom:8px">${v.length > 1 ? `${one(average(v))} from the group` : "One ranking so far"}</h2>${v.map((x) => `<div class="vote"><span class="who">${esc(person(x.pid).name)}</span><span class="meter" aria-hidden="true"><i style="width:${x.score * 10}%;background:${color(person(x.pid).color)}"></i></span><span class="num">${one(x.score)}</span></div>`).join("")}${v.length > 1 ? `<p style="margin-top:8px">${split(v)}</p>` : ""}</section>` : "")
      + reactions(id)
      + `<section><h2>The debate</h2>${talk.map((c) => `<div class="comment">${avatar(person(c.person))}<div style="flex:1;min-width:0"><b>${esc(person(c.person).name)}</b><p>${esc(c.body)}</p>${c.person === myId() ? `<button class="link" data-act="dropComment" data-v="${esc(c.id)}">Delete</button>` : ""}</div></div>`).join("")}
        <form data-form="comment" class="search" style="margin-top:12px"><label class="sr" for="body">Your take</label><input class="field" id="body" name="body" maxlength="500" placeholder="Your take" autocomplete="off"><button class="btn dark">Post</button></form></section>
      <div class="row">${apple(i)}${albumId ? `<a class="btn small" href="#/album/${Number(albumId)}">Open the album</a>` : ""}${i.artistId ? `<a class="btn small" href="#/artist/${Number(i.artistId)}/${i.kind}s">More from ${esc(i.artist)}</a>` : ""}</div>
      ${me ? `<form data-form="retag"><label for="tag">Your genre for this</label><div class="search" style="margin-top:6px"><input class="field" id="tag" name="genre" maxlength="40" value="${esc(g)}" list="tags" autocomplete="off"><button class="btn">Change</button></div><datalist id="tags">${[...new Set([...genresIn(), ...STARTERS])].map((x) => `<option value="${esc(x)}">`).join("")}</datalist><p class="soft" style="margin-top:6px">Apple says ${esc(i.genre)}. Changing it only moves your own ranking.</p></form>` : ""}`, "Charts");
  }

  function join() {
    ui.color = ui.color || COLORS.find((c) => !S.people.some((p) => p.color === c)) || COLORS[0];
    const err = ui.error ? `<p class="error" role="alert">${esc(ui.error)}</p>` : "", pin = `<label for="pin">4-digit PIN</label><input class="field" id="pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off">`;
    if (ui.who) { const p = person(ui.who); return page(topBar("Welcome back, " + p.name, "", avatar(p)), `${err}<form class="stack" data-form="login"><div>${pin}</div><button class="btn red">Let me in</button><button type="button" class="link" data-act="who" data-v="">That's not me</button></form>`, ""); }
    return page(topBar("Pick your avatar", "No account or email needed."), `${err}
      ${S.people.length ? `<section><h2 style="margin-bottom:10px">Been here before? Tap yourself</h2><div class="row">${S.people.map((p) => `<button class="btn small" style="flex:0 1 auto;gap:8px" data-act="who" data-v="${esc(p.id)}"><span aria-hidden="true" style="width:18px;height:18px;border-radius:50%;background:${color(p.color)}"></span>${esc(p.name)}</button>`).join("")}</div></section>` : ""}
      <form class="stack" data-form="join" style="gap:16px"><h2>I'm new</h2>
        <div><label for="name">Name</label><input class="field" id="name" name="name" maxlength="20" required autocomplete="off" value="${esc(ui.name || "")}"></div>
        <fieldset><legend>Color</legend><div class="swatches">${COLORS.map((c, i) => `<button type="button" class="swatch" data-act="color" data-v="${c}" aria-label="Color ${i + 1}" aria-pressed="${ui.color === c}" style="background:${c}"></button>`).join("")}</div></fieldset>
        ${Store.shared ? `<div>${pin}<p class="soft" style="margin-top:6px">For getting back in on another phone. Don't reuse a PIN that matters.</p></div><div><label for="crew">Crew code</label><input class="field" id="crew" name="crew" required autocomplete="off" autocapitalize="off" value="${esc(ui.crew ?? crew)}"></div>` : ""}
        <button class="btn red">Start ranking</button></form>`, "");
  }

  function mePage() {
    const p = person(myId());
    return page(topBar(p.name, "", avatar(p)), `<p>${plural(listsOf(p.id).length, "ranking")} so far.</p><button class="btn" data-act="signOut">Switch avatar on this device</button>`, "");
  }

  /* ---------- routing ---------- */
  const NEEDS_ME = new Set(["crates", "me", "play"]);
  let current = null, turn = 0;
  async function load(route, a, b) {
    if (route === "album") return { data: await Catalog.getAlbum(a) };
    if (route === "artist") {
      const kind = b === "songs" ? "song" : "album", res = await Catalog.getArtist(a, kind);
      const known = me ? [...scoresOf(myId()).keys()].map((id) => S.items[id]).filter((i) => i.kind === kind && String(i.artistId) === String(a)) : [];
      const ids = new Set(res.items.map((i) => i.id));
      return { type: "artist", ref: a, kind, key: (kind === "song" ? "rs|" : "ra|") + a, title: res.name || "Artist", items: [...res.items, ...known.filter((i) => !ids.has(i.id))], carried: new Set(known.map((i) => i.id)) };
    }
    if (route === "genre") {
      const kind = b === "albums" ? "album" : "song", key = (kind === "song" ? "gs|" : "ga|") + a;
      const known = me ? [...scoresOf(myId()).keys()].filter((id) => S.items[id].kind === kind && D.genreOf(myId(), id) === a).map((id) => S.items[id]) : [];
      const ids = new Set(known.map((i) => i.id));
      return { type: "genre", ref: a, kind, key, title: a, items: [...(ui.added[key] || []).filter((i) => !ids.has(i.id)), ...known], carried: ids };
    }
    return null;
  }

  async function render(focus) {
    const mark = ++turn;
    let [route = "", a = "", b = ""] = location.hash.replace(/^#\/?/, "").split("/").map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
    if (me && !S.people.some((p) => p.id === me.id)) { me = null; Store.box.set("me", null); }
    if (!me && NEEDS_ME.has(route)) { ui.after = location.hash; route = "join"; }
    if (me && route === "join") route = "";
    let html;
    if (["album", "artist", "genre"].includes(route)) {
      if (focus && route !== "genre") paint(page(topBar("One second"), `<p class="loading">Digging</p>`, "Rank"), false);
      try { const c = await load(route, a, b); if (mark !== turn) return; current = c; html = route === "album" ? album(c.data) : collection(c); }
      catch (e) { if (mark !== turn) return; current = null; html = page(topBar("Couldn't load that"), `<p class="error" role="alert">${esc(e.message)}</p><button class="btn" data-act="retry">Try again</button>`, "Rank"); }
    } else { current = null; html = route === "rank" ? rank() : route === "play" ? play() : route === "list" ? list(a, b) : route === "crates" ? crates() : route === "friends" ? friends() : route === "friend" ? friend(a) : route === "item" ? item(a) : route === "join" ? join() : route === "me" ? mePage() : charts(); }
    paint(html, focus);
  }
  function paint(html, focus) {
    const was = document.activeElement, tab = app.querySelector(".tabs"), slide = tab ? tab.scrollLeft : 0;
    const find = was && was !== document.body ? (was.id ? "#" + CSS.escape(was.id) : was.dataset && was.dataset.act ? `[data-act="${was.dataset.act}"][data-v="${CSS.escape(was.dataset.v || "")}"]` : "") : "";
    app.innerHTML = html;
    if (focus) { scrollTo(0, 0); const h = app.querySelector("h1"); if (h) h.focus({ preventScroll: true }); }
    else { if (find) { const el = app.querySelector(find); if (el) el.focus({ preventScroll: true }); } const t = app.querySelector(".tabs"); if (t) t.scrollLeft = slide; }
  }

  /* ---------- changes ---------- */
  async function refresh() { S = await Store.state(); derive(); }
  function needMe() { if (me) return true; ui.after = location.hash; go("#/join"); return false; }
  async function act(action, p) {
    const res = await Store.act(me.token, action, p);
    if (res.signedOut) { me = null; Store.box.set("me", null); ui.after = location.hash; go("#/join"); }
    if (res.error) throw new Error(res.error);
  }
  async function change(action, p) { try { await act(action, p); await refresh(); render(false); return true; } catch (e) { toast(e.message); return false; } }

  function begin(meta, items, again) {
    if (!needMe()) return;
    const all = {}; for (const i of items) all[i.id] = i;
    const old = again ? null : listOf(myId(), meta.key);
    if (old) for (const e of old.entries) all[e.id] = all[e.id] || S.items[e.id];
    const others = again ? [] : listsOf(myId()).filter((l) => l.key !== meta.key);
    const s = Engine.start({ ids: items.map((i) => i.id), existing: old ? old.entries : [], carry: again ? {} : (D.by.get(myId()) || { tier: {} }).tier, known: others.map((l) => l.entries.map((e) => e.id)) });
    ui.game = { me: myId(), meta, items: all, s, hist: [] };
    ui.error = "";
    keepDraft();
    go("#/play");
    if (s.step === "done") save();
  }
  function keepDraft() { Store.box.set("draft", ui.game ? { ...ui.game, hist: ui.game.hist.slice(-10) } : null); }
  function step(s) {
    ui.game.hist.push(ui.game.s);
    ui.game.s = s;
    keepDraft();
    if (s.step === "done") save(); else render(true);
  }
  async function save() {
    const g = ui.game, entries = Engine.entries(g.s);
    if (entries.length < 1) { ui.game = null; keepDraft(); toast("You skipped everything, so there's nothing to save."); return go("#/rank"); }
    ui.error = ""; ui.saving = true;
    render(true);
    try {
      await act("list", { key: g.meta.key, title: g.meta.title, entries, items: entries.map((e) => g.items[e.id]) });
      if (g.meta.genre) for (const e of entries) if (D.genreOf(myId(), e.id) !== g.meta.genre && (S.items[e.id] || g.items[e.id].genre !== g.meta.genre)) await act("genre", { item: e.id, genre: g.meta.genre });
      await refresh();
      ui.game = null; ui.saving = false; delete ui.picked[g.meta.key]; delete ui.added[g.meta.key]; keepDraft();
      location.replace("#/list/" + enc(myId()) + "/" + enc(g.meta.key));
    } catch (e) { ui.saving = false; ui.error = e.message; if (me) render(true); }
  }
  async function enter(res, extra) {
    if (res.error) { ui.error = res.error; return render(false); }
    me = { id: res.id, token: res.token };
    Store.box.set("me", me);
    if (extra) Store.box.set("crew", extra);
    ui.error = ""; ui.who = null;
    await refresh();
    const to = ui.after || "#/"; ui.after = null;
    go(to === "#/join" ? "#/" : to);
  }

  const ACTIONS = {
    back() { if (history.length > 1) history.back(); else go("#/"); },
    retry() { render(true); },
    kind(v) { ui.kind = v; render(false); },
    genre(v) { ui.genre = v; render(false); },
    react(v) { if (!needMe()) return; const [kind, ...rest] = v.split(" "), id = rest.join(" "); const on = S.reactions.some((r) => r.item === id && r.person === myId() && r.kind === kind); return change("react", { item: id, kind: on ? null : kind }); },
    dropComment(v) { return change("dropComment", { id: Number(v) }); },
    async dropList(v) { if (confirm("Delete this ranking? You can't undo it.") && (await change("dropList", { key: v }))) go("#/crates"); },
    rankAlbum(v) { const { album: a, songs } = current.data; begin({ key: "al|" + a.id, title: a.title, sub: `${a.artist}, ${plural(songs.length, "song")}`, art: a.art, kind: "song" }, songs, v === "again"); },
    tick(v) { const set = ui.picked[current.key]; if (!set.delete(v)) set.add(v); paint(collection(current), false); },
    rankPicked() { const c = current, set = ui.picked[c.key], items = c.items.filter((i) => set.has(i.id)); begin(metaFor(c), items, false); },
    again() { const c = current, l = listOf(myId(), c.key); if (l && confirm("Start this order over? Your current one stays until you finish.")) begin(metaFor(c), l.entries.map((e) => S.items[e.id]).filter(Boolean), true); },
    tier(v) { step(Engine.setTier(ui.game.s, v || null)); },
    pick(v) { step(Engine.pick(ui.game.s, v)); },
    undo() { ui.game.s = ui.game.hist.pop(); keepDraft(); render(true); },
    save() { return save(); },
    quit() { ui.game = null; go("#/rank"); toast("Saved for later. You can pick it back up from Rank."); },
    resume() { ui.game = Store.box.get("draft", null); ui.error = ""; go("#/play"); if (ui.game.s.step === "done") save(); },
    dropDraft() { ui.game = null; keepDraft(); render(false); },
    async who(v) { if (v && !Store.shared) return enter(await Store.login(v)); ui.who = v || null; ui.error = ""; render(true); },
    color(v) { ui.color = v; ui.name = document.getElementById("name").value; const c = document.getElementById("crew"), p = document.getElementById("pin"); if (c) ui.crew = c.value; const pin = p ? p.value : ""; render(false); if (pin) document.getElementById("pin").value = pin; },
    async signOut() { const old = me; me = null; Store.box.set("me", null); ui.color = null; ui.game = null; Store.box.set("draft", null); ui.picked = {}; go("#/"); try { await Store.act(old.token, "signOut", {}); } catch {} },
  };
  const metaFor = (c) => ({ key: c.key, title: c.title, sub: `Ranking ${c.kind}s`, kind: c.kind, genre: c.type === "genre" ? c.ref : null });

  const FORMS = {
    async search(f) {
      ui.term = f.term.value.trim();
      if (!ui.term) return;
      ui.results = "loading"; ui.error = "";
      render(false);
      const term = ui.term;
      try { const [artists, albums] = await Promise.all([Catalog.searchArtists(term), Catalog.searchAlbums(term)]); if (term !== ui.term) return; ui.results = { artists, albums }; }
      catch (e) { ui.results = null; ui.error = e.message; }
      if (location.hash === "#/rank") render(false);
    },
    async add(f) {
      const term = f.term.value.trim(), c = current;
      if (!term) return;
      try {
        const found = await (c.kind === "song" ? Catalog.searchSongs(term) : Catalog.searchAlbums(term));
        const have = new Set((ui.added[c.key] || []).filter((i) => (ui.picked[c.key] || new Set()).has(i.id)).map((i) => i.id));
        ui.added[c.key] = [...found.filter((i) => !have.has(i.id)), ...(ui.added[c.key] || []).filter((i) => have.has(i.id))];
        ui.error = found.length ? "" : `Nothing came up for “${term}”.`;
      } catch (e) { ui.error = e.message; }
      render(false);
    },
    async comment(f) { const body = f.body.value.trim(); if (!body || !needMe()) return; const id = decodeURIComponent(location.hash.split("/")[2]); f.querySelector("button").disabled = true; if (!(await change("comment", { item: id, body }))) f.querySelector("button").disabled = false; },
    async retag(f) { const genre = f.genre.value.trim(); if (genre && (await change("genre", { item: decodeURIComponent(location.hash.split("/")[2]), genre }))) toast("Moved to " + genre + "."); },
    async join(f) { ui.name = f.name.value; if (f.crew) ui.crew = f.crew.value; await enter(await Store.join(f.name.value, ui.color, f.pin ? f.pin.value : "", f.crew ? f.crew.value : ""), f.crew && f.crew.value.trim()); },
    async login(f) { await enter(await Store.login(ui.who, f.pin.value)); },
  };

  app.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (!b || b.disabled) return; const r = ACTIONS[b.dataset.act](b.dataset.v); if (r && r.catch) r.catch((x) => toast(x.message)); });
  app.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.closest("[data-form]"), b = f.querySelector("button:not([type=button])");
    if (f.busy) return;
    f.busy = true; b.disabled = true;
    // form.name is the form's own attribute, so read fields through elements.
    try { await FORMS[f.dataset.form](new Proxy(f, { get: (t, k) => t.elements.namedItem(k) || (typeof t[k] === "function" ? t[k].bind(t) : undefined) })); } catch (x) { toast(x.message); }
    f.busy = false; b.disabled = false;
  });
  app.addEventListener("error", (e) => { if (e.target.tagName === "IMG") { const s = document.createElement("span"); s.className = e.target.className + " missing"; e.target.replaceWith(s); } }, true);
  addEventListener("hashchange", () => { ui.error = ""; if (!location.hash.startsWith("#/join")) ui.who = null; render(true); });
  document.addEventListener("visibilitychange", async () => { if (document.hidden || ui.game || app.querySelector("input:focus")) return; try { await refresh(); render(false); } catch {} });

  (async function boot() {
    try { await refresh(); render(true); }
    catch (e) { app.innerHTML = `<main class="page"><h1 tabindex="-1">Crate Debate</h1><p class="error" role="alert">${esc(e.message)}</p><button class="btn" id="reload">Try again</button></main>`; document.getElementById("reload").onclick = () => location.reload(); }
  })();
})();
