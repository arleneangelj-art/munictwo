# MUNÉ Clinic

The app uses **Supabase PostgreSQL as the shared database** for local development and the Vercel deployment. When the network is unavailable, the browser can keep a local cached copy and queue edits for sync when connectivity returns. The existing MySQL/SQLyog database is supported only as an isolated legacy source for a one-time migration; it is not synchronized with Supabase.

## Run locally

1. Copy `.env.supabase.example` to `.env.supabase` and set your Supabase project URL, private server key, and a random `SESSION_SECRET` of at least 32 bytes. This file is ignored by Git.
2. In this project folder, run `npm install` once.
3. Run `npm start`.
4. Open `http://127.0.0.1:3000`. Do not open `index.html` directly.

The local server uses the same Supabase project as the live app unless `LOCAL_DATABASE=mysql` is explicitly set in `.env`. Local MySQL mode is isolated and does not sync with Supabase.

## Set up Supabase

1. Create a Supabase project at [supabase.com](https://supabase.com). Supabase uses **PostgreSQL**, not MySQL.
2. In the Supabase dashboard, open **SQL Editor → New query**. Open this project's [`supabase.sql`](./supabase.sql), copy all its contents into the SQL Editor, and click **Run**. This creates the private state table, database functions, and private `clinic-media` image bucket.
3. From Supabase **Project Settings → API Keys**, copy the Project URL and a private server key: the `service_role` key or a newer `sb_secret_` key. Never use a publishable/anon key for the server, or put a private key in `app.js`, a public file, or GitHub.

If `clinic-media` is missing from an existing deployment, the API will create the private bucket automatically when the next photo is uploaded. Redeploy the updated app for this recovery behavior.

## Aftercare conversations

The patient and doctor dashboards include private aftercare conversations for patient/doctor pairs with a non-cancelled appointment assignment. Messages, read receipts, recovery instructions, status, and clinical follow-up notes are persisted in the existing Supabase `clinic_app_state` JSON document. Recovery photos use the existing private `clinic-media` bucket and are served through authenticated API routes; they are not public URLs and are not included in the browser's offline cache. No additional SQL migration is required when the existing state table and private media bucket are configured.

Aftercare messaging and photo uploads require an active connection. Only the patient, their assigned doctor, and administrators can access a conversation; secretaries do not receive aftercare access. Patients can see the status and recovery instructions, while clinical follow-up notes remain visible only to doctors and administrators.

## Optional: copy existing local records to a new Supabase project

This is a **one-time copy**. It reads your local database through the running local app and writes to Supabase. It does not delete or change local MySQL records. Only run it when the Supabase `clinic_app_state` table is empty; it stops rather than overwriting existing online data.

1. Set `LOCAL_DATABASE=mysql` in `.env` with your existing MySQL connection settings, start the app with `npm start`, and leave it running.
2. Copy `.env.supabase.example` to `.env.supabase` and set the target Supabase URL and private server key.
3. Open a second terminal in this project folder and run `npm run migrate:supabase`.
4. Wait for the success message. Keep `.env.supabase` private; remove `LOCAL_DATABASE=mysql` from `.env` after the migration so local development uses the shared Supabase database.
5. Migrated legacy SHA-256 password hashes are upgraded to stronger hashes when each user next signs in.

If you skip the migration, the live Supabase database starts empty; the first account must be configured as the administrator as described below.

## Deploy to Vercel

1. Put **this project folder only** in a GitHub repository. In this workspace it is nested under `C:\Users\User\Downloads\MUNÉ Clinic`, while the Git repository root is `C:\Users\User`. Do not push the parent repository unless you have checked that every file in it is safe to publish. The safest beginner option is a separate GitHub repository containing only this clinic project. Before publishing, confirm `.env` and `.env.supabase` are not staged.
2. In Vercel, choose **Add New → Project** and import the repository that contains this project. If you use the existing parent repository, set **Root Directory** to `Downloads/MUNÉ Clinic` in Vercel so it finds this app. Select the **Other** framework preset. Vercel runs `npm run build`, which copies the browser app and its static assets into `dist`; Vercel serves that directory as the website. The included [`vercel.json`](./vercel.json) routes `/api/*` requests to the serverless function. This keeps browser-side `app.js` out of Node.js server entrypoint detection. Do not configure `server.js` as the Vercel start command.
3. In Vercel **Project → Settings → Environment Variables**, add these for Production:
   - `SUPABASE_URL` — the Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` — the private Supabase `service_role` or `sb_secret_` key (not a publishable/anon key)
   - `SESSION_SECRET` — a random secret of at least 32 bytes
   - `INITIAL_ADMIN_EMAIL` — the exact email address allowed to create the very first administrator, if the cloud database is empty
4. Generate a session secret in a terminal with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Paste it directly into Vercel. Do not send it in chat or commit it. The initial administrator must register using the email in `INITIAL_ADMIN_EMAIL`; after creating that account, remove this environment variable and redeploy.
5. Click **Deploy**, then open the Vercel URL. When migrating existing records, sign in with an imported administrator account. For an empty cloud database, create the first administrator using the configured email.
6. If you change Vercel environment variables, redeploy for them to take effect.

Never add the private Supabase key or session secret to frontend code or commit them. The API reads them server-side from Vercel's environment in production and the ignored `.env.supabase` file locally, and issues an HttpOnly session cookie.

## Offline behavior and limits

- When the Vercel API cannot be reached, an already signed-in user can keep working with the data cached in **that browser on that device**. Pending changes and new photos are saved in that browser and retried after connectivity returns. A visitor cannot create an account or sign in while offline.
- When offline edits are synced after online data has changed, the app compares the saved baseline, local edits, and current Supabase data. Local edits win on fields changed in both places; unrelated newer online changes are preserved. Revision races are retried, and the local queue is removed only after Supabase confirms the merged state. Offline edits are not written into the cached online snapshot, so new queues retain the original merge baseline.
- Older offline backups created before full merge baselines were stored may not be safe to merge automatically. The app keeps those changes and asks for review instead of guessing and overwriting unrelated data. If a backup has no baseline and no matching cached pre-edit snapshot, that baseline cannot be reconstructed safely; it requires manual review.
- Offline website access requires the page to have already loaded in the browser. This is not a full offline/PWA install.
- Browser fallback data is not encrypted and is not shared across devices. Use only a trusted, access-controlled device. Do not rely on browser storage as a backup or use it for real patient data without an appropriate privacy/security review.
- The legacy MySQL mode is separate and does not live-sync. Use it only to prepare a one-time migration; remove `LOCAL_DATABASE=mysql` afterward to use the shared Supabase database locally.
