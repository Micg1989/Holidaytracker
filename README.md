# Annual Leave Tracker — Arrow Motor Company

A holiday tracker for the staff at Arrow Motor Company. One person enters everyone's
leave and sees, at a glance, who has how much left and who is off when. There are no
logins, no requests and no approval workflow — it is a record-keeping tool, not an HR
portal.

It runs entirely in the browser. There is no server, no database and nothing to pay for.

## The rules it applies

- **23 days a year, plus bank holidays.** Booking a week that contains a bank holiday
  costs four days, not five. This is worked out automatically, everywhere.
- **Leave runs Monday to Friday** for everyone. Saturdays worked are overtime and are
  not tracked here.
- **Bank holidays are England & Wales**, computed for any year — including the weekend
  substitutions, so Christmas 2027 falling on a Saturday moves to the Monday by itself.
  One-off holidays like the 2023 Coronation are included, and you can add or remove days
  yourself in Settings.
- **The leave year is 1 January to 31 December.**
- **Half-days** are supported: a booking can start on an afternoon and end on a morning.
- **Carry-over** is capped at 5 days by default and expires on 31 March. Carried days
  are used before the new year's, and anything left over lapses on the expiry date.
- **Sick leave, unpaid leave and TOIL** are recorded separately and do not touch the
  23-day allowance.

All of these are editable in Settings.

## Running it

There are three ways, and they all use the same code.

**Serve it locally** — best while you are on one machine:

```
npm run serve
```

then open <http://localhost:8000>. Node 18 or newer is needed; there are no packages to
install.

**Use the single file** — best for a shared drive, or for keeping a copy that works
offline:

```
npm run build
```

produces `holiday-tracker.html`, one self-contained file with everything inlined. Double
click it, email it, or drop it on the network drive. No server, no internet connection.

**Publish it to GitHub Pages** — best if you want to reach it from any machine. In the
repository settings, under Pages, choose "Deploy from a branch" and pick `main` at the
root. The tracker will be at `https://micg1989.github.io/holidaytracker/`.

Note that opening `index.html` directly by double-clicking will *not* work — browsers
block JavaScript modules loaded from `file://`. That is exactly what the single-file
build is for.

## Where the data lives, and how not to lose it

Everything is stored in your browser's local storage, under one key. That has real
consequences worth understanding:

- The data is tied to **one browser on one computer**. Opening the tracker on a
  different machine, or in a different browser, shows an empty tracker.
- **Clearing site data, or "clear cookies and cache", deletes it.**
- Private or incognito windows will lose it when closed.

So: **export a backup from Settings regularly** and keep the file somewhere safe. That
JSON file is the only copy, and restoring it puts everything back exactly as it was.
If you need two people to see the same data, this design is the wrong one — that needs a
proper server, which is a bigger piece of work.

## The screens

| Screen | What it is for |
| --- | --- |
| **Dashboard** | Every person's entitlement, what they have used and what is left, plus who is off in the next 30 days and which days have more than one person away. |
| **Wallchart** | Staff down the side, days across the top, colour-coded. The view for spotting clashes and checking cover. Prints on one landscape page. |
| **Leave** | Every booking, filterable. Adding or editing shows what the dates will cost *before* you save, and says which days were free and why. |
| **Staff** | People, working patterns, per-year allowances, and the year-end rollover that carries balances into next year. |
| **Settings** | Company policy, leave types, bank holidays, exports and backup. |

## Exports

- **Backup (JSON)** — the full data, for restoring later. This is the one that matters.
- **Balances (CSV)** — one row per person, for payroll or a year-end record.
- **Bookings (CSV)** — one row per booking with the day cost worked out.
- **Day-by-day (CSV)** — one row per day actually taken.
- **Calendar (.ics)** — import into Outlook or Google Calendar, for everyone or one
  person. It is a snapshot, not a live feed; later changes here will not update it.

## Applying the Arrow branding

The tracker currently uses a neutral slate-and-blue theme. To apply the real branding:

1. Edit `assets/theme.css`. Every colour in the app comes from the variables at the top
   of that file, and no other stylesheet contains a raw colour value — so changing
   `--brand-primary` and `--brand-accent` re-skins the whole thing consistently. The file
   has instructions at the top.
2. Replace `assets/logo.svg` with the real logo. It is shown 40px tall, so a wide
   landscape version works best. A `.png` works too — update the `src` in `index.html`.
   If the file is missing, the app falls back to the company name in text.
3. Run `npm run build` again if you use the single-file version.

Dark mode is derived from the same variables and will follow along.

## Development

```
npm test        # unit tests, no dependencies — uses Node's built-in test runner
npm run serve   # local server on port 8000
npm run build   # single-file build
```

The code is plain ES modules with no framework and no build step for normal use.

- `src/core/` — the date, bank holiday, leave, CSV and iCalendar logic. Pure functions,
  no DOM, all unit-tested. This is where the arithmetic lives.
- `src/model/` — the stored document's shape, validation and persistence.
- `src/ui/` — one module per screen, plus small DOM helpers. Each screen is a render
  function given the current state; there is exactly one place that writes data.

The tests cover the parts that are easy to get quietly wrong: weekend substitution of
bank holidays, half-day arithmetic, bookings spanning a bank holiday or a year boundary,
carry-over expiry, and the exclusive end date iCalendar requires.

`npm run build` refuses to produce a file if two modules declare the same top-level name
or if an aliased import cannot be resolved, rather than emitting something that loads and
then breaks later.
