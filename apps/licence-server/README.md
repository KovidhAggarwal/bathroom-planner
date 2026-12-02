# Licence server

Shop logins, subscriptions and the admin page for Bathroom Planner. It runs on Cloudflare
(Workers + a D1 database, free for a small number of shops). The app on each PC signs in once,
gets a licence signed by this server, and then works **offline for up to 7 days** at a time; it
renews quietly whenever there is internet. A shop that is switched off or not paid is locked the
next time its app reaches the server (or after 7 days offline, at most).

- `src/index.ts`: `/v1/login`, `/v1/refresh`, `/v1/logout` (used by the app) and `/admin`
- `src/logic.ts`: the rules (Indian dates, 7 days offline, payments add months)
- `migrations/`: tables `shops`, `users`, `devices`, `payments`

Payments are manual for now: the shop pays by UPI/bank, you open `/admin`, record the payment
and the months are added. Online payment (Razorpay) can be added later.

## Test on this PC

```powershell
pnpm --filter @bp/licence-server db:local    # once: makes the local database
pnpm --filter @bp/licence-server dev         # http://127.0.0.1:8799/admin
```

Local secrets live in `apps/licence-server/.dev.vars` (not in Git):
`ADMIN_PASSWORD` and `SIGNING_KEY` (the private key from `%USERPROFILE%\.bathroom-planner\licence-signing.key`).

To try the planner with sign-in: start the API with `BP_LICENCE_URL=http://127.0.0.1:8799`.
Plain `pnpm dev` needs no sign-in.

## Going live (once)

1. Make a free Cloudflare account at <https://dash.cloudflare.com/sign-up>.
2. `cd apps/licence-server` then `npx wrangler login` (opens the browser, you click Allow).
3. `npx wrangler d1 create bp-licences` and put the `database_id` it prints into `wrangler.toml`.
4. Set the two secrets (it asks for each value):
   - `npx wrangler secret put ADMIN_PASSWORD`: a long password only you know
   - `npx wrangler secret put SIGNING_KEY`: paste the contents of `licence-signing.key`
5. `pnpm --filter @bp/licence-server deploy`. It prints the address, e.g.
   `https://bp-licences.<you>.workers.dev`. The admin page is that address + `/admin`.
6. Put that address in `LICENCE_URL` in `apps/desktop/src-tauri/src/main.rs`, raise the version
   and `pnpm app:release`. From that version on, the app asks shops to sign in.

Add your own shop in `/admin` **before** step 6, so you can sign in yourself.

## Keys

`licence-signing.key` signs licences; the app has the matching public key in
`apps/api/src/licence.ts`. Keep a backup (a copy is in `Documents\bathroom-planner-backups\signing-key`).
If it ever leaks, make a new pair, update both places and release a new version.

**Live since 3 Dec 2026:** <https://bp-licences.bp-licence-server.workers.dev/admin>
(admin password: `Documents\bathroom-planner-backups\admin-password.txt`).

## Online payments (Razorpay)

Pages: `/buy` (a new shop pays and gets its login at once) and `/renew` (a shop pays to add months;
the app's **Pay & renew** button opens it with the username filled in). Prices, computers for new
shops and your phone number are set on the admin page. Every online payment also shows there.

Until the Razorpay keys are added, the pages say "online payment is not open yet".

Turning it on:

1. Sign up at <https://razorpay.com> and finish the business details (KYC) for live payments.
   Test mode works straight away.
2. Razorpay dashboard → Account & Settings → **API keys** → generate. Then in a terminal:
   ```
   cd apps/licence-server
   npx wrangler secret put RAZORPAY_KEY_ID
   npx wrangler secret put RAZORPAY_KEY_SECRET
   ```
   (paste each value when asked; test keys start with `rzp_test_`, live keys with `rzp_live_`).
3. Razorpay → Account & Settings → **Webhooks** → add:
   URL `https://bp-licences.bp-licence-server.workers.dev/v1/pay/webhook`,
   a secret you make up, events `payment.captured` and `order.paid`. Then
   `npx wrangler secret put RAZORPAY_WEBHOOK_SECRET` with that same secret.
4. Keep "automatic capture" on (Razorpay's default).

Going from test to live: repeat step 2 and 3 with the live keys (secrets are simply replaced).

Local test: add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` and
`RAZORPAY_API` (a pretend Razorpay's address) to `.dev.vars`.
