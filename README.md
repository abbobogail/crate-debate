# Crate Debate

*bassheads presents.* Rank songs and albums with your friends, then argue about it.

You can rank songs on an album, albums or songs by an artist, and albums or songs in a genre. Sort things into loved, liked or meh, settle the order head-to-head, and get a score out of 10. Two people's rankings put something on the group charts.

## Try it now

Open `index.html` in a browser. With nothing set up, it runs in preview mode: everything works, but rankings save only on that device.

## Share it with friends

1. **Make the database.** Create a free project at [supabase.com](https://supabase.com). Open **SQL Editor**, paste in all of `supabase/schema.sql` and press **Run**. It shows your crew code when it finishes. If you'd rather choose the code, run `update cd_settings set crew_code = 'your-code';`
2. **Connect the site.** In your Supabase project, find the **Project URL** and the **publishable key** (called the *anon* key on older projects). Paste both into `config.js`. They're safe to have in a public repo. The *secret* or *service_role* key is not, so never put that one here.
3. **Put it online.** On GitHub, go to **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.
4. **Invite people.** Send `https://YOUR-NAME.github.io/crate-debate/?crew=YOUR-CODE`. The link fills in the crew code for them.

## Good to know

- **Privacy:** anyone with the link can see names, rankings and comments. Joining takes the crew code. PINs are stored scrambled, and five wrong tries locks an avatar for 15 minutes, but a 4-digit PIN is only light protection.
- **Someone forgot their PIN:** in the SQL Editor, run `update cd_people set pin_hash = extensions.crypt('1234', extensions.gen_salt('bf', 8)), locked_until = null where name = 'Their name';`
- **Removing someone:** run `delete from cd_people where name = 'Their name';` This deletes their rankings too.
- **If the app stops loading after a quiet week:** Supabase pauses free projects that aren't used for about 7 days. Open your Supabase dashboard and press **Resume project**. Nothing is lost.
- **Music data and covers** come from Apple's iTunes Search API, which allows about 20 lookups a minute. Apple licenses the artwork for promoting its store, so each album and song page links to Apple Music. Check Apple's terms before using this for more than a group of friends.

## Files

| File | What it does |
|---|---|
| `app.js` | Screens and buttons |
| `engine.js` | Ranking, scores and taste match |
| `catalog.js` | Apple lookups, and treating editions of an album as one |
| `store.js` | Saving, either shared or on this device |
| `supabase/schema.sql` | Database tables and rules |
| `tests/` | Ranking tests: `node --test tests/*.test.js` |
