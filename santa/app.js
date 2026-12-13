'use strict';

const SUPABASE_URL = 'https://xwckourhdkpxfwpajlzk.supabase.co';
const SUPABASE_KEY = 'sb_publishable_WHO8ihWT3VOSsWgSbq0hDQ_cKKJ3uiq';
const REFUND_DEFAULT_MIN = 3;
const REFUND_MAX_MIN = 15;
const RECENT_MIN = 30;

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
const app = document.getElementById('app');

const S = { settings: null, players: [], events: [], bets: [], offset: 0, loaded: false, pinSet: true };
const ui = { tbl: { edits: {}, sel: new Set(), filter: 'all', q: '', bulk: {} }, tab: 'open', q: '', side: {}, amt: {}, edit: {}, newEv: { mode: 'prob' }, modal: null, busy: false, sort: 'usual', shuffle: {} };

/* ------------------------------------------------------------ helpers */
const $ = (sel) => app.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const money = (n) => '$' + (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const trim0 = (x) => String(Number(Number(x).toFixed(2)));
// Payout for display, rounded down: 1–2× keeps 2 decimals (1.25×), 2–10× keeps
// 1 (3.3×), 10× and up none (12×). The math always uses the exact value.
const odds = (x) => {
  const v = Number(x);
  const d = v >= 10 ? 0 : v >= 2 ? 1 : 2;
  const f = 10 ** d;
  return trim0(Math.floor(v * f + 1e-6) / f) + '×';
};
const pct = (x) => trim0(x) + '%';
const now = () => Date.now() + S.offset;
const oddsFor = (p) => Math.floor(10000 / p) / 100; // same rounding as the database

const meId = () => localStorage.getItem('santa_player');
const me = () => S.players.find((p) => p.id === meId());
const isAdmin = () => !!(me() && me().is_admin);
const pin = () => localStorage.getItem('santa_admin_pin') || '';

function times(e) {
  if (!e.starts_at) return { start: null, end: null };
  const start = new Date(e.starts_at).getTime();
  return { start, end: start + e.duration_minutes * 60000 };
}
function phase(e, t = now()) {
  if (e.status === 'draft') return 'draft';
  if (e.status === 'resolved') return 'resolved';
  if (e.status === 'cancelled') return 'cancelled';
  const { start, end } = times(e);
  if (start === null) return 'unscheduled';
  if (t < start) return 'upcoming';
  if (t < end) return 'live';
  return 'ended';
}
function exitValue(stake, e, t = now()) {
  const { start, end } = times(e);
  if (start === null || t <= start) return stake;
  if (t >= end) return 0;
  return Math.floor((stake * (end - t)) / (end - start));
}
function lots(eid, pid, state = 'active') {
  return S.bets.filter((b) => b.event_id === eid && (!pid || b.player_id === pid) && (!state || b.state === state));
}
function position(eid, pid, t = now()) {
  const ls = lots(eid, pid);
  if (!ls.length) return null;
  const e = S.events.find((x) => x.id === eid);
  return {
    side: ls[0].side,
    stake: ls.reduce((a, b) => a + b.stake, 0),
    pays: ls.reduce((a, b) => a + Math.floor(b.stake * b.odds), 0),
    exit: ls.reduce((a, b) => a + exitValue(b.stake, e, t), 0),
    lots: ls,
  };
}
// Before an event starts anyone can sell back at full price. After the start,
// only events with cash out allowed can be sold, at the pro-rated value.
// Before an event starts, selling back returns everything you put in, so it is called a refund.
// Cash out only means selling back after the start, while the value is dropping.
const isRefundTime = (e, t = now()) => ['upcoming', 'unscheduled'].includes(phase(e, t));
// A bet that came back in full: refunded at settle or invalidation, or sold back before its event started.
function fullRefund(b) {
  if (b.state === 'refunded') return true;
  if (b.state !== 'cashed_out') return false;
  const e = S.events.find((x) => x.id === b.event_id), st = e && times(e).start;
  return (b.returned || 0) >= b.stake || (e && (st === null || new Date(b.settled_at).getTime() <= st));
}
function canCashOut(e, t = now()) {
  if (e.status !== 'open') return false;
  const ph = phase(e, t);
  return e.cash_out || ph === 'upcoming' || ph === 'unscheduled';
}
const inBets = (pid) => S.bets.filter((b) => b.player_id === pid && b.state === 'active').reduce((a, b) => a + b.stake, 0);
// Players sorted by total coins. Equal totals share a place (1, 1, 3, ...) and
// split the prizes for the places they cover evenly.
function ranking() {
  const split = (S.settings && S.settings.payout_split) || [];
  const pot = Number((S.settings && S.settings.pot_usd) || 0);
  const rows = S.players
    .map((p) => ({ ...p, total: p.coins + inBets(p.id) }))
    .sort((a, b) => b.total - a.total || a.sort - b.sort);
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1].total === rows[i].total) j++;
    let share = 0;
    for (let k = i; k <= j; k++) share += k < split.length ? (pot * split[k]) / 100 : 0;
    for (let k = i; k <= j; k++) Object.assign(rows[k], { place: i + 1, tied: j > i, prize: share / (j - i + 1) });
    i = j + 1;
  }
  return rows;
}
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]);
function fmtLeft(ms) {
  if (ms <= 0) return '0m';
  const m = Math.floor(ms / 60000);
  if (m < 1) return Math.ceil(ms / 1000) + 's';
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}
function fmtWhen(ms) {
  const d = new Date(ms);
  const days = (ms - now()) / 86400000;
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (days < 6 && days > -1) return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`;
}
function hoursLabel(min) { const h = min / 60; return `${trim0(h)} hr${h === 1 ? '' : 's'}`; }
function statusLine(e, t = now()) {
  const ph = phase(e, t);
  const { start, end } = times(e);
  switch (ph) {
    case 'draft': return { cls: '', text: 'Draft · only you can see this' };
    case 'unscheduled': return { cls: '', text: 'Open · no start time yet' };
    case 'upcoming': return { cls: '', text: `Starts ${fmtWhen(start)} · ${hoursLabel(e.duration_minutes)}` };
    case 'live': return { cls: 'live', text: `LIVE · ${fmtLeft(end - t)} left` };
    case 'ended': return { cls: 'live', text: 'Time’s up · waiting for Kevin to settle' };
    case 'resolved': return { cls: '', text: `${e.outcome ? 'YES' : 'NO'} happened` };
    case 'cancelled': return { cls: '', text: 'Invalidated · everyone refunded' };
  }
}
const sideName = (s) => (s ? 'Yes' : 'No');
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

const ICON = {
  markets: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  coins: '<circle cx="8" cy="8" r="6"/><path d="M18.1 10.4A6 6 0 1 1 10.3 18M7 6h1v4M16.7 13.9l.7.7-2.8 2.8"/>',
  leaders: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1 1.2C7.9 18.8 7 20.2 7 22M14 14.7V17c0 .6.5 1 1 1.2 1.1.6 2 2 2 3.8M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  admin: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="m9 12 2 2 4-4"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  shuffle: '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22M18 2l4 4-4 4M2 6h1.9c1.5 0 2.9.9 3.6 2.2M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8M18 14l4 4-4 4"/>',
};
// The coin: gold disc, darker rim, embossed star. Used wherever coins show.
// Chocolate gelt: foil coin with a crinkled edge and a pressed tree.
const COIN_SRC = 'coin.png?v=3';
const coinURL = () => COIN_SRC;
const coin = (s = 16) => `<img class="coin" src="${COIN_SRC}" width="${s}" height="${s}" alt="" aria-hidden="true" draggable="false">`;
const icon = (n, s = 24, w = 1.8) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;

function toast(msg, err = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = ''), err ? 4200 : 2600);
}

/* ------------------------------------------------------------ data */
async function load() {
  const [st, pl, ev, bt] = await Promise.all([
    sb.from('settings').select('*').eq('id', 1).single(),
    sb.from('players').select('*').order('sort'),
    sb.from('events').select('*').order('sort'),
    sb.from('bets').select('*').order('placed_at'),
  ]);
  const err = st.error || pl.error || ev.error || bt.error;
  if (err) throw err;
  S.settings = st.data; S.players = pl.data; S.events = ev.data; S.bets = bt.data;
  S.loaded = true;
}
let reloadTimer;
function scheduleReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => { try { await load(); render(); } catch (e) { console.error(e); } }, 250);
}
async function syncClock() {
  const t0 = Date.now();
  const { data, error } = await sb.rpc('server_now');
  if (!error && data) S.offset = new Date(data).getTime() - (t0 + Date.now()) / 2;
}
async function rpc(fn, args, okMsg) {
  if (ui.busy) return null;
  ui.busy = true;
  try {
    const { data, error } = await sb.rpc(fn, args);
    if (error) {
      if (/Wrong admin PIN/.test(error.message)) localStorage.removeItem('santa_admin_pin');
      toast(error.message.replace(/^.*?ERROR:\s*/, ''), true);
      return null;
    }
    if (okMsg) toast(typeof okMsg === 'function' ? okMsg(data) : okMsg);
    await load();
    render();
    return { data };
  } catch (e) {
    toast('Couldn’t reach the server. Check your connection.', true);
    return null;
  } finally {
    ui.busy = false;
  }
}

/* ------------------------------------------------------------ views */
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, id] = h.split('/');
  return { name: name || 'markets', id: id ? Number(id) : null };
}

function header() {
  const p = me();
  return `<div class="top"><div class="brand">SANTA MARKET</div>
    <button class="chip" data-act="switch" aria-label="Switch player"><span class="av">${esc(p.name[0])}</span>${esc(p.name)} · <span class="bal">${fmt(p.coins)}</span> ${coin(15)}</button></div>`;
}

function nav(active) {
  const items = [['markets', 'Markets', '#/'], ['coins', 'My coins', '#/coins'], ['leaders', 'Leaders', '#/leaders']];
  if (isAdmin()) items.push(['admin', 'Admin', '#/admin']); // the Table opens from Admin
  return `<nav class="bottom" aria-label="Main"><div class="in">${items
    .map(([k, l, h]) => `<a href="${h}" class="${k === active ? 'on' : ''}"${k === active ? ' aria-current="page"' : ''}>${icon(k)}${l}</a>`)
    .join('')}</div></nav>`;
}

function viewPicker() {
  return `<div class="screen" style="padding-bottom: calc(var(--safe-bottom) + 30px)">
    <div class="brand">SANTA MARKET</div>
    <h1 class="big">WHO’S PLAYING?</h1>
    <div class="sub">Pick your name. This phone will remember it.</div>
    <div class="pick">${S.players
      .map((p, i) => `<button class="orn ${i % 2 ? 'no' : 'yes'}" data-act="pick" data-id="${p.id}">${esc(p.name)}${p.is_admin ? '<small>admin</small>' : ''}</button>`)
      .join('')}</div></div>`;
}

function eventSortKey(e, t) {
  const ph = phase(e, t);
  const order = { live: 0, ended: 1, upcoming: 2, unscheduled: 3, draft: 4, resolved: 5, cancelled: 6 }[ph];
  const { start } = times(e);
  return [order, ph === 'resolved' || ph === 'cancelled' ? -new Date(e.resolved_at).getTime() : start ?? Infinity, e.sort];
}
function cmpKeys(a, b) { for (let i = 0; i < a.length; i++) { if (a[i] < b[i]) return -1; if (a[i] > b[i]) return 1; } return 0; }

function viewMarkets() {
  const t = now();
  const pid = meId();
  const drafts = S.events.filter((e) => e.status === 'draft');
  const tabs = [['open', 'Open'], ['mine', 'My bets'], ['settled', 'Settled']];
  if (isAdmin() && drafts.length) tabs.push(['drafts', `Drafts · ${drafts.length}`]);
  if (!tabs.some(([k]) => k === ui.tab)) ui.tab = 'open';

  let list = S.events.filter((e) => {
    if (ui.tab === 'open') return e.status === 'open';
    if (ui.tab === 'settled') return e.status === 'resolved' || e.status === 'cancelled';
    if (ui.tab === 'drafts') return e.status === 'draft';
    if (ui.tab === 'mine') return S.bets.some((b) => b.event_id === e.id && b.player_id === pid);
    return true;
  });
  if (ui.q.trim()) {
    const q = ui.q.trim().toLowerCase();
    list = list.filter((e) => e.title.toLowerCase().includes(q));
  }
  list.sort((a, b) => cmpKeys(eventSortKey(a, t), eventSortKey(b, t)));
  // Sort choices live only in memory, so a refresh goes back to the usual order.
  if (ui.sort !== 'usual') {
    const base = new Map(list.map((e, i) => [e.id, i]));
    const pop = popularity();
    const byPop = (e) => pop.get(e.id) || { people: 0, coins: 0 };
    const cmp = {
      most: (a, b) => byPop(b).people - byPop(a).people || byPop(b).coins - byPop(a).coins,
      least: (a, b) => byPop(a).people - byPop(b).people || byPop(a).coins - byPop(b).coins,
      az: (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base', numeric: true }),
      shuffle: (a, b) => shuffleKey(a.id) - shuffleKey(b.id),
    }[ui.sort];
    list.sort((a, b) => cmp(a, b) || base.get(a.id) - base.get(b.id));
  }

  const cards = list.map((e) => {
    const st = statusLine(e, t);
    const pos = position(e.id, pid, t);
    const settled = e.status === 'resolved' || e.status === 'cancelled';
    const myLine = pos
      ? `You: ${fmt(pos.stake)} on ${sideName(pos.side)}${isRefundTime(e, t) ? '' : ` · ${canCashOut(e, t) ? `cash out <span data-exit="${e.id}">${fmt(pos.exit)}</span>` : 'locked till settled'}`}`
      : settled ? settledLine(e.id, pid) : '';
    const right = settled
      ? `<div class="orn ${e.outcome ? 'yes' : 'no'}" aria-hidden="true">${e.status === 'cancelled' ? 'VOID' : e.outcome ? 'YES' : 'NO'}</div>`
      : `<div class="orns">
          <a class="orn yes" href="#/e/${e.id}" data-act="preside" data-id="${e.id}" data-side="1">YES<small>${pct(e.yes_prob)}</small>${odds(e.yes_odds)}</a>
          <a class="orn no" href="#/e/${e.id}" data-act="preside" data-id="${e.id}" data-side="0">NO<small>${pct(100 - e.yes_prob)}</small>${odds(e.no_odds)}</a></div>`;
    return `<div data-eid="${e.id}" class="card tin ev ${settled ? 'settled' : ''} ${phase(e, t) === 'live' ? 'live-card' : ''}">
      <a href="#/e/${e.id}" style="text-decoration: none; color: inherit">
        <div class="when ${st.cls}" data-status="${e.id}">${esc(st.text)}</div>
        <div class="t">${esc(e.title)}</div>
        ${!e.cash_out && !settled ? `<div class="tag">${canCashOut(e, t) ? 'NO CASH OUT ONCE IT STARTS' : 'NO CASH OUT'}</div>` : ''}
        ${myLine ? `<div class="mine">${myLine}</div>` : ''}
      </a>${right}</div>`;
  });

  const empty = {
    open: drafts.length && isAdmin() ? 'Nothing open yet. Set chances in Drafts, then publish them from Admin.' : 'No open bets right now. Check back soon!',
    mine: 'You haven’t bet on anything yet.',
    settled: 'Nothing settled yet.',
    drafts: 'No drafts.',
  }[ui.tab];

  return `<div class="screen">${header()}
    <h1 class="big">HO HO HO</h1>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button class="tab ${k === ui.tab ? 'on' : ''}" role="tab" aria-selected="${k === ui.tab}" data-act="tab" data-tab="${k}">${l}</button>`).join('')}</div>
    <input class="search" id="search" type="search" placeholder="Search events" value="${esc(ui.q)}" data-bind="q" autocomplete="off">
    <div class="sortbar${ui.resorted ? ' resort' : ''}"><div class="sorts" role="group" aria-label="Sort events">${[['usual', 'Usual'], ['most', 'Popular'], ['least', 'Least popular'], ['az', 'A–Z']].map(([k, l]) => `<button class="${ui.sort === k ? 'on' : ''}" aria-pressed="${ui.sort === k}" data-act="sort" data-sort="${k}">${l}</button>`).join('')}</div><button class="shuf ${ui.sort === 'shuffle' ? 'on' : ''}" aria-pressed="${ui.sort === 'shuffle'}" data-act="sort" data-sort="shuffle" aria-label="Shuffle events" title="Shuffle">${icon('shuffle', 18, 2.2)}</button></div>
    <div class="list${ui.resorted ? ' resort' : ''}">${cards.join('') || `<div class="empty">${empty}</div>`}</div>
  </div>${nav('markets')}`;
}

// Popularity = how many people bet on it, then how many coins went in.
function popularity() {
  const m = new Map();
  for (const b of S.bets) {
    const r = m.get(b.event_id) || { who: new Set(), coins: 0 };
    r.who.add(b.player_id); r.coins += b.stake; m.set(b.event_id, r);
  }
  return new Map([...m].map(([k, r]) => [k, { people: r.who.size, coins: r.coins }]));
}
function shuffleKey(id) { return ui.shuffle[id] ?? (ui.shuffle[id] = Math.random()); }

function settledLine(eid, pid) {
  const mine = S.bets.filter((b) => b.event_id === eid && b.player_id === pid);
  if (!mine.length) return '';
  const staked = mine.reduce((a, b) => a + b.stake, 0);
  const back = mine.reduce((a, b) => a + (b.returned || 0), 0);
  const d = back - staked;
  return `You: ${d > 0 ? '+' : d < 0 ? '−' : '±'}${fmt(Math.abs(d))}`;
}

// Stocking geometry. Every stocking has the same width: the leg is as wide as
// the name tag for the longest name. Only the length changes with the bet.
const CUFF_FONT = "400 14px 'Jersey 10'";
function sockLeg() {
  const fontReady = document.fonts && document.fonts.check(CUFF_FONT);
  const key = S.players.map((p) => p.name).join('|') + fontReady;
  if (sockLeg.key === key) return sockLeg.v;
  const cx = sockLeg.cx || (sockLeg.cx = document.createElement('canvas').getContext('2d'));
  cx.font = CUFF_FONT;
  const widest = Math.max(0, ...S.players.map((p) => cx.measureText(p.name.toUpperCase()).width));
  sockLeg.key = key;
  sockLeg.v = Math.min(40, Math.max(30, Math.ceil(widest + 6) - 4)); // cuff = leg + 4
  return sockLeg.v;
}
// Round-toe stocking: the leg runs x 0..32 in the viewBox and the round toe
// bulges out to x 47.5. f is 0..1.
function sockSize(f) {
  const leg = sockLeg(), k = leg / 32, L = Math.round(32 * f);
  return { leg, k, L, w: Math.round(48.5 * k), h: Math.round((57 + L) * k) };
}
function stockingSVG(f, side, uid) {
  const { k, L, w, h } = sockSize(f);
  const body = side ? '#C41E3A' : '#FFF6E6';
  const band = side ? '#FFF6E6' : '#C41E3A';
  const P = `M0 0H32V${30 + L}C32 ${35 + L} 34 ${37 + L} 38 ${37 + L}A9.5 9.5 0 0 1 38 ${56 + L}H12Q0 ${56 + L} 0 ${44 + L}Z`;
  // shift right so the leg (not the leg + toe) sits under the name tag
  return `<svg class="sock" width="${w}" height="${h}" viewBox="-.5 -.5 48.5 ${57 + L}" style="left: ${(7.75 * k).toFixed(1)}px" aria-hidden="true"><defs>
    <clipPath id="c${uid}"><path d="${P}"/></clipPath>
    <pattern id="z${uid}" width="6" height="5" patternUnits="userSpaceOnUse"><path d="M0 4L3 1L6 4" fill="none" stroke="${band}" stroke-width="1.3"/></pattern>
    <pattern id="d${uid}" width="5" height="5" patternUnits="userSpaceOnUse"><rect x="2" y="2" width="1.4" height="1.4" fill="${band}"/></pattern></defs>
    <path d="${P}" fill="${body}" stroke="rgba(0,0,0,.25)" stroke-width="1"/>
    <g clip-path="url(#c${uid})"><rect x="0" y="6" width="49" height="5" fill="url(#z${uid})"/><rect x="0" y="13" width="49" height="${9 + Math.round(L * 0.4)}" fill="url(#d${uid})" opacity=".8"/>
      <g transform="translate(16 ${29 + Math.round(L * 0.7)})" stroke="${band}" stroke-width="1.5" stroke-linecap="round"><path d="M0 -5V5M-5 0H5M-3.5 -3.5L3.5 3.5M3.5 -3.5L-3.5 3.5"/></g>
      <rect x="0" y="${43 + L}" width="49" height="5" fill="url(#z${uid})"/></g></svg>`;
}
// No bet yet: a tiny plain red-and-white stocking, nothing else.
const tinySock = () => `<svg class="sock" width="13" height="18" viewBox="-5 1 45 59" aria-hidden="true"><path d="M7 9H28V36Q28 44 35 46Q40 47.5 40 52.5Q40 59 32 59H17Q7 59 7 48Z" fill="#C41E3A" stroke="rgba(0,0,0,.25)" stroke-width="1.5"/><rect x="4" y="1" width="27" height="12" rx="3" fill="#FFF6E6"/></svg>`;

function mantel(e) {
  const t = now();
  const maxBet = (S.settings && S.settings.max_bet) || 500;
  const done = e.status === 'resolved' || e.status === 'cancelled';
  // Once settled, the mantel keeps showing the bets that were hanging when it settled.
  const posOf = (pid) => {
    if (!done) return position(e.id, pid, t);
    const ls = S.bets.filter((b) => b.event_id === e.id && b.player_id === pid && b.state !== 'cashed_out');
    return ls.length ? { side: ls[0].side, stake: ls.reduce((a, b) => a + b.stake, 0) } : null;
  };
  const rows = S.players.map((p) => ({ p, pos: posOf(p.id) }));
  rows.sort((a, b) => (b.pos ? b.pos.stake : 0) - (a.pos ? a.pos.stake : 0) || a.p.sort - b.p.sort);
  const fOf = (pos) => Math.sqrt(Math.min(1, pos.stake / maxBet));
  const leg = sockLeg();
  const tallest = Math.max(0, ...rows.filter((r) => r.pos).map((r) => sockSize(fOf(r.pos)).h));
  // Shelf 30 + hook 8 + name tag 14 + stocking + amount 26, then the fireplace (146) right below.
  const mantelH = (tallest ? 30 + 8 + 14 + tallest + 26 : 30 + 8 + 18) + 10 + 146;
  const stockings = rows.map(({ p, pos }) => {
    const me = p.id === meId() ? ' me' : '';
    if (!pos) return `<div class="stk none${me}" data-stk="${p.id}" aria-label="${esc(p.name)}: no bet"><div class="hook"></div>${tinySock()}</div>`;
    const f = fOf(pos);
    return `<div class="stk${me}" data-stk="${p.id}" aria-label="${esc(p.name)}: ${fmt(pos.stake)} on ${pos.side ? 'Yes' : 'No'}"><div class="hook"></div>
      <div class="cuff ${pos.side ? 'y' : 'n'}" style="width: ${leg + 4}px">${esc(p.name.toUpperCase())}</div>${stockingSVG(f, pos.side, p.id)}
      <div class="lab ${pos.side ? 'y' : 'n'}">${fmt(pos.stake)}${coin(13)}</div></div>`;
  }).join('');
  const sum = (side) => rows.reduce((a, r) => a + (r.pos && r.pos.side === side ? r.pos.stake : 0), 0);
  const y = sum(true), n = sum(false);
  const share = y + n ? Math.min(75, Math.max(25, Math.round((y / (y + n)) * 100))) : 50;
  return `<section class="tin mantel-wrap" aria-label="Who bet what">
    <h2 class="sec">THE MANTEL</h2>
    <div class="mantel" style="height: ${mantelH}px">
      <div class="firebox"><div class="glow"></div><div class="fire" aria-hidden="true">
        <!-- Each flame is its own small picture so the phone's graphics chip can flicker it without redrawing the fireplace. -->
        <svg class="fl f3" viewBox="0 0 120 70" width="120" height="70"><path d="M34 30C40 40 46 44 44 54C43 60 38 63 34 63C29 63 26 59 26 54C26 46 31 42 34 30Z" fill="#FF6A1A"/></svg><svg class="fl f4" viewBox="0 0 120 70" width="120" height="70"><path d="M88 26C94 38 98 42 96 53C95 59 91 63 87 63C82 63 78 59 78 53C78 45 84 40 88 26Z" fill="#FF6A1A"/></svg><svg class="fl f1" viewBox="0 0 120 70" width="120" height="70"><path d="M60 4C70 22 84 28 80 48C78 60 68 66 60 66C50 66 40 60 40 48C40 36 52 30 60 4Z" fill="#FF8A1F"/></svg><svg class="fl f2" viewBox="0 0 120 70" width="120" height="70"><path d="M60 24C66 36 72 40 70 52C69 59 64 62 60 62C55 62 50 59 50 52C50 44 56 40 60 24Z" fill="#FFD23F"/></svg>
        <svg viewBox="0 0 120 70" width="120" height="70"><rect x="18" y="60" width="84" height="9" rx="4" fill="#5A2E17"/><rect x="30" y="56" width="60" height="7" rx="3.5" fill="#6E3A1E"/></svg></div></div>
      <div class="hearth"></div>
      <div class="shelf" aria-label="Yes ${fmt(y)}, No ${fmt(n)}"><i class="fill" style="transform: scaleX(${share / 100})"></i><span class="y" style="width: ${share}%">YES ${fmt(y)}${coin(15)}</span><span class="n">${coin(15)}${fmt(n)} NO</span></div>
      <div class="stockings">${stockings}</div>
    </div>${done ? results(e) : ''}
  </section>`;
}

// Who won or lost what on a settled event, biggest winner first.
function results(e) {
  const by = new Map();
  for (const b of S.bets.filter((x) => x.event_id === e.id)) {
    const r = by.get(b.player_id) || { side: b.side, stake: 0, back: 0, states: new Set() };
    r.stake += b.stake; r.back += b.returned || 0; r.states.add(fullRefund(b) ? 'refunded' : b.state); by.set(b.player_id, r);
  }
  if (!by.size) return '<div class="results empty-r">Nobody bet on this one.</div>';
  const label = (st) => st.has('won') ? 'Won' : st.has('lost') ? 'Lost' : st.has('refunded') ? 'Refunded' : st.has('cashed_out') ? 'Cashed out' : 'Open';
  const rows = [...by].map(([pid, r]) => ({ p: S.players.find((x) => x.id === pid), ...r, net: r.back - r.stake }))
    .filter((r) => r.p).sort((a, b) => b.net - a.net || b.stake - a.stake);
  return `<table class="results"><caption>${e.status === 'cancelled' ? 'INVALIDATED · EVERYONE GOT THEIR COINS BACK' : `IT WAS ${e.outcome ? 'YES' : 'NO'} · RESULTS`}</caption>
    <thead><tr><th scope="col">Who</th><th scope="col">Bet</th><th scope="col">Got back</th><th scope="col">Won / lost</th></tr></thead><tbody>
    ${rows.map((r) => `<tr class="${r.p.id === meId() ? 'me' : ''}"><th scope="row">${esc(r.p.name)}<small>${label(r.states)}</small></th>
      <td><span class="sd ${r.side ? 'y' : 'n'}">${r.side ? 'YES' : 'NO'}</span> ${fmt(r.stake)}</td><td>${fmt(r.back)}</td>
      <td class="net ${r.net > 0 ? 'up' : r.net < 0 ? 'down' : ''}">${r.net > 0 ? '+' : r.net < 0 ? '−' : '±'}${fmt(Math.abs(r.net))}${coin(14)}</td></tr>`).join('')}
    </tbody></table>`;
}

function viewEvent(id) {
  const e = S.events.find((x) => x.id === id);
  if (!e || (e.status === 'draft' && !isAdmin())) return `<div class="screen">${header()}<div class="empty">That event isn’t here anymore. <a href="#/">Back to markets</a></div></div>${nav('markets')}`;
  const t = now();
  const pid = meId();
  const pl = me();
  const st = statusLine(e, t);
  const pos = position(e.id, pid, t);
  const open = e.status === 'open';
  const s = S.settings;
  const room = s.max_bet - (pos ? pos.stake : 0);
  if (pos) ui.side[id] = pos.side;
  const side = ui.side[id];
  const amt = ui.amt[id] ?? '';

  const sideBtn = (v) => {
    const locked = pos && pos.side !== v;
    return `<button class="orn lg ${v ? 'yes' : 'no'} ${side === v ? 'sel' : ''}" data-act="side" data-id="${id}" data-side="${v ? 1 : 0}" ${!open || locked ? 'disabled' : ''} aria-pressed="${side === v}">
      ${v ? 'YES' : 'NO'}<small>${pct(v ? e.yes_prob : 100 - e.yes_prob)} chance</small>pays ${odds(v ? e.yes_odds : e.no_odds)}</button>`;
  };

  let betBox = '';
  if (open && room > 0) {
    const cap = Math.min(room, pl.coins);
    const STEP = 5;
    const lo = s.min_bet, hi = lo + Math.floor(Math.max(0, cap - lo) / STEP) * STEP;
    let v = Number(ui.amt[id]);
    if (!(v >= lo && v <= hi && (v - lo) % STEP === 0)) v = lo;
    ui.amt[id] = cap >= lo ? String(v) : '';
    const fr = (x) => (hi > lo ? (x - lo) / (hi - lo) : 1);
    const ticks = [...new Set([lo, 25, 50, 75, hi])].filter((x) => x >= lo && x <= hi && (x === lo || x === hi || Math.abs(x - lo) >= 15 && Math.abs(hi - x) >= 15));
    betBox = `<section class="card tin" style="margin-top: 12px">
      <h2 class="sec">${pos ? 'TOP UP' : 'PLACE A BET'}</h2>
      <div class="f" id="amt-l">${side === undefined ? 'Tap Yes or No above, then slide to pick an amount' : `How many coins on ${sideName(side)}?`}</div>
      ${cap < lo ? `<div class="note">You need at least ${fmt(lo)} free coins to bet.</div>` : `<div class="coinslide" style="--f: ${fr(v)}; --thumb: url('${coinURL()}')">
        <div class="cs-amt"><span id="cs-v">${fmt(v)}</span>${coin(28)}</div>
        <input type="range" class="cs" id="cs-${id}" min="${lo}" max="${hi}" step="${STEP}" value="${v}" data-bind="slide" data-id="${id}" aria-labelledby="amt-l" aria-valuetext="${v} coins" ${hi === lo ? 'disabled' : ''}>
        <div class="cs-ticks" aria-hidden="true">${ticks.map((x) => `<span style="--t: ${fr(x)}">${fmt(x)}</span>`).join('')}</div>
      </div>`}
      ${cap < lo ? '' : `<div class="preview" id="preview">${previewText(e, side, ui.amt[id] ?? '')}</div>`}
      <button class="btn gold full" style="margin-top: 12px" data-act="bet" data-id="${id}" ${side === undefined || !ui.amt[id] ? 'disabled' : ''}>${pos ? 'ADD TO MY BET' : 'PLACE BET'}</button>
    </section>`;
  } else if (open && pos) {
    betBox = `<div class="note" style="margin-top: 10px">You’re at the ${fmt(s.max_bet)}-coin max for this event.</div>`;
  }

  let posBox = '';
  if (pos && !canCashOut(e, t)) {
    posBox = `<section class="card tin cream" style="margin-top: 12px">
      <div style="font-size: 13px; font-weight: 600; color: #6A3A42">Your ${fmt(pos.stake)} on ${sideName(pos.side)} · pays ${fmt(pos.pays)} if ${sideName(pos.side)}</div>
      <div style="font: 400 34px/1 var(--display); color: var(--green); margin-top: 4px">LOCKED TILL SETTLED</div>
      <div class="note" style="color: #6A3A42">Cash out closed when this event started.</div>
    </section>`;
  } else if (pos) {
    const share = pos.stake ? Math.round((pos.exit / pos.stake) * 100) : 0;
    const refund = isRefundTime(e, t);
    const closesNote = refund ? `<div class="note" style="color: #6A3A42">Full refund until it starts. ${e.cash_out ? 'After that, cash out drops toward 0.' : 'No cash out after that.'}</div>` : '';
    posBox = `<section class="card tin cream pos" style="margin-top: 12px">
      <div><div style="font-size: 13px; font-weight: 600; color: #6A3A42">Your ${fmt(pos.stake)} on ${sideName(pos.side)} · pays ${fmt(pos.pays)} if ${sideName(pos.side)}</div>
        <div style="font: 400 54px/0.9 var(--display); color: var(--green)"><span data-exit="${id}">${fmt(pos.exit)}</span> <span style="font-size: 22px; color: var(--ink)">${refund ? 'TO REFUND' : 'TO CASH OUT'}</span></div>
        <div class="bar"><div data-exitbar="${id}" style="width: ${share}%"></div></div>${closesNote}</div>
      <button class="orn yes" style="width: 78px; height: 78px; font-size: 21px" data-act="cashout" data-id="${id}">${refund ? 'REFUND' : 'CASH<br>OUT'}</button>
    </section>`;
  }


  return `<div class="screen">
    <div class="top"><a href="#/" class="chip" style="padding: 0 12px 0 6px; text-decoration: none; color: var(--cream)" aria-label="Back to markets">${icon('back', 20, 2.4)} Markets</a>
      <span class="chip" style="border-color: transparent"><span class="av">${esc(pl.name[0])}</span><span class="bal">${fmt(pl.coins)}</span> ${coin(15)}</span></div>
    <div class="when ${st.cls}" style="margin-top: 14px; font: 400 24px/1 var(--display); color: var(--gold)" data-status="${id}">${esc(st.text)}</div>
    <h1 class="q">${esc(e.title)}</h1>
    ${e.status === 'resolved' || e.status === 'cancelled' ? `<div class="card tin" style="text-align: center; font: 400 34px/1.1 var(--display)">${e.status === 'cancelled' ? 'INVALIDATED · ALL BETS REFUNDED' : `IT WAS ${e.outcome ? 'YES' : 'NO'}`}</div>` : `<div class="oddsrow">${sideBtn(true)}${sideBtn(false)}</div>`}
    ${posBox}${betBox}
    ${mantel(e)}
    ${isAdmin() ? adminEventBox(e) : ''}
  </div>${nav('markets')}`;
}

function previewText(e, side, amt) {
  const n = parseInt(amt, 10);
  if (side === undefined) return 'Tap a side to see what you’d win.';
  const x = side ? e.yes_odds : e.no_odds;
  if (!n || n <= 0) return `Pick an amount. Every coin on ${sideName(side)} pays back <b>${odds(x)}</b> if it ${side ? 'happens' : 'doesn’t happen'}.`;
  const back = Math.floor(n * x);
  const S1 = sideName(side).toUpperCase(), S2 = sideName(!side).toUpperCase();
  return `<div class="eq"><span class="stake">${fmt(n)}${coin(20)}</span><i>×</i><span class="${side ? 'oy' : 'on'}">${trim0(x)}</span><i>=</i><span class="back">${fmt(back)}${coin(22)}</span></div>
    <div class="eqt">If <b class="${side ? 'sy' : 'sn'}">${S1}</b>, you win <b>${fmt(back - n)} more</b> than you put in.<br><span>If ${S2}, you lose the ${fmt(n)} you put in.</span></div>`;
}

/* --- admin pieces */
function oddsTriple(mode, val) {
  const v = parseFloat(val);
  let p = null;
  if (mode === 'prob' && v > 0) p = v;
  if (mode === 'yes' && v > 1) p = 100 / v;
  if (mode === 'no' && v > 1) p = 100 - 100 / v;
  if (p === null || p < 1 || p > 99) return null;
  p = Math.round(p * 100) / 100;
  return { p, y: oddsFor(p), n: oddsFor(100 - p) };
}
function oddsInputs(prefix, ed, e) {
  const tr = ed.val !== undefined && ed.val !== '' ? oddsTriple(ed.mode, ed.val) : e ? { p: Number(e.yes_prob), y: Number(e.yes_odds), n: Number(e.no_odds) } : oddsTriple('prob', 50);
  const show = (m, x) => (ed.mode === m && ed.val !== undefined ? ed.val : tr ? trim0(x) : '');
  return `<div class="row">
    <div><label class="f" for="${prefix}-prob">Yes chance %</label><input class="in" id="${prefix}-prob" inputmode="decimal" value="${esc(show('prob', tr && tr.p))}" data-bind="odds" data-prefix="${prefix}" data-mode="prob"></div>
    <div><label class="f" for="${prefix}-yes">Yes pays ×</label><input class="in" id="${prefix}-yes" inputmode="decimal" value="${esc(show('yes', tr && tr.y))}" data-bind="odds" data-prefix="${prefix}" data-mode="yes"></div>
    <div><label class="f" for="${prefix}-no">No pays ×</label><input class="in" id="${prefix}-no" inputmode="decimal" value="${esc(show('no', tr && tr.n))}" data-bind="odds" data-prefix="${prefix}" data-mode="no"></div>
  </div><div class="note" id="${prefix}-odds-note">${tr ? `Yes ${pct(tr.p)} pays ${odds(tr.y)} · No ${pct(100 - tr.p)} pays ${odds(tr.n)} (rounded down)` : 'Chance must be 1–99%, payouts more than 1×.'}</div>`;
}

function adminEventBox(e) {
  if (e.status === 'resolved' || e.status === 'cancelled') return '';
  const ed = ui.edit[e.id] || (ui.edit[e.id] = { mode: 'prob' });
  const hasBets = S.bets.some((b) => b.event_id === e.id);
  const openAcc = ui.adminOpen === e.id;
  const head = `<button class="acc" data-act="admacc" data-id="${e.id}" aria-expanded="${openAcc}" aria-controls="adm-body"><span class="sec">ADMIN</span><span class="acc-sub">${openAcc ? 'Edit, settle, or invalidate' : e.status === 'draft' ? 'Draft · tap to edit or publish' : 'Tap to edit, settle, or invalidate'}</span>${icon('back', 20, 2.6)}</button>`;
  if (!openAcc) return `<section class="card tin cream adm closed" style="margin-top: 14px">${head}</section>`;
  return `<section class="card tin cream adm" style="margin-top: 14px">${head}<div class="acc-body" id="adm-body">
    <label class="f" for="ed-title">Event</label><input class="in" id="ed-title" value="${esc(ed.title ?? e.title)}" data-bind="edtitle" data-id="${e.id}">
    ${oddsInputs('ed', ed, e)}
    <div class="row">
      <div style="flex: 1.6"><label class="f" for="ed-start">Starts</label><input class="in" id="ed-start" type="datetime-local" value="${esc(ed.start ?? toLocalInput(e.starts_at))}" data-bind="edstart" data-id="${e.id}"></div>
      <div><label class="f" for="ed-hours">Hours</label><input class="in" id="ed-hours" inputmode="decimal" value="${esc(ed.hours ?? trim0(e.duration_minutes / 60))}" data-bind="edhours" data-id="${e.id}"></div>
    </div>
    <label class="check"><input type="checkbox" data-bind="edcash" data-id="${e.id}" ${(ed.cashOut ?? e.cash_out) ? 'checked' : ''}><span>Allow cash out after start <small>(pro-rated; before start it’s always full price)</small></span></label>
    <div class="note" style="color: #6A3A42">New odds only apply to new bets. Leave Starts empty and cash-out stays at 100% until you set it.</div>
    <div class="row" style="margin-top: 10px">
      <button class="btn red sm" data-act="saveev" data-id="${e.id}">SAVE</button>
      ${e.status === 'draft' ? `<button class="btn sm" style="background: var(--green); color: var(--cream)" data-act="saveev" data-id="${e.id}" data-publish="1">SAVE + PUBLISH</button>` : ''}
    </div>
    ${e.status === 'open' ? `<label class="f">Settle (pays out now)</label><div class="row">
      <button class="btn red sm" data-act="resolve" data-id="${e.id}" data-v="1">IT WAS YES</button>
      <button class="btn sm" style="background: #fff; color: var(--red-dark); border: 2px solid var(--red)" data-act="resolve" data-id="${e.id}" data-v="0">IT WAS NO</button></div>` : ''}
    <div class="row" style="margin-top: 10px">
      <button class="btn ghost sm" style="color: var(--ink); border-color: var(--ink)" data-act="cancelev" data-id="${e.id}">INVALIDATE</button>
      ${!hasBets ? `<button class="btn ghost sm" style="color: var(--ink); border-color: var(--ink)" data-act="deleteev" data-id="${e.id}">DELETE</button>` : ''}
    </div>
  </div></section>`;
}


/* --- admin table: every event in one editable grid */
const TBL_COLS = ['title', 'prob', 'yes', 'no', 'start', 'hours'];
function tblRow(e) {
  const ed = ui.tbl.edits[e.id] || {};
  const base = { p: Number(e.yes_prob), y: Number(e.yes_odds), n: Number(e.no_odds) };
  const tr = ed.val !== undefined ? oddsTriple(ed.mode, ed.val) : base;
  return {
    title: ed.title ?? e.title,
    mode: ed.mode, val: ed.val, tr, badOdds: ed.val !== undefined && !tr,
    start: ed.start ?? toLocalInput(e.starts_at),
    hours: ed.hours ?? trim0(e.duration_minutes / 60),
    cash: ed.cash ?? e.cash_out,
    status: ed.status ?? e.status,
  };
}
function tblDirty(e) {
  if (!ui.tbl.edits[e.id]) return false;
  const r = tblRow(e);
  return r.badOdds || r.title.trim() !== e.title || (r.tr && r.tr.p !== Number(e.yes_prob)) || r.start !== toLocalInput(e.starts_at)
    || Math.round(parseFloat(r.hours) * 60) !== e.duration_minutes || r.cash !== e.cash_out || r.status !== e.status;
}
function tblProblem(e) {
  const r = tblRow(e);
  if (r.badOdds) return 'Chance must be 1–99% and payouts more than 1×.';
  if (!r.title.trim()) return 'Give it a name.';
  if (!(parseFloat(r.hours) > 0)) return 'Hours must be more than 0.';
  return '';
}
function tblList() {
  const f = ui.tbl.filter;
  const q = ui.tbl.q.trim().toLowerCase();
  return S.events.filter((e) => {
    if (f === 'draft' && e.status !== 'draft') return false;
    if (f === 'open' && e.status !== 'open') return false;
    if (f === 'settled' && !(e.status === 'resolved' || e.status === 'cancelled')) return false;
    if (f === 'changed' && !tblDirty(e)) return false;
    return !q || e.title.toLowerCase().includes(q);
  });
}
const tblEditable = (e) => e.status === 'draft' || e.status === 'open';

function tblRowHTML(e, i) {
  const r = tblRow(e);
  const ed = tblEditable(e);
  const dis = ed ? '' : 'disabled';
  const sel = ui.tbl.sel.has(e.id);
  const act = lots(e.id);
  const staked = act.reduce((a, b) => a + b.stake, 0);
  const cell = (m, x) => (r.mode === m && r.val !== undefined ? r.val : r.tr ? trim0(x) : '');
  const inp = (col, val, extra = '') => `<input class="ti" id="t-${e.id}-${col}" data-tbl="${col}" data-id="${e.id}" value="${esc(val)}" ${dis} ${extra}>`;
  let status, actions = '';
  if (e.status === 'resolved') status = `<span class="pill ${e.outcome ? 'y' : 'n'}">${e.outcome ? 'YES' : 'NO'}</span>`;
  else if (e.status === 'cancelled') status = '<span class="pill v">VOID</span>';
  else status = `<select class="ti" id="t-${e.id}-status" data-tbl="status" data-id="${e.id}"><option value="draft" ${r.status === 'draft' ? 'selected' : ''}>Draft</option><option value="open" ${r.status === 'open' ? 'selected' : ''}>Open</option></select>`;
  if (e.status === 'open') actions = `<button class="tb y" data-act="resolve" data-id="${e.id}" data-v="1" title="Settle as Yes">YES</button><button class="tb n" data-act="resolve" data-id="${e.id}" data-v="0" title="Settle as No">NO</button><button class="tb" data-act="cancelev" data-id="${e.id}" title="Invalidate and refund">VOID</button>`;
  else if (e.status === 'draft') actions = `<button class="tb" data-act="cancelev" data-id="${e.id}">VOID</button>`;
  if (ed && !S.bets.some((b) => b.event_id === e.id)) actions += `<button class="tb" data-act="deleteev" data-id="${e.id}" title="Delete">DEL</button>`;
  const problem = tblDirty(e) ? tblProblem(e) : '';
  return `<tr class="${tblDirty(e) ? 'dirty' : ''} ${ed ? '' : 'done'} ${sel ? 'sel' : ''}" data-row="${e.id}">
    <td class="stick"><div class="tcell"><input type="checkbox" class="tsel" data-tsel="${e.id}" ${sel ? 'checked' : ''} aria-label="Select ${esc(e.title)}">
      <span class="tn">${i + 1}</span>${inp('title', r.title, 'style="min-width: 0; flex: 1"')}</div>${problem ? `<div class="terr">${esc(problem)}</div>` : ''}</td>
    <td>${inp('prob', cell('prob', r.tr && r.tr.p), 'inputmode="decimal" data-mode="prob"')}</td>
    <td>${inp('yes', cell('yes', r.tr && r.tr.y), 'inputmode="decimal" data-mode="yes"')}</td>
    <td>${inp('no', cell('no', r.tr && r.tr.n), 'inputmode="decimal" data-mode="no"')}</td>
    <td><input class="ti" type="datetime-local" id="t-${e.id}-start" data-tbl="start" data-id="${e.id}" value="${esc(r.start)}" ${dis}></td>
    <td>${inp('hours', r.hours, 'inputmode="decimal"')}</td>
    <td class="c"><input type="checkbox" class="tchk" data-tbl="cash" data-id="${e.id}" ${r.cash ? 'checked' : ''} ${dis} aria-label="Allow cash out after start"></td>
    <td>${status}</td>
    <td class="r">${act.length ? `${act.length} · ${fmt(staked)}` : '<span class="mutedink">—</span>'}</td>
    <td class="acts">${actions}</td>
  </tr>`;
}

function tblSaveBar() {
  const dirty = S.events.filter(tblDirty);
  const bad = dirty.filter(tblProblem).length;
  if (!dirty.length) return '<div class="tsave" id="tsave" hidden></div>';
  return `<div class="tsave" id="tsave"><span><b>${dirty.length}</b> unsaved change${dirty.length === 1 ? '' : 's'}${bad ? ` · <span style="color: #FFB0BC">${bad} need fixing</span>` : ''}</span>
    <button class="btn ghost sm" data-act="tbl-discard">DISCARD</button><button class="btn gold sm" data-act="tbl-save" ${bad ? 'disabled' : ''}>SAVE ALL</button></div>`;
}

function viewTable() {
  if (!isAdmin()) { setTimeout(() => go('#/'), 0); return ''; }
  if (!S.pinSet || !pin()) return viewAdmin();
  const T = ui.tbl;
  const list = tblList();
  const counts = { all: S.events.length, draft: S.events.filter((e) => e.status === 'draft').length, open: S.events.filter((e) => e.status === 'open').length,
    settled: S.events.filter((e) => e.status === 'resolved' || e.status === 'cancelled').length, changed: S.events.filter(tblDirty).length };
  const tabs = [['all', 'All'], ['draft', 'Drafts'], ['open', 'Open'], ['settled', 'Settled'], ['changed', 'Unsaved']];
  const selVisible = list.filter((e) => T.sel.has(e.id) && tblEditable(e));
  const allSel = list.length && list.filter(tblEditable).every((e) => T.sel.has(e.id));
  const bulk = selVisible.length ? `<div class="tbulk">
      <b>${selVisible.length} selected</b>
      <span class="grp"><input class="ti" id="bk-prob" inputmode="decimal" placeholder="Yes %" value="${esc(T.bulk.prob || '')}" style="width: 76px"><button class="tb" data-act="tbl-bulk" data-k="prob">SET %</button></span>
      <span class="grp"><input class="ti" type="datetime-local" id="bk-start" value="${esc(T.bulk.start || '')}"><input class="ti" id="bk-hours" inputmode="decimal" placeholder="Hrs" value="${esc(T.bulk.hours || '')}" style="width: 60px"><button class="tb" data-act="tbl-bulk" data-k="time">SET TIME</button></span>
      <span class="grp"><button class="tb" data-act="tbl-bulk" data-k="cash1">CASH OUT ON</button><button class="tb" data-act="tbl-bulk" data-k="cash0">OFF</button></span>
      <span class="grp"><button class="tb" data-act="tbl-bulk" data-k="open">OPEN</button><button class="tb" data-act="tbl-bulk" data-k="draft">DRAFT</button></span>
      <button class="tb" data-act="tbl-clearsel">CLEAR</button>
    </div>` : `<div class="note" style="margin-top: 10px">Tick rows to change many at once. Enter jumps down a column. Nothing saves until you tap Save all.</div>`;
  return `<div class="screen">${header()}
    <h1 class="big">EVENT TABLE</h1>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button class="tab ${k === T.filter ? 'on' : ''}" role="tab" aria-selected="${k === T.filter}" data-act="tbl-filter" data-f="${k}">${l} · ${counts[k]}</button>`).join('')}</div>
    <input class="search" id="tbl-search" type="search" placeholder="Search events" value="${esc(T.q)}" data-bind="tq" autocomplete="off">
    ${bulk}
    <div class="twrap tin"><table class="tbl">
      <thead><tr>
        <th class="stick"><div class="tcell"><input type="checkbox" class="tsel" data-act="tbl-selall" ${allSel ? 'checked' : ''} aria-label="Select all shown"><span>Event</span></div></th>
        <th>Yes %</th><th>Yes ×</th><th>No ×</th><th>Starts</th><th>Hrs</th><th class="c" title="Allow cash out after start">Cash out</th><th>Status</th><th class="r">Bets</th><th></th>
      </tr></thead>
      <tbody>${list.map(tblRowHTML).join('') || `<tr><td colspan="10" class="empty" style="color: var(--ink)">No events here.</td></tr>`}</tbody>
    </table></div>
    ${tblSaveBar()}
  </div>${nav('admin')}`;
}

function tblRefreshRow(id) {
  const e = S.events.find((x) => x.id === id);
  const tr = app.querySelector(`tr[data-row="${id}"]`);
  if (!e || !tr) return;
  const dirty = tblDirty(e);
  tr.classList.toggle('dirty', dirty);
  const problem = dirty ? tblProblem(e) : '';
  let err = tr.querySelector('.terr');
  if (problem && !err) { err = document.createElement('div'); err.className = 'terr'; tr.querySelector('td.stick').appendChild(err); }
  if (err) { if (problem) err.textContent = problem; else err.remove(); }
  const bar = document.getElementById('tsave');
  if (bar) { const h = document.createElement('div'); h.innerHTML = tblSaveBar(); bar.replaceWith(h.firstElementChild); }
}

function viewCoins() {
  const p = me();
  const rk = ranking();
  const idx = rk.findIndex((r) => r.id === p.id);
  const mineRk = rk[idx];
  const prize = mineRk.prize;
  const open = inBets(p.id);
  const mine = S.bets.filter((b) => b.player_id === p.id).sort((a, b) => new Date(b.settled_at || b.placed_at) - new Date(a.settled_at || a.placed_at));
  const rows = mine.map((b) => {
    const e = S.events.find((x) => x.id === b.event_id) || { title: 'Deleted event' };
    const d = b.state === 'active' ? null : (b.returned || 0) - b.stake;
    const label = fullRefund(b) ? 'Refunded' : { active: 'Open', won: 'Won', lost: 'Lost', refunded: 'Refunded', cashed_out: 'Cashed out' }[b.state];
    const when = new Date(b.settled_at || b.placed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return `<a class="hist" href="#/e/${b.event_id}"><div><div class="d">${when} · ${label} · ${fmt(b.stake)} on ${sideName(b.side)} at ${odds(b.odds)}</div><div class="tt">${esc(e.title)}</div></div>
      <span class="amt ${d === null ? '' : d > 0 ? 'up' : d < 0 ? 'down' : 'even'}">${d === null ? fmt(b.stake) : (d > 0 ? '+' : d < 0 ? '−' : '±') + fmt(Math.abs(d))}</span></a>`;
  });
  const total = p.coins + open;
  const tiedWith = rk.filter((r) => r.id !== p.id && r.total === total);
  const above = [...rk].reverse().find((r) => r.total > total);
  const below = rk.find((r) => r.total < total);
  const names = (rs) => rs.length > 2 ? `${rs.slice(0, -1).map((r) => esc(r.name)).join(', ')}, and ${esc(rs[rs.length - 1].name)}` : rs.map((r) => esc(r.name)).join(' and ');
  let standing;
  if (tiedWith.length === rk.length - 1) standing = `Everyone’s tied at ${fmt(total)}`;
  else if (tiedWith.length) standing = `Tied for ${ordinal(mineRk.place)} with ${names(tiedWith)}${above ? ` · ${fmt(above.total - total)} behind ${esc(above.name)}` : ''}`;
  else if (!above) standing = `You’re in the lead${below ? `, ${fmt(total - below.total)} ahead of ${esc(below.name)}` : ''}`;
  else standing = `${fmt(above.total - total)} behind ${esc(above.name)}${below ? ` · ${fmt(total - below.total)} ahead of ${esc(below.name)}` : ''}`;
  return `<div class="screen">${header()}
    <h1 class="big">MY COINS</h1>
    <div class="gift" aria-label="${fmt(total)} coins">
      <div class="box"></div><div class="rib"></div><div class="lid"></div><div class="rib lidrib"></div>
      <svg class="bow" width="100" height="44" viewBox="0 0 100 44" aria-hidden="true"><path d="M50 40C30 6 6 6 8 22C10 36 36 38 50 40Z" fill="#F6C344" stroke="#C9A13A" stroke-width="2"/><path d="M50 40C70 6 94 6 92 22C90 36 64 38 50 40Z" fill="#F6C344" stroke="#C9A13A" stroke-width="2"/><circle cx="50" cy="38" r="7" fill="#E0AE2E"/></svg>
      <div class="tag"><div class="n">${fmt(total)}</div><div class="t">COINS · ${ordinal(mineRk.place).toUpperCase()}${mineRk.tied ? ' (TIED)' : ''}${prize ? ' · ' + money(prize) + ' NOW' : ''}</div></div>
    </div>
    <div class="gift-stats">
      <div><div class="k">Free to bet</div><div class="v">${fmt(p.coins)}${coin(18)}</div></div>
      <div><div class="k">In bets</div><div class="v">${fmt(open)}${coin(18)}</div></div>
    </div>
    <div class="sub" style="margin-top: 10px">${standing}. Started with ${fmt(S.settings.starting_coins)}.</div>
    <section class="card cream tin hist-light" style="margin-top: 12px; padding: 10px 14px 4px"><h2 class="sec">HISTORY</h2>${rows.join('') || '<div class="empty" style="padding: 14px 0">No bets yet.</div>'}</section>
  </div>${nav('coins')}`;
}

// Welcome back: your bets that settled since you last opened the app.
function newResults() {
  let since = null;
  try { since = localStorage.getItem('santa_seen_results'); } catch (_) {}
  if (since === null) { // first time on this phone: start fresh instead of replaying all history
    try { localStorage.setItem('santa_seen_results', String(now())); } catch (_) {}
    return [];
  }
  return S.bets.filter((b) => b.player_id === meId() && ['won', 'lost', 'refunded'].includes(b.state) && b.settled_at && new Date(b.settled_at).getTime() > Number(since))
    .sort((a, b) => new Date(b.settled_at) - new Date(a.settled_at));
}
function viewWelcome(list) {
  const p = me();
  const ev = (b) => S.events.find((x) => x.id === b.event_id) || { title: 'Deleted event' };
  const wins = list.filter((b) => b.state === 'won'), rest = list.filter((b) => b.state !== 'won');
  const net = list.reduce((a, b) => a + (b.returned || 0) - b.stake, 0);
  const side = (b) => `<span class="sd ${b.side ? 'y' : 'n'}">${b.side ? 'YES' : 'NO'}</span>`;
  return `<div class="screen welcome">
    <div class="brand">SANTA MARKET</div>
    <h1 class="big wb-title">${wins.length ? 'HO HO HO' : 'WELCOME BACK'}, ${esc(p.name.toUpperCase())}!</h1>
    <div class="wb-net"><span class="k">While you were away</span><span class="n ${net > 0 ? 'up' : net < 0 ? 'down' : ''}">${net > 0 ? '+' : net < 0 ? '−' : '±'}${fmt(Math.abs(net))}</span>${coin(34)}</div>
    ${wins.length ? `<h2 class="sec wb-h">YOU WON</h2><div class="wb-wins">${wins.map((b) => `<div class="wcard" data-bid="${b.id}">
      <div class="wt"><div class="ttl">${esc(ev(b).title)}</div><div class="meta">${fmt(b.stake)} on ${side(b)} · got back ${fmt(b.returned)}</div></div>
      <div class="wn">+<span>${fmt(b.returned - b.stake)}</span>${coin(24)}</div></div>`).join('')}</div>` : ''}
    ${rest.length ? `<h2 class="sec wb-h lost">${wins.length ? 'AND LOST' : 'YOU LOST'}</h2><div class="wb-losses">${rest.map((b) => `<div class="lrow">
      <div class="wt"><div class="ttl">${esc(ev(b).title)}</div><div class="meta">${fmt(b.stake)} on ${side(b)}${b.state === 'refunded' ? ' · refunded' : ''}</div></div>
      <div class="ln">${b.state === 'refunded' ? '±0' : `−${fmt(b.stake)}`}</div></div>`).join('')}</div>` : ''}
    <button class="btn gold full wb-go" data-act="welcome-done">ON TO THE MARKETS</button>
  </div>`;
}

// What this phone saw the last time it opened Leaders, so the page can show what moved since.
function readSeen() {
  try { return { rank: JSON.parse(localStorage.getItem('santa_seen_rank') || 'null'), feed: Number(localStorage.getItem('santa_seen_feed') || 0) }; } catch (_) { return { rank: null, feed: 0 }; }
}
function markSeen() {
  const seen = readSeen();
  ui.seenRank = seen.rank; ui.seenFeed = seen.feed;
  try {
    localStorage.setItem('santa_seen_rank', JSON.stringify(Object.fromEntries(ranking().map((r) => [r.id, { place: r.place, total: r.total }]))));
    localStorage.setItem('santa_seen_feed', String(now()));
  } catch (_) {}
}
function ago(ms) {
  const m = Math.floor((now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.floor(m / 60)} hr ago`;
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function viewLeaders() {
  const rk = ranking();
  const seen = ui.seenRank;
  const row = (r, i) => {
    const was = seen && seen[r.id];
    const d = was ? was.place - r.place : 0;
    const mv = d ? `<span class="mv ${d > 0 ? 'up' : 'down'}" aria-label="${d > 0 ? 'Up' : 'Down'} ${Math.abs(d)} since you last looked">${d > 0 ? '▲' : '▼'}${Math.abs(d)}</span>` : '';
    return `<div class="lead ${r.id === meId() ? 'me' : ''}" data-pid="${r.id}" data-was="${was ? was.place : ''}" data-wastotal="${was ? was.total : ''}" style="${i === 0 ? 'border-top: 0' : ''}"><span class="rk">${r.tied ? `${r.place}<small>(Tied)</small>` : r.place}</span><span class="nm">${esc(r.name)}${r.id === meId() ? ' <span style="font-size: 12px; font-weight: 500; color: var(--mint)">you</span>' : ''}${mv}</span><span class="c">${fmt(r.total)} ${coin(16)}</span><span class="pay">${r.prize ? money(r.prize) : ''}</span></div>`;
  };
  return `<div class="screen">${header()}
    <h1 class="big">LEADERS</h1>
    <section class="card tin board ${rk.some((r) => r.tied) ? 'ties' : ''}" style="margin-top: 14px; padding: 6px 12px">
      ${rk.map(row).join('')}
    </section>
    ${feed()}
  </div>${nav('leaders')}`;
}

// Everyone's recent bets, wins, and losses, newest first.
function feed() {
  const items = [];
  for (const b of S.bets) {
    const p = S.players.find((x) => x.id === b.player_id), e = S.events.find((x) => x.id === b.event_id);
    if (!p || !e) continue;
    // A bet that came back in full is shown crossed out with no coin change, not as a second line.
    if (fullRefund(b)) { items.push({ k: `p${b.id}`, t: new Date(b.placed_at).getTime(), p, e, b, kind: 'void' }); continue; }
    items.push({ k: `p${b.id}`, t: new Date(b.placed_at).getTime(), p, e, b, kind: 'bet' });
    if (b.state !== 'active' && b.settled_at) items.push({ k: `s${b.id}`, t: new Date(b.settled_at).getTime(), p, e, b, kind: b.state });
  }
  items.sort((a, b) => b.t - a.t);
  if (!items.length) return '';
  const side = (b) => `<span class="sd ${b.side ? 'y' : 'n'}">${b.side ? 'YES' : 'NO'}</span>`;
  const rows = items.slice(0, 12).map((it) => {
    const { b } = it, net = (b.returned || 0) - b.stake;
    const [verb, amt, cls] = {
      bet: [`bet ${fmt(b.stake)} on ${side(b)}`, fmt(b.stake), 'bet'],
      void: [`<s>bet ${fmt(b.stake)} on ${side(b)}</s>`, '0', 'even'],
      won: [`won on ${side(b)}`, `+${fmt(net)}`, 'up'],
      lost: [`lost on ${side(b)}`, `−${fmt(b.stake)}`, 'down'],
      cashed_out: ['cashed out', `${net < 0 ? '−' : '+'}${fmt(Math.abs(net))}`, net < 0 ? 'down' : 'up'],
      refunded: ['got a refund', '±0', 'even'],
    }[it.kind];
    const fresh = ui.seenFeed && it.t > ui.seenFeed;
    return `<a class="fi ${it.kind}${fresh ? ' new' : ''}${it.p.id === meId() ? ' me' : ''}" data-k="${it.k}" href="#/e/${it.e.id}">
      <span class="av">${esc(it.p.name[0])}</span>
      <span class="fx"><span class="fm"><b>${esc(it.p.name)}</b> ${verb}</span><span class="fs">${ago(it.t)}${it.kind === 'void' ? ' · refunded' : ''} · ${esc(it.e.title)}</span></span>
      <span class="fa ${cls}">${amt}${coin(14)}</span></a>`;
  });
  return `<section class="card tin feed" style="margin-top: 12px; padding: 12px 12px 4px"><h2 class="sec">WINS &amp; LOSSES</h2><div class="fl-list">${rows.join('')}</div></section>`;
}

function viewAdmin() {
  if (!isAdmin()) { setTimeout(() => go('#/'), 0); return ''; }
  const s = S.settings;
  if (!S.pinSet) {
    return `<div class="screen">${header()}<h1 class="big">ADMIN</h1>
      <section class="card tin" style="margin-top: 12px"><h2 class="sec">CREATE YOUR PIN</h2>
      <p class="sub">Pick a 4–8 digit PIN. You’ll need it to add, settle, and invalidate events.</p>
      <input class="in" id="newpin" type="password" inputmode="numeric" autocomplete="new-password" placeholder="New PIN">
      <button class="btn gold full" style="margin-top: 12px" data-act="setpin">SAVE PIN</button></section></div>${nav('admin')}`;
  }
  if (!pin()) {
    return `<div class="screen">${header()}<h1 class="big">ADMIN</h1>
      <section class="card tin" style="margin-top: 12px"><h2 class="sec">UNLOCK</h2>
      <label class="f" for="pinin">Admin PIN</label><input class="in" id="pinin" type="password" inputmode="numeric" autocomplete="current-password">
      <button class="btn gold full" style="margin-top: 12px" data-act="unlock">UNLOCK</button>
      <div class="note">This phone will remember the PIN until you lock it again.</div></section></div>${nav('admin')}`;
  }
  const drafts = S.events.filter((e) => e.status === 'draft').length;
  const unscheduled = S.events.filter((e) => !e.starts_at && (e.status === 'draft' || e.status === 'open')).length;
  const ne = ui.newEv;
  return `<div class="screen">${header()}<h1 class="big">ADMIN</h1>
    <a class="btn cream full" href="#/table" style="display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 12px; text-decoration: none">${icon('table', 22, 2)} EDIT ALL EVENTS IN A TABLE</a>
    <section class="card tin" style="margin-top: 12px"><h2 class="sec">NEW EVENT</h2>
      <label class="f" for="ne-title">What might happen?</label><input class="in" id="ne-title" value="${esc(ne.title || '')}" data-bind="netitle" placeholder="Dad falls asleep before the movie ends">
      ${oddsInputs('ne', ne, null)}
      <div class="row"><div style="flex: 1.6"><label class="f" for="ne-start">Starts (optional)</label><input class="in" id="ne-start" type="datetime-local" value="${esc(ne.start || '')}" data-bind="nestart"></div>
      <div><label class="f" for="ne-hours">Hours</label><input class="in" id="ne-hours" inputmode="decimal" value="${esc(ne.hours ?? '6')}" data-bind="nehours"></div></div>
      <label class="check light"><input type="checkbox" data-bind="necash" ${ne.cashOut === false ? '' : 'checked'}><span>Allow cash out after start <small>(pro-rated; before start it’s always full price)</small></span></label>
      <div class="row" style="margin-top: 12px"><button class="btn gold sm" data-act="newev" data-publish="1">ADD + PUBLISH</button><button class="btn ghost sm" data-act="newev">SAVE AS DRAFT</button></div>
    </section>

    <section class="card tin" style="margin-top: 12px"><h2 class="sec">DRAFTS</h2>
      <p class="sub" style="color: var(--mint)">${drafts} draft${drafts === 1 ? '' : 's'}. Set each one’s chance from its page (Markets → Drafts tab), then publish.</p>
      <button class="btn gold full" data-act="publish" ${drafts ? '' : 'disabled'}>PUBLISH ALL ${drafts} DRAFTS</button>
    </section>

    <section class="card tin" style="margin-top: 12px"><h2 class="sec">SCHEDULE</h2>
      <p class="sub" style="color: var(--mint)">Give all ${unscheduled} events without a start time the same start and length.</p>
      <div class="row"><div style="flex: 1.6"><label class="f" for="sc-start">Starts</label><input class="in" id="sc-start" type="datetime-local"></div>
      <div><label class="f" for="sc-hours">Hours</label><input class="in" id="sc-hours" inputmode="decimal" value="6"></div></div>
      <button class="btn gold full" style="margin-top: 12px" data-act="schedule" ${unscheduled ? '' : 'disabled'}>SET TIME FOR ${unscheduled}</button>
    </section>

    <section class="card tin" style="margin-top: 12px"><h2 class="sec">GAME SETTINGS</h2>
      <div class="row"><div><label class="f" for="st-start">Starting coins</label><input class="in" id="st-start" inputmode="numeric" value="${s.starting_coins}"></div>
      <div><label class="f" for="st-pot">Pot ($)</label><input class="in" id="st-pot" inputmode="decimal" value="${trim0(s.pot_usd)}"></div></div>
      <div class="row"><div><label class="f" for="st-min">Min bet</label><input class="in" id="st-min" inputmode="numeric" value="${s.min_bet}"></div>
      <div><label class="f" for="st-max">Max per event</label><input class="in" id="st-max" inputmode="numeric" value="${s.max_bet}"></div></div>
      <label class="f" for="st-split">Prize split by place (%), like 90 / 10 or 50 / 30 / 15 / 5</label><input class="in" id="st-split" value="${(s.payout_split || []).join(' / ')}">
      <button class="btn gold full" style="margin-top: 12px" data-act="settings">SAVE SETTINGS</button>
      <div class="note">Changing starting coins only affects a reset. Max per event includes top-ups.</div>
    </section>

    <section class="card tin" style="margin-top: 12px"><h2 class="sec">PIN + RESET</h2>
      <div class="row"><div><label class="f" for="pin-new">New PIN</label><input class="in" id="pin-new" type="password" inputmode="numeric" autocomplete="new-password"></div>
      <div style="flex: none; align-self: flex-end"><button class="btn ghost sm" data-act="changepin">CHANGE</button></div></div>
      <div class="row" style="margin-top: 12px"><button class="btn ghost sm" data-act="lock">LOCK ADMIN</button><button class="btn sm" style="background: var(--red-dark); color: var(--cream)" data-act="reset">RESET GAME</button></div>
      <div class="note">Reset deletes every bet, puts everyone back to ${fmt(s.starting_coins)} coins, and reopens settled events.</div>
    </section>
  </div>${nav('admin')}`;
}

function modal() {
  const m = ui.modal;
  if (!m) return '';
  return `<div class="scrim" data-act="modal-close"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="mt" data-stop="1">
    <h3 id="mt">${esc(m.title)}</h3><p>${m.html}</p>
    ${m.settle ? settleBody(m.settle) : ''}
    ${m.input ? `<input class="in" id="modal-in" placeholder="${esc(m.input)}" ${m.secret ? 'type="password" inputmode="numeric" autocomplete="current-password"' : 'autocomplete="off"'} style="margin-bottom: 12px">` : ''}
    <div class="row"><button class="btn ghost" data-act="modal-close">CANCEL</button><button class="btn gold" data-act="modal-ok">${esc(m.ok)}</button></div>
  </div></div>`;
}
function settleBody(st) {
  const t = now();
  const e = S.events.find((x) => x.id === st.id);
  const recent = lots(st.id).filter((b) => t - new Date(b.placed_at).getTime() < RECENT_MIN * 60000)
    .sort((a, b) => new Date(b.placed_at) - new Date(a.placed_at));
  const rows = recent.map((b) => {
    const ago = (t - new Date(b.placed_at).getTime()) / 60000;
    const refund = ago < st.mins;
    const name = (S.players.find((p) => p.id === b.player_id) || {}).name || b.player_id;
    const result = refund ? `refund ${fmt(b.stake)}` : b.side === st.yes ? `wins ${fmt(Math.floor(b.stake * b.odds))}` : 'loses';
    return `<div class="srow ${refund ? 'refund' : ''}"><span><b>${esc(name)}</b> ${fmt(b.stake)} on ${sideName(b.side)}</span>
      <span class="ago">${ago < 1 ? '<1' : Math.floor(ago)}m ago</span><span class="res">${refund ? 'REFUND' : result.toUpperCase()}</span></div>`;
  }).join('');
  const nRefund = recent.filter((b) => (t - new Date(b.placed_at).getTime()) / 60000 < st.mins).length;
  const total = lots(st.id).length;
  return `<label class="f" for="refund-min" style="margin-top: 0">Refund bets placed in the last <b id="refund-label" style="color: var(--gold)">${st.mins} min</b></label>
    <input id="refund-min" class="slider" type="range" min="0" max="${REFUND_MAX_MIN}" step="1" value="${st.mins}">
    <div class="note" style="margin-top: 2px; display: flex; justify-content: space-between"><span>0 min</span><span>${REFUND_MAX_MIN} min</span></div>
    <div class="slist">${rows || `<div class="note" style="padding: 8px 0">No bets in the last ${RECENT_MIN} minutes.</div>`}</div>
    <p class="note" style="margin: 8px 0 14px">${nRefund} of ${total} open bet${total === 1 ? '' : 's'} will be refunded. Bets from the last ${RECENT_MIN} minutes are listed.</p>`;
}
function focusModalInput() { setTimeout(() => { const el = document.getElementById('modal-in'); el && el.focus({ preventScroll: true }); }, 30); }
function confirmSheet(title, html, ok, fn, input) { ui.modal = { title, html, ok, fn, input }; render(); if (input) focusModalInput(); }

/* ------------------------------------------------------------ render */
function render() {
  if (!S.loaded) return;
  const a = document.activeElement;
  const fid = a && a.id && app.contains(a) ? a.id : null;
  const sel = fid && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  const y = window.scrollY;
  const r = route();
  if (r.name === 'leaders' && me() && render._route !== location.hash) markSeen();
  let html;
  if (me() && ui.welcome === undefined) { const w = newResults(); ui.welcome = w.length ? w : null; }
  if (!me()) html = viewPicker();
  else if (ui.welcome) html = viewWelcome(ui.welcome);
  else if (r.name === 'e' && r.id) html = viewEvent(r.id);
  else if (r.name === 'coins') html = viewCoins();
  else if (r.name === 'leaders') html = viewLeaders();
  else if (r.name === 'admin') html = viewAdmin();
  else if (r.name === 'table') html = viewTable();
  else html = viewMarkets();
  app.classList.toggle('wide', r.name === 'table' && !!me());
  app.innerHTML = html + modal();
  if (render._route === location.hash) window.scrollTo(0, y); else window.scrollTo(0, 0);
  render._route = location.hash;
  if (fid) {
    const el = document.getElementById(fid);
    if (el) { el.focus({ preventScroll: true }); if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch (_) {} }
  }
}

function tick() {
  if (!S.loaded || ui.modal) return;
  const t = now();
  let needRender = false;
  app.querySelectorAll('[data-status]').forEach((el) => {
    const e = S.events.find((x) => x.id === Number(el.dataset.status));
    if (!e) return;
    const st = statusLine(e, t);
    if (el.textContent !== st.text) {
      if (/^LIVE/.test(st.text) !== /^LIVE/.test(el.textContent)) needRender = true;
      el.textContent = st.text;
    }
  });
  app.querySelectorAll('[data-exit]').forEach((el) => {
    const pos = position(Number(el.dataset.exit), meId(), t);
    if (pos) el.textContent = fmt(pos.exit);
  });
  app.querySelectorAll('[data-exitbar]').forEach((el) => {
    const pos = position(Number(el.dataset.exitbar), meId(), t);
    if (pos && pos.stake) el.style.width = Math.round((pos.exit / pos.stake) * 100) + '%';
  });
  if (needRender && !(document.activeElement && document.activeElement.tagName === 'INPUT')) render();
}

/* ------------------------------------------------------------ events */
app.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.id === 'refund-min' && ui.modal && ui.modal.settle) {
    ui.modal.settle.mins = Number(el.value);
    const sheet = el.closest('.sheet');
    const holder = document.createElement('div');
    holder.innerHTML = settleBody(ui.modal.settle);
    sheet.querySelector('.slist').replaceWith(holder.querySelector('.slist'));
    sheet.querySelector('#refund-label').textContent = `${el.value} min`;
    const notes = sheet.querySelectorAll('p.note');
    notes[notes.length - 1].replaceWith(holder.querySelector('p.note'));
    return;
  }
  if (el.dataset.tbl) { tblInput(el); return; }
  if (el.id === 'bk-prob') { ui.tbl.bulk.prob = el.value; return; }
  if (el.id === 'bk-start') { ui.tbl.bulk.start = el.value; return; }
  if (el.id === 'bk-hours') { ui.tbl.bulk.hours = el.value; return; }
  const b = el.dataset.bind;
  if (!b) return;
  if (b === 'tq') { ui.tbl.q = el.value; render(); return; }
  const id = Number(el.dataset.id);
  if (b === 'q') { ui.q = el.value; render(); return; }
  if (b === 'slide') {
    const v = el.value;
    if (ui.amt[id] === v) return;
    ui.amt[id] = v;
    const box = el.closest('.coinslide');
    const lo = Number(el.min), hi = Number(el.max);
    box.style.setProperty('--f', hi > lo ? (v - lo) / (hi - lo) : 1);
    el.setAttribute('aria-valuetext', `${v} coins`);
    const n = document.getElementById('cs-v');
    n.textContent = fmt(Number(v));
    if (!reduceMotion()) n.animate([{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 160, easing: 'cubic-bezier(.16,1,.3,1)' });
    const e = S.events.find((x) => x.id === id);
    const p = document.getElementById('preview');
    if (p && e) p.innerHTML = previewText(e, ui.side[id], v);
    return;
  }
  if (b === 'amt') {
    ui.amt[id] = el.value;
    const e = S.events.find((x) => x.id === id);
    const p = document.getElementById('preview');
    if (p && e) p.innerHTML = previewText(e, ui.side[id], el.value);
    return;
  }
  if (b === 'odds') {
    const target = el.dataset.prefix === 'ne' ? ui.newEv : (ui.edit[route().id] ||= { mode: 'prob' });
    target.mode = el.dataset.mode; target.val = el.value;
    const tr = oddsTriple(target.mode, target.val);
    const pre = el.dataset.prefix;
    ['prob', 'yes', 'no'].forEach((m) => {
      if (m === target.mode) return;
      const inp = document.getElementById(`${pre}-${m}`);
      if (inp) inp.value = tr ? trim0(m === 'prob' ? tr.p : m === 'yes' ? tr.y : tr.n) : '';
    });
    const note = document.getElementById(`${pre}-odds-note`);
    if (note) note.textContent = tr ? `Yes ${pct(tr.p)} pays ${odds(tr.y)} · No ${pct(100 - tr.p)} pays ${odds(tr.n)} (rounded down)` : 'Chance must be 1–99%, payouts more than 1×.';
    return;
  }
  const ed = (ui.edit[id] ||= { mode: 'prob' });
  if (b === 'edtitle') ed.title = el.value;
  if (b === 'edstart') ed.start = el.value;
  if (b === 'edhours') ed.hours = el.value;
  if (b === 'netitle') ui.newEv.title = el.value;
  if (b === 'nestart') ui.newEv.start = el.value;
  if (b === 'nehours') ui.newEv.hours = el.value;
  if (b === 'edcash') ed.cashOut = el.checked;
  if (b === 'necash') ui.newEv.cashOut = el.checked;
});

function tblInput(el) {
  const id = Number(el.dataset.id);
  const col = el.dataset.tbl;
  const ed = (ui.tbl.edits[id] ||= {});
  if (col === 'title') ed.title = el.value;
  else if (col === 'start') ed.start = el.value;
  else if (col === 'hours') ed.hours = el.value;
  else if (col === 'cash') ed.cash = el.checked;
  else if (col === 'status') ed.status = el.value;
  else if (col === 'prob' || col === 'yes' || col === 'no') {
    ed.mode = col; ed.val = el.value;
    const tr = oddsTriple(col, el.value);
    ['prob', 'yes', 'no'].forEach((m) => {
      if (m === col) return;
      const inp = document.getElementById(`t-${id}-${m}`);
      if (inp) inp.value = tr ? trim0(m === 'prob' ? tr.p : m === 'yes' ? tr.y : tr.n) : '';
    });
  }
  tblRefreshRow(id);
}

// Checkboxes: older Safari only fires change, not input.
app.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.dataset.tbl === 'cash' || el.dataset.tbl === 'status') { tblInput(el); return; }
  if (el.dataset.tsel) {
    const id = Number(el.dataset.tsel);
    if (el.checked) ui.tbl.sel.add(id); else ui.tbl.sel.delete(id);
    render();
    return;
  }
  if (el.type !== 'checkbox') return;
  if (el.dataset.bind === 'edcash') (ui.edit[Number(el.dataset.id)] ||= { mode: 'prob' }).cashOut = el.checked;
  if (el.dataset.bind === 'necash') ui.newEv.cashOut = el.checked;
});

app.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.id === 'pinin') act('unlock');
  if (ev.key === 'Enter' && ev.target.id === 'amt') act('bet', { id: route().id });
  if (ev.key === 'Enter' && ev.target.dataset.tbl && TBL_COLS.includes(ev.target.dataset.tbl)) {
    ev.preventDefault();
    const cells = [...app.querySelectorAll(`input[data-tbl="${ev.target.dataset.tbl}"]:not([disabled])`)];
    const next = cells[cells.indexOf(ev.target) + (ev.shiftKey ? -1 : 1)];
    if (next) { next.focus(); next.select && next.select(); }
  }
  if (ev.key === 'Escape' && ui.modal) { ui.modal = null; render(); }
  if (ev.key === 'Enter' && ev.target.id === 'modal-in') { ev.preventDefault(); act('modal-ok'); }
});

app.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  if (el.dataset.act === 'modal-close' && ev.target.closest('[data-stop]') && !ev.target.closest('button')) return;
  if (el.dataset.act !== 'preside' && el.type !== 'checkbox') ev.preventDefault(); // preside links still navigate
  act(el.dataset.act, el.dataset);
});

function editPayload(prefix, ed, e) {
  const tr = ed.val !== undefined && ed.val !== '' ? oddsTriple(ed.mode, ed.val) : null;
  if (ed.val !== undefined && ed.val !== '' && !tr) { toast('Chance must be 1–99%, payouts more than 1×.', true); return null; }
  const hours = parseFloat(prefix === 'ne' ? ed.hours ?? '6' : ed.hours ?? e.duration_minutes / 60);
  if (!(hours > 0)) { toast('Hours must be more than 0.', true); return null; }
  const startVal = prefix === 'ne' ? ed.start : ed.start ?? toLocalInput(e.starts_at);
  return {
    p_yes_prob: tr ? tr.p : null, p_yes_odds: null, p_no_odds: null,
    p_starts_at: fromLocalInput(startVal),
    p_duration_minutes: Math.round(hours * 60),
    p_cash_out: prefix === 'ne' ? ed.cashOut !== false : ed.cashOut ?? null,
  };
}

async function act(a, d = {}) {
  const id = d.id ? Number(d.id) : null;
  switch (a) {
    case 'pick': {
      const pl = S.players.find((x) => x.id === d.id);
      if (!pl) return;
      if (!pl.is_admin) { localStorage.setItem('santa_player', d.id); go('#/'); break; }
      const isNew = !S.pinSet;
      ui.modal = {
        title: isNew ? `HI ${pl.name.toUpperCase()}! CREATE A PIN` : `${pl.name.toUpperCase()}’S PIN`,
        html: isNew ? 'Pick 4 to 8 digits. You’ll use it to get in and run the game.' : 'Enter your admin PIN to play as ' + esc(pl.name) + '.',
        ok: isNew ? 'SAVE PIN' : 'LET ME IN', input: 'PIN', secret: true,
        fn: async (v) => {
          const { error } = isNew ? await sb.rpc('set_admin_pin', { p_old: null, p_new: v }) : await sb.rpc('admin_verify', { p_pin: v });
          if (error) { toast(isNew ? error.message : 'Wrong PIN. Try again.', true); return 'reopen'; }
          S.pinSet = true;
          localStorage.setItem('santa_admin_pin', v);
          localStorage.setItem('santa_player', d.id);
          go('#/admin');
        },
      };
      render();
      focusModalInput();
      break;
    }
    case 'switch':
      confirmSheet('Switch player?', 'Pick a different name on the next screen.', 'SWITCH', () => {
        localStorage.removeItem('santa_player');
        localStorage.removeItem('santa_admin_pin'); // the next person must enter it again
        go('#/');
      });
      break;
    case 'tab': ui.tab = d.tab; render(); break;
    case 'welcome-done': {
      try { localStorage.setItem('santa_seen_results', String(now())); } catch (_) {}
      ui.welcome = null;
      document.documentElement.dataset.vt = 'fade';
      if (document.startViewTransition && !reduceMotion()) document.startViewTransition(render); else render();
      break;
    }
    case 'sort': {
      if (d.sort === 'shuffle') ui.shuffle = {}; // every tap deals a new order
      ui.sort = d.sort;
      ui.resorted = true; render(); ui.resorted = false;
      break;
    }
    case 'preside': ui.side[id] = d.side === '1'; break;
    case 'side': ui.side[id] = d.side === '1'; render(); break;
    case 'amt': ui.amt[id] = String(d.v); render(); break;
    case 'bet': {
      const e = S.events.find((x) => x.id === id);
      const side = ui.side[id];
      const n = parseInt(ui.amt[id], 10);
      if (side === undefined) return toast('Tap Yes or No first.', true);
      if (!n || n <= 0) return toast('Pick an amount first.', true);
      const back = Math.floor(n * (side ? e.yes_odds : e.no_odds));
      confirmSheet(`${fmt(n)} on ${sideName(side).toUpperCase()}?`, `If ${sideName(side)}, you get <b>${fmt(back)}</b> back. This is locked in, but you can cash out early for less.`, 'BET', async () => {
        const oldSvg = app.querySelector(`.stk[data-stk="${meId()}"] .sock`);
        const oldH = oldSvg ? oldSvg.getBoundingClientRect().height : 0;
        const oldMantel = app.querySelector('.mantel');
        const oldMH = oldMantel ? oldMantel.getBoundingClientRect().height : 0;
        const r = await rpc('place_bet', { p_player: meId(), p_event: id, p_side: side, p_stake: n }, `Bet placed! ${fmt(n)} on ${sideName(side)}.`);
        if (r) { ui.amt[id] = ''; render(); celebrate(meId(), oldH, oldMH); }
      });
      break;
    }
    case 'cashout': {
      const pos = position(id, meId());
      if (!pos) return;
      const e = S.events.find((x) => x.id === id);
      if (e && isRefundTime(e)) {
        confirmSheet(`Refund your ${fmt(pos.stake)}?`, `It hasn’t started yet, so you get all <b>${fmt(pos.exit)}</b> back and give up the chance at ${fmt(pos.pays)}.`, 'REFUND', () =>
          rpc('cash_out', { p_player: meId(), p_event: id }, (v) => `Refunded ${fmt(v)} coins.`));
        break;
      }
      confirmSheet(`Cash out for ${fmt(pos.exit)}?`, `You put in ${fmt(pos.stake)}. You’ll get <b>${fmt(pos.exit)}</b> back now and give up the chance at ${fmt(pos.pays)}.`, 'CASH OUT', () =>
        rpc('cash_out', { p_player: meId(), p_event: id }, (v) => `Cashed out ${fmt(v)} coins.`));
      break;
    }
    case 'unlock': {
      const v = (document.getElementById('pinin') || {}).value || '';
      const { error } = await sb.rpc('admin_verify', { p_pin: v });
      if (error) return toast('Wrong admin PIN.', true);
      localStorage.setItem('santa_admin_pin', v); toast('Admin unlocked.'); render();
      break;
    }
    case 'setpin': {
      const v = (document.getElementById('newpin') || {}).value || '';
      const r = await rpc('set_admin_pin', { p_old: null, p_new: v }, 'PIN saved.');
      if (r) { localStorage.setItem('santa_admin_pin', v); S.pinSet = true; render(); }
      break;
    }
    case 'changepin': {
      const v = (document.getElementById('pin-new') || {}).value || '';
      const r = await rpc('set_admin_pin', { p_old: pin(), p_new: v }, 'PIN changed.');
      if (r) { localStorage.setItem('santa_admin_pin', v); render(); }
      break;
    }
    case 'lock': localStorage.removeItem('santa_admin_pin'); render(); break;
    case 'saveev': {
      const e = S.events.find((x) => x.id === id);
      const ed = ui.edit[id] || {};
      const p = editPayload('ed', ed, e);
      if (!p) return;
      const r = await rpc('admin_save_event', { p_pin: pin(), p_id: id, p_title: ed.title ?? null, ...p, p_status: d.publish ? 'open' : null }, d.publish ? 'Saved and published.' : 'Saved.');
      if (r) { delete ui.edit[id]; render(); }
      break;
    }
    case 'newev': {
      const ne = ui.newEv;
      if (!ne.title || !ne.title.trim()) return toast('Give the event a name.', true);
      const p = editPayload('ne', ne, null);
      if (!p) return;
      if (p.p_yes_prob === null) p.p_yes_prob = 50;
      const r = await rpc('admin_save_event', { p_pin: pin(), p_id: null, p_title: ne.title.trim(), ...p, p_status: d.publish ? 'open' : 'draft' }, d.publish ? 'Event added.' : 'Draft saved.');
      if (r) { ui.newEv = { mode: 'prob' }; render(); }
      break;
    }
    case 'publish': rpc('admin_publish_drafts', { p_pin: pin() }, (n) => `Published ${n} events.`); break;
    case 'schedule': {
      const start = fromLocalInput(document.getElementById('sc-start').value);
      const hours = parseFloat(document.getElementById('sc-hours').value);
      if (!start || !(hours > 0)) return toast('Pick a start time and hours.', true);
      rpc('admin_schedule_unscheduled', { p_pin: pin(), p_starts_at: start, p_duration_minutes: Math.round(hours * 60) }, (n) => `Set the time for ${n} events.`);
      break;
    }
    case 'settings': {
      const g = (x) => document.getElementById(x).value;
      const split = g('st-split').split(/[^0-9.]+/).filter(Boolean).map((x) => parseInt(x, 10));
      rpc('admin_save_settings', { p_pin: pin(), p_starting: parseInt(g('st-start'), 10), p_min: parseInt(g('st-min'), 10), p_max: parseInt(g('st-max'), 10), p_pot: parseFloat(g('st-pot')) || 0, p_split: split }, 'Settings saved.');
      break;
    }
    case 'resolve': {
      const e = S.events.find((x) => x.id === id);
      const yes = d.v === '1';
      ui.modal = {
        title: `Settle as ${yes ? 'YES' : 'NO'}?`,
        html: `“${esc(e.title)}”. Open bets get paid out now. This can’t be undone.`,
        ok: `IT WAS ${yes ? 'YES' : 'NO'}`,
        settle: { id, yes, mins: REFUND_DEFAULT_MIN },
        fn: () => rpc('admin_resolve', { p_pin: pin(), p_event: id, p_outcome: yes, p_refund_minutes: ui.lastSettleMins }, `Settled as ${yes ? 'Yes' : 'No'}.`),
      };
      render();
      break;
    }
    case 'cancelev': {
      const e = S.events.find((x) => x.id === id);
      confirmSheet('Invalidate this event?', `“${esc(e.title)}” will be cancelled and every open bet refunded.`, 'INVALIDATE', () =>
        rpc('admin_cancel', { p_pin: pin(), p_event: id }, 'Invalidated. Everyone got their coins back.'));
      break;
    }
    case 'deleteev':
      confirmSheet('Delete this event?', 'Nobody has bet on it, so it will just disappear.', 'DELETE', async () => {
        const r = await rpc('admin_delete_event', { p_pin: pin(), p_event: id }, 'Deleted.');
        if (r && route().name === 'e') go('#/');
      });
      break;
    case 'admacc': {
      ui.adminOpen = ui.adminOpen === id ? null : id;
      render();
      if (ui.adminOpen) { const sec = app.querySelector('.adm'); if (sec) sec.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'nearest' }); }
      break;
    }
    case 'reset':
      confirmSheet('Reset the whole game?', 'Deletes every bet and all history, puts everyone back to the starting coins, and reopens settled and invalidated events. Odds, times, and cash-out settings stay as they are. Type RESET to confirm.', 'RESET', (typed) =>
        rpc('admin_reset_game', { p_pin: pin(), p_confirm: typed }, 'Game reset. Everyone’s back to the starting coins.'), 'Type RESET');
      break;
    case 'tbl-filter': ui.tbl.filter = d.f; render(); break;
    case 'tbl-selall': {
      const ids = tblList().filter(tblEditable).map((e) => e.id);
      const all = ids.length && ids.every((i) => ui.tbl.sel.has(i));
      ids.forEach((i) => (all ? ui.tbl.sel.delete(i) : ui.tbl.sel.add(i)));
      render();
      break;
    }
    case 'tbl-clearsel': ui.tbl.sel.clear(); render(); break;
    case 'tbl-bulk': {
      const ids = tblList().filter((e) => ui.tbl.sel.has(e.id) && tblEditable(e)).map((e) => e.id);
      const B = ui.tbl.bulk;
      if (d.k === 'prob' && !oddsTriple('prob', B.prob)) return toast('Enter a Yes chance from 1 to 99.', true);
      if (d.k === 'time' && !(parseFloat(B.hours) > 0) && !B.start) return toast('Pick a start time or hours.', true);
      ids.forEach((id) => {
        const ed = (ui.tbl.edits[id] ||= {});
        if (d.k === 'prob') { ed.mode = 'prob'; ed.val = String(B.prob); }
        if (d.k === 'time') { if (B.start) ed.start = B.start; if (parseFloat(B.hours) > 0) ed.hours = String(B.hours); }
        if (d.k === 'cash1') ed.cash = true;
        if (d.k === 'cash0') ed.cash = false;
        if (d.k === 'open' || d.k === 'draft') ed.status = d.k;
      });
      toast(`Changed ${ids.length} row${ids.length === 1 ? '' : 's'}. Tap Save all to keep it.`);
      render();
      break;
    }
    case 'tbl-discard': ui.tbl.edits = {}; render(); break;
    case 'tbl-save': {
      const dirty = S.events.filter(tblDirty);
      if (!dirty.length) return;
      const rows = dirty.map((e) => {
        const r = tblRow(e);
        return { id: e.id, title: r.title.trim(), yes_prob: r.tr.p, starts_at: fromLocalInput(r.start),
          duration_minutes: Math.round(parseFloat(r.hours) * 60), cash_out: r.cash, status: r.status };
      });
      const res = await rpc('admin_save_events', { p_pin: pin(), p_rows: rows }, (n) => `Saved ${n} event${n === 1 ? '' : 's'}.`);
      if (res) { dirty.forEach((e) => delete ui.tbl.edits[e.id]); render(); }
      break;
    }
    case 'modal-close': ui.modal = null; render(); break;
    case 'modal-ok': {
      const m = ui.modal;
      if (!m) return;
      const inputVal = m.input ? ((document.getElementById('modal-in') || {}).value || '') : null;
      if (m.settle) ui.lastSettleMins = m.settle.mins;
      ui.modal = null;
      render();
      if ((await m.fn(inputVal)) === 'reopen') { ui.modal = m; render(); focusModalInput(); }
      break;
    }
  }
}


/* ------------------------------------------------------------ motion */
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Navigate. Same hash means nothing fires, so render directly (that was the
// "frozen until you tap" bug after Switch).
function go(hash) {
  if (location.hash === hash || (hash === '#/' && (location.hash === '' || location.hash === '#'))) render();
  else location.hash = hash;
}

// Slide between screens: tabs move in bottom-bar order, an event page pushes in
// from the right and slides back out. Reduced motion gets a plain cross-fade.
const TAB_ORDER = ['markets', 'coins', 'leaders', 'admin', 'table']; // the Table opens from Admin, so it comes after it
let lastRoute = null;
function navDirection(from, to) {
  if (!from) return 'fade';
  if (to.name === 'e' && from.name !== 'e') return 'fwd';
  if (from.name === 'e' && to.name !== 'e') return 'back';
  const a = TAB_ORDER.indexOf(from.name), b = TAB_ORDER.indexOf(to.name);
  if (a >= 0 && b >= 0 && a !== b) return b > a ? 'fwd' : 'back';
  return 'fade';
}
function onRoute() {
  const to = route();
  ui.adminOpen = null; // the admin panel starts closed every time an event is opened
  ui.edit = {};
  const dir = reduceMotion() ? 'fade' : navDirection(lastRoute, to);
  if (to.name === 'e' && lastRoute && lastRoute.name !== 'e') ui.backTo = lastRoute.name === 'markets' ? '#/' : `#/${lastRoute.name}`;
  lastRoute = to;
  document.documentElement.dataset.vt = dir;
  if (document.startViewTransition) { document.startViewTransition(render); return; }
  render();
  const scr = app.querySelector('.screen');
  if (scr && dir !== 'fade') scr.animate([{ transform: `translateX(${dir === 'fwd' ? 48 : -48}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.16,1,.3,1)' });
}

// Swipe right on an event page to go back. (Tabs don't swipe: use the tab bar.)
let touch = null;
document.addEventListener('touchstart', (ev) => {
  const t = ev.touches[0];
  const busy = ui.modal || ev.touches.length > 1 || ev.target.closest('.twrap, .tabs, .sortbar, .chips, input, select, textarea, .slider');
  touch = busy ? null : { x: t.clientX, y: t.clientY, at: Date.now() };
}, { passive: true });
document.addEventListener('touchend', (ev) => {
  if (!touch || !me()) return;
  const t = ev.changedTouches[0];
  const dx = t.clientX - touch.x, dy = t.clientY - touch.y, dt = Date.now() - touch.at;
  touch = null;
  if (dt > 700 || Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy)) return;
  if (route().name === 'e' && dx > 0) go(ui.backTo || '#/');
}, { passive: true });

// Bet placed: the mantel comes into view, coins drop into your stocking, and
// the stocking grows from its old size to the new one with a little swing.
async function celebrate(pid, oldH, oldMH) {
  const stk = app.querySelector(`.stk[data-stk="${pid}"]`);
  const svg = stk && stk.querySelector('.sock');
  if (!svg) return;
  const reduce = reduceMotion();
  const N = 6, FALL = 520, GAP = 55;
  const box = stk.closest('.mantel').getBoundingClientRect();
  const needScroll = box.top < 60 || box.bottom > innerHeight - 90;
  // Hold the stocking at its old size from the first frame; it grows once the coins land.
  const newH = svg.getBoundingClientRect().height;
  const grow = !reduce && oldH && Math.abs(oldH - newH) > 1 ? oldH / newH : 0;
  if (grow) svg.style.transform = `scale(${grow})`;
  if (needScroll) {
    stk.closest('.mantel').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    if (!reduce) await new Promise((res) => { let done = false; const fin = () => { if (!done) { done = true; res(); } }; addEventListener('scrollend', fin, { once: true }); setTimeout(fin, 900); });
  }
  const lab = stk.querySelector('.lab');
  if (reduce) {
    lab.animate([{ boxShadow: '0 0 0 2px #F6C344, 0 0 0 0 rgba(246,195,68,0)' }, { boxShadow: '0 0 0 2px #F6C344, 0 0 0 10px rgba(246,195,68,.5)' }, { boxShadow: '0 0 0 2px #F6C344, 0 0 0 0 rgba(246,195,68,0)' }], { duration: 1000 });
    return;
  }
  const r = svg.getBoundingClientRect();
  const tx = r.left + r.width * (16.5 / 48.5), ty = r.top + 2;
  for (let i = 0; i < N; i++) {
    const c = document.createElement('div');
    c.className = 'flycoin';
    c.innerHTML = coin(20);
    c.style.left = `${tx - 10}px`;
    c.style.top = `${ty - 10}px`;
    document.body.appendChild(c);
    const sx = (Math.random() - 0.5) * 70, sy = -150 - Math.random() * 60, spin = 360 + Math.random() * 360;
    c.animate([
      { transform: `translate(${sx}px, ${sy}px) rotate(0deg) scale(.9)`, opacity: 0 },
      { opacity: 1, offset: 0.12 },
      { transform: `translate(0, -4px) rotate(${spin}deg) scale(1)`, opacity: 1, offset: 0.88 },
      { transform: `translate(0, 8px) rotate(${spin}deg) scale(.35)`, opacity: 0 },
    ], { duration: FALL, delay: i * GAP, easing: 'cubic-bezier(.45,0,.8,.4)', fill: 'backwards' }).onfinish = () => c.remove();
  }
  const after = FALL * 0.85;
  const mEl = stk.closest('.mantel'), newMH = mEl.getBoundingClientRect().height;
  if (oldMH && Math.abs(oldMH - newMH) > 1) mEl.animate([{ height: `${oldMH}px` }, { height: `${newMH}px` }], { duration: 650, delay: after, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
  if (grow) {
    const a = svg.animate([{ transform: `scale(${grow})` }, { transform: 'scale(1)' }], { duration: 650, delay: after, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
    a.onfinish = () => { svg.style.transform = ''; a.cancel(); };
  }
  const cuff = stk.querySelector('.cuff');
  if (cuff && grow) cuff.animate([{ transform: 'scale(.7)', opacity: .6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 420, delay: after, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
  stk.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-7deg)' }, { transform: 'rotate(5deg)' }, { transform: 'rotate(-2deg)' }, { transform: 'rotate(0)' }],
    { duration: 700, delay: after + (N - 1) * GAP * 0.5, easing: 'ease-out' });
  lab.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 380, delay: after + (N - 1) * GAP, easing: 'cubic-bezier(.16,1,.3,1)' });
}

/* ------------------------------------------------------------ updates */
// A home-screen web app has no reload button, and iOS keeps serving the old
// index.html (and with it the old app.js) from its cache. So: check for a newer
// build on launch and whenever the app comes back into view, and let players
// pull down at the top of any page to reload fresh.
const APP_V = +(((document.currentScript && document.currentScript.src) || '').match(/[?&]v=(\d+)/) || [])[1] || 0;
function freshReload() {
  // A new query string makes the browser fetch index.html again instead of using
  // its cached copy; that page names the newest app.js and style.css.
  const u = new URL(location.href);
  u.searchParams.set('r', Date.now().toString(36));
  location.replace(u.toString());
}
let lastCheck = 0;
async function checkForUpdate() {
  if (!APP_V || Date.now() - lastCheck < 30000) return;
  lastCheck = Date.now();
  try {
    const res = await fetch(`${location.pathname}?check=${Date.now()}`, { cache: 'no-store' });
    const v = +((await res.text()).match(/app\.js\?v=(\d+)/) || [])[1] || 0;
    // Remember the version we jumped to, so a slow CDN can't cause a reload loop.
    if (v > APP_V && sessionStorage.getItem('santa_tried_v') !== String(v) && !ui.modal) {
      sessionStorage.setItem('santa_tried_v', String(v));
      freshReload();
    }
  } catch (e) { /* offline: try again next time */ }
}

// Pull to refresh: drag down from the very top of a page and let go. The page follows
// your finger, and an ornament on a string hangs in the red gap above it.
const ptr = document.createElement('div');
ptr.className = 'ptr';
ptr.setAttribute('aria-hidden', 'true');
ptr.innerHTML = `<i class="str"></i><span class="o">${coin(24)}</span><span class="t">Pull to refresh</span>`;
document.body.appendChild(ptr);
// About 250px of finger travel to arm it, so a casual scroll-up at the top doesn't.
const PULL = 120, PULL_RESIST = 0.5;
let pull = null;
// Touch events can arrive faster than the screen paints, so only the last one in each
// frame is drawn. Everything moved here is a transform or an opacity, which the GPU
// handles without re-laying out or repainting the page.
let pullFrame = 0, pullNext = 0;
function queuePull(d) {
  pullNext = d;
  if (!pullFrame) pullFrame = requestAnimationFrame(() => { pullFrame = 0; setPull(pullNext); });
}
// The ornament sits in the middle of the gap the pull opens.
function setPull(d) {
  const L = Math.max(0, d * 0.5 - 16), scr = app.querySelector('.screen');
  if (scr) scr.style.transform = d ? `translate3d(0, ${d}px, 0)` : '';
  // The ornament fades in as it is pulled down from just above the top, rather than popping in.
  const k = Math.min(1, d / (PULL * 0.68)), o = ptr.querySelector('.o'), str = ptr.querySelector('.str');
  str.style.transform = `scaleY(${L})`;
  str.style.opacity = k;
  o.style.opacity = k;
  o.style.transform = `translate3d(-50%, ${L - 34 * (1 - k)}px, 0) rotate(${Math.sin(d / 18) * 10}deg) scale(${0.7 + 0.3 * k})`;
  const t = ptr.querySelector('.t'), t0 = PULL * 0.75;
  t.style.transform = `translate3d(30px, ${L}px, 0)`;
  t.style.opacity = d > t0 ? Math.min(1, (d - t0) / 28) : 0;
  const ready = d >= PULL;
  if (ready !== ptr.classList.contains('ready')) {
    ptr.classList.toggle('ready', ready);
    t.textContent = ready ? 'Let go to refresh' : 'Pull to refresh';
  }
}
document.addEventListener('touchstart', (ev) => {
  const t = ev.touches[0];
  pull = (scrollY <= 0 && ev.touches.length === 1 && !ui.modal && !document.querySelector('.cf') && !ev.target.closest('input, select, textarea, .coinslide'))
    ? { x: t.clientX, y: t.clientY, d: 0, on: false } : null;
}, { passive: true });
document.addEventListener('touchmove', (ev) => {
  if (!pull) return;
  const t = ev.touches[0], dx = t.clientX - pull.x, dy = t.clientY - pull.y;
  if (!pull.on) {
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) { pull = null; return; } // a sideways swipe
    if (dy < 10 || scrollY > 0) return;
    pull.on = true;
    ptr.classList.add('on');
    const scr = app.querySelector('.screen');
    // Its own GPU layer while it moves, so the page slides instead of repainting every frame.
    if (scr) { scr.style.transition = 'none'; scr.classList.add('pulling'); }
  }
  pull.d = Math.max(0, Math.min((dy - 10) * PULL_RESIST, PULL + 40));
  queuePull(pull.d);
}, { passive: true });
function endPull(ev) {
  if (!pull) return;
  const go = ev.type === 'touchend' && pull.on && pull.d >= PULL;
  pull = null;
  if (pullFrame) { cancelAnimationFrame(pullFrame); pullFrame = 0; }
  const scr = app.querySelector('.screen');
  if (scr) scr.style.transition = 'transform .4s cubic-bezier(.16,1,.3,1)';
  ptr.classList.add('settle');
  if (go) {
    ptr.classList.add('busy');
    ptr.querySelector('.t').textContent = 'Refreshing…';
    setPull(PULL);
    freshReload();
    return;
  }
  setPull(0);
  setTimeout(() => {
    ptr.classList.remove('on', 'ready', 'settle');
    if (scr) { scr.style.transition = ''; scr.classList.remove('pulling'); }
  }, 400);
}
document.addEventListener('touchend', endPull, { passive: true });
document.addEventListener('touchcancel', endPull, { passive: true });

/* ------------------------------------------------------------ boot */
async function boot() {
  // Tidy the address after a fresh reload.
  const u = new URL(location.href);
  if (u.searchParams.has('r')) {
    u.searchParams.delete('r');
    history.replaceState(null, '', u.toString());
  }
  checkForUpdate();
  try {
    await Promise.all([load(), syncClock()]);
    const { data } = await sb.rpc('admin_pin_is_set');
    S.pinSet = data !== false;
    render();
    if (document.fonts) document.fonts.ready.then(() => render()); // stocking widths depend on the name font
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="screen"><div class="brand">SANTA MARKET</div><h1 class="big">UH OH</h1><p class="sub">Couldn’t load the game. Check your connection and try again.</p><button class="btn gold" onclick="location.reload()">TRY AGAIN</button></div>`;
    return;
  }
  lastRoute = route();
  window.addEventListener('hashchange', onRoute);
  sb.channel('santa').on('postgres_changes', { event: '*', schema: 'public' }, scheduleReload).subscribe();
  setInterval(tick, 1000);
  setInterval(scheduleReload, 30000);
  setInterval(syncClock, 300000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { syncClock(); scheduleReload(); checkForUpdate(); } });
}
boot();
