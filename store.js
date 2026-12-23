// Saves and loads everything. Uses Supabase when config.js is filled in, otherwise this device only.
(function () {
  const cfg = window.CRATE_CONFIG || {};
  const url = String(cfg.supabaseUrl || "").trim().replace(/\/+$/, "");
  const key = String(cfg.supabaseKey || "").trim();
  const shared = Boolean(url && key);

  // Storage can be blocked (private windows, strict settings), so never let it break the page.
  const box = {
    get(k, fallback) { try { const v = localStorage.getItem("crate-" + k); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
    set(k, v) { try { v === null ? localStorage.removeItem("crate-" + k) : localStorage.setItem("crate-" + k, JSON.stringify(v)); return true; } catch { return false; } },
  };

  async function rpc(fn, body) {
    let res;
    try {
      res = await fetch(url + "/rest/v1/rpc/" + fn, { method: "POST", headers: { "Content-Type": "application/json", apikey: key }, body: JSON.stringify(body || {}) });
    } catch { throw new Error("Couldn't reach the shared crate. Check your connection and try again."); }
    if (!res.ok) throw new Error(res.status === 404 ? "The database isn't set up yet. Run supabase/schema.sql first." : "The shared crate had a problem (error " + res.status + "). Try again.");
    return res.json();
  }

  const remote = {
    state: () => rpc("cd_state"),
    join: (name, color, pin, crew) => rpc("cd_join", { p_name: name, p_color: color, p_pin: pin, p_crew: crew }),
    login: (person, pin) => rpc("cd_login", { p_person: person, p_pin: pin }),
    act: (token, action, p) => rpc("cd_act", { p_token: token, p_action: action, p }),
  };

  const empty = () => ({ people: [], items: {}, lists: [], reactions: [], comments: [], genres: [] });
  const local = {
    async state() { return box.get("preview", null) || empty(); },
    async join(name, color) {
      const db = await local.state(), clean = name.trim();
      if (!clean || clean.length > 20) return { error: "Pick a name up to 20 characters long." };
      if (db.people.some((p) => p.name.toLowerCase() === clean.toLowerCase())) return { error: "Someone already has that name." };
      const id = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      db.people.push({ id, name: clean, color });
      return box.set("preview", db) ? { id, token: id } : { error: "This browser is blocking storage, so preview mode can't save." };
    },
    async login(person) { return { id: person, token: person }; },
    async act(me, action, p) {
      const db = await local.state(), mine = (x) => x.person === me;
      const drop = (name, test) => { db[name] = db[name].filter((x) => !(mine(x) && test(x))); };
      const at = new Date().toISOString();
      if (action === "list") {
        for (const it of p.items) db.items[it.id] = db.items[it.id] || it;
        drop("lists", (x) => x.key === p.key);
        db.lists.push({ person: me, key: p.key, title: p.title, entries: p.entries, at });
      } else if (action === "dropList") drop("lists", (x) => x.key === p.key);
      else if (action === "react") { drop("reactions", (x) => x.item === p.item); if (p.kind) db.reactions.push({ person: me, item: p.item, kind: p.kind }); }
      else if (action === "comment") db.comments.push({ id: Date.now(), person: me, item: p.item, body: p.body.trim(), at });
      else if (action === "dropComment") drop("comments", (x) => x.id === p.id);
      else if (action === "genre") { drop("genres", (x) => x.item === p.item); db.genres.push({ person: me, item: p.item, genre: p.genre.trim() }); }
      return box.set("preview", db) ? { ok: true } : { error: "This browser is out of space for preview mode." };
    },
  };

  window.Store = { shared, box, ...(shared ? remote : local) };
})();
