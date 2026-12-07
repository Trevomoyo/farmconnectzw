/**
 * FarmConnectZW — Order tracking helpers (shared by marketplace.html and supplier-portal.html)
 *
 * Fulfilment flow (the field is `fulfilmentStatus`; the old `status` field stays the PAYMENT state):
 *
 *   delivery orders:    placed -> pending -> confirmed -> dispatched -> delivered
 *   collection orders:  placed -> pending -> confirmed -> collected
 *   either:             cancelled (by the seller, until the order is dispatched / collected)
 *
 * These rules are enforced for real in firestore.rules (validNext). The checks below only decide
 * which buttons to show; a tampered client still cannot skip or reverse a step.
 */
(function () {
  'use strict';

  var META = {
    placed:     { label: 'Placed',     badge: 'badge-neutral', icon: 'shopping-bag',   buyer: 'Your order has been sent to the seller.',            seller: 'New order. Review it and mark it Pending when you start on it.' },
    pending:    { label: 'Pending',    badge: 'badge-warning', icon: 'hourglass',      buyer: 'The seller has seen your order and is getting it ready.', seller: 'Confirm once payment/arrangements are agreed.' },
    confirmed:  { label: 'Confirmed',  badge: 'badge-info',    icon: 'circle-check',   buyer: 'The seller has confirmed your order.',               seller: 'Dispatch it, or hand it over when the buyer collects.' },
    dispatched: { label: 'Dispatched', badge: 'badge-info',    icon: 'truck',          buyer: 'Your order is on its way.',                          seller: 'Mark Delivered once the buyer has received it.' },
    delivered:  { label: 'Delivered',  badge: 'badge-success', icon: 'package',        buyer: 'Your order has been delivered.',                     seller: 'Completed.' },
    collected:  { label: 'Collected',  badge: 'badge-success', icon: 'package',        buyer: 'You have collected your order.',                     seller: 'Completed.' },
    cancelled:  { label: 'Cancelled',  badge: 'badge-danger',  icon: 'x',              buyer: 'This order was cancelled by the seller.',            seller: 'Cancelled.' }
  };

  function isCollection(order) { return (order && order.deliveryMethod) !== 'delivery'; }

  /** The steps a given order moves through, in order. */
  function flow(order) {
    return isCollection(order)
      ? ['placed', 'pending', 'confirmed', 'collected']
      : ['placed', 'pending', 'confirmed', 'dispatched', 'delivered'];
  }

  /** Current fulfilment status. Orders made before tracking existed have no field: show them as Placed
   *  (or as finished if the old status field already said so). */
  function current(order) {
    if (order && order.fulfilmentStatus && META[order.fulfilmentStatus]) return order.fulfilmentStatus;
    var legacy = order && order.status;
    return (legacy === 'delivered' || legacy === 'cancelled') ? legacy : 'placed';
  }

  /** The single next step the seller may take, or null when the order is finished. */
  function next(order) {
    var f = flow(order), i = f.indexOf(current(order));
    return (i >= 0 && i < f.length - 1) ? f[i + 1] : null;
  }

  /** Seller may cancel until the goods have left (dispatched) or been handed over. */
  function canCancel(order) {
    var c = current(order);
    return c === 'placed' || c === 'pending' || c === 'confirmed';
  }

  function isFinished(order) {
    var c = current(order);
    return c === 'delivered' || c === 'collected' || c === 'cancelled';
  }

  /** Label for the seller's "move forward" button. */
  function actionLabel(to) {
    return { pending: 'Mark as Pending', confirmed: 'Confirm Order', dispatched: 'Mark as Dispatched', delivered: 'Mark as Delivered', collected: 'Mark as Collected' }[to] || ('Mark as ' + (META[to] ? META[to].label : to));
  }

  // Tracking code: FC-XXXX-XXXX from a 31-letter alphabet with no look-alikes (no 0/O, 1/I).
  // Generated with the browser's cryptographic RNG, so it cannot be guessed or counted up.
  // The code is a reference to quote to the seller. Access is decided by Firestore rules (buyer / seller
  // of that order only), so knowing a code never exposes anybody's order.
  // 24 letters (no I, O) + digits 2-9 = 32 characters, so 32^8 (about 1.1 trillion) possible codes.
  // CODE_RE must match the `matches(...)` pattern in firestore.rules.
  var ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var CODE_RE = /^FC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

  function genCode() {
    var out = '', buf = new Uint8Array(8), limit = 256 - (256 % ALPHABET.length);
    for (var n = 0; n < 8;) {
      crypto.getRandomValues(buf);
      for (var k = 0; k < buf.length && n < 8; k++) {
        if (buf[k] >= limit) continue;           // reject, so every character is equally likely
        out += ALPHABET[buf[k] % ALPHABET.length];
        if (++n === 4) out += '-';
      }
    }
    return 'FC-' + out;
  }

  function isValidCode(code) { return CODE_RE.test(String(code || '')); }

  /** Normalise what a person typed ("fc 7k2m 9q4x") into FC-7K2M-9Q4X. */
  function normaliseCode(raw) {
    var s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s.indexOf('FC') === 0) s = s.slice(2);
    return s.length === 8 ? 'FC-' + s.slice(0, 4) + '-' + s.slice(4) : String(raw || '').trim().toUpperCase();
  }

  window.FCZ_ORDERS = {
    META: META, flow: flow, current: current, next: next, canCancel: canCancel, isFinished: isFinished,
    isCollection: isCollection, actionLabel: actionLabel, genCode: genCode, isValidCode: isValidCode, normaliseCode: normaliseCode
  };
})();
