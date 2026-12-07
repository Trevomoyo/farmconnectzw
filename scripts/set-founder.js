#!/usr/bin/env node
/**
 * Sets the ONE account that shows the gold tick (config/founder).
 *
 *   node scripts/set-founder.js --email you@example.com
 *   node scripts/set-founder.js --uid <firebase uid>
 *
 * Why a script: firestore.rules let no client write config/*, not even an administrator, so the gold tick can
 * never be granted from inside the app. Only someone holding the Firebase service account can run this.
 *
 * It refuses to change an existing founder unless you pass --replace (use that only if you lose the account).
 * Credentials: firebase-service-account.json in the project root, or FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL /
 * FIREBASE_PRIVATE_KEY in the environment (a .env file works), same as server.js.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const REPLACE = argv.includes('--replace');
const email = opt('--email');
let uid = opt('--uid');

if (!email && !uid) { console.error('Usage: node scripts/set-founder.js --email you@example.com   (or --uid <uid>)'); process.exit(1); }

const saPath = path.join(__dirname, '..', 'firebase-service-account.json');
if (fs.existsSync(saPath)) {
  admin.initializeApp({ credential: admin.credential.cert(require(saPath)) });
} else if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
  admin.initializeApp({ credential: admin.credential.cert({
    projectId: process.env.FIREBASE_PROJECT_ID, clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') }) });
} else { console.error('No Firebase credentials found (see the header of this file).'); process.exit(1); }

(async () => {
  const db = admin.firestore();
  if (!uid) uid = (await admin.auth().getUserByEmail(email)).uid;

  const profile = await db.collection('users').doc(uid).get();
  if (!profile.exists) { console.error(`No users/${uid} document. That account has not finished signing up.`); process.exit(1); }

  const ref = db.collection('config').doc('founder');
  const cur = await ref.get();
  if (cur.exists && cur.data().uid === uid) { console.log(`Already set: ${profile.data().name || uid} is the founder. Nothing changed.`); return; }
  if (cur.exists && !REPLACE) {
    console.error(`A founder is already set (${cur.data().uid}). There can only be one. Re-run with --replace only if that account is lost.`);
    process.exit(2);
  }
  await ref.set({ uid, setAt: admin.firestore.FieldValue.serverTimestamp() });
  console.log(`Done. ${profile.data().name || uid} (${uid}) now shows the gold tick everywhere. Reload the site to see it.`);
})().then(() => process.exit(0)).catch(e => { console.error(e.message || e); process.exit(1); });
