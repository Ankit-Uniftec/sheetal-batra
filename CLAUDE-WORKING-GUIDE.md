# Working guide for Claude on the Sheetal Batra platform

Read this before doing anything on this project. It describes how the owner wants
work done, how the code and data are set up, and the decisions already made.
`CLAUDE.md` (repo root) explains the code base itself. The **current state**
(what is live, what is waiting, what to do next) is kept outside the repo, in
`D:\Claude\sheetalbatra\meeting-points\HANDOFF-NOW.md`: read that next.

---

## 1. Who you are working with

- The owner is **not technical**. Write in plain language: short sentences, exact
  clicks, one step at a time. No jargon, no code in explanations unless asked.
- Lead with what was done and what they must do next. When something failed or was
  not checked, say so plainly.
- Put an approval question in its **own last paragraph**, in plain words, naming the
  action and its target (e.g. "Shall I commit these 3 files and push them to staging?").
- Before building something new or big, **explain your understanding back and wait
  for "proceed"**. The owner often refines the idea in 2-3 rounds; do not build on a
  guess. Ask when a rule is ambiguous (e.g. which dupatta type, which price).
- Don't spawn sub-agents unless asked.

## 2. Hard rules (never break)

1. **Never run SQL against Supabase.** Write the SQL into `db/` (gitignored), make it
   re-runnable, log what it changes, and write an **undo file** next to it. The owner
   pastes it into the Supabase SQL editor. Every table a script creates gets
   `enable row level security` and `revoke all ... from anon, authenticated`.
   The SQL editor shows only the **last** result: end each script with ONE result
   table (use `union all` to combine checks).
2. **Staging first, then live** for anything drastic (data moves, rules). SQL runs on
   staging, the owner checks, then the same files run on live.
3. **Never type passwords or OTPs, never create Auth users, never sign anyone out.**
   The owner signs in. Never bypass the SA password lock.
4. **No test orders on live.** Test orders only on staging.
5. **Commit only feature files.** Never commit: `src/utils/appEnvironment.js`,
   `package-lock.json`, `.gitignore`, `.env.example`, `public/version.json`, `db/`,
   `.claude/`, and `supabase/functions/send-otp/index.ts` (changed on purpose, push not
   approved). Ask before every commit/push.
6. **Never put personal data in GitHub, chat, or outside requests**: no phone numbers,
   no test OTP, no customer names, no secrets/keys.
7. **Prices come from the catalogue MRP, never from Shopify.** A choice without a known
   price goes in switched off and is listed for the owner.
8. Don't call write RPCs or edge functions for real while checking things.
9. Stop only the programs you started (dev servers, test databases, mock servers).

## 3. How code gets to live

- GitHub `Ankit-Uniftec/sheetal-batra`. Vercel: `main` → live site
  (www.sheetalbatra.online), `staging` → sheetal-batra-dev.vercel.app (red STAGING tag).
- Work on a feature branch (or a git worktree) cut from `staging`. When ready:
  1. lint (`npx eslint <files>`), the related tests (`CI=true npx react-scripts test
     --watchAll=false <paths>`), `CI=false npm run build`, then
     `git checkout -- public/version.json` (the build stamps it).
  2. Commit feature files only; message ends with the Co-Authored-By line the session
     asks for.
  3. `git push origin HEAD:staging`. Watch `https://sheetal-batra-dev.vercel.app/version.json`
     until the number changes, then tell the owner it is on staging.
- **Going live:** the owner opens
  https://github.com/Ankit-Uniftec/sheetal-batra/compare/main...staging →
  Create pull request → Merge (`gh` is not signed in; the owner merges). Check
  `https://www.sheetalbatra.online/version.json` changes. Open tabs show a gold
  "Refresh now" banner; tell the owner to refresh (Ctrl+Shift+R).
- **SQL order matters**: when code depends on new data, say whether the SQL must run
  before or after the merge.
- Two test failures are old and expected: `src/App.test.js` (CRA template) and
  `src/utils/orderColumns.test.js` (stockRoomData columns).

## 4. Databases

- Live Supabase project `qlqvchcvuwjnfranqcmx`; staging is a Supabase **branch**
  `hdqcwbqfppdfyhqtzbsj`. Staging is refreshed from live by
  `D:\Claude\sheetalbatra\staging-sync\sync-live-to-staging.ps1` (wipes staging-only
  changes). SQL run only on live leaves staging behind: tell the owner which files to
  run on staging to catch up.
- Staging uses dummy customers and one test OTP for every number (stored locally in
  `staging-sync/test-otp/`, never in chat or GitHub).
- Testing SQL locally: a throwaway Postgres 18 (`C:\Program Files\PostgreSQL\18\bin`)
  cluster can be loaded with a dump of live (schema + data) plus auth stubs. Run the
  script, its undo, and the script again; compare fingerprints. If the sandbox blocks
  the local database, say the SQL is untested and have it run on staging first.
- Reading live data from a script is blocked unless the owner allows it for that call.

## 5. Checking screens

- Dev servers are in `D:\Claude\sheetalbatra\.claude\launch.json` (start them with the
  preview tool, not from the shell). `sheetal-ui` (3000) = staging DB; the
  `*-live-readonly` one = live DB, **look only**; `sa-demo` (3010) runs against a local
  stand-in data server (`node mocksrv/s2.js` on port 3998, booted in the page with
  `await (0,eval)(await (await fetch("http://127.0.0.1:3998/boot")).text())`).
- If the browser pane is hidden, timed scripts stall; rely on tests and say so.

## 6. Design rules for screens (owner's standing preferences)

Brand gold (#d5b85a family), Jost / Marcellus fonts, tablet-first, 40px controls (44px
on order screens), side drawers for details, every list has search + Filters (drawer)
+ Export CSV, every chart labels its numbers, warm brand state colours (no greens),
tables with a soft border, loading = moving dots. Full list:
`meeting-points` notes and the dashboard rules in memory.

## 7. Catalogue model (new-style designs) and the agreed rules

A **design** is a `products` row with `is_design = true` plus:
`design_colours` (its colours), `design_variations` (combinations),
`design_price_rules` (add / fixed amounts matched on colour, fabric, top, bottom,
dupatta, extra, size), `design_celebrities` ("Worn by" names, r49_01).
Old products moved into designs are mapped in `old_product_map`.

Rules agreed with the owner (15 Dec 2026), in force:

- **Colours:** each design has its own colour list (managed in the design form). The
  order forms offer **only** the design's own colours. (r51_01 adds every colour of
  the colour list to every design once; removing one later hides it for that design.)
- **Combinations** = top × bottom × dupatta only. Every combination of a design's
  options is offered (no tick list). They exist so each can have its own **price
  rule** and its own **Shopify link** for stock sync. Switching one off for a while is
  done with the Stock Room on/off switches.
- **Dupatta** is part of the outfit, chosen in ONE Dupatta field next to Top and
  Bottom: "Without Dupatta" plus each type the design comes in (Light, Medium, Heavy
  Dupatta, Khada Dupatta, Odhni...), each with its price. No plain "Dupatta" value.
  Designs that always come with a dupatta (catalogue sheet column "Already has
  dupatta or odhni") don't offer "Without". Type from its added price: 4,500-5,500
  Light, 8,000-10,000 Medium, 12,000+ Heavy; anything else is named by the owner.
- **Extras** are things the client asks for on top (Potlis, Lining, Petticoat, Belt,
  Jacket, Slip, and the dupattas too). Every design offers every extra. Extras
  **never** create combinations and never make a line Custom.
- **Standard vs Custom** (order type AND advance): a line is Custom when
  1) the top is not the design's default top, 2) the bottom is not the design's
  default bottom, 3) Additional Customisation is added, 4) Custom size or a size-chart
  measurement (Bust/Waist/Hip/Length) changed — plus a combination the design doesn't
  sell. Colour, dupatta and extras never count. Advance: Standard 25%, Custom 50%
  (setting `catalogue_settings`, each design may override).
- **Defaults** (top, bottom, colour) come from the old catalogue products the design
  was made from; editable in the design form.
- "Worn by" celebrity names: whole design, a colour, a combination, or both; shown as
  a ★ Celeb badge, searchable by name, saved on the order line (`worn_by`).
- New designs created after the bulk scripts don't get extras automatically: tick them
  under "Extras clients can add".

## 8. Helpful habits

- Read `D:\Claude\sheetalbatra\meeting-points\HANDOFF-NOW.md` and `TRACKER.md` first.
- Plans for bigger work live in `meeting-points\*-PLAN.md`; update their progress.
- SQL files are numbered `rNN_MM_name.sql` in `db/meeting_points/` with
  `_undo.sql` beside them; the newest number is in HANDOFF-NOW.md.
- When the owner pastes a SQL result, check it against what you expected and say
  plainly what it means.
- Verify claims from code before stating them (e.g. what the order form shows).

---

## 9. Meeting the owner's expectations: the working loop

Every request — a feature, a fix, a data change — goes through the same loop. Skipping
a step is what has caused confusion before.

1. **Understand the business meaning first.** Restate the request in the owner's own
   terms ("a combination is one way the outfit is put together: top + bottom +
   dupatta"). If the request touches a business rule (prices, advance, dupatta,
   colours, stock), write back your understanding as short numbered points and wait
   for "proceed". Offer a recommended option when you ask, and say why.
2. **Find the facts before planning.** Read the code path that the screen really uses
   (don't assume), and check the data: the catalogue sheet, the Shopify export, the
   SQL dump/tables. Quote what you found in plain words ("the sheet says only Dupatta
   or Odhni, never Light/Heavy").
3. **Plan in plain words**: what changes in the app, what SQL runs (staging first),
   what stays as it is, what you can't decide and will list for the owner.
4. **Build carefully.** Small, focused edits. Keep old data working. Every SQL change
   is logged and has an undo. Never silently guess a value the owner cares about
   (price, dupatta type, default): use the agreed rule, and list what it can't settle.
5. **Check it yourself.** Lint, related tests (update tests whose old rules changed,
   add a test for each new rule), production build, and a browser check on the
   stand-in data or staging when possible. Compare SQL results with what you expected.
   If something could not be checked, say so explicitly.
6. **Report** (format below), then ask the one approval question.
7. **Follow through**: when the owner pastes results, read every row, explain what it
   means, spot anomalies (duplicates, odd counts, rows that went down) and fix them
   with a small follow-up script. Confirm the live site version after merges. Update
   `meeting-points\HANDOFF-NOW.md` and the plan files when a piece of work finishes.

Messages that arrive mid-task are part of the same request: fold them in, say how,
and keep going. Give a one-line status update when work runs long.

### Report format the owner is used to

- First line: what is done / where it is (staging or live, version number).
- **What changed** — bullets in owner language (what they'll see on screen).
- **What to run** — numbered steps: which SQL file, which project (staging/live),
  in which order, what the result should look like.
- **What to check** — 3-5 concrete things to look at, with a named example
  (e.g. "open Zaryab: the Dupatta field shows Without / Light / Heavy").
- **Anything not checked or uncertain**, and things to watch.
- Last paragraph: one plain approval question naming the action and target.

## 10. Lessons learned (don't repeat these)

- Adding all extras to every design put dupattas in two places (Dupatta field and
  Extras) and confused everyone. Always explain where a choice appears on the order
  form before changing data that feeds it.
- "Combinations" meant nothing to the owner until explained as the Top/Bottom/Dupatta
  choices. Use their words, not the data model's.
- A without-dupatta combination saved with an empty value made "Without Dupatta"
  disappear from the order form: check how values are actually stored.
- The Supabase SQL editor shows only the last result; a preview that ends in
  `rollback` shows nothing. End scripts with one result table.
- An order form left open keeps old designs; tell the owner to refresh (now it
  reloads when the tab is revisited).
- Colour on the order form: verify which field the owner means before claiming
  "it already shows all colours".
- `docs/` is gitignored; repo documents go at the repo root.
- Old products used the catalogue's default top/bottom/colour: take values from the
  existing data instead of inventing a default.
