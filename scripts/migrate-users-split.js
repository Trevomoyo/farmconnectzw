#!/usr/bin/env node
/**
 * One-off migration for the users-document split (handover item 3.1) and wallet removal (3.2).
 *
 * BEFORE:  users/{uid} holds public profile + email + phone + wallet + pushSubscription (+ fcmToken)
 * AFTER:   users/{uid}             public profile only
 *          private/{uid}           email, phone          (owner + admin read)
 *          pushSubscriptions/{uid} { subscription, endpoint, updatedAt }   (server only)
 *          wallet                  gone (nothing used it)
 *
 * Modes (default is a dry run that changes nothing):
 *   node scripts/migrate-users-split.js                 dry run: counts only
 *   node scripts/migrate-users-split.js --copy          copy email/phone/push to the new places, leave users docs alone
 *   node scripts/migrate-users-split.js --strip         copy anything still missing, THEN delete the old fields from users docs
 *
 * Options:
 *   --allow-wallet-loss        strip even if some wallet has a non-zero balance (a backup file is always written first)
 *   --drop-wallet-collections  with --strip: also delete the wallet_transactions and withdrawals collections
 *
 * Credentials: the same as server.js, i.e. firebase-service-account.json in the project root,
 * or FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY in the environment (a .env file works).
 *
 * Safe to run more than once. It never overwrites a value that already exists in private/ or pushSubscriptions/.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

const args = new Set(process.argv.slice(2));
const STRIP = args.has('--strip');
const COPY = STRIP || args.has('--copy');
const ALLOW_WALLET_LOSS = args.has('--allow-wallet-loss');
const DROP_WALLET_COLLECTIONS = args.has('--drop-wallet-collections');

const saPath = path.join(__dirname, '..', 'firebase-service-account.json');
if (fs.existsSync(saPath)) {
  admin.initializeApp({ credential: admin.credential.cert(require(saPath)) });
} else if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
    })
  });
} else {
  console.error('No Firebase credentials found (see the header of this file).');
  process.exit(1);
}
const db = admin.firestore();
const FV = admin.firestore.FieldValue;

const OLD_FIELDS = ['email', 'phone', 'wallet', 'pushSubscription', 'pushUpdatedAt', 'fcmToken'];

async function main() {
  const projectId = admin.app().options.credential?.projectId || process.env.FIREBASE_PROJECT_ID || '(from service account)';
  console.log(`Project: ${projectId}`);
  console.log(`Mode:    ${STRIP ? 'STRIP (copy, then delete old fields)' : COPY ? 'COPY only' : 'DRY RUN (no changes)'}\n`);

  const stats = { users: 0, withOldFields: 0, privateWritten: 0, pushWritten: 0, walletDocs: 0, walletNonZero: 0, fcmTokens: 0, stripped: 0 };
  const walletBackup = [];
  const pending = []; // { ref, data } writes prepared for the commit phase

  // 1. Scan every user document, page by page
  let last = null;
  for (;;) {
    let q = db.collection('users').orderBy(admin.firestore.FieldPath.documentId()).limit(300);
    if (last) q = q.startAfter(last);
    const page = await q.get();
    if (page.empty) break;
    last = page.docs[page.docs.length - 1];

    const privRefs = page.docs.map(d => db.collection('private').doc(d.id));
    const pushRefs = page.docs.map(d => db.collection('pushSubscriptions').doc(d.id));
    const [privSnaps, pushSnaps] = await Promise.all([db.getAll(...privRefs), db.getAll(...pushRefs)]);

    page.docs.forEach((doc, i) => {
      stats.users++;
      const u = doc.data();
      const present = OLD_FIELDS.filter(f => u[f] !== undefined);
      if (!present.length) return;
      stats.withOldFields++;

      // private/{uid}: only fill in values that are not there yet
      const existingPriv = privSnaps[i].exists ? privSnaps[i].data() : {};
      const privUpdate = {};
      if (typeof u.email === 'string' && u.email && !existingPriv.email) privUpdate.email = u.email;
      if (typeof u.phone === 'string' && u.phone && !existingPriv.phone) privUpdate.phone = u.phone;
      if (Object.keys(privUpdate).length) {
        privUpdate.updatedAt = FV.serverTimestamp();
        pending.push({ type: 'set', ref: privRefs[i], data: privUpdate, merge: true });
        stats.privateWritten++;
      }

      // pushSubscriptions/{uid}
      const sub = u.pushSubscription;
      if (sub && typeof sub.endpoint === 'string' && !pushSnaps[i].exists) {
        pending.push({ type: 'set', ref: pushRefs[i], data: { subscription: sub, endpoint: sub.endpoint, updatedAt: u.pushUpdatedAt || FV.serverTimestamp() } });
        stats.pushWritten++;
      }

      if (u.fcmToken !== undefined) stats.fcmTokens++;

      if (u.wallet !== undefined) {
        stats.walletDocs++;
        const avail = Number(u.wallet?.available_balance) || 0;
        const pend = Number(u.wallet?.pending_balance) || 0;
        if (avail || pend) { stats.walletNonZero++; walletBackup.push({ uid: doc.id, name: u.name || null, wallet: u.wallet }); }
      }

      if (STRIP) {
        const del = {};
        present.forEach(f => { del[f] = FV.delete(); });
        pending.push({ type: 'update', ref: doc.ref, data: del });
        stats.stripped++;
      }
    });
  }

  // 2. Report
  console.log(`Users scanned:                      ${stats.users}`);
  console.log(`Users with old fields to move:      ${stats.withOldFields}`);
  console.log(`  private/ documents to write:      ${stats.privateWritten}`);
  console.log(`  pushSubscriptions/ to write:      ${stats.pushWritten}`);
  console.log(`  users with a wallet field:        ${stats.walletDocs}  (non-zero balance: ${stats.walletNonZero})`);
  console.log(`  users with an fcmToken field:     ${stats.fcmTokens}`);
  if (STRIP) console.log(`  users docs to strip:              ${stats.stripped}`);

  // 3. Wallet safety
  if (walletBackup.length) {
    const file = path.join(__dirname, `wallet-backup-${Date.now()}.backup.json`);
    if (COPY) { fs.writeFileSync(file, JSON.stringify(walletBackup, null, 2)); console.log(`\nNon-zero wallets saved to ${file}`); }
    console.log('\nNon-zero wallet balances found:');
    walletBackup.forEach(w => console.log(`  ${w.uid}  ${w.name || ''}  available=${w.wallet.available_balance || 0} pending=${w.wallet.pending_balance || 0}`));
    if (STRIP && !ALLOW_WALLET_LOSS) {
      console.error('\nRefusing to delete wallets with a balance. Settle them first, or re-run with --allow-wallet-loss.');
      process.exit(2);
    }
  }

  if (!COPY) { console.log('\nDry run only. Nothing was changed.'); return; }

  // 4. Commit in batches of 400 (copy and strip for the same user go in the same stream, in order)
  for (let i = 0; i < pending.length; i += 400) {
    const batch = db.batch();
    pending.slice(i, i + 400).forEach(w => {
      if (w.type === 'set') w.merge ? batch.set(w.ref, w.data, { merge: true }) : batch.set(w.ref, w.data);
      else batch.update(w.ref, w.data);
    });
    await batch.commit();
    console.log(`  committed ${Math.min(i + 400, pending.length)} / ${pending.length} writes`);
  }

  // 5. Optional: drop the wallet collections
  if (STRIP && DROP_WALLET_COLLECTIONS) {
    for (const name of ['wallet_transactions', 'withdrawals']) {
      let total = 0;
      for (;;) {
        const snap = await db.collection(name).limit(400).get();
        if (snap.empty) break;
        const batch = db.batch();
        snap.docs.forEach(d => batch.delete(d.ref));
        await batch.commit();
        total += snap.size;
      }
      console.log(`  deleted ${total} documents from ${name}`);
    }
  }

  // 6. Verify
  if (STRIP) {
    let leftover = 0;
    for (const f of OLD_FIELDS) {
      const c = await db.collection('users').orderBy(f).limit(1).get().catch(() => null);
      if (c && !c.empty) { leftover++; console.warn(`  WARNING: some users docs still have "${f}"`); }
    }
    console.log(leftover ? '\nVerification FAILED, re-run the script.' : '\nVerified: no users document has email, phone, wallet or push fields any more.');
  } else {
    console.log('\nCopy finished. Users docs were NOT changed. Run with --strip after the new server and site are live.');
  }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
