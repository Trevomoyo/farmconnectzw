# Users split (3.1) and wallet/escrow removal (3.2)

## What changed

**3.1 users documents**
- `users/{uid}` now holds the public profile only: `uid, name, role, district, verified, createdAt, gpsLat, gpsLng, farmSize, businessName, contactName, lastSeen`.
- `private/{uid}` holds `email` and `phone`. Readable by the owner and admins only.
- `pushSubscriptions/{uid}` holds `{ subscription, endpoint, updatedAt }`. No Firestore rule exists for it, so clients cannot read or write it. Only the server does.
- `firestore.rules`: owners can only edit an allowlist of profile fields (`name, district, gpsLat, gpsLng, farmSize, businessName, contactName`). Signup can only create the public fields.
- Pages: `login.html` (email/password and Google signup), `profile.html` (phone), `dashboard-admin.html` (email column reads `private`), `messages.html` (no email fallback for names).
- `server.js`: push subscribe, resubscribe, broadcast, notify, socket push, notifications and the daily price push all use `pushSubscriptions`. Subscribe now validates the subscription (https endpoint plus keys).
- `sw.js` cache bumped (see the current `CACHE_NAME` in sw.js), so devices pick up the new pages.
- `functions/index.js`: `onNewAuthUser` writes email to `private`. (`functions/` is not in `firebase.json`, so it is probably not deployed.)

**3.2 wallet and escrow removed**
- `server.js`: all `/api/wallet/*` and `/api/orders/*` routes, the escrow auto-release job and `/api/cron/escrow`, and `getWalletBalance`.
- Deleted `.github/workflows/escrow.yml`.
- `firestore.indexes.json`: removed the 4 `orders` and 2 `wallet_transactions` indexes. They only served the removed routes. The `orders` **collection and its rules are untouched**: Paynow checkout and the supplier portal use them.
- Kept: `CRON_SECRET` and `cron.yml` (daily prices), `/api/payment/*`, notifications.
- `node-cron` is no longer imported. It is still listed in `package.json` (harmless).

**New:** `scripts/migrate-users-split.js`. Not served by hosting or the server, and its wallet backups are git-ignored.

## Deploy order

Do this at a quiet time. Signups and profile saves can fail for a few seconds between steps 3 and 4.

1. **Look first.** `node scripts/migrate-users-split.js` (dry run, changes nothing). Note any non-zero wallets it lists.
2. **Copy.** `node scripts/migrate-users-split.js --copy`. Only adds documents to `private` and `pushSubscriptions`. Users docs are untouched, so nothing breaks.
3. **Server.** Deploy Render. It now reads push subscriptions from the new collection.
4. **Site and rules, back to back.**
   `firebase deploy --only hosting,firestore`
   When asked whether to delete indexes that are only in the console, answer **No**.
5. **Test.** Hard-refresh, then: sign up a farmer, an officer and a supplier; edit a profile phone number; open the admin Users table (emails should show); open AgroBot; send a chat message to an offline account and check the push arrives.
6. **Strip.** `node scripts/migrate-users-split.js --strip`. Copies anything new, then deletes `email, phone, wallet, pushSubscription, pushUpdatedAt, fcmToken` from every users doc. **Until this runs, the old fields are still readable by every signed-in user.**
   - It refuses if any wallet has a balance. Settle it, or add `--allow-wallet-loss` (a backup JSON is written first).
   - Optional: add `--drop-wallet-collections` to delete `wallet_transactions` and `withdrawals`.

Rollback before step 6: redeploy the previous server, site and rules. No data was removed.

## Not tested

- The Firestore rules were not run in the emulator. Test the signups in step 5.
- The server push routes and the migration script were tested against an in-memory Firestore stand-in, not the real one.

## Also fixed: uploads
`/api/upload` only accepted a form field named `file`, but chat, marketplace and supplier-portal all send `media`, so every upload returned a 500 HTML error. The route now accepts both names and returns JSON errors (400 bad file, 413 over 50 MB). Deploy the Render server for this one; no site change needed.

## AgroBot: answers only what is asked, web search, About page

**Why it volunteered prices.** The handover said prices were only added to the model's context for price questions. The code did not do that: `buildUserContext` loaded prices, livestock, listings and yields on every message, and the prompt said to "use it naturally". Now:
- Context is built per question (`chatIntent` in `server.js`): prices only for price/selling questions (and short follow-ups to them), livestock only for animal questions, yields only for harvest questions. A greeting gets district and role only. Skipped sections are not read from Firestore either.
- The prompt says to answer only what was asked, keep greetings to one line, never recite background, and never add prices or offers unasked.
- The widget greeting no longer advertises market prices.

**Web search.** Gemini "Grounding with Google Search", used only for questions that need current information (today, latest, news, weather, outbreak, subsidy, price, "where can I buy"...), never on photo messages.
- Needs a **paid** Gemini key (billing enabled). On the free tier Gemini rejects it and the server silently answers without search.
- Cost: a monthly free allowance, then per 1,000 search queries (check ai.google.dev/gemini-api/docs/pricing; it was $14 per 1,000 when checked on 4 Dec 2026).
- Per-user cap: 20 searches a day (`AGROBOT_SEARCH_PER_DAY`). Kill switch: `AGROBOT_WEB_SEARCH=off`. Caps reset on a Render restart.
- Answers that used search show their sources, plus Google's "search suggestions" in a sandboxed iframe (Google requires this for grounded answers).

**Model.** `gemini-2.5-flash` was deprecated on 1 Dec 2026 and Google now routes it to `gemini-3.5-flash-lite`. The server now reads `GEMINI_MODEL` (default `gemini-3.5-flash-lite`). If Gemini rejects `google_search` or `thinkingBudget`, the server retries without them so the user still gets an answer. Replaces the `GEMINI_URL` note in the handover.

New environment variables (all optional): `GEMINI_MODEL`, `AGROBOT_WEB_SEARCH`, `AGROBOT_SEARCH_PER_DAY`.

**About page.** `about.html` (public, no login). The footer link and the old `info.html?page=about` URL both go there; the landing page footer links to it. Edit the founder text in the page itself. There is a marked spot for a contact email or WhatsApp number, and a comment showing how to swap the initial for a photo.
