# Setting up Lift

You need: a free [Supabase](https://supabase.com) account, a free [Vercel](https://vercel.com)
account, a [GitHub](https://github.com) account, and Node.js 20+.

## 1. Create the Supabase project

1. Go to <https://supabase.com/dashboard> → **New project**. Pick a name (e.g. `lift`), a strong
   database password (store it in your password manager; the app doesn't need it), and the region
   closest to you. Wait for it to finish provisioning.
2. Open **SQL Editor** → **New query**. Run each file in
   [`supabase/migrations/`](../supabase/migrations/) **in name order** (paste its whole contents and
   click **Run**): first `20261217000000_init.sql`, then `20261217010000_weight_unit.sql`.
   Each should say "Success. No rows returned".
3. Check it worked: **Table Editor** should list `exercises`, `schedules`, `routines`,
   `routine_exercises`, `workouts`, `workout_exercises` and `sets`, each marked as RLS-enabled.
   (In the database a schedule's workouts are called *routines*, to keep them apart from logged workouts.)

> Using the Supabase CLI instead? `supabase link --project-ref <ref>` then `supabase db push`.

## 2. Configure authentication

In **Authentication → Sign In / Providers → Email**: make sure **Email** is enabled.

* **Confirm email** — on by default. Keep it on, or turn it off if you're the only user and want to
  skip the confirmation step. (Supabase's built-in mailer only sends a few emails per hour; fine for
  personal use.)
* Minimum password length: the app asks for 8+ characters.

In **Authentication → URL Configuration** (do this after step 4, once you know your Vercel URL):

* **Site URL:** `https://your-app.vercel.app`
* **Redirect URLs:** add `https://your-app.vercel.app/**` (and `http://localhost:3000/**` for local dev).

These make the confirmation and password-reset links in emails point at your app.

## 3. Get the two public values

**Project Settings → API Keys** (or the **Connect** button at the top of the dashboard):

* **Project URL** — `https://<ref>.supabase.co`
* **Publishable key** — starts with `sb_publishable_…` (older projects: the `anon` `public` key; either works)

Do **not** copy the `service_role` / secret key — this app never needs it.

## 4. Run locally (optional)

```bash
cp .env.example .env.local     # then paste the two values into .env.local
npm install
npm run dev                    # http://localhost:3000
```


## 5. Deploy to Vercel

1. The code is on GitHub at <https://github.com/Sully-Arch/Lift>.
2. In Vercel: **Add New… → Project → Import** your repository. Framework is detected as Next.js; keep
   the default build command (`npm run build`).
3. Before clicking Deploy, open **Environment Variables** and add, for all environments:
   * `NEXT_PUBLIC_SUPABASE_URL` = your Project URL
   * `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = your publishable key
4. **Deploy.** When it finishes, copy the production URL and complete the URL Configuration in step 2.

If you change environment variables later, redeploy (they're baked in at build time).

## 6. Install on iPhone

1. Open your Vercel URL in **Safari** (the install option only exists in Safari).
2. Sign in once.
3. Tap **Share** → **Add to Home Screen** → **Add**.
4. Launch Lift from the home screen: it opens full-screen with its own icon. Open it once while online
   so the offline cache is filled; after that it works without signal.

> iOS keeps a home-screen app's storage separate from Safari, so you sign in once inside the
> installed app too. Email links (confirmation, password reset) open in Safari — confirm there, then
> sign in from the app.
