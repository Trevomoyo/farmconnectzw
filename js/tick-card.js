/**
 * "Verified tick" card for the profile page: shows the tick you have, or lets you ask for one.
 *
 *   FCZ_TICK.mount(rootElement, { DB, user, profile, role })
 *
 * A tick is never automatic. A farmer or officer writes a short note, it is saved as
 * verificationRequests/{uid} (one request per person, status "pending"), and an administrator approves or
 * rejects it from the admin dashboard. Only an administrator can set users.verified (firestore.rules).
 * Suppliers apply from the Supplier Portal, where they give business details; this card only shows their status.
 */
(function () {
  'use strict';

  var COLOUR = { farmer: 'green', extension_officer: 'blue', supplier: 'grey' };
  var ASK = {
    farmer: {
      label: 'What do you farm, and where?',
      placeholder: 'e.g. Maize and cattle on 4 hectares in Mbizo 3, Kwekwe'
    },
    extension_officer: {
      label: 'Which office or organisation are you with, and what is your role?',
      placeholder: 'e.g. Agritex Kwekwe District, Extension Officer'
    }
  };
  var MIN = 15;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function box(inner, tone) {
    var tones = { ok: 'background:#e8f5e9;border:1px solid #a5d6a7', wait: 'background:#fff8e1;border:1px solid #ffe082', no: 'background:#fdecea;border:1px solid #ef9a9a', plain: 'background:#f5f5f5;border:1px solid #e0e0e0' };
    return '<div style="' + tones[tone || 'plain'] + ';border-radius:var(--radius,8px);padding:14px;margin-bottom:12px;">' + inner + '</div>';
  }

  function form(role) {
    var a = ASK[role];
    return '<div class="form-group">' +
             '<label class="form-label" for="tick-note">' + esc(a.label) + ' *</label>' +
             '<textarea id="tick-note" class="form-textarea" rows="3" maxlength="500" placeholder="' + esc(a.placeholder) + '"></textarea>' +
           '</div>' +
           '<button class="btn btn-primary btn-full" id="tick-send">Request my tick</button>';
  }

  async function mount(root, ctx) {
    var DB = ctx.DB, user = ctx.user, profile = ctx.profile || {}, role = ctx.role;
    var toast = (window.FCZ && window.FCZ.showToast) || function () {};
    root.style.display = 'block';

    // 1. Already has one (or is an admin / the founder)
    var kind = window.FCZ_BADGE ? FCZ_BADGE.kindFromDoc(profile, user.uid) : null;
    if (kind) {
      var text = {
        founder:  'You are the founder. The gold tick belongs to one account only.',
        admin:    'Admin accounts show the blue tick automatically.',
        officer:  'You have the blue tick. People can see you are a handpicked extension officer.',
        supplier: 'You have the grey tick. Buyers can see your business is verified.',
        farmer:   'You have the green tick. People can see you are a verified farmer.'
      }[kind];
      root.innerHTML = '<div style="display:flex;gap:12px;align-items:center;">' + FCZ_BADGE.html(kind, true) + '<p class="text-sm" style="margin:0;">' + esc(text) + '</p></div>';
      return;
    }
    if (role === 'administrator') { root.style.display = 'none'; return; }

    // 2. Where does my request stand?
    var req = null;
    try {
      var snap = await DB.collection('verificationRequests').doc(user.uid).get();
      if (snap.exists) req = snap.data();
    } catch (e) {
      root.innerHTML = '<p class="text-sm text-gray">Could not load your tick status. Try again later.</p>';
      return;
    }
    var colour = COLOUR[role] || 'green';
    var intro = '<p class="text-sm text-gray" style="margin-bottom:12px;">Ticks are not given automatically. Ask for the ' + esc(colour) + ' tick and the FarmConnectZW admin team will review your request.</p>';

    if (req && req.status === 'pending') {
      root.innerHTML = box('<strong>Request sent.</strong><p class="text-sm" style="margin:4px 0 0;">The admin team is reviewing it. You will see your tick here once it is approved.</p>', 'wait');
      return;
    }
    var notice = (req && req.status === 'rejected')
      ? box('<strong>Your last request was not approved.</strong><p class="text-sm" style="margin:4px 0 0;">You can send a new one with more detail.</p>', 'no')
      : '';

    // 3. Suppliers apply with business details in the Supplier Portal
    if (role === 'supplier') {
      root.innerHTML = intro + notice + '<a class="btn btn-primary btn-full" href="supplier-portal.html">Apply in the Supplier Portal</a>' +
        '<p class="text-sm text-gray" style="margin-top:8px;">Open the Verification tab and add your business details.</p>';
      return;
    }
    if (!ASK[role]) { root.style.display = 'none'; return; }

    // 4. Farmers and officers: a short note is enough
    root.innerHTML = intro + notice + form(role);
    var btn = root.querySelector('#tick-send'), note = root.querySelector('#tick-note');
    btn.addEventListener('click', async function () {
      var text = note.value.trim();
      if (text.length < MIN) { toast('Please add a little more detail (at least ' + MIN + ' characters).', 'warning'); return; }
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        await DB.collection('verificationRequests').doc(user.uid).set({
          userId: user.uid,
          userName: String(profile.name || user.displayName || '').slice(0, 100),
          role: role,
          location: String(profile.district || '').slice(0, 60),
          note: text.slice(0, 500),
          status: 'pending',
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        toast('Request sent. The admin team will review it.', 'success', 6000);
        await mount(root, ctx);
      } catch (e) {
        toast('Could not send your request: ' + e.message, 'error');
        btn.disabled = false; btn.textContent = 'Request my tick';
      }
    });
  }

  window.FCZ_TICK = { mount: mount };
})();
