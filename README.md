# MUNÉ Clinic

The app supports **local development with your existing MySQL/SQLyog database** and a separate **Supabase PostgreSQL database when deployed to Vercel**. Local and online data are separate databases. The app does not copy changes between them automatically; use the optional one-time migration steps below to copy local records to an empty Supabase project.

## Run locally

1. Keep your existing `.env` and `mune_clinic` MySQL database unchanged.
2. In this project folder, run `npm install` once.
3. Run `npm start`.
4. Open `http://127.0.0.1:3000`. Do not open `index.html` directly.

The local `server.js` continues to use `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` from `.env`. Vercel does not run this local MySQL server.

## Set up Supabase

1. Create a Supabase project at [supabase.com](https://supabase.com). Supabase uses **PostgreSQL**, not MySQL; this project uses Supabase only for the online deployment.
2. In the Supabase dashboard, open **SQL Editor → New query**. Open this project's [`supabase.sql`](./supabase.sql), copy all its contents into the SQL Editor, and click **Run**. This creates the private state table, database functions, and private `clinic-media` image bucket. It does not modify your local MySQL database.
3. From Supabase **Project Settings → API Keys**, copy the Project URL and a private server key: the `service_role` key or a newer `sb_secret_` key. Never use a publishable/anon key for the server, or put a private key in `app.js`, a public file, or GitHub.

If `clinic-media` is missing from an existing deployment, the API will create the private bucket automatically when the next photo is uploaded. Redeploy the updated app for this recovery behavior.

## Optional: copy existing local records to a new Supabase project

This is a **one-time copy**. It reads your local database through the running local app and writes to Supabase. It does not delete or change local MySQL records. Only run it when the Supabase `clinic_app_state` table is empty; it stops rather than overwriting existing online data.

1. Start the local app with `npm start` and leave it running.
2. Copy `.env.supabase.example` to a new file named `.env.supabase`. Put your Supabase Project URL and private `service_role` key in that file. `.env.supabase` is ignored by Git.
3. Open a second terminal in this project folder and run `npm run migrate:supabase`.
4. Wait for the success message, then remove `.env.supabase` when finished. Keep the Supabase key private.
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

Never add the private Supabase key or session secret to frontend code. The online API reads them only from Vercel's server environment and issues an HttpOnly session cookie.

## Offline behavior and limits

- When the Vercel API cannot be reached, an already signed-in user can keep working with the data cached in **that browser on that device**. Pending changes and new photos are saved in that browser and retried after connectivity returns. A visitor cannot create an account or sign in while offline.
- When a patient or administrator profile is synced after an online update, the app merges non-conflicting profile fields and photos. If the same field or photo changed both online and offline, the online value is kept and the offline backup remains available for review. Other administrator changes keep the full conflict-protection flow and require review before stale changes can sync.
- Offline website access requires the page to have already loaded in the browser. This is not a full offline/PWA install.
- Browser fallback data is not encrypted and is not shared across devices. Use only a trusted, access-controlled device. Do not rely on browser storage as a backup or use it for real patient data without an appropriate privacy/security review.
- Local MySQL and Supabase do not live-sync. The migration command copies the local snapshot only once; subsequent local and online edits remain separate.
