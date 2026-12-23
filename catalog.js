// Looks up music in Apple's iTunes Search API, and tidies what comes back.
(function (root) {
  const BASE = "https://itunes.apple.com/";
  const cache = new Map();
  let n = 0;

  // Apple's documented way to call this from a web page is a script tag with a callback.
  function call(path, params) {
    const query = new URLSearchParams({ country: "US", ...params }).toString();
    const id = path + "?" + query;
    if (cache.has(id)) return cache.get(id);
    const job = new Promise((resolve, reject) => {
      const cb = "crateCb" + ++n, tag = document.createElement("script");
      const end = (fn, v) => { clearTimeout(timer); tag.remove(); window[cb] = () => {}; fn(v); };
      const fail = () => end(reject, new Error("Apple's catalog didn't answer. It allows about 20 lookups a minute, so wait a moment and try again."));
      const timer = setTimeout(fail, 12000);
      window[cb] = (data) => end(resolve, data.results || []);
      tag.onerror = fail;
      tag.src = BASE + id + "&callback=" + cb;
      document.head.append(tag);
    });
    cache.set(id, job);
    job.catch(() => cache.delete(id));
    return job;
  }

  // Editions of the same release should count as one thing when friends' scores are combined.
  const EDITION = /\s*[([][^)\]]*\b(deluxe|expanded|remaster(ed)?|anniversary|explicit|clean|bonus|special edition|edition|version originale)\b[^)\]]*[)\]]/gi;
  const clean = (s) => String(s || "").replace(EDITION, "").replace(/\s+-\s+(EP|Single)$/i, "").trim();
  const slug = (s) => clean(s).toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const art = (u) => String(u || "").replace(/^http:/, "https:").replace(/\/\d+x\d+(bb)?(-\d+)?\.(jpg|png)$/, "/600x600bb.jpg");
  const firstArtist = (r) => r.artistName || "Unknown artist";

  const album = (r) => ({
    id: ("a:" + slug(firstArtist(r)) + "|" + (slug(r.collectionName) || r.collectionId)).slice(0, 280), kind: "album", apple: r.collectionId,
    title: String(r.collectionName).replace(/\s+-\s+EP$/i, " EP"), artist: firstArtist(r), artistId: r.artistId, art: art(r.artworkUrl100),
    genre: r.primaryGenreName || "Other", year: String(r.releaseDate || "").slice(0, 4), count: r.trackCount, url: r.collectionViewUrl,
  });
  const song = (r) => ({
    id: ("s:" + slug(firstArtist(r)) + "|" + (slug(r.trackName) || r.trackId)).slice(0, 280), kind: "song", apple: r.trackId,
    title: r.trackName, artist: firstArtist(r), artistId: r.artistId, art: art(r.artworkUrl100),
    album: clean(r.collectionName), albumApple: r.collectionId, genre: r.primaryGenreName || "Other",
    year: String(r.releaseDate || "").slice(0, 4), ms: r.trackTimeMillis, url: r.trackViewUrl,
  });
  const unique = (list) => { const seen = new Set(); return list.filter((x) => !seen.has(x.id) && seen.add(x.id)); };
  const isAlbum = (r) => r.wrapperType === "collection" && r.collectionId && !/\s-\sSingle$/i.test(r.collectionName);
  const isSong = (r) => r.wrapperType === "track" && r.kind === "song" && r.trackId;

  const searchAlbums = async (term) => unique((await call("search", { term, media: "music", entity: "album", limit: 25 })).filter(isAlbum).map(album));
  const searchSongs = async (term) => unique((await call("search", { term, media: "music", entity: "song", limit: 25 })).filter(isSong).map(song));
  const searchArtists = async (term) => (await call("search", { term, media: "music", entity: "musicArtist", limit: 5 }))
    .filter((r) => r.artistId).map((r) => ({ id: r.artistId, name: r.artistName, genre: r.primaryGenreName || "" }));

  async function getAlbum(appleId) {
    const res = await call("lookup", { id: appleId, entity: "song", limit: 200 });
    const head = res.find((r) => r.wrapperType === "collection");
    if (!head) throw new Error("Apple doesn't have that album any more.");
    return { album: album(head), songs: unique(res.filter(isSong).map(song)) };
  }
  async function getArtist(artistId, entity) {
    const res = await call("lookup", { id: artistId, entity, limit: 200 });
    const head = res.find((r) => r.wrapperType === "artist");
    const own = res.filter((r) => r.artistId === Number(artistId));
    const items = entity === "album" ? unique(own.filter(isAlbum).map(album)).sort((a, b) => b.year.localeCompare(a.year)) : unique(own.filter(isSong).map(song));
    return { name: head ? head.artistName : "", genre: head ? head.primaryGenreName || "" : "", items };
  }

  const api = { searchAlbums, searchSongs, searchArtists, getAlbum, getArtist, slug, clean, album, song, isAlbum };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Catalog = api;
})(typeof window !== "undefined" ? window : globalThis);
