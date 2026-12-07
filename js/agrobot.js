/* ============================================================================
   AgroBot — FarmConnectZW farming assistant widget
   Self-contained: injects its own CSS + DOM. Include once per page, after core.js:
     <script src="js/agrobot.js" defer></script>
   Public API:  AgroBot.open() · AgroBot.close() · AgroBot.toggle() · AgroBot.ask("text")
   Opt out on a page with <body data-no-agrobot>.
   ============================================================================ */
(function () {
  'use strict';
  if (window.AgroBot || !document.body || document.body.hasAttribute('data-no-agrobot')) return;

  var API            = (window.FCZ && FCZ.API_URL) || 'https://farmconnectzw.onrender.com';
  var MAX_STORED     = 40;      // messages kept per user on this device
  var MAX_HISTORY    = 6;       // turns sent to the server for context
  var MAX_CHARS      = 2000;    // matches the server limit
  var MAX_IMG_PX     = 1280;    // photos are shrunk before upload to save mobile data
  var TIMEOUT_MS     = 70000;   // Render's free tier can take ~50s to wake up
  var SLOW_NOTICE_MS = 8000;

  var state = { user: null, open: false, busy: false, msgs: [], image: null, mounted: false, unread: false, lastBlob: null };
  var el = {};                  // cached DOM nodes
  var abortCtl = null, slowTimer = null, recog = null, listening = false;

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function isMobileLayout() { return window.matchMedia('(max-width: 560px), (max-height: 520px)').matches; }
  // Verified badge: AgroBot is the official FarmConnect assistant. Same blue seal as js/badge.js, drawn inline
  // so the bot works on any page even if badge.js is not loaded.
  var VERIFIED = '<svg class="ab-vb" viewBox="0 0 100 100" role="img" aria-label="Verified: official FarmConnect assistant"><title>Verified: official FarmConnect assistant</title>' +
    '<defs><linearGradient id="ab-vb-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4FC3F7"/><stop offset="1" stop-color="#1E88E5"/></linearGradient></defs>' +
    '<path d="M50.00 3.00L51.82 3.61L53.52 5.21L55.06 7.23L56.50 8.94L58.00 9.79L59.71 9.58L61.69 8.54L63.88 7.27L66.07 6.44L67.99 6.58L69.44 7.84L70.40 9.97L71.05 12.42L71.72 14.55L72.78 15.91L74.44 16.37L76.67 16.17L79.18 15.84L81.51 15.91L83.23 16.77L84.09 18.49L84.16 20.82L83.83 23.33L83.63 25.56L84.09 27.22L85.45 28.28L87.58 28.95L90.03 29.60L92.16 30.56L93.42 32.01L93.56 33.93L92.73 36.12L91.46 38.31L90.42 40.29L90.21 42.00L91.06 43.50L92.77 44.94L94.79 46.48L96.39 48.18L97.00 50.00L96.39 51.82L94.79 53.52L92.77 55.06L91.06 56.50L90.21 58.00L90.42 59.71L91.46 61.69L92.73 63.88L93.56 66.07L93.42 67.99L92.16 69.44L90.03 70.40L87.58 71.05L85.45 71.72L84.09 72.78L83.63 74.44L83.83 76.67L84.16 79.18L84.09 81.51L83.23 83.23L81.51 84.09L79.18 84.16L76.67 83.83L74.44 83.63L72.78 84.09L71.72 85.45L71.05 87.58L70.40 90.03L69.44 92.16L67.99 93.42L66.07 93.56L63.88 92.73L61.69 91.46L59.71 90.42L58.00 90.21L56.50 91.06L55.06 92.77L53.52 94.79L51.82 96.39L50.00 97.00L48.18 96.39L46.48 94.79L44.94 92.77L43.50 91.06L42.00 90.21L40.29 90.42L38.31 91.46L36.12 92.73L33.93 93.56L32.01 93.42L30.56 92.16L29.60 90.03L28.95 87.58L28.28 85.45L27.22 84.09L25.56 83.63L23.33 83.83L20.82 84.16L18.49 84.09L16.77 83.23L15.91 81.51L15.84 79.18L16.17 76.67L16.37 74.44L15.91 72.78L14.55 71.72L12.42 71.05L9.97 70.40L7.84 69.44L6.58 67.99L6.44 66.07L7.27 63.88L8.54 61.69L9.58 59.71L9.79 58.00L8.94 56.50L7.23 55.06L5.21 53.52L3.61 51.82L3.00 50.00L3.61 48.18L5.21 46.48L7.23 44.94L8.94 43.50L9.79 42.00L9.58 40.29L8.54 38.31L7.27 36.12L6.44 33.93L6.58 32.01L7.84 30.56L9.97 29.60L12.42 28.95L14.55 28.28L15.91 27.22L16.37 25.56L16.17 23.33L15.84 20.82L15.91 18.49L16.77 16.77L18.49 15.91L20.82 15.84L23.33 16.17L25.56 16.37L27.22 15.91L28.28 14.55L28.95 12.42L29.60 9.97L30.56 7.84L32.01 6.58L33.93 6.44L36.12 7.27L38.31 8.54L40.29 9.58L42.00 9.79L43.50 8.94L44.94 7.23L46.48 5.21L48.18 3.61L50.00 3.00Z" fill="url(#ab-vb-g)" stroke="url(#ab-vb-g)" stroke-width="3" stroke-linejoin="round"/>' +
    '<path d="M29 52 L43.5 66 L72 36" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function storageKey() { return 'fcz_agrobot_v1_' + (state.user ? state.user.uid : 'anon'); }
  function pageName() { return (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '').slice(0, 40); }
  function toast(msg, type) { if (window.FCZ && FCZ.showToast) FCZ.showToast(msg, type || 'info'); }
  function roleKey() { try { return (window.FCZ && FCZ.getRole && FCZ.getRole()) || localStorage.getItem('fcz_role') || 'farmer'; } catch (e) { return 'farmer'; } }
  function firstName() {
    var n = (state.user && (state.user.displayName || '')) || '';
    return n.trim().split(/\s+/)[0] || '';
  }

  /* ---------- markdown → safe HTML ----------
     Everything is escaped first; only a fixed set of tags is ever produced.
     Handles: headings, bold, italic, inline + fenced code, bullet/numbered lists,
     tables (scroll sideways on small screens), quotes, rules, and http(s) links. */
  function inline(src) {
    var codes = [];
    var s = String(src).replace(/`([^`\n]+)`/g, function (_, c) { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
    s = esc(s);
    s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
         .replace(/__([^_\n]+?)__/g, '<strong>$1</strong>')
         .replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])/g, '$1<em>$2</em>')
         .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
         .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
    return s.replace(/\u0000(\d+)\u0000/g, function (_, i) { return '<code>' + esc(codes[+i]) + '</code>'; });
  }
  function splitRow(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
  }
  function md(text) {
    var lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    var out = [], i = 0, para = [];
    function flush() { if (para.length) { out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = []; } }
    while (i < lines.length) {
      var line = lines[i], m;
      if (/^\s*```/.test(line)) {                       // fenced code block
        flush(); var code = []; i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) { code.push(lines[i]); i++; }
        i++; out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>'); continue;
      }
      if (!line.trim()) { flush(); i++; continue; }
      if ((m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/))) { flush(); out.push('<p class="ab-h">' + inline(m[2]) + '</p>'); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); i++; continue; }
      if (/^\s*\|.*\|?\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
        flush();                                         // table
        var head = splitRow(line), body = []; i += 2;
        while (i < lines.length && /^\s*\|/.test(lines[i])) { body.push(splitRow(lines[i])); i++; }
        out.push('<div class="ab-tablewrap"><table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          body.map(function (r) { return '<tr>' + head.map(function (_, k) { return '<td>' + inline(r[k] || '') + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
        continue;
      }
      if (/^\s*>\s?/.test(line)) {                       // quote
        flush(); var q = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
        out.push('<blockquote>' + q.map(inline).join('<br>') + '</blockquote>'); continue;
      }
      if (/^\s*([-*•+])\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {   // lists
        flush(); var ordered = /^\s*\d+[.)]\s+/.test(line), items = [];
        while (i < lines.length && (ordered ? /^\s*\d+[.)]\s+/.test(lines[i]) : /^\s*([-*•+])\s+/.test(lines[i]))) {
          var item = lines[i].replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*([-*•+])\s+/, '');
          i++;
          while (i < lines.length && lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*•+]|\d+[.)])\s+/.test(lines[i])) { item += ' ' + lines[i].trim(); i++; }
          items.push('<li>' + inline(item) + '</li>');
        }
        out.push((ordered ? '<ol>' : '<ul>') + items.join('') + (ordered ? '</ol>' : '</ul>')); continue;
      }
      para.push(line); i++;
    }
    flush();
    return out.join('');
  }

  /* ---------- storage ---------- */
  function load() {
    try { state.msgs = JSON.parse(localStorage.getItem(storageKey()) || '[]').filter(function (m) { return m && typeof m.text === 'string'; }); }
    catch (e) { state.msgs = []; }
  }
  function save() {
    try { localStorage.setItem(storageKey(), JSON.stringify(state.msgs.filter(function (m) { return !m.error; }).slice(-MAX_STORED))); } catch (e) { /* storage full or blocked */ }
  }

  /* ---------- styles ---------- */
  var CSS = [
    '.ab-fab{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:900;width:56px;height:56px;border-radius:50%;border:0;padding:0;background:var(--green,#2D5A27);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 6px 20px rgba(26,54,23,.35),0 0 0 3px var(--gold,#D4A017);transition:transform .15s ease}',
    '.ab-fab:hover{transform:scale(1.05)}.ab-fab:active{transform:scale(.96)}',
    '.ab-fab.ab-raised{bottom:calc(92px + env(safe-area-inset-bottom,0px))}',
    '.ab-fab.ab-hidden{display:none}',
    '.ab-dot{position:absolute;top:2px;right:2px;width:13px;height:13px;border-radius:50%;background:var(--gold,#D4A017);border:2px solid #fff}',
    '.ab-panel{position:fixed;right:16px;bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:1100;width:min(400px,calc(100vw - 32px));height:min(620px,calc(100vh - 110px));height:min(620px,calc(100dvh - 110px));display:none;flex-direction:column;overflow:hidden;background:var(--surface,#fff);color:var(--text,#1a2018);border-radius:16px;border:1px solid var(--border,#e2e8df);box-shadow:0 12px 40px rgba(0,0,0,.18);font-family:var(--font-body,"DM Sans",system-ui,sans-serif);font-size:15px;line-height:1.5}',
    '.ab-panel.ab-open{display:flex}',
    '.ab-panel.ab-raised{bottom:calc(160px + env(safe-area-inset-bottom,0px))}',
    /* Phones and short/landscape screens: full-height sheet that tracks the VISIBLE viewport, so the keyboard never covers the input (Chrome keeps the layout viewport fixed when the keyboard opens) */
    '@media (max-width:560px),(max-height:520px){.ab-panel,.ab-panel.ab-raised{left:0;right:0;bottom:auto;top:var(--ab-top,0px);width:100%;max-width:none;height:100vh;height:100dvh;height:var(--ab-vh,100dvh);border-radius:0;border:0}}',
    'html.ab-lock,html.ab-lock body{overflow:hidden!important}',
    '.ab-head{display:flex;align-items:center;gap:10px;padding:10px 8px 10px 14px;padding-top:calc(10px + env(safe-area-inset-top,0px));background:var(--green-dark,#1a3617);color:#fff;flex:none}',
    '.ab-mark{width:34px;height:34px;border-radius:50%;background:var(--green,#2D5A27);box-shadow:0 0 0 2px var(--gold,#D4A017);display:flex;align-items:center;justify-content:center;flex:none}',
    '.ab-title{flex:1;min-width:0}.ab-title b{display:block;font-family:var(--font-head,"Outfit",system-ui,sans-serif);font-size:16px;font-weight:600;line-height:1.2}',
    '.ab-vb{width:16px;height:16px;margin-left:5px;vertical-align:-3px;display:inline-block}',
    '.ab-title span{display:block;font-size:12px;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ab-iconbtn{background:transparent;border:0;color:inherit;width:44px;height:44px;border-radius:10px;display:flex;align-items:center;justify-content:center;cursor:pointer;flex:none}',
    '.ab-iconbtn:hover{background:rgba(255,255,255,.12)}',
    '.ab-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:14px 12px;background:var(--bg,#f4f6f3);display:flex;flex-direction:column;gap:10px}',
    '.ab-row{display:flex;flex-direction:column;max-width:92%}.ab-row.ab-user{align-self:flex-end;align-items:flex-end}.ab-row.ab-bot{align-self:flex-start;align-items:flex-start}',
    '.ab-bubble{padding:9px 13px;border-radius:14px;word-wrap:break-word;overflow-wrap:anywhere;max-width:100%}',
    '.ab-user .ab-bubble{background:var(--green,#2D5A27);color:#fff;border-bottom-right-radius:4px;white-space:pre-wrap}',
    '.ab-bot .ab-bubble{background:var(--surface,#fff);border:1px solid var(--border,#e2e8df);border-bottom-left-radius:4px}',
    '.ab-bot .ab-bubble.ab-err{background:var(--danger-light,#fdecea);border-color:#f3c0ba;color:#7a1f15}',
    '.ab-bubble img.ab-photo{display:block;max-width:100%;max-height:180px;border-radius:8px;margin-bottom:6px}',
    '.ab-md p{margin:0 0 .6em}.ab-md>:last-child{margin-bottom:0}',
    '.ab-md .ab-h{font-family:var(--font-head,"Outfit",system-ui,sans-serif);font-weight:600;color:var(--green-dark,#1a3617);margin:.5em 0 .3em}',
    '.ab-md ul,.ab-md ol{margin:0 0 .6em;padding-left:1.3em}.ab-md li{margin:.15em 0}',
    '.ab-md code{background:var(--green-muted,#e8f2e7);padding:1px 5px;border-radius:4px;font-size:.9em}',
    '.ab-md pre{background:#1d2a1b;color:#e8f2e7;padding:10px;border-radius:8px;overflow-x:auto;margin:0 0 .6em;font-size:.85em}.ab-md pre code{background:none;padding:0;color:inherit}',
    '.ab-md blockquote{margin:0 0 .6em;padding:2px 10px;border-left:3px solid var(--gold,#D4A017);color:#4a5a47}',
    '.ab-md hr{border:0;border-top:1px solid var(--border,#e2e8df);margin:.7em 0}',
    '.ab-md a{color:var(--info,#1565c0);text-decoration:underline}',
    '.ab-tablewrap{overflow-x:auto;margin:0 0 .6em;-webkit-overflow-scrolling:touch}.ab-md table{border-collapse:collapse;font-size:.88em;min-width:100%}',
    '.ab-md th,.ab-md td{border:1px solid var(--border,#e2e8df);padding:4px 8px;text-align:left;white-space:nowrap}.ab-md th{background:var(--green-muted,#e8f2e7)}',
    '.ab-tools{display:flex;gap:4px;margin-top:3px}',
    '.ab-src{font-size:12px;color:#5b6b58;margin-top:4px;line-height:1.5}.ab-src a{color:inherit;text-decoration:underline}',
    '.ab-sugg{border:0;width:100%;height:44px;margin-top:4px;background:transparent}',
    '.ab-link{background:none;border:0;padding:6px 8px;color:#5b6b58;font:inherit;font-size:12.5px;cursor:pointer;border-radius:6px;min-height:32px}.ab-link:hover{background:rgba(0,0,0,.06);color:var(--green-dark,#1a3617)}',
    '.ab-retry{background:var(--green,#2D5A27);color:#fff;border:0;border-radius:8px;padding:8px 14px;font:inherit;font-weight:600;cursor:pointer;margin-top:8px;min-height:36px}',
    '.ab-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px}',
    '.ab-chip{background:var(--surface,#fff);border:1px solid var(--border-dark,#c8d4c5);color:var(--green-dark,#1a3617);border-radius:999px;padding:8px 13px;font:inherit;font-size:14px;cursor:pointer;min-height:38px;text-align:left}.ab-chip:hover{background:var(--green-muted,#e8f2e7)}',
    '.ab-typing{display:inline-flex;align-items:center;gap:4px;min-height:20px}.ab-typing i{width:7px;height:7px;border-radius:50%;background:var(--green-light,#3d7a35);opacity:.35;animation:ab-bounce 1.2s infinite ease-in-out}',
    '.ab-typing i:nth-child(2){animation-delay:.15s}.ab-typing i:nth-child(3){animation-delay:.3s}',
    '@keyframes ab-bounce{0%,80%,100%{opacity:.3;transform:translateY(0)}40%{opacity:1;transform:translateY(-4px)}}',
    '.ab-slow{font-size:13px;color:#5b6b58;margin-left:8px}',
    '.ab-foot{flex:none;background:var(--surface,#fff);border-top:1px solid var(--border,#e2e8df);padding:8px 10px;padding-bottom:calc(8px + env(safe-area-inset-bottom,0px))}',
    '.ab-preview{display:none;align-items:center;gap:8px;margin-bottom:8px}.ab-preview.ab-on{display:flex}',
    '.ab-preview img{width:52px;height:52px;object-fit:cover;border-radius:8px;border:1px solid var(--border,#e2e8df)}',
    '.ab-compose{display:flex;align-items:flex-end;gap:6px}',
    '.ab-input{flex:1;min-width:0;resize:none;border:1.5px solid var(--border-dark,#c8d4c5);border-radius:12px;padding:10px 12px;font:inherit;font-size:16px;line-height:1.4;max-height:112px;background:var(--surface,#fff);color:inherit;outline:none}',
    '.ab-input:focus{border-color:var(--green,#2D5A27);box-shadow:0 0 0 3px rgba(45,90,39,.15)}',
    '.ab-btn{flex:none;width:44px;height:44px;border-radius:50%;border:0;background:transparent;color:var(--green-dark,#1a3617);display:flex;align-items:center;justify-content:center;cursor:pointer}',
    '.ab-btn:hover{background:var(--green-muted,#e8f2e7)}.ab-btn.ab-on{background:var(--danger-light,#fdecea);color:var(--danger,#c0392b)}',
    '.ab-send{background:var(--green,#2D5A27);color:#fff}.ab-send:hover{background:var(--green-light,#3d7a35)}.ab-send:disabled{background:var(--border-dark,#c8d4c5);cursor:not-allowed}',
    '.ab-note{font-size:11.5px;color:#6b7a68;text-align:center;margin:6px 4px 0}',
    '.ab-fab:focus-visible,.ab-iconbtn:focus-visible,.ab-btn:focus-visible,.ab-chip:focus-visible,.ab-link:focus-visible,.ab-retry:focus-visible{outline:3px solid var(--gold,#D4A017);outline-offset:2px}',
    '.ab-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
    '@media (prefers-reduced-motion:reduce){.ab-fab{transition:none}.ab-typing i{animation:none;opacity:.7}}'
  ].join('\n');

  var ICON = {
    sprout: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21v-9"/><path d="M12 12c0-4 3-7 8-7 0 4-3 7-8 7z"/><path d="M12 14c0-3-2.5-5.500-7-5.500 0 3.500 2.500 5.500 7 5.500z"/></svg>',
    close:  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    trash:  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    photo:  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/></svg>',
    mic:    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    send:   '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l14-7-5 15-3-6z"/></svg>'
  };

  var CHIPS = {
    farmer: ['What should I plant this month?', 'What are today’s maize prices?', 'How do I control fall armyworm?', 'How can I keep my cattle healthy?'],
    extension_officer: ['Common pests to warn farmers about now', 'How do I advise on conservation farming?', 'Signs of foot-and-mouth to report', 'Best practice for a farmer field day'],
    supplier: ['Which inputs sell best this season?', 'How should I price fertiliser for farmers?', 'How do I describe a product so it sells?', 'What do farmers need before planting?'],
    administrator: ['Summarise what farmers are asking about', 'Ideas to get more farmers active', 'How do extension officers help farmers?', 'What are good farm-data indicators?']
  };

  /* ---------- DOM ---------- */
  function mount() {
    if (state.mounted) return;
    state.mounted = true;
    var style = document.createElement('style'); style.id = 'agrobot-css'; style.textContent = CSS; document.head.appendChild(style);

    var raised = !!document.querySelector('.cart-fab') || /messages(\.html)?$/.test(location.pathname);

    var fab = document.createElement('button');
    fab.className = 'ab-fab' + (raised ? ' ab-raised' : ''); fab.type = 'button';
    fab.setAttribute('aria-label', 'Ask AgroBot'); fab.setAttribute('aria-haspopup', 'dialog'); fab.setAttribute('aria-expanded', 'false');
    fab.innerHTML = ICON.sprout + '<span class="ab-dot" hidden></span>';

    var panel = document.createElement('section');
    panel.className = 'ab-panel' + (raised ? ' ab-raised' : ''); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'AgroBot farming assistant');
    panel.innerHTML =
      '<header class="ab-head"><div class="ab-mark">' + ICON.sprout.replace('width="26" height="26"', 'width="20" height="20"') + '</div>' +
      '<div class="ab-title"><b>AgroBot' + VERIFIED + '</b><span>Farming help for Zimbabwe</span></div>' +
      '<button type="button" class="ab-iconbtn" data-act="clear" aria-label="Clear conversation">' + ICON.trash + '</button>' +
      '<button type="button" class="ab-iconbtn" data-act="close" aria-label="Close AgroBot">' + ICON.close + '</button></header>' +
      '<div class="ab-body" role="log" aria-live="polite" aria-relevant="additions"></div>' +
      '<div class="ab-foot"><div class="ab-preview"><img alt="Photo to send"><button type="button" class="ab-link" data-act="rmimg">Remove photo</button></div>' +
      '<div class="ab-compose">' +
      '<button type="button" class="ab-btn" data-act="photo" aria-label="Attach a photo">' + ICON.photo + '</button>' +
      '<textarea class="ab-input" rows="1" maxlength="' + MAX_CHARS + '" placeholder="Ask about crops, livestock, prices…" aria-label="Message AgroBot"></textarea>' +
      '<button type="button" class="ab-btn" data-act="mic" aria-label="Speak your question" hidden>' + ICON.mic + '</button>' +
      '<button type="button" class="ab-btn ab-send" data-act="send" aria-label="Send message">' + ICON.send + '</button></div>' +
      '<input type="file" accept="image/*" hidden>' +
      '<p class="ab-note">AgroBot can make mistakes. For animal disease outbreaks, contact Agritex or a vet.</p></div>';

    document.body.appendChild(fab); document.body.appendChild(panel);
    el = { fab: fab, dot: $('.ab-dot', fab), panel: panel, body: $('.ab-body', panel), input: $('.ab-input', panel), send: $('[data-act=send]', panel),
           mic: $('[data-act=mic]', panel), file: $('input[type=file]', panel), preview: $('.ab-preview', panel), previewImg: $('.ab-preview img', panel) };

    fab.addEventListener('click', toggle);
    panel.addEventListener('click', onPanelClick);
    el.input.addEventListener('input', autoGrow);
    el.input.addEventListener('keydown', function (e) {
      // Desktop: Enter sends, Shift+Enter = new line. Touch keyboards: Enter always inserts a new line.
      if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); submit(); }
    });
    el.file.addEventListener('change', onFilePicked);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.open) close(); });
    window.addEventListener('popstate', function () { if (state.open && !(history.state && history.state.agrobot)) close(true); });
    if (window.visualViewport) {
      visualViewport.addEventListener('resize', syncViewport); visualViewport.addEventListener('scroll', syncViewport);
    }
    window.addEventListener('orientationchange', function () { setTimeout(syncViewport, 250); });

    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) { el.mic.hidden = false; recog = new SR(); recog.lang = 'en-ZA'; recog.interimResults = false; recog.continuous = false;
      recog.onresult = function (ev) { var t = ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : ''; if (t) { el.input.value = (el.input.value ? el.input.value + ' ' : '') + t; autoGrow(); } };
      recog.onend = function () { setListening(false); };
      recog.onerror = function (ev) { setListening(false); if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') toast('Allow microphone access in your browser settings to use voice.', 'error'); };
    }
    render();
  }

  function unmount() {
    if (!state.mounted) return;
    ['fab', 'panel'].forEach(function (k) { if (el[k] && el[k].parentNode) el[k].parentNode.removeChild(el[k]); });
    var s = document.getElementById('agrobot-css'); if (s) s.remove();
    document.documentElement.classList.remove('ab-lock');
    state.mounted = false; state.open = false; state.msgs = []; el = {};
  }

  /* ---------- viewport (keyboard-safe sizing) ---------- */
  function syncViewport() {
    if (!state.mounted || !el.panel) return;
    var vv = window.visualViewport;
    if (vv && isMobileLayout()) {
      el.panel.style.setProperty('--ab-vh', Math.round(vv.height) + 'px');
      el.panel.style.setProperty('--ab-top', Math.round(vv.offsetTop) + 'px');
    } else { el.panel.style.removeProperty('--ab-vh'); el.panel.style.removeProperty('--ab-top'); }
    if (state.open) scrollDown(false);
  }

  /* ---------- open / close ---------- */
  function open() {
    if (!state.mounted || state.open) return;
    state.open = true; state.unread = false; el.dot.hidden = true;
    el.panel.classList.add('ab-open'); el.fab.classList.add('ab-hidden'); el.fab.setAttribute('aria-expanded', 'true');
    var mobile = isMobileLayout();
    document.documentElement.classList.toggle('ab-lock', mobile);
    if (mobile) { try { history.pushState({ agrobot: 1 }, ''); } catch (e) {} }   // Android back button closes the bot, not the page
    syncViewport(); scrollDown(true);
    if (!mobile) el.input.focus();                                                 // on phones, don't pop the keyboard up uninvited
  }
  function close(fromPop) {
    if (!state.open) return;
    state.open = false; stopListening();
    el.panel.classList.remove('ab-open'); el.fab.classList.remove('ab-hidden'); el.fab.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('ab-lock');
    if (!fromPop && history.state && history.state.agrobot) { try { history.back(); } catch (e) {} }
    el.fab.focus({ preventScroll: true });
  }
  function toggle() { state.open ? close() : open(); }

  /* ---------- rendering ---------- */
  function greeting() {
    var n = firstName();
    return 'Mhoroi' + (n ? ' ' + n : '') + '! I’m AgroBot. Ask me about crops, livestock, pests or soil. You can also send a photo of a sick plant or animal.';
  }
  /* Web-search answers: show where the information came from, plus Google's search suggestions
     (Google requires them with grounded answers). The suggestions are Google's own HTML, so they
     go in a sandboxed iframe with no scripts and no access to this page. */
  function groundingHtml(m) {
    var h = '';
    var src = (m.sources || []).filter(function (x) { return x && typeof x.url === 'string' && /^https:\/\//.test(x.url); });
    if (src.length) {
      h += '<div class="ab-src"><span>Sources:</span> ' + src.map(function (x) {
        return '<a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title || 'Source') + '</a>';
      }).join(' · ') + '</div>';
    }
    if (m.suggest) {
      h += '<iframe class="ab-sugg" title="Google Search suggestions" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" srcdoc="' + esc(m.suggest) + '"></iframe>';
    }
    return h;
  }
  function render() {
    if (!el.body) return;
    var html = '<div class="ab-row ab-bot"><div class="ab-bubble ab-md"><p>' + esc(greeting()) + '</p></div></div>';
    if (!state.msgs.length) {
      var chips = CHIPS[roleKey()] || CHIPS.farmer;
      html += '<div class="ab-chips">' + chips.map(function (c) { return '<button type="button" class="ab-chip" data-chip="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div>';
    }
    state.msgs.forEach(function (m, idx) {
      if (m.role === 'user') {
        html += '<div class="ab-row ab-user"><div class="ab-bubble">' + (m.hadImage ? '<span class="ab-sr">Photo attached. </span>' + ICON.photo.replace('width="22" height="22"', 'width="15" height="15" style="vertical-align:-2px"') + ' ' : '') + esc(m.text) + '</div></div>';
      } else if (m.error) {
        html += '<div class="ab-row ab-bot"><div class="ab-bubble ab-err" role="alert">' + esc(m.text) + '<br><button type="button" class="ab-retry" data-act="retry">Try again</button></div></div>';
      } else {
        html += '<div class="ab-row ab-bot"><div class="ab-bubble ab-md">' + md(m.text) + '</div>' + groundingHtml(m) +
                '<div class="ab-tools"><button type="button" class="ab-link" data-copy="' + idx + '">Copy</button></div></div>';
      }
    });
    if (state.busy) {
      html += '<div class="ab-row ab-bot"><div class="ab-bubble"><span class="ab-typing" role="status" aria-label="AgroBot is typing"><i></i><i></i><i></i></span><span class="ab-slow" hidden></span></div></div>';
    }
    el.body.innerHTML = html;
    el.send.disabled = state.busy;
  }
  function scrollDown(force) {
    if (!el.body) return;
    var near = el.body.scrollHeight - el.body.scrollTop - el.body.clientHeight < 140;
    if (force || near) el.body.scrollTop = el.body.scrollHeight;
  }
  function autoGrow() { el.input.style.height = 'auto'; el.input.style.height = Math.min(el.input.scrollHeight, 112) + 'px'; }

  /* ---------- events ---------- */
  function onPanelClick(e) {
    var t = e.target.closest('[data-act],[data-chip],[data-copy]'); if (!t) return;
    if (t.dataset.chip) { submit(t.dataset.chip); return; }
    if (t.dataset.copy != null) { copyText(state.msgs[+t.dataset.copy]); return; }
    switch (t.dataset.act) {
      case 'close': close(); break;
      case 'send': submit(); break;
      case 'photo': el.file.click(); break;
      case 'rmimg': setImage(null); break;
      case 'mic': listening ? stopListening() : startListening(); break;
      case 'retry': retry(); break;
      case 'clear': clearChat(); break;
    }
  }
  function copyText(m) {
    if (!m) return;
    var done = function () { toast('Copied', 'success'); };
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(m.text).then(done, fallback); } else fallback();
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = m.text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta);
      ta.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Couldn’t copy. Select the text and copy it manually.', 'error'); } ta.remove();
    }
  }
  function clearChat() {
    if (!state.msgs.length) return;
    if (!window.confirm('Clear this conversation from this device?')) return;
    if (abortCtl) abortCtl.abort();
    state.msgs = []; state.busy = false; save(); setImage(null); render();
  }
  function setListening(on) { listening = on; if (el.mic) { el.mic.classList.toggle('ab-on', on); el.mic.setAttribute('aria-label', on ? 'Stop listening' : 'Speak your question'); } }
  function startListening() { if (!recog) return; try { recog.start(); setListening(true); } catch (e) { setListening(false); } }
  function stopListening() { if (recog && listening) { try { recog.stop(); } catch (e) {} } setListening(false); }

  /* ---------- photo handling (shrunk client-side to save data) ---------- */
  function onFilePicked() {
    var f = el.file.files && el.file.files[0]; el.file.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type)) { toast('Please choose a photo (JPG or PNG).', 'error'); return; }
    shrink(f).then(function (blob) { setImage(blob); }, function () {
      if (f.size <= 4 * 1024 * 1024) setImage(f); else toast('That photo is too large. Try a smaller one.', 'error');
    });
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, MAX_IMG_PX / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error('encode')); }, 'image/jpeg', 0.8);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }
  function setImage(blob) {
    if (state.image && state.image.url) URL.revokeObjectURL(state.image.url);
    state.image = blob ? { blob: blob, url: URL.createObjectURL(blob) } : null;
    el.preview.classList.toggle('ab-on', !!blob);
    if (blob) el.previewImg.src = state.image.url; else el.previewImg.removeAttribute('src');
  }

  /* ---------- sending ---------- */
  function submit(text) {
    if (state.busy) return;
    var t = (text != null ? text : el.input.value).trim();
    if (!t && !state.image) return;
    if (!t) t = 'What can you tell me about this photo?';
    if (t.length > MAX_CHARS) { toast('Message is too long. Keep it under ' + MAX_CHARS + ' characters.', 'error'); return; }
    state.msgs.push({ role: 'user', text: t, ts: Date.now(), hadImage: !!state.image });
    state.lastBlob = state.image ? state.image.blob : null;
    el.input.value = ''; autoGrow(); setImage(null); save();
    request();
  }
  function retry() {
    state.msgs = state.msgs.filter(function (m) { return !m.error; });
    if (!state.msgs.length || state.msgs[state.msgs.length - 1].role !== 'user') return;
    request();
  }
  function history_() {
    var real = state.msgs.filter(function (m) { return !m.error; });
    real.pop();                                                        // the message being sent now
    return real.slice(-MAX_HISTORY).map(function (m) { return { role: m.role === 'bot' ? 'model' : 'user', text: m.text }; });
  }

  function request(attempt) {
    attempt = attempt || 0;
    if (!navigator.onLine) { fail('You’re offline. Reconnect to mobile data or Wi-Fi, then try again.'); return; }
    var last = state.msgs[state.msgs.length - 1];
    state.busy = true; render(); scrollDown(true);
    abortCtl = new AbortController();
    var timeout = setTimeout(function () { abortCtl.abort(); }, TIMEOUT_MS);
    slowTimer = setTimeout(function () { var s = $('.ab-slow', el.body); if (s) { s.hidden = false; s.textContent = 'Waking up the server. This can take up to a minute.'; } }, SLOW_NOTICE_MS);

    state.user.getIdToken(attempt > 0).then(function (token) {
      var fd = new FormData();
      fd.append('message', last.text);
      fd.append('history', JSON.stringify(history_()));
      fd.append('page', pageName());
      if (state.lastBlob) fd.append('image', state.lastBlob, 'photo.jpg');
      return fetch(API + '/api/chat', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: fd, signal: abortCtl.signal });
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { res: res, data: data }; });
    }).then(function (r) {
      clearTimeout(timeout); clearTimeout(slowTimer);
      if (r.res.status === 401 && attempt === 0) { return request(1); }            // token expired: refresh once
      if (!r.res.ok || !r.data.reply) { fail(friendlyError(r.res.status, r.data && r.data.error)); return; }
      state.busy = false; state.lastBlob = null;
      state.msgs.push({ role: 'bot', text: r.data.reply, sources: Array.isArray(r.data.sources) ? r.data.sources : undefined, suggest: typeof r.data.searchSuggestions === 'string' ? r.data.searchSuggestions : undefined, ts: Date.now() }); save(); render();
      if (state.open) scrollDown(true); else { state.unread = true; el.dot.hidden = false; }
    }).catch(function (err) {
      clearTimeout(timeout); clearTimeout(slowTimer);
      fail(err && err.name === 'AbortError'
        ? 'AgroBot took too long to answer. Check your connection and try again.'
        : 'Couldn’t reach AgroBot. Check your connection and try again.');
    });
  }
  function friendlyError(status, serverMsg) {
    if (status === 429) return 'You’re sending messages too fast. Wait a minute, then try again.';
    if (status === 401 || status === 403) return 'Your session has expired. Sign in again to keep chatting.';
    if (status === 503) return 'AgroBot isn’t available right now. Try again later.';
    if (status === 504) return 'AgroBot took too long to answer. Try again.';
    if (status === 413 || status === 400) return serverMsg || 'That message couldn’t be sent. Shorten it or use a different photo.';
    return 'Something went wrong on our side. Try again in a moment.';
  }
  function fail(text) {
    state.busy = false;
    state.msgs.push({ role: 'bot', text: text, error: true, ts: Date.now() });
    render(); if (state.open) scrollDown(true);
  }

  /* ---------- boot ---------- */
  function start() {
    var auth = window.FCZ && FCZ.Auth;
    if (!auth) return;                                                 // core.js not loaded: nothing to attach to
    auth.onAuthStateChanged(function (user) {
      if (user) { state.user = user; if (!state.mounted) { mount(); } load(); render(); }
      else { state.user = null; unmount(); }
    });
  }

  window.AgroBot = {
    open: open, close: function () { close(); }, toggle: toggle,
    ask: function (q) { if (!state.mounted) return; open(); submit(String(q || '')); },
    _md: md      // exposed for tests
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
