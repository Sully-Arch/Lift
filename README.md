<p align="center">
  <img src="docs/banner.png" alt="Lift: log every set, see every day. Screens of the workout, calendar and a logged session." width="100%">
</p>

# Lift — personal workout tracker

A minimalist, mobile-first gym tracker. Log sets in seconds, see your training
on a calendar, and keep everything synced across devices. Installs on iPhone as
a home-screen app and works offline.

**Stack:** Next.js 16 (TypeScript) · Tailwind CSS 4 · Supabase (Auth + Postgres
with Row Level Security) · IndexedDB (Dexie) · Vercel.

## Features

* **Exercises**: your exercise library: search, create, rename, notes.
* **Schedule**: plan your split as *Schedule → Workout → Exercise*, with a guided setup and weekdays per workout.
* **Calendar**: green for days you trained, red for missed ones, today's status at a glance.
* **Workout**: one exercise at a time, logging weight (kg or lb), reps and RIR, with a timer and autosave.
* **Past workouts**: every finished session, editable when you need to fix something.
* **Export**: JSON (full backup) or CSV (one row per set).
* **Offline and synced**: everything works without signal and syncs when you're back online.

Full details are in the [user guide](docs/user-guides/Lift-User-Guide-v0.01.md).

## How it works

Screens read and write a database on the device (IndexedDB), so the app is
instant and works offline. A sync engine uploads changes to Supabase and pulls
changes from your other devices; the newest edit wins.

**Security:** every table has Row Level Security, so you can only ever read or
change your own rows. The browser only receives the public project URL and
publishable key. The secret/service-role key is never used.

## Setup

See **[docs/SETUP.md](docs/SETUP.md)**: create the Supabase project, deploy to
Vercel, and install on iPhone.

## Development

```bash
npm install
npm run dev           # dev server
npm run check         # typecheck + lint + tests
npm run build         # production build
npm run save-version  # save a version (git tag + zip); see CLAUDE.md
```

Tests run without network or Docker: the real database migrations run in an
embedded Postgres to check RLS, sync between two simulated devices, and the
app's data layer.

## Versions

Current version: **0.01**. See [CHANGELOG.md](CHANGELOG.md) and the
[user guides](docs/user-guides/) (one per version).
