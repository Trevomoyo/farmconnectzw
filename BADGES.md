# Verified ticks

A tick is exclusive. Nobody gets one automatically (except admins, who show blue). Everyone else asks, and an
admin approves.

| Tick | Who | How it is decided |
|------|-----|-------------------|
| Gold | The founder. One account, ever. | `config/founder` (a document no client can write). Set with `scripts/set-founder.js`. |
| Grey | Suppliers | approved: `role == supplier` and `verified == true` |
| Blue | Extension officers (handpicked), admins, the AgroBot assistant | officer: `role == extension_officer` and `verified == true`; admin: `role == administrator` |
| Green | Farmers | approved: `role == farmer` and `verified == true` |

No `verified` flag, no tick. Only an administrator (or the server) can set `verified` (firestore.rules).

## How a tick is requested and approved
- **Farmers and officers:** Profile page > "Verified tick" card. A short note (what you farm and where, or your
  office and role). Saved as `verificationRequests/{uid}`, status `pending`. One request per person.
- **Suppliers:** Supplier Portal > Verification tab (business name, category, phone, location). Same collection.
- **Admin:** Dashboard > Tick Requests. Approve or Reject (sets the request status and `users.verified`).
  The Registered Users table also has Give tick / Remove tick for any non-admin account. Gold cannot be given there.
- After a rejection or a removal the person can send a new request.

Ticks follow the account id and the admin-controlled `role` / `verified` fields, never a typed name. Every tick
also has a text label (tooltip and screen-reader), because grey, blue and green are hard to tell apart for some
colour-blind people.

## Deploy
1. `firebase deploy --only hosting,firestore` (rules, a new index for the request list, new pages). The new index
   takes a few minutes: Firestore > Indexes must stop saying "Building" before the Tick Requests list loads.
   Answer **No** if asked to delete indexes that exist only in the console. Hard-refresh the site afterwards.
2. Set the founder, once, from the project folder with Firebase credentials available:
   `node scripts/set-founder.js --email you@example.com`   (no angle brackets; refuses to overwrite an existing founder unless `--replace`)

Until step 2, nobody is gold. Existing accounts that are already `verified: true` keep their tick (grey for the
verified suppliers); farmers will have none until approved.

## Also in this change
- `dashboard-admin.html`: the request list now escapes every field. Before, a supplier (and now any member) could
  put markup in a request and have it run in the admin's browser.
- `firebase.json`: `firebase-service-account.json` and any `*service-account*.json` are never published by hosting.
- Deleted `.github/workflows/escrow.yml` (the route it called no longer exists).

## Not tested
- `firestore.rules` (the new `verificationRequests` and `config` blocks) was not run in the emulator. After deploying,
  check: a farmer can request once; the same farmer cannot approve themself; an admin can approve.
- Pages were tested with simulated browsers (jsdom), not looked at in a real one.
