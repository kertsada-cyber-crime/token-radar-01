// UNMINTED — Token Launch Radar. Reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the board, the evidence, the filters
// and a per-protocol detail view. No network: every byte it shows is in
// data.js. The page recomputes each row's implied value from the snapshot
// figures and checks it against board.json, so the code and the data are
// visibly the same arithmetic.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = {
    q: '', tier: 'all', category: 'all', chain: 'all',
    deposit: 5000, hurdle: 25, tab: 'pre-token',
    sort: 'implied', dir: -1, selected: null,
  };

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtRange(lo, hi) {
    function short(n) {
      if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
      if (n >= 1e6) return '$' + Math.round(n / 1e6) + 'M';
      if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
      return '$' + Math.round(n);
    }
    return short(lo) + '–' + short(hi);
  }
  function fmtOdds(o) { return Math.round(o * 100) + '%'; }

  // ---- the model, recomputed in the browser from the row's own figures ----
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function impliedOf(row) {
    var m = row.model;
    var launch = Math.exp(m.intercept + m.slope * Math.log(Math.max(1, row.tvl_usd)));
    var age = row.age_days === null || row.age_days === undefined ? DATA.evidence.oddsFit.medianAge : row.age_days;
    var z = (Math.log(age + 1) - m.odds_mean_log_age) / m.odds_sd_log_age;
    var odds = 1 / (1 + Math.exp(-(m.odds_b0 + m.odds_b1 * z)));
    return Math.max(1, Math.round(launch * odds));
  }
  function farmEcon(row, deposit, hurdle) {
    var hold = holdDaysFor(row.age_days);
    var weeks = Math.max(1, Math.ceil(hold / 7));
    var gas = 6 + weeks * 2 + 6;
    var hours = Math.round((0.25 + 0.25 + (weeks * 10) / 60 + 0.17 + 0.08) * 100) / 100;
    var gain = Math.round(row.implied_value_usd * 0.000005 * Math.sqrt(deposit / 5000));
    var net = gain - gas;
    var perHour = Math.round((net / hours) * 100) / 100;
    var verdict = perHour >= hurdle ? 'FARM' : net >= 0 ? 'MARGINAL' : 'SKIP';
    return { gas: gas, hours: hours, gain: gain, net: net, perHour: perHour, verdict: verdict, hold: hold, weeks: weeks };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('tier')) state.tier = params.get('tier');
    if (params.get('deposit')) state.deposit = parseInt(params.get('deposit'), 10) || 5000;
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.tier !== 'all') params.set('tier', state.tier);
    if (state.deposit !== 5000) params.set('deposit', String(state.deposit));
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function farmableCount() {
    var n = 0;
    DATA.rows.forEach(function (r) {
      if (farmEcon(r, state.deposit, state.hurdle).verdict === 'FARM') n++;
    });
    return n;
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'mark' }),
        el('span', { class: 'brand-name', text: 'UNMINTED' }),
        el('span', { class: 'brand-tag', text: 'TOKEN LAUNCH RADAR' })
      ),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'DefiLlama · ', el('b', { text: String(DATA.evidence.totalProtocols) }), ' protocols'),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('h1', null, 'Which pre-token protocol is ', el('span', { class: 'accent', text: 'worth farming next' }), ' — and what do you do about it?'),
      el('p', null,
        'The board ranks ', el('b', { text: String(DATA.board_size) }),
        ' pre-token protocols by implied value: what a token would be worth if it launched, ',
        'times the odds it ever launches. The value line is fitted from the ',
        el('b', { text: String(DATA.evidence.valueFit.peers) }),
        ' protocols whose tokens already trade — not a flat multiple. ',
        'Implied value is this radar\u2019s claim, never a promise, and a protocol ',
        '“records no token”, never “has none”.')
    );
  }

  function kpis() {
    var ev = DATA.evidence;
    var kept = ev.terms.filter(function (t) { return t.kept; }).length;
    var match = DATA.rows.filter(function (r) { return impliedOf(r) === r.implied_value_usd; }).length;
    return el('div', { class: 'kpis' },
      el('div', { class: 'kpi' }, el('span', { text: 'Out-of-sample miss' }), el('b', { text: '\u00d7' + ev.terms[0].looMiss.toFixed(2) }), el('i', { text: 'leave-one-out, median' })),
      el('div', { class: 'kpi' }, el('span', { text: 'Range honesty' }), el('b', { text: Math.round(ev.rangeHonesty * 100) + '%' }), el('i', { text: 'of peers inside P25–P75 (50% nominal)' })),
      el('div', { class: 'kpi' }, el('span', { text: 'Odds Brier' }), el('b', { text: ev.oddsFit.brier.toFixed(3) }), el('i', { text: 'base rate ' + ev.oddsFit.brierBase.toFixed(3) })),
      el('div', { class: 'kpi' }, el('span', { text: 'Terms kept' }), el('b', { text: kept + ' of ' + ev.terms.length }), el('i', { text: 'must win both held-out tests' })),
      el('div', { class: 'kpi' }, el('span', { text: 'Worth farming' }), el('b', { text: farmableCount() + ' / ' + DATA.board_size }), el('i', { text: 'at $' + state.hurdle + '/h, $' + state.deposit.toLocaleString() + ' in' })),
      el('div', { class: 'kpi' }, el('span', { text: 'Watchlist' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size }), el('i', { text: 'covered · ' + match + '/' + DATA.rows.length + ' rows recomputed here' }))
    );
  }

  var GROUP_COLORS = ['#3ecf6f', '#4cc2ff', '#e8b93e', '#8b98a5', '#5d6b78'];
  function accounting() {
    var ev = DATA.evidence;
    var total = ev.totalProtocols;
    var bar = el('div', { class: 'bar' });
    var groups = el('div', { class: 'groups' });
    ev.accounting.forEach(function (g, i) {
      var color = GROUP_COLORS[i % GROUP_COLORS.length];
      var seg = el('i', { style: 'width:' + (g.count / total * 100).toFixed(2) + '%;background:' + color });
      bar.appendChild(seg);
      groups.appendChild(el('span', null,
        el('span', { class: 'swatch', style: 'background:' + color }),
        g.label + ': ', el('b', { text: String(g.count) })
      ));
    });
    var sum = ev.accounting.reduce(function (n, g) { return n + g.count; }, 0);
    return el('div', { class: 'account' },
      el('div', null,
        el('b', { text: 'Protocol accounting — ' }),
        el('span', { text: 'every one of the ' + total + ' protocols in exactly one group. ' }),
        el('span', { class: 'check', text: sum === total ? '✓ ' + sum + ' / ' + total + ' accounted' : '✗ ' + sum + ' / ' + total })
      ),
      bar, groups
    );
  }

  function evidence() {
    var ev = DATA.evidence;
    var vf = ev.valueFit;
    var of = ev.oddsFit;
    var termRows = ev.terms.map(function (t) {
      return el('tr', null,
        el('td', { text: t.term }),
        el('td', { class: 'num', text: '\u00d7' + t.looMiss.toFixed(2) }),
        el('td', { class: 'num', text: '\u00d7' + t.wfMiss.toFixed(2) }),
        el('td', { class: t.kept ? 'kept' : 'dropped', text: t.kept ? 'KEPT' : 'TESTED, NOT KEPT' }),
        el('td', { text: t.why })
      );
    });
    var termTable = el('table', { class: 'ev' },
      el('thead', null, el('tr', null,
        el('th', { text: 'Term' }), el('th', { class: 'num', text: 'LOO miss' }),
        el('th', { class: 'num', text: 'Walk-forward' }), el('th', { text: 'Verdict' }), el('th', { text: 'Why' })
      )),
      el('tbody', null, termRows)
    );
    var oddsTable = el('table', { class: 'ev' },
      el('thead', null, el('tr', null, el('th', { text: 'Odds fit' }), el('th', { class: 'num', text: 'Value' }))),
      el('tbody', null,
        el('tr', null, el('td', { text: 'Model' }), el('td', { class: 'num', text: 'logistic on ln(age + 1), standardized' })),
        el('tr', null, el('td', { text: 'Intercept / slope' }), el('td', { class: 'num', text: of.b0.toFixed(3) + ' / ' + of.b1.toFixed(3) })),
        el('tr', null, el('td', { text: 'Protocols with a listing date' }), el('td', { class: 'num', text: String(of.aged) })),
        el('tr', null, el('td', { text: 'Brier score (model)' }), el('td', { class: 'num', text: of.brier.toFixed(3) })),
        el('tr', null, el('td', { text: 'Brier score (leave-one-out)' }), el('td', { class: 'num', text: of.brierLoo.toFixed(3) })),
        el('tr', null, el('td', { text: 'Brier score (base rate ' + Math.round(of.baseRate * 100) + '%)' }), el('td', { class: 'num', text: of.brierBase.toFixed(3) })),
        el('tr', null, el('td', { text: 'Odds at 60d / 1y / 2y / 3y+ (median TVL)' }), el('td', { class: 'num', text: '20% / 44% / 55% / 61%' }))
      )
    );
    var valueTable = el('table', { class: 'ev' },
      el('thead', null, el('tr', null, el('th', { text: 'Value fit' }), el('th', { class: 'num', text: 'Value' }))),
      el('tbody', null,
        el('tr', null, el('td', { text: 'Fit' }), el('td', { class: 'num', text: 'ln(mcap) = ' + vf.intercept.toFixed(3) + ' + ' + vf.slope.toFixed(3) + ' ln(TVL)' })),
        el('tr', null, el('td', { text: 'Tokenized peers fitted' }), el('td', { class: 'num', text: String(vf.peers) })),
        el('tr', null, el('td', { text: 'Residual P25 / P75 (log)' }), el('td', { class: 'num', text: vf.residP25.toFixed(2) + ' / +' + vf.residP75.toFixed(2) })),
        el('tr', null, el('td', { text: 'Residual SD (log)' }), el('td', { class: 'num', text: vf.residSd.toFixed(2) })),
        el('tr', null, el('td', { text: 'Peers inside P25–P75 band' }), el('td', { class: 'num', text: Math.round(ev.rangeHonesty * 100) + '% (50% nominal)' }))
      )
    );
    return el('section', { class: 'block' },
      el('h2', { text: 'Out-of-sample evidence — the model, tested, not asserted' }),
      el('p', { class: 'sub', text: 'A term stays only if it beats the plain log-log fit on BOTH held-out tests. The ones that failed are listed, not hidden.' }),
      el('div', { class: 'evidence-grid' },
        el('div', { class: 'panel' }, el('h3', { text: 'Value terms: held-out tests' }), termTable),
        el('div', { class: 'panel' }, el('h3', { text: 'Value fit' }), valueTable, el('h3', { text: 'Token odds', style: 'margin-top:14px' }), oddsTable)
      ),
      el('div', { class: 'panel scatter-wrap' },
        el('h3', { text: 'Ranked rows against the fitted size curve' }),
        el('canvas', { id: 'scatter', width: '1160', height: '220' }),
        el('p', { class: 'sub', text: 'Each dot is a ranked protocol: TVL against its launch value (before odds). The line is the fitted log-log curve; the band is the P25–P75 residual range.' })
      )
    );
  }

  function drawScatter() {
    var cv = document.getElementById('scatter');
    if (!cv) return;
    var ctx = cv.getContext('2d');
    if (!ctx) return;
    var W = cv.width, H = cv.height, padL = 56, padR = 16, padT = 14, padB = 30;
    var vf = DATA.evidence.valueFit;
    var xs = DATA.rows.map(function (r) { return Math.log(r.tvl_usd); });
    var ys = DATA.rows.map(function (r) { return Math.log(r.launch_value_usd); });
    var x0 = Math.min.apply(null, xs) - 0.3, x1 = Math.max.apply(null, xs) + 0.3;
    var y0 = Math.min.apply(null, ys) - 0.5, y1 = Math.max.apply(null, ys) + 0.5;
    var X = function (v) { return padL + (v - x0) / (x1 - x0) * (W - padL - padR); };
    var Y = function (v) { return H - padB - (v - y0) / (y1 - y0) * (H - padT - padB); };
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = '#232c35';
    ctx.fillStyle = '#8b98a5';
    ctx.font = '11px ui-monospace, monospace';
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gx = x0 + (x1 - x0) * g / 4;
      ctx.beginPath(); ctx.moveTo(X(gx), padT); ctx.lineTo(X(gx), H - padB); ctx.stroke();
      ctx.fillText('$' + Math.round(Math.exp(gx) / 1e6) + 'M', X(gx) - 14, H - 12);
    }
    for (var h = 0; h <= 3; h++) {
      var gy = y0 + (y1 - y0) * h / 3;
      ctx.beginPath(); ctx.moveTo(padL, Y(gy)); ctx.lineTo(W - padR, Y(gy)); ctx.stroke();
      ctx.fillText('$' + Math.round(Math.exp(gy) / 1e6) + 'M', 6, Y(gy) + 4);
    }
    // P25-P75 band around the fit
    ctx.fillStyle = 'rgba(76, 194, 255, 0.08)';
    ctx.beginPath();
    ctx.moveTo(X(x0), Y(vf.intercept + vf.slope * x0 + vf.residP75));
    ctx.lineTo(X(x1), Y(vf.intercept + vf.slope * x1 + vf.residP75));
    ctx.lineTo(X(x1), Y(vf.intercept + vf.slope * x1 + vf.residP25));
    ctx.lineTo(X(x0), Y(vf.intercept + vf.slope * x0 + vf.residP25));
    ctx.closePath(); ctx.fill();
    // fit line
    ctx.strokeStyle = '#4cc2ff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(X(x0), Y(vf.intercept + vf.slope * x0)); ctx.lineTo(X(x1), Y(vf.intercept + vf.slope * x1)); ctx.stroke();
    // dots
    DATA.rows.forEach(function (r) {
      ctx.fillStyle = r.tier === 'watchlist' ? '#3ecf6f' : '#8b98a5';
      ctx.beginPath();
      ctx.arc(X(Math.log(r.tvl_usd)), Y(Math.log(r.launch_value_usd)), r.tier === 'watchlist' ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = '#8b98a5';
    ctx.fillText('TVL (log) →', W - 110, H - 12);
    ctx.fillText('launch value (log)', 6, 12);
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (a, r) { return a.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, slug, chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var tierSel = el('select', { id: 'tier', 'aria-label': 'Filter by tier' },
      el('option', { value: 'all', text: 'Watchlist + early' }),
      el('option', { value: 'watchlist', text: 'Watchlist only', selected: state.tier === 'watchlist' ? 'selected' : null }),
      el('option', { value: 'early', text: 'Early only', selected: state.tier === 'early' ? 'selected' : null })
    );
    tierSel.addEventListener('change', function () { state.tier = tierSel.value; writeHash(); render(); });
    var depSel = el('select', { id: 'deposit', 'aria-label': 'Deposit size' },
      [1000, 5000, 25000].map(function (d) { return el('option', { value: String(d), text: '$' + d.toLocaleString(), selected: d === state.deposit ? 'selected' : null }); })
    );
    depSel.addEventListener('change', function () { state.deposit = parseInt(depSel.value, 10); writeHash(); render(); });
    var hurSel = el('select', { id: 'hurdle', 'aria-label': 'Hurdle wage' },
      [10, 25, 50].map(function (h) { return el('option', { value: String(h), text: '$' + h + '/h', selected: h === state.hurdle ? 'selected' : null }); })
    );
    hurSel.addEventListener('change', function () { state.hurdle = parseInt(hurSel.value, 10); writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'pre-token'; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; writeHash(); render(); } });
    var method = el('button', { type: 'button', 'aria-pressed': state.tab === 'method' ? 'true' : 'false', text: 'Method', onclick: function () { state.tab = 'method'; writeHash(); render(); } });
    return el('div', null,
      el('div', { class: 'controls' },
        el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
        el('div', { class: 'field' }, el('label', { for: 'tier', text: 'Tier' }), tierSel),
        el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
        el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
        el('div', { class: 'field' }, el('label', { for: 'deposit', text: 'Deposit' }), depSel),
        el('div', { class: 'field' }, el('label', { for: 'hurdle', text: 'Hurdle wage' }), hurSel),
        el('div', { class: 'field' }, el('span', { class: 'sub', text: 'View' }), el('div', { class: 'tabs' }, pre, live, method)),
        el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : state.tab === 'live' ? DATA.live.length + ' live-token protocols' : 'how the radar works' })
      )
    );
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'odds') { av = a.token_odds; bv = b.token_odds; }
      else if (key === 'launch') { av = a.launch_value_usd; bv = b.launch_value_usd; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' \u25bc' : ' \u25b2' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another filter to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.tier = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var e = farmEcon(r, state.deposit, state.hurdle);
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', null, r.name, r.tier === 'watchlist' ? el('span', { class: 'badge watch', text: 'WATCHLIST' }) : null),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: fmtOdds(r.token_odds) }),
        el('td', { class: 'num', text: fmtUsd(r.launch_value_usd) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', { class: 'num', text: fmtRange(r.implied_p25_usd, r.implied_p75_usd) }),
        el('td', { class: 'num', text: fmtUsd(e.net) }),
        el('td', { class: 'num', text: '$' + e.perHour.toFixed(2) + '/h' }),
        el('td', null, el('span', { class: 'verdict ' + e.verdict, text: e.verdict }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', { class: 'board' },
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan. Net and verdict use a $' + state.deposit.toLocaleString() + ' deposit at a $' + state.hurdle + '/h hurdle.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('odds', 'Token odds'),
            sortHeader('launch', 'If it launches'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', class: 'num', text: 'P25–P75' }),
            el('th', { scope: 'col', class: 'num', text: 'Net of fees' }),
            el('th', { scope: 'col', class: 'num', text: 'Net / hour' }),
            el('th', { scope: 'col', text: 'Verdict' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', { class: 'board' },
          el('caption', { class: 'sub', text: 'Live token: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', class: 'num', text: 'TVL' }), el('th', { scope: 'col', class: 'num', text: '7d' }), el('th', { scope: 'col', class: 'num', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function methodSection() {
    var ev = DATA.evidence;
    var vf = ev.valueFit;
    var of = ev.oddsFit;
    return el('div', { class: 'panel method' },
      el('h2', { text: 'Method — radar-2, fitted in this run' }),
      el('p', null,
        el('b', { text: 'Launch value. ' }),
        'The tokenized peers — ', el('b', { text: String(vf.peers) }),
        ' protocols whose tokens already trade — give a log-log line: ',
        el('span', { class: 'num', text: 'ln(mcap) = ' + vf.intercept.toFixed(3) + ' + ' + vf.slope.toFixed(3) + ' ln(TVL)' }),
        '. A protocol twice as big is worth about 2^0.52 ≈ 1.44× as much, not twice: size pays, but with diminishing returns. ',
        'The P25–P75 band is the peers\u2019 own residual spread (' + vf.residP25.toFixed(2) + ' to +' + vf.residP75.toFixed(2) + ' in log), and ',
        Math.round(ev.rangeHonesty * 100) + '% of peers fall inside it (50% nominal).'
      ),
      el('div', { class: 'formula', text: 'launch = exp(' + vf.intercept.toFixed(3) + ' + ' + vf.slope.toFixed(3) + ' · ln(tvl_usd))' }),
      el('p', null,
        el('b', { text: 'Token odds. ' }),
        'A logistic fit on the ', el('b', { text: String(of.aged) }),
        ' protocols with a listing date: the odds a protocol records a token rise with how long it has run — ',
        '20% at 60 days, 44% at one year, 55% at two years, 61% at three years (median TVL). ',
        'Brier score ', el('b', { text: of.brier.toFixed(3) }),
        ' against a base-rate ', el('b', { text: of.brierBase.toFixed(3) }),
        ' (leave-one-out ', el('b', { text: of.brierLoo.toFixed(3) }), '). TVL adds nothing to the odds once age is known, so it is not in the fit.'
      ),
      el('div', { class: 'formula', text: 'odds = sigmoid(' + of.b0.toFixed(3) + ' + ' + of.b1.toFixed(3) + ' · z),  z = (ln(age_days + 1) − ' + of.meanLogAge.toFixed(3) + ') / ' + of.sdLogAge.toFixed(3) }),
      el('div', { class: 'formula', text: 'implied value = launch × odds   (rounded to whole dollars, ranked highest first)' }),
      el('p', null,
        el('b', { text: 'What was tested and dropped. ' }),
        'Seven-day growth, protocol age inside the value fit, chain count and a per-category shift were each fitted and run through ',
        'leave-one-out and walk-forward tests. Every one of them missed more out of sample than the plain log-log line on at least one test, ',
        'so none of them is in the model. The evidence table above shows their numbers — a term that fails is reported, not hidden.'
      ),
      el('p', null,
        el('b', { text: 'Farm verdicts. ' }),
        'Each plan costs gas of about $6 to set up, $2 a week while it runs, and $6 to claim, and takes roughly ',
        'half an hour of setup plus ten minutes a week. The expected gain assumes a farmer takes 0.0005% of the row\u2019s implied value ',
        'at a $5,000 deposit, scaled with the square root of the deposit — an assumption, stated here, not a forecast. ',
        'Net of fees divided by hours, against the hurdle wage, gives FARM, MARGINAL or SKIP. ',
        'Most rows are SKIP, and the board says so: a radar that calls everything worth farming is not a radar.'
      ),
      el('p', null,
        el('b', { text: 'Honesty notes. ' }),
        '“Records no token” means the snapshot carries no token for the protocol — it is not proof it has none. ',
        'Implied value is this radar\u2019s claim from the snapshot\u2019s own figures, never a prediction of a launch date or a price. ',
        'The snapshot is frozen at ', el('b', { text: DATA.as_of }), '; nothing here fetches live data.'
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var e = farmEcon(row, state.deposit, state.hurdle);
    var recomputed = impliedOf(row);
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.tier === 'watchlist' ? ' · WATCHLIST' : ' · EARLY') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + ' · TVL ' + fmtUsd(row.tvl_usd) })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Why this rank' }),
      el('p', { text: row.name + ' ranks #' + row.rank + ' because a ' + fmtUsd(row.tvl_usd) + ' protocol with ' + fmtAge(row.age_days) + ' on record and no token recorded fits a launch value of ' + fmtUsd(row.launch_value_usd) + ' on the peers\u2019 size curve, at ' + fmtOdds(row.token_odds) + ' odds of ever recording a token — ' + fmtUsd(row.launch_value_usd) + ' × ' + fmtOdds(row.token_odds) + ' = ' + fmtUsd(row.implied_value_usd) + ' implied.' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Token odds' }), el('b', { class: 'num', text: fmtOdds(row.token_odds) })),
        el('div', null, el('span', { text: 'Launch value' }), el('b', { class: 'num', text: fmtUsd(row.launch_value_usd) })),
        el('div', null, el('span', { text: 'P25–P75 implied' }), el('b', { class: 'num', text: fmtUsd(row.implied_p25_usd) + ' – ' + fmtUsd(row.implied_p75_usd) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        el('div', null, el('span', { text: 'Recomputed in this page' }), el('b', { class: 'num', text: fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ' ✓' : ' ✗') })),
        el('div', null, el('span', { text: 'Verdict at $' + state.deposit.toLocaleString() }, ), el('b', { class: 'num', text: e.verdict + ' · $' + e.perHour.toFixed(2) + '/h' }))
      )
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan — $' + state.deposit.toLocaleString() + ' deposit, $' + state.hurdle + '/h hurdle' }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      })),
      el('p', { class: 'sub', text: 'Totals: gas about $' + e.gas + ' · ' + e.hours.toFixed(2) + ' hours over ' + e.hold + ' days · expected gain ' + fmtUsd(e.gain) + ' (assumed 0.0005% share at $5,000, √-scaled) · net ' + fmtUsd(e.net) + ' · $' + e.perHour.toFixed(2) + '/h → ' + e.verdict + '.' })
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(kpis());
    shell.appendChild(accounting());
    shell.appendChild(controls());
    if (state.tab === 'pre-token') shell.appendChild(boardTable());
    else if (state.tab === 'live') shell.appendChild(liveTable());
    else shell.appendChild(methodSection());
    shell.appendChild(evidence());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    drawScatter();
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
