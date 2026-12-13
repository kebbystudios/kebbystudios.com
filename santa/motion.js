// Santa Market motion: the animations Kevin picked in the motion lab.
// Loads after app.js and hooks into its render, act, rpc, celebrate, and confirmSheet.
// Every hook wraps the one before it, so they all run together.
'use strict';
{
const RM = reduceMotion();
const sleep = (ms) => new Promise((r) => window.setTimeout(r, ms));
// Lookups stay inside the app unless another root is given.
const $ = (s, r = app) => r.querySelector(s);
const $$ = (s, r = app) => [...r.querySelectorAll(s)];
const OUT = 'cubic-bezier(.16,1,.3,1)';
const BACK = 'cubic-bezier(.34,1.56,.64,1)';

/* ----------------------------------------------------------- helpers */
// While a screen change is revealing the new screen, arrival motion holds its first pose and starts
// once the reveal is done, so you see it from the beginning and nothing jumps when the reveal ends.
let revealEnd = 0;
const lag = () => Math.max(0, revealEnd - performance.now());
const later = (fn, ms = 0) => window.setTimeout(fn, ms + lag());
// A layer laid over el that only fades (and grows): a cheap stand-in for animating a shadow.
function overlay(el, cls, style, frames, o) {
  if (!el || RM) return null;
  const x = document.createElement('span');
  x.className = cls;
  x.setAttribute('aria-hidden', 'true');
  Object.assign(x.style, style);
  el.appendChild(x);
  const a = A(x, frames, { fill: 'both', ...o });
  const done = () => x.remove();
  if (a) { a.onfinish = done; a.oncancel = done; } else done();
  return a;
}
function A(el, frames, o = {}) {
  if (!el) return null;
  if (RM) return el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 220 });
  return el.animate(frames, { easing: OUT, fill: 'backwards', ...o, delay: (o.delay || 0) + lag() });
}
const numOf = (el) => Number(String(el ? el.textContent : '').replace(/[^\d.-]/g, '')) || 0;
const textNode = (el) => el && [...el.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.nodeValue));
const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
// Eased count from one number to another.
function count(node, from, to, dur = 450, show = (n) => fmt(n)) {
  if (!node) return;
  if (RM || from === to) { node.nodeValue = show(to); return; }
  const t0 = performance.now() + lag();
  const step = (t) => {
    const k = Math.max(0, Math.min(1, (t - t0) / dur)), e = 1 - (1 - k) ** 3;
    node.nodeValue = show(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  node.nodeValue = show(from);
  requestAnimationFrame(step);
}
// Quick tick: steps through every number on the way (10, 11, 12, 13, 14, 15).
function quickTick(node, from, to) {
  if (!node) return;
  const n = Math.abs(to - from);
  if (RM || !n) { node.nodeValue = fmt(to); return; }
  const dur = Math.min(380, n * 45), t0 = performance.now() + lag();
  const step = (t) => {
    const k = Math.max(0, Math.min(1, (t - t0) / dur));
    node.nodeValue = fmt(Math.round(from + (to - from) * k));
    if (k < 1) requestAnimationFrame(step);
  };
  node.nodeValue = fmt(from);
  requestAnimationFrame(step);
}
const STAR = '<svg viewBox="0 0 20 20" width="14" height="14"><path d="M10 0L12 8L20 10L12 12L10 20L8 12L0 10L8 8Z" fill="#F6C344"/></svg>';
function burst(el, n = 10, dist = 60) {
  if (RM || !el) return;
  const [cx, cy] = center(el);
  for (let i = 0; i < n; i++) {
    const s = document.createElement('div');
    s.className = 'fx-spark';
    s.innerHTML = STAR;
    s.style.left = `${cx - 7}px`; s.style.top = `${cy - 7}px`;
    document.body.appendChild(s);
    const ang = (i / n) * Math.PI * 2 + Math.random() * 0.4, dd = dist * (0.7 + Math.random() * 0.5);
    s.animate([{ transform: 'scale(.3) rotate(0)', opacity: 1 }, { transform: `translate(${Math.cos(ang) * dd}px, ${Math.sin(ang) * dd}px) scale(1) rotate(160deg)`, opacity: 1, offset: 0.6 }, { transform: `translate(${Math.cos(ang) * dd * 1.15}px, ${Math.sin(ang) * dd * 1.15 + 10}px) scale(.2) rotate(220deg)`, opacity: 0 }],
      { duration: 700, easing: 'cubic-bezier(.2,.8,.4,1)' }).onfinish = () => s.remove();
  }
}
// A coin flying along a curve from one point to another.
// A coin flies in an arc from one spot to another. Each end can be a point [x, y], an element (its
// center), or a function that returns a point. Ends are read again on every frame, so the coin still
// lands on its target if the page scrolls or the target moves while it is in the air.
const spots = new WeakMap(); // where each coin target is, measured once per frame
function flyCoin(from, to, { delay = 0, dur = 700, lift = 140, size = 22, spin = 540, end = 0.4 } = {}) {
  const at = (e, now) => {
    if (Array.isArray(e)) return e;
    const m = spots.get(e);
    if (m && m.now === now) return m.p;
    let p = typeof e === 'function' ? e() : e.isConnected ? center(e) : null;
    if (!(p && Number.isFinite(p[0]) && Number.isFinite(p[1]))) p = null;
    spots.set(e, { now, p });
    return p;
  };
  return new Promise((res) => {
    if (RM) return res();
    const c = document.createElement('div');
    c.className = 'flycoin';
    c.style.width = c.style.height = `${size}px`;
    c.style.left = c.style.top = '0px';
    c.style.opacity = 0;
    c.innerHTML = coin(size);
    document.body.appendChild(c);
    let p0 = at(from, -1), p1 = at(to, -1) || p0;
    const ease = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
    const t0 = performance.now() + delay;
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - t0) / dur));
      if (t > 0) { p0 = at(from, now) || p0; p1 = at(to, now) || p1; }
      if (!p0) { c.remove(); return res(); }
      const k = ease(t), [x0, y0] = p0, [x1, y1] = p1 || p0;
      const mx = (x0 + x1) / 2, my = Math.min(y0, y1) - lift;
      const x = (1 - k) ** 2 * x0 + 2 * (1 - k) * k * mx + k * k * x1, y = (1 - k) ** 2 * y0 + 2 * (1 - k) * k * my + k * k * y1;
      c.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px) rotate(${spin * k}deg) scale(${1 - (1 - end) * k ** 3})`;
      c.style.opacity = now < t0 ? 0 : t < 0.1 ? t * 10 : t > 0.9 ? 0.2 + (1 - t) * 8 : 1;
      if (t < 1) requestAnimationFrame(step); else { c.remove(); res(); }
    };
    requestAnimationFrame(step);
  });
}
function flip(before, els, keyOf, o = {}) {
  els.forEach((el) => {
    const r0 = before.get(keyOf(el));
    if (!r0) return;
    const r1 = el.getBoundingClientRect(), dx = r0.left - r1.left, dy = r0.top - r1.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    A(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 560, ...o });
  });
}
function whenSeen(el, fn, threshold = 0.35) {
  if (!el) return;
  const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); fn(); } }, { threshold });
  io.observe(el);
}
// Waits for a smooth scroll to finish (or a short time if the browser never says).
const scrolled = (max = 1000) => new Promise((res) => { let done = false; const fin = () => { if (!done) { done = true; res(); } }; addEventListener('scrollend', fin, { once: true }); later(fin, max); });

function wallet(amount) {
  const w = document.createElement('div');
  w.className = 'fx-wallet';
  w.innerHTML = `${coin(22)}<span>${fmt(amount)}</span>`;
  document.body.appendChild(w);
  return w;
}
const walletAway = (w) => { w.animate([{ transform: 'translate(-50%, 0)', opacity: 1 }, { transform: 'translate(-50%, -80px)', opacity: 0 }], { duration: 320, easing: 'ease-in', fill: 'forwards' }).onfinish = () => w.remove(); };

// Thin red and green paper strips that flutter as they fall.
const Confetti = (() => {
  let cv, cx, parts = [], raf = 0;
  const COLORS = ['#C41E3A', '#E8384F', '#A3162F', '#146B3A', '#2FA35F', '#0F4D2A'];
  const setup = () => {
    if (cv) return;
    cv = document.createElement('canvas');
    cv.className = 'fx-confetti';
    document.body.appendChild(cv);
    const size = () => { const d = devicePixelRatio || 1; cv.width = innerWidth * d; cv.height = innerHeight * d; cx = cv.getContext('2d'); cx.setTransform(d, 0, 0, d, 0, 0); };
    size(); addEventListener('resize', size);
  };
  const loop = () => {
    cx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((q) => q.y < innerHeight + 30 && q.life-- > 0);
    for (const q of parts) {
      q.vy = Math.min(q.vy + q.g, q.max); q.vx *= 0.985; q.ph += q.vp;
      q.x += q.vx + Math.sin(q.ph) * q.sway; q.y += q.vy; q.rot += q.vr;
      cx.save(); cx.translate(q.x, q.y); cx.rotate(q.rot); cx.scale(1, Math.cos(q.ph * 1.3));
      cx.fillStyle = q.c; cx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h); cx.restore();
    }
    raf = parts.length ? requestAnimationFrame(loop) : 0;
  };
  const add = (q) => { parts.push({ w: 2 + Math.random() * 1.6, h: 9 + Math.random() * 9, c: COLORS[(Math.random() * COLORS.length) | 0], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.25, ph: Math.random() * 6, vp: 0.08 + Math.random() * 0.12, sway: 0.4 + Math.random() * 0.9, g: 0.18, max: 4.4 + Math.random() * 2, life: 420, ...q }); };
  return {
    async snow(ms = 2600, rate = 3) { if (RM) return; setup(); const t0 = Date.now(); while (Date.now() - t0 < ms) { for (let i = 0; i < rate; i++) add({ x: Math.random() * innerWidth, y: -20, vx: (Math.random() - 0.5) * 1.5, vy: 1 + Math.random() * 2, g: 0.04, max: 1.6 + Math.random() * 1.2 }); if (!raf) loop(); await sleep(50); } },
  };
})();

/* ----------------------------------------------------------- hooks */
const afterRender = [];
const onRender = (f) => afterRender.push(f);
const baseRender = render;
// While a bet or cash out is animating, redraws of the same screen (live updates) wait until it ends.
let held = null;
function holdRenders() {
  held = { hash: location.hash, pending: false };
  const mine = held;
  return () => { if (held !== mine) return; held = null; if (mine.pending) render(); };
}
render = function () {
  if (held && held.hash === location.hash) { held.pending = true; return; }
  const prevHash = render._route;
  const before = new Map(), shelf0 = shelfState();
  $$('[data-eid], .fi[data-k], .lead[data-pid]').forEach((el) => before.set(el.dataset.eid || el.dataset.k || el.dataset.pid, el.getBoundingClientRect()));
  baseRender();
  if (!S.loaded) return;
  const ctx = { arrived: prevHash !== location.hash, before, shelf: shelf0, route: route() };
  afterRender.forEach((f) => { try { f(ctx); } catch (e) { console.error(e); } });
};
function wrapAct(fn) { const prev = act; act = async function (a, d = {}) { return fn(a, d, () => prev(a, d)); }; }
let holdBalance = false; // cash out ticks the header balance itself

// Screen changes use the browser's own reveal (style.css), which runs on the GPU and stays smooth.
// Arrival motion on the new screen waits for it (see lag above).
// A tap during the reveal ends it early and goes through to whatever is under your finger.
if (document.startViewTransition) {
  const start = document.startViewTransition.bind(document);
  let running = null;
  document.startViewTransition = (cb) => {
    const dir = document.documentElement.dataset.vt;
    revealEnd = performance.now() + (dir === 'fwd' || dir === 'back' ? 500 : 260);
    const t = start(cb);
    running = t;
    t.finished.finally(() => { if (running === t) { running = null; revealEnd = 0; } });
    return t;
  };
  document.addEventListener('click', (e) => {
    if (!running || !e.isTrusted) return;
    e.preventDefault();
    e.stopPropagation();
    const t = running, x = e.clientX, y = e.clientY;
    t.skipTransition();
    t.finished.finally(() => requestAnimationFrame(() => { const el = document.elementFromPoint(x, y); if (el) el.click(); }));
  }, true);
}

// Remember where you tapped, for the circle reveal.
document.addEventListener('pointerdown', (e) => {
  document.documentElement.style.setProperty('--tx', `${e.clientX}px`);
  document.documentElement.style.setProperty('--ty', `${e.clientY}px`);
}, true);

// Leaving the welcome screen counts as arriving at Markets, so the list hangs in.
wrapAct(async (a, d, go) => {
  if (a === 'welcome-done') render._route = null;
  return go();
});

/* Markets list arriving: cards drop in and swing to rest; ornaments swing 1 second longer. */
{
  let lastTab = ui.tab;
  onRender(({ arrived, route: r }) => {
    if (r.name !== 'markets' || $('.screen.welcome') || !me()) return;
    if (!arrived && ui.tab === lastTab) return;
    lastTab = ui.tab;
    // The cards stay in place; only their ornaments swing on their hooks and come to rest.
    $$('.list > .card').forEach((c) => {
      $$('.orn', c).forEach((o, j) => {
        o.style.transformOrigin = '50% -8px';
        const amp = 15 - j * 2.5, steps = [0, 1, -0.78, 0.55, -0.34, 0.17, -0.06, 0];
        A(o, steps.map((k) => ({ transform: `rotate(${k * amp}deg)`, easing: 'ease-in-out' })), { duration: 1560 - j * 80, delay: 60 + j * 80, easing: 'linear', fill: 'none' });
      });
    });
  });
}

/* Open, My bets, and Settled tabs: the tapped tab squishes and springs back. */
wrapAct(async (a, d, go) => {
  if (a !== 'tab') return go();
  const res = await go();
  A($('.tabs .tab.on'), [{ transform: 'scale(.86)' }, { transform: 'scale(1.08)', offset: 0.55 }, { transform: 'none' }], { duration: 380, easing: 'ease-out' });
  return res;
});

/* Sort and shuffle: each card slides from its old spot to its new one. */
onRender(({ before, route: r }) => {
  if (r.name !== 'markets' || !ui.resorted) return;
  const list = $('.list');
  if (!list) return;
  list.classList.remove('resort');
  flip(before, $$('.list > .card'), (el) => el.dataset.eid, { duration: 600 });
});

/* Tapping Yes or No: squish and pop with a gold ring, swing, sparkles, and the spotlight that stays. */
wrapAct(async (a, d, go) => {
  if (a !== 'side') return go();
  const prev = ui.side[Number(d.id)];
  const res = await go();
  const sel = $('.orn.lg.sel'), other = $('.orn.lg:not(.sel)');
  if (!sel) return res;
  const s0 = prev === undefined ? 1 : 0.84, o0 = prev === undefined ? 1 : 0.5;
  A(other, [{ scale: prev === undefined ? '1' : '1.02', opacity: 1 }, { scale: '.84', opacity: 0.5 }], { duration: 420, fill: 'none' });
  sel.style.transformOrigin = '50% 25%';
  A(sel, [{ scale: `${s0}`, opacity: o0 }, { scale: '.86', opacity: 1, offset: 0.22 }, { scale: '1.05', offset: 0.58 }, { scale: '1.02', opacity: 1 }], { duration: 520, fill: 'none' });
  if (!RM) {
    sel.animate([0, -12, 9, -5, 2, 0].map((k) => ({ rotate: `${k}deg` })), { duration: 1100, easing: 'ease-in-out' });
    const ring = document.createElement('span');
    ring.className = 'fx-ring';
    sel.appendChild(ring);
    ring.animate([{ transform: 'scale(.85)', opacity: 1 }, { transform: 'scale(1.4)', opacity: 0 }], { duration: 620, easing: OUT }).onfinish = () => ring.remove();
  }
  burst(sel, 14, 80);
  return res;
});

/* The coin slider: the amount ticks quickly through every number. */
{
  let prev = null;
  onRender(() => { const el = $('input.cs'); prev = el ? Number(el.value) : null; });
  app.addEventListener('input', (ev) => {
    if (!ev.target.matches('input.cs')) return;
    const v = Number(ev.target.value);
    if (prev !== null && prev !== v) quickTick(textNode($('#cs-v')), prev, v);
    prev = v;
  });
}

/* The payout math: builds piece by piece when you pick a side; the stake and payout tick as you slide. */
{
  let prev = null;
  const read = () => {
    const eq = $('#preview .eq');
    if (!eq) return null;
    return { stake: numOf($('.stake', eq)), back: numOf($('.back', eq)), side: ui.side[route().id] };
  };
  const play = () => {
    const now = read();
    if (!now) { prev = null; return; }
    const eq = $('#preview .eq'), eqt = $('#preview .eqt');
    if (!prev || prev.side !== now.side) {
      [...eq.children].forEach((p, i) => A(p, i === 4 ? [{ opacity: 0, transform: 'translateY(-20px) scale(.6)' }, { opacity: 1, transform: 'none' }] : [{ opacity: 0, transform: 'translateY(8px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: i === 4 ? 460 : 280, delay: i * 95, easing: i === 4 ? BACK : OUT }));
      A(eqt, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 560 });
    } else {
      [['.stake', prev.stake, now.stake], ['.back', prev.back, now.back]].forEach(([sel, a, b], i) => {
        if (a === b) return;
        const chip = $(sel, eq);
        quickTick(textNode(chip), a, b);
        A(chip, [{ transform: 'scale(1.1)' }, { transform: 'none' }], { duration: 260, delay: i * 60 });
      });
    }
    prev = now;
  };
  onRender(play);
  app.addEventListener('input', (ev) => { if (ev.target.matches('input.cs')) play(); });
}

/* Stockings: a stocking's anchor is the top of its leg, right under its hook. Growing and shrinking
   happen around that point, so the stocking never drifts sideways or snaps at the end. */
const legFrac = (svg) => (/^-5\b/.test(svg.getAttribute('viewBox') || '') ? 0.5 : 16.5 / 48.5); // tiny stocking : full one
// The leg is the stocking's main body: the tiny stocking's leg is 21 of its 45 units wide, a full one's 32 of 48.5.
const legPart = (svg) => (legFrac(svg) === 0.5 ? 21 / 45 : 32 / 48.5);
function sockBox(svg) { const r = svg.getBoundingClientRect(); return { x: r.left + r.width * legFrac(svg), y: r.top, w: r.width * legPart(svg), h: r.height }; }
const sockTf = (s) => `translate(${s.x}px, ${s.y}px) scale(${s.sx}, ${s.sy})`;
const lerpSt = (a, b, p) => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, sx: a.sx + (b.sx - a.sx) * p, sy: a.sy + (b.sy - a.sy) * p });
const SAME = { x: 0, y: 0, sx: 1, sy: 1 };
// The transform that makes a stocking whose natural box is `to` line up with box `from`, leg on leg.
const sockFrom = (from, to) => ({ x: from.x - to.x, y: from.y - to.y, sx: from.w / to.w, sy: from.h / to.h });
// Moves a stocking smoothly from wherever it is right now to state `st`.
function sockTo(svg, st, dur = 260) {
  svg.style.transformOrigin = `${legFrac(svg) * 100}% 0`;
  const cur = getComputedStyle(svg).transform, m = cur && cur !== 'none' ? new DOMMatrix(cur) : null;
  const from = m ? { x: m.e, y: m.f, sx: m.a, sy: m.d } : SAME;
  if (svg._an) svg._an.cancel();
  svg.style.transform = sockTf(st);
  svg._an = dur ? svg.animate([{ transform: sockTf(from) }, { transform: sockTf(st) }], { duration: dur, easing: 'cubic-bezier(.3,.7,.4,1)' }) : null;
}
// The mantel's own height (what its style sets, without the border), so held heights match a redraw exactly.
const mantelHeight = (m) => parseFloat(getComputedStyle(m).height) || m.getBoundingClientRect().height;
// The YES / NO bar on the mantel shelf: how wide the YES side is and both totals.
function shelfState(m = $('.mantel')) {
  const y = m && $('.shelf .y', m), n = m && $('.shelf .n', m);
  return y && n ? { w: y.style.width, y: numOf(y), n: numOf(n) } : null;
}
const shelfText = { y: (v) => `YES ${fmt(v)}`, n: (v) => `${fmt(v)} NO` };
// The red strip is scaled rather than resized, so the GPU slides it without re-laying out the page.
const fillTf = (w) => `scaleX(${(parseFloat(w) || 50) / 100})`;
function setShelf(m, st) {
  const y = $('.shelf .y', m), n = $('.shelf .n', m), f = $('.shelf .fill', m);
  if (!st || !y || !n) return;
  y.style.width = st.w;
  if (f) f.style.transform = fillTf(st.w);
  const ty = textNode(y), tn = textNode(n);
  if (ty) ty.nodeValue = shelfText.y(st.y);
  if (tn) tn.nodeValue = shelfText.n(st.n);
}
// Slides the YES side to its new width while both totals count to their new values.
function slideShelf(m, from, to, dur = 700, delay = 0) {
  const y = $('.shelf .y', m), n = $('.shelf .n', m), f = $('.shelf .fill', m);
  if (!from || !to || !y || !n) return;
  y.style.width = to.w;
  if (f) {
    f.style.transform = fillTf(to.w);
    if (from.w !== to.w) f.animate([{ transform: fillTf(from.w) }, { transform: fillTf(to.w) }], { duration: dur, delay, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'backwards' });
  }
  later(() => {
    count(textNode(y), from.y, to.y, dur, shelfText.y);
    count(textNode(n), from.n, to.n, dur, shelfText.n);
  }, delay);
}
let shelfBusy = false, betRunning = false; // a bet or cash out is sliding the bar itself
// Where every stocking on the mantel is, relative to the mantel, plus the mantel itself.
function snapMantel() {
  const m = $('.mantel');
  if (!m) return null;
  const mr = m.getBoundingClientRect(), stk = new Map();
  $$('.stk', m).forEach((x) => {
    const r = x.getBoundingClientRect(), svg = $('.sock', x), b = svg && sockBox(svg);
    stk.set(x.dataset.stk, { left: r.left - mr.left, top: r.top - mr.top, width: r.width, html: x.innerHTML, sock: b && { x: b.x - mr.left, y: b.y - mr.top, w: b.w, h: b.h } });
  });
  return { top: mr.top, height: mantelHeight(m), stk, shelf: shelfState(m) };
}
// After a redraw: keep the mantel where it was on screen (no jump), and hold each stocking at its old spot.
function holdMantel(snap) {
  const m = $('.mantel');
  if (!m || !snap) return null;
  const dy = m.getBoundingClientRect().top - snap.top;
  if (Math.abs(dy) > 0.5) window.scrollBy({ top: dy, behavior: 'instant' });
  const mr = m.getBoundingClientRect(), stks = $$('.stk', m);
  stks.forEach((x) => { const o = snap.stk.get(x.dataset.stk); if (!o) return; const r = x.getBoundingClientRect(); const dx = o.left - (r.left - mr.left); if (Math.abs(dx) > 0.5) x.style.transform = `translateX(${dx}px)`; });
  return { m, stks };
}
// Everyone slides from their held spot to their new one.
function releaseMantel(stks) {
  stks.forEach((x) => { const from = x.style.transform; x.style.transform = ''; if (from) A(x, [{ transform: from }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.65,0,.35,1)' }); });
}
const wiggle = (el, delay = 0) => A(el, [{ rotate: '0deg' }, { rotate: '-7deg' }, { rotate: '5deg' }, { rotate: '-2.5deg' }, { rotate: '1deg' }, { rotate: '0deg' }], { duration: 760, delay, easing: 'ease-in-out', fill: 'none' });
// Smooth scroll so the mantel is fully on screen, only if it is not already.
async function showMantel(m) {
  const box = m.getBoundingClientRect();
  if (box.top < 60 || box.bottom > innerHeight - 90) { m.scrollIntoView({ block: 'center', behavior: 'smooth' }); await scrolled(); }
}
let preBet = null; // the mantel just before a bet is sent

/* Live updates on an event: when someone else bets or cashes out, the YES / NO bar slides to its new split. */
onRender(({ arrived, shelf, route: r }) => {
  if (r.name !== 'e' || arrived || shelfBusy || !shelf) return;
  const m = $('.mantel'), to = shelfState(m);
  if (!to || (to.w === shelf.w && to.y === shelf.y && to.n === shelf.n)) return;
  setShelf(m, shelf);
  slideShelf(m, shelf, to, 700);
});

/* Placing a bet: your wallet drops in, pays coins into your stocking, and counts down. */
{
  let stake = 0;
  wrapAct(async (a, d, go) => {
    if (a === 'bet') stake = parseInt(ui.amt[Number(d.id)], 10) || 0;
    return go();
  });
  celebrate = async function (pid, oldH, oldMH) {
    const release = holdRenders(); // live updates wait, so the stocking stays put while coins fly into it
    betRunning = true;
    try { await placeBet(pid); } finally { betRunning = false; shelfBusy = false; release(); }
  };
  async function placeBet(pid) {
    const snap = preBet; preBet = null;
    const stkOf = () => $(`.stk[data-stk="${pid}"]`);
    const stk = stkOf(), svg = stk && $('.sock', stk);
    if (!svg || RM) return;
    const side = ui.side[route().id];
    const held = holdMantel(snap); // no jump: the mantel stays put on screen and the stockings hold their spots
    const m = held ? held.m : stk.closest('.mantel');
    const lab = $('.lab', stk), cuff = $('.cuff', stk), labT = textNode(lab);
    const total = labT ? numOf({ textContent: labT.nodeValue }) : stake, before = Math.max(0, total - stake);
    // Your stocking starts at its old size and spot (a tiny one if this is your first bet here).
    const old = snap && snap.stk.get(pid), mr = m.getBoundingClientRect();
    const start = old && old.sock ? sockFrom({ x: old.sock.x + mr.left, y: old.sock.y + mr.top, w: old.sock.w, h: old.sock.h }, sockBox(svg)) : SAME;
    sockTo(svg, start, 0);
    if (labT) labT.nodeValue = fmt(before);
    if (!before && cuff) cuff.style.opacity = 0;
    // The mantel keeps its old height from the first frame after the redraw; it grows with the stocking below.
    const shelfTo = shelfState(m);
    if (snap) setShelf(m, snap.shelf); // the bar waits for the coins
    const oldMH = snap ? snap.height : 0, newMH = mantelHeight(m), resize = oldMH && Math.abs(oldMH - newMH) > 1;
    if (resize) m.style.height = `${oldMH}px`;
    await showMantel(m);
    const bal = me().coins, w = wallet(bal + stake), wT = textNode($('span', w));
    A(w, [{ transform: 'translate(-50%, -70px)' }, { transform: 'translate(-50%, 0)' }], { duration: 420, fill: 'both' });
    await sleep(380);
    // Coins leave your wallet one at a time. Each one that lands adds to the tally and the stocking grows a step.
    const wcoin = $('.coin', w), N = Math.max(1, Math.min(8, stake)), GAP = 110, FLY = 620;
    if (resize) { m.style.height = `${newMH}px`; m.animate([{ height: `${oldMH}px` }, { height: `${newMH}px` }], { duration: FLY + GAP * (N - 1), delay: FLY * 0.6, easing: 'ease-in-out', fill: 'backwards' }); }
    const mouth = () => { const s2 = $('.sock', stkOf() || stk); if (!s2) return null; const b2 = sockBox(s2); return [b2.x, b2.y + 4]; };
    const flights = [];
    for (let i = 0; i < N; i++) {
      const share = (k) => Math.round((stake * k) / N);
      window.setTimeout(() => { if (wT) wT.nodeValue = fmt(bal + stake - share(i + 1)); }, i * GAP);
      flights.push(flyCoin(wcoin, mouth, { delay: i * GAP, dur: FLY, lift: 40, spin: 360, end: 0.55 }).then(() => {
        const k2 = stkOf(), s2 = k2 && $('.sock', k2), l2 = k2 && $('.lab', k2), t2 = textNode(l2);
        if (t2) t2.nodeValue = fmt(before + share(i + 1));
        if (l2) l2.animate([{ scale: '1.35' }, { scale: '1' }], { duration: 220, easing: 'ease-out' });
        if (s2) sockTo(s2, lerpSt(start, SAME, (i + 1) / N), 280);
      }));
    }
    await Promise.all(flights);
    await sleep(200);
    // Full: it wiggles on its hook, a new stocking's name tag pops on, everyone slides to their new spots,
    // and the shelf total catches up.
    const k3 = stkOf() || stk;
    wiggle(k3);
    const c3 = $('.cuff', k3);
    if (c3 && c3.style.opacity === '0') { c3.style.opacity = ''; A(c3, [{ opacity: 0, scale: '.6' }, { opacity: 1, scale: '1' }], { duration: 380, delay: 80, easing: BACK }); }
    if (held) releaseMantel(held.stks);
    if (snap) slideShelf(m, snap.shelf, shelfTo, 750);
    await sleep(900);
    const s4 = $('.sock', k3); if (s4) { if (s4._an) s4._an.cancel(); s4.style.transform = ''; }
    walletAway(w);
  }
}

/* Confirming a bet: a raffle ticket opens in the middle of the screen; confirm and the stub tears off. */
function ticketHTML(c) {
  return `<div class="cf-box cf-ticket"><div class="tk-main"><div class="tk-k">SANTA MARKET · ONE BET</div><div class="tk-big">${fmt(c.n)}${coin(28)} on ${c.S1}</div>
      <div class="tk-line">Pays <b>${fmt(c.back)}</b> if ${c.S1} · ${trim0(c.x)}×</div><div class="tk-t">${esc(c.e.title)}</div>
      <div class="cf-row"><button type="button" data-cf="no" class="cf-no">NOT YET</button><button type="button" data-cf="ok" class="cf-ok">TEAR &amp; BET</button></div></div>
      <div class="tk-stub" aria-hidden="true"><span>ADMIT ONE</span><b>${fmt(c.n)}</b><span>No. ${String(c.e.id).padStart(3, '0')}</span></div></div>`;
}
function openTicket(c) {
  const root = document.createElement('div');
  root.className = 'cf';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', `Confirm ${c.n} on ${c.S1}`);
  root.innerHTML = `<div class="cf-scrim"></div>${ticketHTML(c)}`;
  document.body.appendChild(root);
  const box = $('.cf-box', root), scrim = $('.cf-scrim', root);
  A(scrim, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  A(box, [{ opacity: 0, transform: 'scale(.3) rotate(-4deg)' }, { opacity: 1, transform: 'scale(1.04) rotate(.8deg)', offset: 0.65 }, { transform: 'none' }], { duration: 480, easing: 'ease-out' });
  let done = false;
  const close = async (ok) => {
    if (done) return;
    done = true;
    root.style.pointerEvents = 'none';
    document.removeEventListener('keydown', onKey);
    if (!RM && ok) await $('.tk-stub', box).animate([{ transform: 'none' }, { transform: 'rotate(4deg)', offset: 0.2 }, { transform: 'translate(40px, 70vh) rotate(38deg)', opacity: 0.4 }], { duration: 560, easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' }).finished;
    // The ticket fades away while it drifts down.
    if (!RM) scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, fill: 'forwards' });
    if (!RM) await box.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(70px)' }], { duration: 340, easing: 'ease-in', fill: 'forwards' }).finished;
    root.remove();
    if (ok) { preBet = snapMantel(); shelfBusy = true; Promise.resolve(c.fn()).finally(() => { if (!betRunning) shelfBusy = false; }); }
  };
  const onKey = (ev) => { if (ev.key === 'Escape') close(false); };
  document.addEventListener('keydown', onKey);
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-cf]');
    if (ev.target === scrim || (b && b.dataset.cf === 'no')) close(false);
    else if (b && b.dataset.cf === 'ok') close(true);
  });
  later(() => { const ok = $('[data-cf=ok]', root); if (ok) ok.focus({ preventScroll: true }); }, 50);
}
{
  const baseConfirm = confirmSheet;
  confirmSheet = function (title, html, ok, fn, input) {
    const id = route().id, e = S.events.find((x) => x.id === id);
    if (ok !== 'BET' || !e) return baseConfirm(title, html, ok, fn, input);
    const side = ui.side[id], n = parseInt(ui.amt[id], 10), x = side ? e.yes_odds : e.no_odds;
    openTicket({ e, n, x, back: Math.floor(n * x), S1: side ? 'YES' : 'NO', fn });
  };
}

/* The Mantel coming into view: stockings drop onto their hooks while the scoreboard fills and totals count up. */
onRender(({ arrived, route: r }) => {
  if (r.name !== 'e' || !arrived) return;
  const m = $('.mantel');
  if (!m) return;
  const stks = $$('.stk', m), y = $('.shelf .y', m), fl = $('.shelf .fill', m);
  if (!RM) stks.forEach((s) => (s.style.opacity = 0));
  const w = y && y.style.width;
  whenSeen(m, () => {
    stks.forEach((s, i) => { s.style.opacity = ''; A(s, [{ opacity: 0, transform: 'translateY(-40px)' }, { opacity: 1, transform: 'translateY(5px)', offset: 0.6 }, { transform: 'translateY(-2px)', offset: 0.8 }, { transform: 'none' }], { duration: 640, delay: i * 95, easing: 'ease-out' }); });
    if (fl && w && !RM) fl.animate([{ transform: fillTf('50%') }, { transform: fillTf(w) }], { duration: 1000, easing: OUT });
    [['.shelf .y', true], ['.shelf .n', false]].forEach(([sel, isY]) => { const t = textNode($(sel, m)); if (t) { const to = numOf({ textContent: t.nodeValue }); count(t, 0, to, 1000, (n) => (isY ? `YES ${fmt(n)}` : `${fmt(n)} NO`)); } });
    stks.forEach((s, i) => {
      const lab = $('.lab', s), t = textNode(lab);
      if (!t || RM) return;
      const to = numOf(lab);
      t.nodeValue = '0';
      later(() => count(t, 0, to, 600), 380 + i * 95);
    });
  });
});

/* Cashing out: your wallet drops down, your stocking empties into it in place, then the tiny stocking slides over. */
{
  const baseRpc = rpc;
  rpc = async function (fn, args, okMsg) {
    if (fn !== 'cash_out' || RM) return baseRpc(fn, args, okMsg);
    const bal0 = me().coins, snap = snapMantel();
    holdBalance = true;
    shelfBusy = true;
    const res = await baseRpc(fn, args, okMsg);
    const o = snap && snap.stk.get(meId()), mine = $(`.stk[data-stk="${meId()}"]`);
    if (!res || !o || !o.sock || !mine) { holdBalance = false; shelfBusy = false; return res; }
    const release = holdRenders(); // live updates wait, so the stockings stay put
    try { return await emptyInto(res, snap, o, bal0); } finally { holdBalance = false; shelfBusy = false; release(); }
  };
  async function emptyInto(res, snap, o, bal0) {
    // 1. No jump: the mantel stays put on screen and every stocking holds its old spot.
    //    A copy of your full stocking hangs over your new tiny one.
    const held = holdMantel(snap), m = held.m, mine = $(`.stk[data-stk="${meId()}"]`, m);
    mine.style.opacity = 0;
    const ghost = document.createElement('div');
    ghost.className = 'stk fx-ghost';
    ghost.innerHTML = o.html;
    Object.assign(ghost.style, { position: 'absolute', left: `${o.left}px`, top: `${o.top}px`, width: `${o.width}px`, zIndex: 3 });
    m.appendChild(ghost);
    const gsock = $('.sock', ghost), glab = $('.lab', ghost), gT = textNode(glab), had = gT ? numOf({ textContent: gT.nodeValue }) : 0;
    const newMH = mantelHeight(m);
    if (Math.abs(snap.height - newMH) > 1) m.style.height = `${snap.height}px`;
    const shelfTo = shelfState(m);
    setShelf(m, snap.shelf); // the bar waits for the coins
    const hbt = textNode($('.top .bal'));
    if (hbt) hbt.nodeValue = fmt(bal0);
    await showMantel(m);
    // 2. Your wallet drops down and the stocking gives a shake.
    const w = wallet(bal0), wT = textNode($('span', w)), bal1 = me().coins;
    w.animate([{ transform: 'translate(-50%, -80px)' }, { transform: 'translate(-50%, 6px)', offset: 0.7 }, { transform: 'translate(-50%, 0)' }], { duration: 460, easing: 'ease-out', fill: 'both' });
    await A(ghost, [{ rotate: '0deg' }, { rotate: '-8deg' }, { rotate: '7deg' }, { rotate: '-5deg' }, { rotate: '3deg' }, { rotate: '0deg' }], { duration: 520, fill: 'none' }).finished;
    // 3. Coins fly out into your wallet one at a time; with each one the stocking shrinks a step toward
    //    your tiny stocking, its tally counts down, and your wallet counts up.
    const end = sockFrom(sockBox($('.sock', mine)), sockBox(gsock));
    const N = 8, GAP = 90, FLY = 600, got = bal1 - bal0;
    const mouth = () => { if (!gsock.isConnected) return null; const b = sockBox(gsock); return [b.x, b.y + 6]; };
    if (Math.abs(snap.height - newMH) > 1) { m.style.height = `${newMH}px`; m.animate([{ height: `${snap.height}px` }, { height: `${newMH}px` }], { duration: GAP * N + 300, easing: 'ease-in-out' }); }
    slideShelf(m, snap.shelf, shelfTo, GAP * N + 300);
    const flights = [];
    for (let i = 0; i < N; i++) {
      const p = (i + 1) / N;
      later(() => {
        sockTo(gsock, lerpSt(SAME, end, p), 260);
        if (gT) gT.nodeValue = fmt(Math.round(had * (1 - p)));
      }, i * GAP);
      flights.push(flyCoin(mouth, $('.coin', w), { delay: i * GAP, dur: FLY, lift: 80, spin: 540, size: 20, end: 0.7 }).then(() => {
        const v = bal0 + Math.round(got * p);
        if (wT) wT.nodeValue = fmt(v);
        if (hbt && hbt.isConnected) hbt.nodeValue = fmt(v);
        w.animate([{ scale: '1.08' }, { scale: '1' }], { duration: 160 });
      }));
    }
    ghost.querySelectorAll('.cuff').forEach((x) => x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: GAP * (N - 2), fill: 'forwards' }));
    if (glab) glab.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, delay: GAP * N, fill: 'forwards' });
    // 4. As it reaches tiny size, the copy fades into your real tiny stocking in the same spot.
    later(() => {
      gsock.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
      mine.style.opacity = '';
      mine.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
    }, GAP * (N - 1) + 120);
    await Promise.all(flights);
    spinBalanceCoin(true);
    await sleep(160);
    ghost.remove();
    // It wiggles on its hook, then everyone slides to their new spots.
    wiggle(mine);
    await sleep(300);
    releaseMantel(held.stks);
    holdBalance = false;
    await sleep(1000);
    walletAway(w);
    return res;
  }
}

/* Opening a settled event: the result stamps down, winners hop and losers fade, and results count up. */
onRender(({ arrived, route: r }) => {
  if (r.name !== 'e' || !arrived) return;
  const e = S.events.find((x) => x.id === r.id);
  if (!e || e.status !== 'resolved') return;
  const banner = $$('.screen > .card.tin').find((c) => /IT WAS|INVALIDATED/.test(c.textContent));
  const won = new Set(S.bets.filter((b) => b.event_id === e.id && b.state === 'won').map((b) => b.player_id));
  const bettors = new Set(S.bets.filter((b) => b.event_id === e.id && b.state !== 'cashed_out').map((b) => b.player_id));
  A(banner, [{ transform: 'scale(1.9) rotate(-10deg)', opacity: 0 }, { transform: 'scale(.95) rotate(-2deg)', opacity: 1, offset: 0.55 }, { transform: 'none' }], { duration: 560, delay: 250, easing: 'cubic-bezier(.2,.9,.3,1)' });
  A($('.screen'), [{ transform: 'none' }, { transform: 'translate(3px, 2px)' }, { transform: 'translate(-3px, -1px)' }, { transform: 'none' }], { duration: 220, delay: 560, fill: 'none' });
  whenSeen($('.mantel'), () => {
    $$('.mantel .stk').forEach((s, i) => {
      const pid = s.dataset.stk;
      if (!bettors.has(pid)) return;
      if (won.has(pid)) { A(s, [{ transform: 'none' }, { transform: 'translateY(-10px) rotate(-3deg)' }, { transform: 'none' }], { duration: 560, delay: 500 + i * 110, easing: 'ease-out' }); later(() => burst($('.sock', s), 8, 40), 560 + i * 110); }
      else if (!RM) s.animate([{ filter: 'none', opacity: 1 }, { filter: 'grayscale(.8) brightness(.75)', opacity: 0.55 }], { duration: 700, delay: 300, fill: 'forwards', easing: 'ease-out' });
    });
  }, 0.5);
  const rows = $$('.results tbody tr');
  whenSeen($('.results'), () => rows.forEach((tr, i) => {
    A(tr, [{ opacity: 0, transform: 'translateX(-16px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: i * 80 });
    const net = $('.net', tr), t = textNode(net);
    if (t) { const sign = t.nodeValue.trim()[0], to = numOf({ textContent: t.nodeValue }); count(t, 0, Math.abs(to), 700 + i * 80, (n) => `${sign}${fmt(n)}`); }
    if (net && net.classList.contains('up')) later(() => { const c0 = center(net); for (let k = 0; k < 3; k++) flyCoin(c0, [c0[0] + (k - 1) * 26, c0[1] - 50], { delay: k * 80, dur: 500, lift: 20, end: 1, size: 16 }); }, 700 + i * 80);
    if (tr.classList.contains('me')) A(tr, [{ backgroundColor: 'rgba(246,195,68,.55)' }, { backgroundColor: 'rgba(246,195,68,0)' }], { duration: 1400, delay: 900 });
  }), 0.3);
});

/* Your coin balance changing: the chip's coin flips, the chip glows, and the number counts. */
function spinBalanceCoin(up) {
  const chip = $('.top .bal') && $('.top .bal').closest('.chip');
  if (!chip) return;
  A($('.coin', chip), [{ transform: 'perspective(80px) rotateY(0)' }, { transform: 'perspective(80px) rotateY(720deg)' }], { duration: 800, easing: OUT });
  const r = chip.getBoundingClientRect();
  overlay(chip, 'fx-ring', { inset: '-2px', boxShadow: `0 0 0 3px ${up ? 'rgba(246,195,68,.9)' : 'rgba(255,176,188,.9)'}` },
    [{ opacity: 1, scale: '1' }, { opacity: 0, scale: `${(r.width + 24) / r.width} ${(r.height + 24) / r.height}` }], { duration: 800, easing: OUT });
}
{
  let prev = null;
  onRender(() => {
    const el = $('.top .bal');
    if (!el) return;
    const v = numOf(el);
    if (prev === null || holdBalance || v === prev || me() === undefined) { prev = v; return; }
    const from = prev; prev = v;
    count(textNode(el), from, v, 600);
    spinBalanceCoin(v > from);
  });
  // A different player on this phone is not a balance change.
  wrapAct(async (a, d, go) => { if (a === 'pick') prev = null; return go(); });
}

/* My coins: the gift lid pops up and the total counts up. */
onRender(({ arrived, route: r }) => {
  if (r.name !== 'coins' || !arrived) return;
  const g = $('.gift'), n = $('.gift .tag .n');
  if (!g || !n) return;
  ['.lid', '.lidrib', '.bow'].forEach((s) => A($(s, g), [{ transform: 'none' }, { transform: 'translateY(-30px) rotate(-8deg)', offset: 0.35 }, { transform: 'translateY(3px) rotate(1deg)', offset: 0.72 }, { transform: 'none' }], { duration: 900, delay: 200, easing: 'ease-in-out' }));
  count(n.firstChild, 0, numOf(n), 900);
  $$('.hist').forEach((h, i) => A(h, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 300 + i * 50 }));
});

/* Leaders arriving: a podium finish. Rows rise into place one at a time from last place up to first,
   totals count from what you last saw, and first place lands last with a gold flash.
   Then what moved since your last look: climbers lift with a gold ring, fallers dip, and the ▲/▼ chips pop. */
onRender(({ arrived, route: r }) => {
  if (r.name !== 'leaders' || !arrived) return;
  const rows = $$('.board .lead'), n = rows.length;
  if (!n) return;
  const STEP = 150, LAND = 520;
  const mvs = $$('.board .mv');
  if (!RM) mvs.forEach((m) => (m.style.opacity = 0));
  rows.forEach((row, i) => {
    const d = (n - 1 - i) * STEP;
    A(row, [{ opacity: 0, translate: '0 28px', scale: '.96' }, { opacity: 1, translate: '0 -4px', scale: '1', offset: 0.7 }, { opacity: 1, translate: '0 0', scale: '1' }], { duration: LAND, delay: d, easing: 'cubic-bezier(.2,.8,.3,1)' });
    // Totals count from what you last saw. The box is locked to its final width so nothing shifts while digits change.
    const c = $('.c', row), t = textNode(c), from = Number(row.dataset.wastotal), to = numOf(c);
    if (!RM && t && row.dataset.wastotal !== '' && from !== to) {
      c.style.width = `${c.getBoundingClientRect().width}px`;
      c.style.justifyContent = 'flex-end';
      t.nodeValue = `${fmt(from)} `;
      later(() => {
        count(t, from, to, 600, (v) => `${fmt(v)} `);
        later(() => { c.style.width = ''; c.style.justifyContent = ''; }, 650);
      }, d + 200);
    }
    if (i === 0) {
      const rk = $('.rk', row);
      A(rk, [{ scale: '2.2' }, { scale: '1' }], { duration: 600, delay: d + 160, easing: BACK });
      if (rk) overlay(row, 'fx-glow', { left: `${rk.offsetLeft + rk.offsetWidth / 2}px`, top: `${rk.offsetTop + rk.offsetHeight / 2}px` }, [{ opacity: 1, scale: '1.3' }, { opacity: 0, scale: '.6' }], { duration: 600, delay: d + 160, easing: 'ease-out' });
      later(() => row.isConnected && burst($('.rk', row), 10, 46), d + 340);
    }
  });
  if (RM) return;
  const done = (n - 1) * STEP + LAND + 150;
  later(() => {
    if (!rows[0].isConnected) return;
    let k = 0;
    rows.forEach((row, i) => {
      const was = Number(row.dataset.was), now = i + 1;
      if (!row.dataset.was || was === now) return;
      const up = was > now, d = k++ * 90;
      A(row, up
        ? [{ translate: '0 0', scale: '1' }, { translate: '0 -5px', scale: '1.03', offset: 0.4 }, { translate: '0 0', scale: '1' }]
        : [{ translate: '0 0' }, { translate: '0 4px', offset: 0.4 }, { translate: '0 0' }], { duration: 620, delay: d, easing: 'ease-in-out', fill: 'none' });
      // The lifted row's shadow and gold ring fade in and out on their own layer.
      if (up) overlay(row, 'fx-ring', { borderRadius: '10px', boxShadow: '0 8px 20px rgba(0,0,0,.3), 0 0 0 2px #F6C344' }, [{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], { duration: 620, delay: d, easing: 'ease-in-out' });
    });
    mvs.forEach((m, i) => { m.style.opacity = ''; A(m, [{ opacity: 0, scale: '.3' }, { opacity: 1, scale: '1' }], { duration: 380, delay: 120 + i * 70, easing: BACK }); });
  }, done);
});

/* Wins & losses feed: amounts count up, winners' coins hop, losses give a little shake. */
{
  const enter = (rows, delay0 = 0) => rows.forEach((row, i) => {
    const d = delay0 + i * 55;
    A(row, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: d });
    const fa = $('.fa', row), t = textNode(fa);
    if (!fa) return;
    if (t) { const sign = /^[+−±]/.test(t.nodeValue) ? t.nodeValue[0] : ''; const to = numOf({ textContent: t.nodeValue }); count(t, 0, Math.abs(to), 700, (n) => `${sign}${fmt(n)}`); }
    if (fa.classList.contains('up')) A($('.coin', fa), [{ transform: 'none' }, { transform: 'translateY(-9px) rotate(-20deg)' }, { transform: 'none' }], { duration: 420, delay: d + 640, easing: 'ease-out' });
    if (fa.classList.contains('down')) A(fa, [{ transform: 'none' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }], { duration: 260, delay: d + 640 });
  });
  onRender(({ arrived, before, route: r }) => {
    if (r.name !== 'leaders') return;
    const list = $('.fl-list');
    if (!list) return;
    const rows = $$('.fi', list);
    if (arrived) { whenSeen($('.feed'), () => enter(rows), 0.2); return; }
    // Live update: new rows arrive at the top, the rest slide down.
    const fresh = rows.filter((x) => !before.has(x.dataset.k));
    if (fresh.length === rows.length) return;
    flip(before, rows, (x) => x.dataset.k, { duration: 520 });
    enter(fresh, 150);
  });
}

/* Who's playing: the other names shrink and fade in place; yours flies into the header chip. */
wrapAct(async (a, d, go) => {
  if (a !== 'pick' || RM) return go();
  const pl = S.players.find((x) => x.id === d.id);
  const chosen = $(`[data-act=pick][data-id="${d.id}"]`);
  if (!pl || pl.is_admin || !chosen) return go(); // admins get the PIN sheet first
  $$('.pick .orn').filter((x) => x !== chosen).forEach((o, i) => o.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(.4)', opacity: 0 }], { duration: 340, delay: i * 30, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' }));
  const r = chosen.getBoundingClientRect();
  const fly = chosen.cloneNode(true);
  fly.removeAttribute('data-act');
  Object.assign(fly.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, fontSize: getComputedStyle(chosen).fontSize, margin: 0, zIndex: 30, transformOrigin: '0 0', pointerEvents: 'none' });
  document.body.appendChild(fly);
  chosen.style.visibility = 'hidden';
  await sleep(260);
  const res = await go();
  const av = $('.top .chip .av');
  if (!av) { fly.remove(); return res; }
  A($('.screen'), [{ opacity: 0 }, { opacity: 1 }], { duration: 380 });
  av.style.visibility = 'hidden';
  const t = av.getBoundingClientRect(), k = t.width / r.width, dx = t.left - r.left, dy = t.top - r.top;
  await fly.animate([{ transform: 'none' }, { transform: `translate(${dx * 0.42}px, ${dy * 0.42 - 50}px) scale(${(1 + k) / 2})`, offset: 0.5 }, { transform: `translate(${dx}px, ${dy}px) scale(${k})` }], { duration: 680, easing: 'cubic-bezier(.45,0,.25,1)', fill: 'forwards' }).finished;
  av.style.visibility = '';
  fly.remove();
  A(av, [{ transform: 'scale(1.6)' }, { transform: 'none' }], { duration: 400, easing: BACK });
  burst(av, 8, 30);
  return res;
});

/* Welcome back (Coin rush): confetti snows while each win pops in, counts up, and sends its coins
   flying into the total, which ticks up as they land. Losses fade in and tick the total down. */
{
  const played = new WeakSet();
  onRender(() => {
    const scr = $('.screen.welcome');
    if (!scr || !ui.welcome || played.has(ui.welcome)) return;
    played.add(ui.welcome);
    const title = $('.wb-title'), netEl = $('.wb-net .n'), netCoin = $('.wb-net .coin'), cards = $$('.wcard');
    const lossH = $('.wb-h.lost'), losses = $$('.lrow'), wonH = $('.wb-h:not(.lost)'), goBtn = $('.wb-go');
    const wins = cards.map((c) => numOf($('.wn span', c)));
    const lossAmt = losses.reduce((a, row) => a + numOf($('.ln', row)), 0);
    const show = (n) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${fmt(Math.abs(n))}`;
    if (RM || !netEl) return;
    const netT = netEl.firstChild;
    let total = 0;
    const setTotal = (to, dur) => { count(netT, total, to, dur, show); total = to; netEl.classList.toggle('up', to > 0); netEl.classList.toggle('down', to < 0); };
    netT.nodeValue = show(0);
    netEl.classList.remove('up', 'down');
    if (cards.length) Confetti.snow(4200, 4);
    if (title) {
      title.innerHTML = [...title.textContent].map((ch) => `<span style="display:inline-block">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('');
      $$('span', title).forEach((sp, i) => A(sp, [{ opacity: 0, transform: 'translateY(-34px) rotate(-12deg)' }, { opacity: 1, transform: 'translateY(4px) rotate(4deg)', offset: 0.6 }, { transform: 'none' }], { duration: 480, delay: 60 + i * 32, easing: 'ease-out' }));
    }
    A(wonH, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: 420, easing: BACK });
    let t0 = 520;
    cards.forEach((c, i) => {
      const d = t0 + i * 760;
      A(c, [{ opacity: 0, transform: 'scale(.5) rotate(-4deg)' }, { opacity: 1, transform: 'scale(1.08) rotate(1.5deg)', offset: 0.6 }, { transform: 'none' }], { duration: 520, delay: d, easing: 'ease-out' });
      const sp = $('.wn span', c), to = numOf(sp);
      sp.firstChild.nodeValue = '0';
      later(() => count(sp.firstChild, 0, to, 420), d + 150);
      A($('.wn .coin', c), [{ transform: 'perspective(80px) rotateY(-720deg) scale(.4)' }, { transform: 'none' }], { duration: 700, delay: d + 150 });
      later(() => {
        if (!c.isConnected) return;
        const from = $('.wn .coin', c) || $('.wn', c);
        for (let k = 0; k < 6; k++) flyCoin(from, netCoin, { delay: k * 55, dur: 520, lift: 70, size: 18, end: 0.8 });
        later(() => { setTotal(total + wins[i], 360); A(netCoin, [{ transform: 'scale(1.5) rotate(-20deg)' }, { transform: 'none' }], { duration: 360, easing: BACK }); A(netEl, [{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 320 }); }, 470);
      }, d + 560);
    });
    t0 += cards.length * 760 + (cards.length ? 700 : 0);
    [lossH, ...losses].forEach((x, i) => A(x, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: t0 + i * 120, easing: 'ease-out' }));
    if (lossAmt) later(() => setTotal(total - lossAmt, 650), t0 + 250);
    const tb = t0 + losses.length * 120 + 350;
    A(goBtn, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: tb });
    A(goBtn, [{ transform: 'none' }, { transform: 'scale(1.05) rotate(-1.5deg)' }, { transform: 'scale(1.05) rotate(1.5deg)' }, { transform: 'none' }], { duration: 520, delay: tb + 700, fill: 'none' });
  });
}
}
