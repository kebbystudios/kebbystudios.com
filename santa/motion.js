// Santa Market motion: the animations Kevin picked in the motion lab.
// Loads after app.js and hooks into its render, act, rpc, celebrate, and confirmSheet.
// Every hook wraps the one before it, so they all run together.
'use strict';
{
const RM = reduceMotion();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Lookups stay inside the app (never the copy of the old screen a screen change leaves underneath).
const $ = (s, r = app) => r.querySelector(s);
const $$ = (s, r = app) => [...r.querySelectorAll(s)];
const OUT = 'cubic-bezier(.16,1,.3,1)';
const BACK = 'cubic-bezier(.34,1.56,.64,1)';

/* ----------------------------------------------------------- helpers */
function A(el, frames, o = {}) {
  if (!el) return null;
  if (RM) return el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 220 });
  return el.animate(frames, { easing: OUT, fill: 'backwards', ...o });
}
const numOf = (el) => Number(String(el ? el.textContent : '').replace(/[^\d.-]/g, '')) || 0;
const textNode = (el) => el && [...el.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.nodeValue));
const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
// Eased count from one number to another.
function count(node, from, to, dur = 450, show = (n) => fmt(n)) {
  if (!node) return;
  if (RM || from === to) { node.nodeValue = show(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - (1 - k) ** 3;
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
  const dur = Math.min(380, n * 45), t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur);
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
function flyCoin([x0, y0], [x1, y1], { delay = 0, dur = 700, lift = 140, size = 22, spin = 540, end = 0.4 } = {}) {
  return new Promise((res) => {
    if (RM) return res();
    const c = document.createElement('div');
    c.className = 'flycoin';
    c.style.width = c.style.height = `${size}px`;
    c.innerHTML = coin(size);
    c.style.left = `${x0 - size / 2}px`; c.style.top = `${y0 - size / 2}px`;
    document.body.appendChild(c);
    const mx = (x0 + x1) / 2, my = Math.min(y0, y1) - lift, frames = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10, x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * mx + t * t * x1, y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * my + t * t * y1;
      frames.push({ transform: `translate(${x - x0}px, ${y - y0}px) rotate(${spin * t}deg) scale(${1 - (1 - end) * t ** 3})`, opacity: i === 0 ? 0 : i === 10 ? 0.2 : 1 });
    }
    c.animate(frames, { duration: dur, delay, easing: 'cubic-bezier(.45,.05,.55,.95)', fill: 'backwards' }).onfinish = () => { c.remove(); res(); };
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
render = function () {
  const prevHash = render._route;
  const before = new Map();
  $$('[data-eid], .fi[data-k], .lead[data-pid]').forEach((el) => before.set(el.dataset.eid || el.dataset.k || el.dataset.pid, el.getBoundingClientRect()));
  baseRender();
  if (!S.loaded) return;
  const ctx = { arrived: prevHash !== location.hash, before, route: route() };
  afterRender.forEach((f) => { try { f(ctx); } catch (e) { console.error(e); } });
};
function wrapAct(fn) { const prev = act; act = async function (a, d = {}) { return fn(a, d, () => prev(a, d)); }; }
let holdBalance = false; // cash out ticks the header balance itself

// Screen changes: the new screen opens in a circle from the spot you tapped.
// This replaces the browser's own view transition, which on iPhone shows a frozen picture of the
// new screen, so its arrival animations only started after the reveal and the cards jumped.
// Here the new screen is the real page from the first frame, and taps work the whole time.
document.startViewTransition = (cb) => {
  const html = document.documentElement, dir = html.dataset.vt;
  if (RM) { cb(); return { finished: Promise.resolve(), ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition() {} }; }
  // A copy of the old screen covers the new one: a growing circular hole cuts through it (or, for a
  // plain fade, it fades out). The copy ignores taps, so the new screen can be tapped from the first frame,
  // and the new screen is always fully solid underneath.
  const under = app.cloneNode(true);
  under.removeAttribute('id');
  under.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
  under.setAttribute('aria-hidden', 'true');
  under.inert = true;
  Object.assign(under.style, { position: 'fixed', left: '0', right: '0', top: `${-scrollY}px`, margin: '0 auto', maxWidth: app.classList.contains('wide') ? '1240px' : '560px', minHeight: `${innerHeight + scrollY}px`, display: 'flex', flexDirection: 'column', zIndex: '6', pointerEvents: 'none', background: 'var(--red)' });
  const cs = getComputedStyle(html), px = (v, d) => (v.endsWith('px') ? parseFloat(v) : d);
  const cx = px(cs.getPropertyValue('--tx').trim(), innerWidth / 2), cy = px(cs.getPropertyValue('--ty').trim(), innerHeight / 2);
  document.body.appendChild(under);
  cb();
  if (dir !== 'fwd' && dir !== 'back') {
    const f = under.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
    const finished = f.finished.catch(() => {}).then(() => under.remove());
    return { finished, ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition() { f.finish(); } };
  }
  const box = under.getBoundingClientRect(), ox = cx - box.left, oy = cy - box.top;
  const W = box.width, H = box.height, R = Math.hypot(Math.max(ox, W - ox), Math.max(oy, H - oy)) + 4;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const hole = (r) => { under.style.clipPath = `path(evenodd, "M0 0H${W}V${H}H0Z M${ox - r} ${oy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z")`; };
  hole(0);
  let raf = 0, end;
  const finished = new Promise((res) => { end = res; });
  const stop = () => { cancelAnimationFrame(raf); under.remove(); end(); };
  const t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / 480); hole(R * ease(k)); if (k < 1) raf = requestAnimationFrame(step); else stop(); };
  raf = requestAnimationFrame(step);
  return { finished, ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition: stop };
};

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
    // Every card swings in at once. No fade, so cards never look grayed out over the red, and taps work throughout.
    $$('.list > .card').forEach((c) => {
      c.style.transformOrigin = '50% 0';
      A(c, [{ transform: 'translateY(-26px) rotate(-2.5deg)' }, { transform: 'translateY(0) rotate(1.4deg)', offset: 0.5 }, { transform: 'rotate(-.6deg)', offset: 0.78 }, { transform: 'none' }], { duration: 780, easing: 'ease-out', fill: 'none' });
      $$('.orn', c).forEach((o, j) => {
        o.style.transformOrigin = '50% -8px';
        const amp = 15 - j * 2.5, steps = [0, 1, -0.78, 0.55, -0.34, 0.17, -0.06, 0];
        A(o, steps.map((k) => ({ transform: `rotate(${k * amp}deg)`, easing: 'ease-in-out' })), { duration: 1560 - j * 80, delay: 220 + j * 80, easing: 'linear', fill: 'none' });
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

/* Placing a bet: your wallet drops in, pays coins into your stocking, and counts down. */
{
  let stake = 0;
  wrapAct(async (a, d, go) => {
    if (a === 'bet') stake = parseInt(ui.amt[Number(d.id)], 10) || 0;
    return go();
  });
  celebrate = async function (pid, oldH, oldMH) {
    const stk = $(`.stk[data-stk="${pid}"]`), svg = stk && $('.sock', stk);
    if (!svg) return;
    const side = ui.side[route().id];
    const m = stk.closest('.mantel');
    const newH = svg.getBoundingClientRect().height, grow = oldH && Math.abs(oldH - newH) > 1 ? oldH / newH : 0;
    if (grow && !RM) svg.style.transform = `scale(${grow})`;
    const lab = $('.lab', stk), cuff = $('.cuff', stk);
    if (!RM) [lab, cuff].forEach((x) => x && (x.style.opacity = 0));
    const box = m.getBoundingClientRect();
    if (box.top < 60 || box.bottom > innerHeight - 90) { m.scrollIntoView({ block: 'center', behavior: RM ? 'auto' : 'smooth' }); await sleep(RM ? 40 : 750); }
    const newMH = m.getBoundingClientRect().height;
    const r = svg.getBoundingClientRect(), target = [r.left + r.width * (16.5 / 48.5), r.top + 6];
    const bal = me().coins, w = wallet(bal + stake);
    A(w, [{ transform: 'translate(-50%, -70px)' }, { transform: 'translate(-50%, 0)' }], { duration: 420, fill: 'both' });
    await sleep(380);
    const src = center(w), N = 6;
    for (let i = 0; i < N; i++) flyCoin([src[0] - 30, src[1]], target, { delay: i * 90, dur: 640, lift: 30, spin: 360 });
    count(textNode($('span', w)), bal + stake, bal, N * 90 + 500);
    await sleep(560);
    // The stocking grows into its new size, its tags pop back, and it swings.
    if (oldMH && Math.abs(oldMH - newMH) > 1 && !RM) m.animate([{ height: `${oldMH}px` }, { height: `${newMH}px` }], { duration: 650, easing: OUT, fill: 'backwards' });
    if (grow && !RM) { const g = svg.animate([{ transform: `scale(${grow})` }, { transform: 'scale(1)' }], { duration: 650, easing: OUT, fill: 'forwards' }); g.onfinish = () => { svg.style.transform = ''; g.cancel(); }; }
    [cuff, lab].forEach((x, i) => { if (!x) return; x.style.opacity = ''; A(x, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: 120 + i * 120, easing: BACK }); });
    A(stk, [{ transform: 'rotate(0)' }, { transform: 'rotate(-7deg)' }, { transform: 'rotate(5deg)' }, { transform: 'rotate(-2deg)' }, { transform: 'none' }], { duration: 700, delay: 200, easing: 'ease-out' });
    const span = $(side ? '.mantel .shelf .y' : '.mantel .shelf .n'), t = textNode(span);
    if (t) { const to = numOf({ textContent: t.nodeValue }); count(t, Math.max(0, to - stake), to, 700, (n) => (side ? `YES ${fmt(n)}` : `${fmt(n)} NO`)); }
    await sleep(1300);
    walletAway(w);
  };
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
    if (ok) c.fn();
  };
  const onKey = (ev) => { if (ev.key === 'Escape') close(false); };
  document.addEventListener('keydown', onKey);
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-cf]');
    if (ev.target === scrim || (b && b.dataset.cf === 'no')) close(false);
    else if (b && b.dataset.cf === 'ok') close(true);
  });
  setTimeout(() => { const ok = $('[data-cf=ok]', root); if (ok) ok.focus({ preventScroll: true }); }, 50);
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
  const stks = $$('.stk', m), y = $('.shelf .y', m);
  if (!RM) stks.forEach((s) => (s.style.opacity = 0));
  const w = y && y.style.width;
  whenSeen(m, () => {
    stks.forEach((s, i) => { s.style.opacity = ''; A(s, [{ opacity: 0, transform: 'translateY(-40px)' }, { opacity: 1, transform: 'translateY(5px)', offset: 0.6 }, { transform: 'translateY(-2px)', offset: 0.8 }, { transform: 'none' }], { duration: 640, delay: i * 95, easing: 'ease-out' }); });
    if (y && w && !RM) y.animate([{ width: '50%' }, { width: w }], { duration: 1000, easing: OUT });
    [['.shelf .y', true], ['.shelf .n', false]].forEach(([sel, isY]) => { const t = textNode($(sel, m)); if (t) { const to = numOf({ textContent: t.nodeValue }); count(t, 0, to, 1000, (n) => (isY ? `YES ${fmt(n)}` : `${fmt(n)} NO`)); } });
    stks.forEach((s, i) => {
      const lab = $('.lab', s), t = textNode(lab);
      if (!t || RM) return;
      const to = numOf(lab);
      t.nodeValue = '0';
      setTimeout(() => count(t, 0, to, 600), 380 + i * 95);
    });
  });
});

/* Cashing out: your wallet drops down, your stocking empties into it in place, then the tiny stocking slides over. */
{
  const baseRpc = rpc;
  rpc = async function (fn, args, okMsg) {
    if (fn !== 'cash_out' || RM) return baseRpc(fn, args, okMsg);
    const bal0 = me().coins;
    const myStk = $(`.stk[data-stk="${meId()}"]`), stkHTML = myStk && myStk.innerHTML;
    const m0 = $('.mantel'), m0r = m0 && m0.getBoundingClientRect(), oldRel = new Map();
    $$('.mantel .stk').forEach((x) => { const r = x.getBoundingClientRect(); oldRel.set(x.dataset.stk, { left: r.left - m0r.left, top: r.top - m0r.top, width: r.width }); });
    holdBalance = true;
    const res = await baseRpc(fn, args, okMsg);
    const m = $('.mantel'), mine = m && $(`.stk[data-stk="${meId()}"]`, m), o = oldRel.get(meId());
    if (!res || !stkHTML || !mine || !o) { holdBalance = false; return res; }
    // 1. Hold every stocking where it was, with yours still full.
    const mr = m.getBoundingClientRect(), stks = $$('.stk', m);
    stks.forEach((x) => { const p = oldRel.get(x.dataset.stk); if (!p) return; const r = x.getBoundingClientRect(); x.style.transform = `translateX(${p.left - (r.left - mr.left)}px)`; });
    mine.style.opacity = 0;
    const ghost = document.createElement('div');
    ghost.className = 'stk fx-ghost';
    ghost.innerHTML = stkHTML;
    Object.assign(ghost.style, { position: 'absolute', left: `${o.left}px`, top: `${o.top}px`, width: `${o.width}px`, zIndex: 3, transformOrigin: '50% 0' });
    m.appendChild(ghost);
    m.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const hbt = textNode($('.top .bal'));
    if (hbt) hbt.nodeValue = fmt(bal0);
    await sleep(720);
    // 2. Your wallet drops down; the stocking shakes and its coins fly into the wallet.
    const w = wallet(bal0);
    w.animate([{ transform: 'translate(-50%, -80px)' }, { transform: 'translate(-50%, 6px)', offset: 0.7 }, { transform: 'translate(-50%, 0)' }], { duration: 460, easing: 'ease-out', fill: 'both' });
    await ghost.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-8deg)' }, { transform: 'rotate(7deg)' }, { transform: 'rotate(-5deg)' }, { transform: 'rotate(3deg)' }, { transform: 'none' }], { duration: 520 }).finished;
    const gs = center($('.sock', ghost) || ghost), wc = center($('.coin', w)), N = 8, bal1 = me().coins;
    for (let i = 0; i < N; i++) flyCoin([gs[0], gs[1] - 10], wc, { delay: i * 70, dur: 600, lift: 80, spin: 540, size: 20, end: 0.7 });
    setTimeout(() => {
      count(textNode($('span', w)), bal0, bal1, N * 70 + 200);
      if (hbt && hbt.isConnected) { count(hbt, bal0, bal1, N * 70 + 200); spinBalanceCoin(true); }
      A(w, [{ transform: 'translate(-50%, 0) scale(1.08)' }, { transform: 'translate(-50%, 0)' }], { duration: 200, iterations: 3 });
    }, 520);
    // 3. The stocking empties in place down to the tiny one.
    const sock = $('.sock', ghost);
    if (sock) sock.animate([{ transform: 'none' }, { transform: 'scale(.3, .22)' }], { duration: 700, delay: 200, easing: 'cubic-bezier(.6,0,.4,1)', fill: 'forwards' });
    ghost.querySelectorAll('.lab, .cuff').forEach((x) => x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 200, fill: 'forwards' }));
    await sleep(950);
    ghost.remove();
    mine.style.opacity = '';
    A(mine, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 150 });
    await sleep(250);
    // 4. The tiny stocking slides to its new spot and everyone else shuffles over.
    stks.forEach((x) => { const from = x.style.transform; x.style.transform = ''; if (from) A(x, [{ transform: from }, { transform: 'none' }], { duration: 760, easing: 'cubic-bezier(.65,0,.35,1)' }); });
    holdBalance = false;
    await sleep(1100);
    walletAway(w);
    return res;
  };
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
      if (won.has(pid)) { A(s, [{ transform: 'none' }, { transform: 'translateY(-10px) rotate(-3deg)' }, { transform: 'none' }], { duration: 560, delay: 500 + i * 110, easing: 'ease-out' }); setTimeout(() => burst($('.sock', s), 8, 40), 560 + i * 110); }
      else if (!RM) s.animate([{ filter: 'none', opacity: 1 }, { filter: 'grayscale(.8) brightness(.75)', opacity: 0.55 }], { duration: 700, delay: 300, fill: 'forwards', easing: 'ease-out' });
    });
  }, 0.5);
  const rows = $$('.results tbody tr');
  whenSeen($('.results'), () => rows.forEach((tr, i) => {
    A(tr, [{ opacity: 0, transform: 'translateX(-16px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: i * 80 });
    const net = $('.net', tr), t = textNode(net);
    if (t) { const sign = t.nodeValue.trim()[0], to = numOf({ textContent: t.nodeValue }); count(t, 0, Math.abs(to), 700 + i * 80, (n) => `${sign}${fmt(n)}`); }
    if (net && net.classList.contains('up')) setTimeout(() => { const c0 = center(net); for (let k = 0; k < 3; k++) flyCoin(c0, [c0[0] + (k - 1) * 26, c0[1] - 50], { delay: k * 80, dur: 500, lift: 20, end: 1, size: 16 }); }, 700 + i * 80);
    if (tr.classList.contains('me')) A(tr, [{ backgroundColor: 'rgba(246,195,68,.55)' }, { backgroundColor: 'rgba(246,195,68,0)' }], { duration: 1400, delay: 900 });
  }), 0.3);
});

/* Your coin balance changing: the chip's coin flips, the chip glows, and the number counts. */
function spinBalanceCoin(up) {
  const chip = $('.top .bal') && $('.top .bal').closest('.chip');
  if (!chip) return;
  A($('.coin', chip), [{ transform: 'perspective(80px) rotateY(0)' }, { transform: 'perspective(80px) rotateY(720deg)' }], { duration: 800, easing: OUT });
  A(chip, [{ boxShadow: `0 0 0 0 ${up ? 'rgba(246,195,68,.9)' : 'rgba(255,176,188,.9)'}` }, { boxShadow: '0 0 0 12px rgba(246,195,68,0)' }], { duration: 800 });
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
      setTimeout(() => {
        count(t, from, to, 600, (v) => `${fmt(v)} `);
        setTimeout(() => { c.style.width = ''; c.style.justifyContent = ''; }, 650);
      }, d + 200);
    }
    if (i === 0) {
      A($('.rk', row), [{ scale: '2.2', textShadow: '0 0 18px #F6C344' }, { scale: '1', textShadow: '0 0 0 transparent' }], { duration: 600, delay: d + 160, easing: BACK });
      setTimeout(() => row.isConnected && burst($('.rk', row), 10, 46), d + 340);
    }
  });
  if (RM) return;
  const done = (n - 1) * STEP + LAND + 150;
  setTimeout(() => {
    if (!rows[0].isConnected) return;
    let k = 0;
    rows.forEach((row, i) => {
      const was = Number(row.dataset.was), now = i + 1;
      if (!row.dataset.was || was === now) return;
      const up = was > now, d = k++ * 90;
      A(row, up
        ? [{ translate: '0 0', scale: '1', boxShadow: '0 0 0 0 transparent' }, { translate: '0 -5px', scale: '1.03', boxShadow: '0 8px 20px rgba(0,0,0,.3), 0 0 0 2px #F6C344', offset: 0.4 }, { translate: '0 0', scale: '1', boxShadow: '0 0 0 0 transparent' }]
        : [{ translate: '0 0' }, { translate: '0 4px', offset: 0.4 }, { translate: '0 0' }], { duration: 620, delay: d, easing: 'ease-in-out', fill: 'none' });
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
      setTimeout(() => count(sp.firstChild, 0, to, 420), d + 150);
      A($('.wn .coin', c), [{ transform: 'perspective(80px) rotateY(-720deg) scale(.4)' }, { transform: 'none' }], { duration: 700, delay: d + 150 });
      setTimeout(() => {
        if (!c.isConnected) return;
        const from = center($('.wn', c)), dest = center(netCoin);
        for (let k = 0; k < 6; k++) flyCoin(from, dest, { delay: k * 55, dur: 520, lift: 70, size: 18, end: 0.8 });
        setTimeout(() => { setTotal(total + wins[i], 360); A(netCoin, [{ transform: 'scale(1.5) rotate(-20deg)' }, { transform: 'none' }], { duration: 360, easing: BACK }); A(netEl, [{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 320 }); }, 470);
      }, d + 560);
    });
    t0 += cards.length * 760 + (cards.length ? 700 : 0);
    [lossH, ...losses].forEach((x, i) => A(x, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: t0 + i * 120, easing: 'ease-out' }));
    if (lossAmt) setTimeout(() => setTotal(total - lossAmt, 650), t0 + 250);
    const tb = t0 + losses.length * 120 + 350;
    A(goBtn, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: tb });
    A(goBtn, [{ transform: 'none' }, { transform: 'scale(1.05) rotate(-1.5deg)' }, { transform: 'scale(1.05) rotate(1.5deg)' }, { transform: 'none' }], { duration: 520, delay: tb + 700, fill: 'none' });
  });
}
}
