# Production release: theainf.in

How the AINF site goes live on **https://theainf.in** from the **client's own Vercel
account** while the source code stays in this private repository.

Release branch: `release/v1`. Every push to it deploys production (once the
deploy secrets below exist). `main` keeps deploying the beta site as before.

---

## 1. Already done (31 Oct 2026)

| Item | State |
|---|---|
| Production database (Neon project "All Indian Nevarlands", branch `production`, Singapore) | All 18 migrations applied |
| Content | 6 field projects, 5 donation missions, payment settings (payments **on**), 3 membership plans, 10% yearly discount, donation minimum ₹200 and suggested amounts copied from beta. No beta users, payments or test data. |
| Super admin | `contact@theainf.in` is set up as the only super admin. It activates on the first sign-in with that email (see section 6). |
| Environment file | `.env.production`, kept **outside** the repository, with every production value plus a generated `PAN_HASH_SALT` and `SUPER_ADMIN_BOOTSTRAP_KEY`. |
| Accounts checked | Clerk, Neon, Upstash, Razorpay, Didit (API key + "Free KYC" workflow) answer correctly. Resend key is send-only and the `theainf.in` domain is verified. |
| Didit webhook | Destination `https://theainf.in/api/webhooks/didit` (v3, `status.updated` + `data.updated`) exists and its secret is in `.env.production`. The handler follows Didit's spec: signature first, freshness from the signed body `timestamp`, data edits keyed on `event_id`, failed deliveries reprocessed on retry. |

---

## 2. Quickest route: a second project in the same Vercel account

Use this when the account that runs beta (Git-connected) should also run
production. Anyone in that Vercel team can see the source of Git deployments,
so use section 3 instead when the client must not see the code.

1. Vercel → **Add New → Project** → import this same GitHub repository.
   Name it `ainf-production`. Leave the build settings as detected
   (`vercel.json` sets the build command).
2. On the same screen open **Environment Variables**, click **Import .env**
   (or paste the whole file) and choose `.env.production`. Click **Deploy**.
3. **Settings → Environments → Production → Branch Tracking:** `release/v1`,
   then Save (it is not under Settings → Git). **Settings →
   General → Node.js Version:** 22.x.
4. **Settings → Domains:** add `theainf.in` and `www.theainf.in`
   (redirect to `theainf.in`), then do the DNS step in "Domain" below.
5. **Deployments → latest → Redeploy** so the build runs from `release/v1`.

From then on `main` → beta.theainf.in and `release/v1` → theainf.in.
Vercel's free Hobby plan is for non-commercial use only; the site takes
payments, so move the team to Pro before launch.

## 3. Deploy to the client's Vercel account (no code access)

**How it works:** GitHub Actions builds the site from this repository and uploads
only the build output to the client's Vercel project (`vercel deploy --prebuilt`).
The client's project is not connected to Git, so the client can manage
deployments, domains, logs and environment variables but cannot see the
repository, its history or the source files.

Be clear with the client about the limit of this: the uploaded output contains
compiled and minified JavaScript. That is not the source and is not practical
to work on, but it is not encrypted either. Ownership of the code should also be
covered in your written agreement.

### Client does (about 10 minutes)

1. **Vercel account and team.** Use a **Pro** team: Vercel's free Hobby plan is
   for non-commercial use only, and the site takes payments.
2. **Create a token for the developer.** Vercel → avatar → **Account Settings →
   Tokens → Create**. Name it `AINF deploys`, scope it to the AINF team and pick
   an expiry. Send it to the developer privately (not in a group chat). The
   client can revoke it at any time, and that immediately stops deploys.
3. **Share two IDs:**
   - **Team ID:** Team → Settings → General.
   - **Project ID:** created in the next step.

### Developer does (once)

1. **Create the project in the client's team** (empty, no Git connection):
   ```bash
   npx vercel@63.1.2 project add ainf-production --scope <client-team-slug> --token <client-token>
   npx vercel@63.1.2 link --yes --project ainf-production --scope <client-team-slug> --token <client-token>
   ```
   `.vercel/project.json` now holds `orgId` (Team ID) and `projectId`. Then
   delete the `.vercel` folder: the workflow links by itself.
2. **Settings in the client's project:** **Settings → Environment Variables →
   Import .env**, choose `.env.production`, environment **Production**, then save.
   - Do **not** tick "Sensitive" on `DATABASE_URL`, `DIRECT_URL` or any
     `NEXT_PUBLIC_*` variable. The build reads them (migrations,
     pre-rendered project list, public keys), and Sensitive values cannot be
     read back by a build. Other secrets can be marked Sensitive.
   - **Settings → General → Node.js Version:** 22.x.
   - **Settings → Security → Build Logs and Source Protection:** on.
3. **GitHub secrets** in this repository (Settings → Secrets and variables →
   Actions):

   | Secret | Value |
   |---|---|
   | `VERCEL_TOKEN` | the client's token |
   | `VERCEL_ORG_ID` | Team ID |
   | `VERCEL_PROJECT_ID` | Project ID |

4. **Deploy:** Actions → "Deploy production (client Vercel)" → **Run workflow**
   on `release/v1`, or push to `release/v1`. The run installs, runs the unit
   tests, pulls the settings, applies database migrations, builds, and uploads.
   The deployment URL appears in the run summary.

### Domain (client, or whoever manages Hostinger DNS)

`theainf.in` currently points at Google (216.239.32–38.21), not Vercel.

1. Client's Vercel project → **Settings → Domains → Add** `theainf.in`, then
   `www.theainf.in` with "redirect to theainf.in".
2. Hostinger → DNS for theainf.in: replace the four `A` records for `@` with
   the record Vercel shows (normally `A @ 76.76.21.21`), and set `www` to the
   `CNAME` Vercel shows. **Keep** the Resend records (`resend._domainkey`,
   `send` MX/TXT): removing them stops email.
3. Wait for Vercel to show both domains as **Valid Configuration**. The SSL
   certificate is issued automatically.

Until the DNS points at Vercel, Razorpay and Didit webhooks to theainf.in
cannot be delivered.

---

## 4. One-time items still open

| What | Why | How |
|---|---|---|
| **Clerk production instance** | The current keys are a development instance: Clerk shows a "Development mode" badge and applies development limits. | Follow [Clerk production](#clerk-production) below, in order. |
| **Razorpay live mode** | Current keys are `rzp_test_`: checkout works but no real money moves. | Complete Razorpay KYC → Live mode → create live API keys and the same webhook (`https://theainf.in/api/webhooks/razorpay`) with its **own** random secret → replace the three Razorpay values → redeploy. |
| APITXT sender id (optional) | Plain text-message notices (verification result, suspension). OTP works without it. | Once APITXT approves a sender id, add `APITXT_SENDER_ID`. |

### Clerk production

Do the steps in this order. The live keys only work once `clerk.theainf.in`
serves HTTPS, so switching the keys before step 3 is done breaks email sign-in.

**Who is affected.** Members imported from the sheet sign in with a password
kept in our own database and are not affected. Accounts made through Clerk on
the development instance get a new Clerk user in production:

- Email accounts, the super admin included: sign up again at `/sign-up` with
  the same email and confirm the code. The account links to the existing row by
  email; role, membership and history stay. The old password does not carry over.
- Mobile sign-ups: sign-in says sign-in moved; they choose **Sign up**, enter the
  same number and the text code, and set a new password. The same row is kept
  (needs the "moved account" release live before the switch).

**1. Instance settings** (Clerk → Production instance), matching development:

| Setting | Value |
|---|---|
| Email | On, required, verify at sign-up with **email code**, used to sign in |
| Username | On, **required** (mobile sign-ups are created with a username; without it they fail) |
| Password | On, required; Clerk's default minimum length |
| Phone number | Off (mobile sign-in uses our own text codes) |
| First / last name | On, optional |
| Google | On with **custom credentials** (step 2), or off |
| Apple | Off, unless there is a paid Apple Developer account |
| Attack protection | Bot sign-up protection on |
| Paths | Sign-in `/sign-in`, sign-up `/sign-up`, after sign-out `/`, on `https://theainf.in` |

**2. Google sign-in** (if kept). Google Cloud Console → OAuth consent screen
(External, app name "All Indian Nevarlands Foundation", authorised domain
`theainf.in`, publish) → Credentials → OAuth client ID → Web application.
JavaScript origin `https://theainf.in`; redirect URI as Clerk shows it under
Social connections → Google (`https://clerk.theainf.in/v1/oauth_callback`).
Paste client ID and secret into Clerk.

**3. DNS** (Hostinger → theainf.in → DNS records): the five CNAMEs from
Clerk → Domains, names without `.theainf.in`:

| Name | Points to |
|---|---|
| `clerk` | `frontend-api.clerk.services` (already added) |
| `accounts` | `accounts.clerk.services` |
| `clkmail` | as shown by Clerk (`mail.….clerk.services`) |
| `clk._domainkey` | as shown by Clerk (`dkim1.….clerk.services`) |
| `clk2._domainkey` | as shown by Clerk (`dkim2.….clerk.services`) |

Clerk → Domains → **Verify configuration**; wait until all rows and the SSL
certificates show as issued. Check: `https://clerk.theainf.in/v1/environment`
opens without a certificate error.

**4. Webhook.** Clerk (production) → Webhooks → Add endpoint
`https://theainf.in/api/webhooks/clerk`, events `user.created`, `user.updated`,
`user.deleted`; copy the signing secret (`whsec_…`). Do not use "Send example":
the example user would be written to the production database.

**5. Vercel** (project `ainf-production` only; beta keeps development keys)
→ Settings → Environment Variables → Production:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `pk_live_…` |
| `CLERK_SECRET_KEY` | `sk_live_…` (a fresh one if the old one was ever shown or shared) |
| `CLERK_WEBHOOK_SIGNING_SECRET` | `whsec_…` from step 4 |

The sign-in/up URL variables stay. Redeploy (the publishable key is built into
the pages).

**6. Check.** `/sign-up` with `contact@theainf.in` → code → `/admin` opens.
Clerk → Webhooks shows a successful `user.created`. A sheet member signs in
with mobile/Aadhaar as before.

After changing any variable in Vercel, **redeploy** (Deployments → latest →
Redeploy, or re-run the workflow): running deployments keep their old values.

### File storage (Neon Object Storage)

ID card photos and admin project photos are stored in the Neon bucket
`ainf-bucket` (project "All Indian Nevarlands Foundation", branch `production`,
Singapore, private), not in the database or on the server. Project photos are
served from `https://theainf.in/media/projects/…` with a one-year cache; card
photos are never public. Without these variables the site falls back to the old
behaviour (photos in the database).

| Vercel variable | Value |
|---|---|
| `NEON_STORAGE_BUCKET` | `ainf-bucket` |
| `NEON_STORAGE_ENDPOINT` | Neon's `AWS_ENDPOINT_URL_S3` |
| `NEON_STORAGE_REGION` | `ap-southeast-1` |
| `NEON_STORAGE_ACCESS_KEY_ID` | Neon's `AWS_ACCESS_KEY_ID` |
| `NEON_STORAGE_SECRET_ACCESS_KEY` | Neon's `AWS_SECRET_ACCESS_KEY` (mark Sensitive) |

Neon shows them under `AWS_*` names; Vercel reserves those for itself, so use
the names above. All five are in `.env.production`. Add them only to the
production project: beta then keeps its photos in its own database instead of
mixing them into the production bucket.

After adding them and redeploying, move photos saved before into the bucket
(each is uploaded and read back before the database copy is cleared; safe to
re-run):

```bash
npx tsx --tsconfig tsconfig.json scripts/move-card-photos-to-storage.mts   # with production env
npx tsx --tsconfig tsconfig.json scripts/storage-smoke.mts                 # live upload / list / read / delete check
```

Do not run the move before the variables are live: until then the site cannot
read photos from the bucket.

---

## 5. Check after the first deploy

1. `https://theainf.in` loads with a padlock; `www` redirects to it.
2. `/donate-now`: the donation window opens and the Razorpay test checkout appears.
3. `/sign-up`: create an account, then `/account` loads.
4. `/account/membership` lists Friend of AINF, Gold member and Patron.
5. Sign in as `contact@theainf.in` and open `/admin`.
6. Razorpay dashboard → Webhooks → the theainf.in webhook shows successful deliveries after a test payment.

## 6. Super admin

`contact@theainf.in` already has super admin rights in the production
database. To activate them, open `https://theainf.in/sign-up`, sign up with
that exact email and confirm the code Clerk sends. The account links to the
admin record automatically, and the setup is in the audit log.

`SUPER_ADMIN_BOOTSTRAP_KEY` is only for creating a super admin through
`/admin/bootstrap` (for example in a new database). A second super admin can be
created from **Admin → Users** by the first one.

## 7. Everyday releases

```bash
git checkout release/v1
git merge --ff-only main     # what beta has been running
git push origin release/v1   # deploys production
```

- **Database changes** need no extra step: the build applies pending
  migrations before the new code goes live. If a migration fails, the run fails
  and the live site stays on the previous version.
- **Rollback:** client's Vercel → Deployments → pick the previous production
  deployment → **Instant Rollback**. A rollback does not undo database migrations,
  and migrations here only ever add.
