/**
 * FarmConnectZW verified ticks. A tick is exclusive: nobody gets one automatically. You request it, an admin
 * approves it. One scalloped seal, four colours, so you can tell who is who at a glance.
 *
 *   gold   Founder. One account only (config/founder, see scripts/set-founder.js). Nobody else can ever get it.
 *   grey   Approved suppliers (a real shop).
 *   blue   Approved extension officers, FarmConnect admins and the official assistant (handpicked).
 *   green  Approved farmers.
 *
 *   FCZ_BADGE.html(kind, big)       -> markup. kind: 'founder' | 'admin' | 'officer' | 'supplier' | 'farmer' | 'bot'
 *   FCZ_BADGE.load(DB)              -> Promise; fetches the founder id, the admins and everyone verified (once per page)
 *   FCZ_BADGE.forUid(uid)           -> markup for that account, or '' (call after load() has resolved)
 *   FCZ_BADGE.kindOf(uid)           -> kind or null
 *   FCZ_BADGE.kindFromDoc(doc, uid) -> kind for a users/{uid} document you already hold (profile page, admin table)
 *   FCZ_BADGE.forDoc(doc, uid, big) -> markup for such a document
 *   FCZ_BADGE.isTrusted(uid)        -> true if the account has any tick
 *
 * SECURITY: a tick is decided ONLY by the account id and its `role` / `verified` fields, which only an
 * administrator (or the server) can change (see firestore.rules), and by config/founder, which no client can
 * write. It is never decided by a name a person typed, so renaming yourself "Admin" or "Founder" earns nothing.
 * Colour is not the only signal: every tick also carries its meaning as a tooltip and screen-reader label.
 *
 * Only the verified accounts and the admins are read, never every user, so the cost grows with the number of
 * ticks, not with the number of members. If that read fails nothing is shown.
 */
(function () {
  'use strict';

  var KINDS = {
    founder:  { tier: 'gold',  title: 'Founder of FarmConnectZW' },
    admin:    { tier: 'blue',  title: 'Verified: FarmConnect Admin' },
    officer:  { tier: 'blue',  title: 'Verified extension officer' },
    bot:      { tier: 'blue',  title: 'Verified: official FarmConnect assistant' },
    supplier: { tier: 'grey',  title: 'Verified supplier' },
    farmer:   { tier: 'green', title: 'FarmConnectZW farmer' }
  };
  var TIERS = {
    gold:  ['#F2C230', '#B07C00'],
    grey:  ['#9AA5B1', '#566371'],
    blue:  ['#4FC3F7', '#1E88E5'],
    green: ['#4CAF50', '#2E7D32']
  };

  // One shared drawing (a 16-point scalloped seal with a white check), referenced by every badge.
  // Built from a smooth radial curve, so it scales cleanly from 14px to 40px.
  function sealPath() {
    var pts = 16, cx = 50, cy = 50, rOut = 47, rIn = 41, d = '';
    var steps = 160;
    for (var i = 0; i <= steps; i++) {
      var a = (i / steps) * Math.PI * 2;
      var r = rIn + (rOut - rIn) * (0.5 + 0.5 * Math.cos(a * pts));
      var x = cx + r * Math.cos(a - Math.PI / 2), y = cy + r * Math.sin(a - Math.PI / 2);
      d += (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
    }
    return d + 'Z';
  }

  var SPRITE_ID = 'fcz-vb-sprite';
  function ensureSprite() {
    if (document.getElementById(SPRITE_ID) || !document.body) return;
    var seal = sealPath(), defs = '', name;
    for (name in TIERS) {
      var g = 'fcz-vb-g-' + name;
      defs += '<linearGradient id="' + g + '" x1="0" y1="0" x2="1" y2="1">' +
                '<stop offset="0" stop-color="' + TIERS[name][0] + '"/><stop offset="1" stop-color="' + TIERS[name][1] + '"/></linearGradient>' +
              '<symbol id="fcz-vb-' + name + '" viewBox="0 0 100 100">' +
                '<path d="' + seal + '" fill="url(#' + g + ')" stroke="url(#' + g + ')" stroke-width="3" stroke-linejoin="round"/>' +
                '<path d="M29 52 L43.5 66 L72 36" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>' +
              '</symbol>';
    }
    var s = document.createElement('div');
    s.id = SPRITE_ID; s.setAttribute('aria-hidden', 'true');
    s.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    s.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"><defs>' + defs + '</defs></svg>';
    document.body.insertBefore(s, document.body.firstChild);
  }

  function ensureCss() {
    if (document.getElementById('fcz-vb-css') || !document.head) return;
    var st = document.createElement('style'); st.id = 'fcz-vb-css';
    st.textContent = '.fcz-vb{width:1.1em;height:1.1em;margin-left:.28em;vertical-align:-.2em;flex:none;display:inline-block;cursor:help}' +
                     '.fcz-vb-lg{width:1.4em;height:1.4em}';
    document.head.appendChild(st);
  }

  function html(kind, big) {
    ensureCss(); ensureSprite();
    var k = KINDS[kind] || KINDS.supplier;
    return '<svg class="fcz-vb' + (big ? ' fcz-vb-lg' : '') + '" role="img" aria-label="' + k.title + '"><title>' + k.title + '</title><use href="#fcz-vb-' + k.tier + '"/></svg>';
  }

  // Which tick does a users/{uid} document earn? (uid is needed for the founder check)
  var founderUid = null, roles = Object.create(null), ready = false, loaded = null;
  function kindFromDoc(u, uid) {
    if (!u) return null;
    if (uid && founderUid && uid === founderUid) return 'founder';
    if (u.role === 'administrator') return 'admin';
    if (u.verified !== true) return null;             // no tick until an admin approves it
    if (u.role === 'extension_officer') return 'officer';
    if (u.role === 'supplier') return 'supplier';
    return 'farmer';                                  // an approved farmer (role 'farmer' or none set)
  }

  function load(DB) {
    if (loaded) return loaded;
    loaded = Promise.all([
      DB.collection('config').doc('founder').get()
        .then(function (s) { return s.exists && typeof s.data().uid === 'string' ? s.data().uid : null; })
        .catch(function () { return null; }),                 // no founder document yet: nobody is gold
      DB.collection('users').where('verified', '==', true).get(),
      DB.collection('users').where('role', '==', 'administrator').get()
    ]).then(function (r) {
      founderUid = r[0];
      [r[1], r[2]].forEach(function (snap) {
        snap.docs.forEach(function (d) { var u = d.data(); roles[d.id] = { role: u.role, verified: u.verified === true }; });
      });
      ready = true;
      return true;
    }, function (e) { loaded = null; throw e; });             // let a later call try again; stay "not ready" so nothing is shown
    return loaded;
  }

  function kindOf(uid) {
    if (!ready || !uid) return null;
    if (founderUid && uid === founderUid) return 'founder';
    var r = roles[uid];
    return r ? kindFromDoc(r, uid) : null;
  }

  window.FCZ_BADGE = {
    html: html,
    load: load,
    kindOf: kindOf,
    kindFromDoc: kindFromDoc,
    forUid: function (uid) { var k = kindOf(uid); return k ? html(k) : ''; },
    forDoc: function (u, uid, big) { var k = kindFromDoc(u, uid); return k ? html(k, big) : ''; },
    isTrusted: function (uid) { return !!kindOf(uid); }
  };
})();
