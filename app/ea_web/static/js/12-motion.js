/* Engineering Archive — Motion for the 斜鋒 (Slash) style: cards leaving and arriving, the detail panel
   and pages sliding, toasts. Nothing here runs in the Standard style or when Windows asks for less motion.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// Rules kept throughout:
// - motion only answers something the user did; background refreshes never replay an entrance;
// - only what is on screen moves (a wall of hundreds of cards costs the same as a screenful);
// - every animation can be overtaken: a newer action cancels an older one's leftovers.
// ---------------------------------------------------------------- timing
// --motion in app.css: 2.25 in Slash/Phantom styles, ~0 in Standard or with reduced motion. Base times are in ms at 1×.
const motionScale = () => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--motion')); return Number.isFinite(v) ? v : 0; };
const isPhantom = () => S.style === 'phantom';
const isReload = () => S.style === 'reload';
const isRevival = () => S.style === 'revival';
const isViridian = () => S.style === 'viridian';
const motionOn = () => (S.style === 'slash' || S.style === 'phantom' || S.style === 'reload' || S.style === 'revival' || S.style === 'viridian') && motionScale() > 0.01;
const mms = (base) => base * motionScale();
const EASE_OUT = 'cubic-bezier(.15, .7, .3, 1)';     // arrives fast, settles
const EASE_SNAP = 'cubic-bezier(.12, .95, .24, 1.08)'; // P5R snappy comic overshoot
const EASE_FLUID = 'cubic-bezier(.22, .61, .36, 1)';   // P3R calm submerged buoyancy
const EASE_IN = 'cubic-bezier(.7, 0, .85, .3)';      // leaves slowly, speeds away
const GLIDE = 'cubic-bezier(.2, .8, .2, 1)';
const onScreen = (node, box) => { const r = node.getBoundingClientRect(), b = box.getBoundingClientRect(); return r.width > 0 && r.bottom > b.top && r.top < b.bottom; };

// Phantom Royal (P5R): true jagged comic-blade portal reveal. The incoming view (`target`) slices open
// via a kinked diagonal polygon clip-path while a pixel-synced crimson + pitch-black + hairline-white
// paper-cut blade rides the exact leading edge (no blinding flash; crisp on both dark and light themes).
// When `underLayer` is supplied (e.g. departing grid ghosts behind a transparent incoming grid), it is
// clipped to the exact complementary side of the blade so old cards vanish cleanly right on the cut seam.
function p5SlashPortal(target, clipRect, dir, dur, onDone, underLayer) {
  document.querySelectorAll('.m-p5-portal').forEach((x) => x.remove());
  const r = clipRect || target.getBoundingClientRect();
  const tr = target.getBoundingClientRect();
  if (!r.width || !r.height) { if (onDone) onDone(); return null; }

  const W = Math.ceil(r.width), H = Math.ceil(r.height);
  const S = Math.round(Math.min(H * 0.2, W * 0.18, 160));
  const midY = Math.round(H * 0.44);
  const dxTop = Math.round(S * 0.65);
  const dxMid = -Math.round(S * 0.14);
  const dxBot = -Math.round(S * 0.55);

  const leftOff = -Math.round(S * 0.85) - 44;
  const rightOff = W + Math.round(S * 0.85) + 44;
  const x0 = dir === 'right' ? leftOff : rightOff;
  const x1 = dir === 'right' ? rightOff : leftOff;

  const makePoly = (rect, side) => {
    const ox = Math.round(r.left - rect.left), oy = Math.round(r.top - rect.top);
    const topY = oy, midYt = oy + midY, botY = oy + H;
    const L = ox + leftOff + dxBot - 120;
    const R = ox + rightOff + dxTop + 120;
    return (x) => {
      const p1 = `${ox + x + dxTop}px ${topY}px`;
      const p2 = `${ox + x + dxMid}px ${midYt}px`;
      const p3 = `${ox + x + dxBot}px ${botY}px`;
      return side === 'left'
        ? `polygon(${L}px ${topY}px, ${p1}, ${p2}, ${p3}, ${L}px ${botY}px)`
        : `polygon(${p1}, ${R}px ${topY}px, ${R}px ${botY}px, ${p3}, ${p2})`;
    };
  };
  const polyTarget = makePoly(tr, dir === 'right' ? 'left' : 'right');
  const polyUnder = underLayer ? makePoly(underLayer.getBoundingClientRect(), dir === 'right' ? 'right' : 'left') : null;

  // Build crisp SVG tricolor blade (crimson wake + pitch-black ink cut + 3px stark white edge)
  const NS = 'http://www.w3.org/2000/svg';
  const elNS = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };
  const d = `M ${dxTop} -14 L ${dxMid} ${midY} L ${dxBot} ${H + 14}`;
  const trail = dir === 'right' ? -11 : 11;
  const tip = dir === 'right' ? 5 : -5;
  const g = elNS('g', { class: 'm-p5-blade' });
  g.style.transform = `translateX(${x0}px)`;
  g.append(
    elNS('path', { d, class: 'm-p5-blade-red', transform: `translate(${trail}, 0)` }),
    elNS('path', { d, class: 'm-p5-blade-ink' }),
    elNS('path', { d, class: 'm-p5-blade-white', transform: `translate(${tip}, 0)` }),
  );
  const svg = elNS('svg', { class: 'm-p5-svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
  svg.append(g);
  const portal = h('div', { class: 'm-p5-portal', 'aria-hidden': 'true' });
  Object.assign(portal.style, { left: r.left + 'px', top: r.top + 'px', width: W + 'px', height: H + 'px' });
  portal.append(svg);
  document.body.append(portal);

  target.classList.add('m-p5-revealing');
  void target.offsetWidth;
  const ease = 'cubic-bezier(.16, .88, .26, 1)';
  const reveal = target.animate([
    { clipPath: polyTarget(x0) },
    { clipPath: polyTarget(x1) },
  ], { duration: dur, easing: ease, fill: 'forwards' });
  const underAnim = (underLayer && polyUnder) ? underLayer.animate([
    { clipPath: polyUnder(x0) },
    { clipPath: polyUnder(x1) },
  ], { duration: dur, easing: ease, fill: 'forwards' }) : null;
  const bladeAnim = g.animate([
    { transform: `translateX(${x0}px)` },
    { transform: `translateX(${x1}px)` },
  ], { duration: dur, easing: ease, fill: 'both' });

  reveal.ready.then(() => {
    if (reveal.startTime !== null) {
      bladeAnim.startTime = reveal.startTime;
      if (underAnim) underAnim.startTime = reveal.startTime;
    }
  }).catch(() => {});

  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    target.classList.remove('m-p5-revealing');
    reveal.cancel();
    if (underAnim) underAnim.cancel();
    bladeAnim.cancel();
    portal.remove();
    if (onDone) onDone();
  };
  reveal.onfinish = cleanup;
  reveal.oncancel = cleanup;
  return { reveal, portal, cleanup };
}

// P3 Reload (1.9.4): things sink into place, as if settling under water, and bubbles rise where something
// has just dropped in. host is a positioned layer; x, y are in its coordinates.
function p3Bubbles(host, x, y, n, rise, dur) {
  for (let i = 0; i < n; i++) {
    const size = 5 + Math.round(Math.random() * 9);
    const b = h('div', { class: 'm-p3-bubble' });
    Object.assign(b.style, { left: Math.round(x + (Math.random() - 0.5) * 36) + 'px', top: Math.round(y + (Math.random() - 0.5) * 16) + 'px', width: size + 'px', height: size + 'px' });
    host.append(b);
    const dx = (Math.random() - 0.5) * 26, up = rise * (0.55 + Math.random() * 0.45);
    b.animate([
      { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0 },
      { transform: `translate(calc(-50% + ${dx * 0.4}px), calc(-50% - ${up * 0.3}px)) scale(1)`, opacity: 0.9, offset: 0.25 },
      { transform: `translate(calc(-50% - ${dx * 0.3}px), calc(-50% - ${up * 0.7}px)) scale(1)`, opacity: 0.7, offset: 0.65 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% - ${up}px)) scale(1.15)`, opacity: 0 },
    ], { duration: Math.round(dur * (0.7 + Math.random() * 0.3)), delay: Math.round(Math.random() * dur * 0.15), easing: 'cubic-bezier(.3, .5, .4, 1)', fill: 'both' })
      .onfinish = () => b.remove();
  }
}
function sinkIn(nodes, delay = 0) {
  nodes.forEach((n, i) => n.animate([
    { transform: 'translateY(-26px)', filter: 'blur(3px)', opacity: 0 },
    { opacity: 1, offset: 0.45 },
    { transform: 'translateY(3px)', filter: 'blur(0px)', offset: 0.8 },
    { transform: 'none', filter: 'blur(0px)', opacity: 1 },
  ], { duration: mms(430), delay: delay + mms(Math.min(i, 10) * 26), easing: EASE_FLUID, fill: 'backwards' }));
}
// what of the view now on screen sinks in: the wall's header rows and its visible cards, or a page's blocks
function sinkTargets() {
  const wall = $('wall'), box = $('wall-scroll'), grid = $('grid');
  if (wall && !wall.hidden && grid) {
    return [...[...wall.children].filter((n) => n !== box && !n.hidden && n.offsetHeight),
      ...[...grid.querySelectorAll(':scope > .card')].filter((n) => onScreen(n, box)).slice(0, 16)];
  }
  const page = $('page'); if (!page || page.hidden) return [];
  const root = page.children.length === 1 ? page.firstElementChild : page;
  return [...root.children].filter((n) => n.offsetHeight).slice(0, 12);
}

// P3 Reload: true circular water-ripple portal reveal. The incoming view expands from a randomized point
// (ox, oy) inside `target` via clip-path: circle(0 -> maxR), while a pixel-synced water-refraction wavefront
// ring (and trailing echo ring) rides the exact portal boundary. Works seamlessly in both light and dark themes.
function p3RipplePortal(target, clipRect, dur, onDone, under) {
  document.querySelectorAll('.m-p3-portal').forEach((x) => x.remove());
  const r = clipRect || target.getBoundingClientRect();
  const tr = target.getBoundingClientRect();
  if (!r.width || !r.height) { if (onDone) onDone(); return null; }
  // Randomized impact point comfortably inside the visible FOV
  const ox = Math.round(r.width * (0.2 + Math.random() * 0.6));
  const oy = Math.round(r.height * (0.2 + Math.random() * 0.56));
  const maxR = Math.ceil(Math.hypot(Math.max(ox, r.width - ox), Math.max(oy, r.height - oy))) + 24;
  // Coordinates relative to `target` (for target's clip-path) and relative to `r` (for the fixed portal overlay)
  const tox = Math.round(r.left - tr.left + ox);
  const toy = Math.round(r.top - tr.top + oy);

  const portal = h('div', { class: 'm-p3-portal', 'aria-hidden': 'true' });
  Object.assign(portal.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  const dia = maxR * 2 + 'px';
  const lead = h('div', { class: 'm-p3-wave m-p3-wave-lead' });
  const echo = h('div', { class: 'm-p3-wave m-p3-wave-echo' });
  [lead, echo].forEach((w) => Object.assign(w.style, { left: ox + 'px', top: oy + 'px', width: dia, height: dia }));
  portal.append(lead, echo);
  document.body.append(portal);
  p3Bubbles(portal, ox, oy, 10, Math.min(280, r.height * 0.5), dur);

  target.classList.add('m-p3-revealing');
  // Flush layout before starting both animations so compositor transform (lead) and main-thread clip-path
  // start on the exact same frame with zero lead-ring drift.
  void target.offsetWidth;
  const ease = 'cubic-bezier(.22, .61, .36, 1)';
  // What lies under the new view (the old cards, sinking) gets a hole of the same circle, so inside the ripple
  // the wall's own backdrop shows — never a flat box (1.9.1: the new grid used to carry a solid background).
  if (under) {
    const ur = under.getBoundingClientRect();
    under.style.setProperty('--p3-x', Math.round(r.left - ur.left + ox) + 'px');
    under.style.setProperty('--p3-y', Math.round(r.top - ur.top + oy) + 'px');
    under.classList.add('m-p3-holed');
    under.animate([{ '--p3-r': '0px' }, { '--p3-r': maxR + 'px' }], { duration: dur, easing: ease, fill: 'forwards' });
  }
  const reveal = target.animate([
    { clipPath: `circle(0px at ${tox}px ${toy}px)` },
    { clipPath: `circle(${maxR}px at ${tox}px ${toy}px)` },
  ], { duration: dur, easing: ease, fill: 'forwards' });

  // Leading refraction ring uses the EXACT same 2-keyframe curve & startTime as clipPath
  const leadScale = lead.animate([
    { transform: 'translate(-50%, -50%) scale(0)' },
    { transform: 'translate(-50%, -50%) scale(1)' },
  ], { duration: dur, easing: ease, fill: 'both' });
  const leadFade = lead.animate([
    { opacity: 0.96 },
    { opacity: 0.92, offset: 0.55 },
    { opacity: 0 },
  ], { duration: dur, easing: 'linear', fill: 'both' });
  // Lock startTime once the first paint frame commits so ring and clip-path stay pixel-aligned
  reveal.ready.then(() => {
    if (reveal.startTime !== null) {
      leadScale.startTime = reveal.startTime;
      leadFade.startTime = reveal.startTime;
    }
  }).catch(() => {});

  // Subtle trailing echo ring follows just inside the newly revealed surface
  const echoAnim = echo.animate([
    { transform: 'translate(-50%, -50%) scale(0)', opacity: 0 },
    { transform: 'translate(-50%, -50%) scale(0.24)', opacity: 0.72, offset: 0.24 },
    { transform: 'translate(-50%, -50%) scale(0.94)', opacity: 0 },
  ], { duration: Math.round(dur * 0.95), delay: Math.round(dur * 0.16), easing: ease, fill: 'both' });

  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    target.classList.remove('m-p3-revealing');
    reveal.cancel();
    if (onDone) onDone();
  };
  reveal.onfinish = cleanup;
  reveal.oncancel = cleanup;
  echoAnim.onfinish = () => portal.remove();
  echoAnim.oncancel = () => portal.remove();
  return { reveal, portal, cleanup };
}

// P4 Revival: true CRT channel-tune vertical-aperture portal reveal. The incoming view blooms open
// symmetrically from the horizontal center scanline via clip-path: inset(...) while twin pixel-synced
// Broadcast Yellow + Revival Turquoise + SMPTE scan bars ride the exact top and bottom expanding edges.
// Persona 4 Revival (1.9.4): the TV picture opens from the middle. The new view is uncovered by a slit that
// grows from the centre line up and down at once; its two edges are bright scanlines with a red/green colour
// fringe (the series' selection look). What was there stays put and dims, nothing is squashed, and the lines
// live only inside the "screen" (the visible wall, or the whole main area for a page switch).
// target: what opens (main or the grid); under: the old cards' layer, which gets the same slit cut out of it.
let p4Active = null;
function p4Stop() { if (p4Active) p4Active(); }
function p4Aperture(target, rect, dur, onDone, under, host) {
  p4Stop();
  document.querySelectorAll('.m-p4-portal').forEach((x) => x.remove());
  if (!rect || !rect.width || !rect.height) { if (onDone) onDone(); return; }
  const tr = target.getBoundingClientRect();
  const H = rect.height, half = H / 2, oy = rect.top - tr.top;
  const top0 = Math.round(oy + half), bot0 = Math.round(tr.height - (oy + half));
  const top1 = Math.round(oy), bot1 = Math.round(tr.height - (oy + H));
  // a held thin line first, then the picture opens fast and settles
  const ease = 'cubic-bezier(.55, 0, .18, 1)';
  const anims = [];
  target.classList.add('m-p4-revealing');
  void target.offsetWidth;
  // the fresh picture is a little overbright at first (not for the whole main area: a filter there would move
  // anything fixed inside it)
  const glow = target !== $('main');
  anims.push(target.animate([
    { clipPath: `inset(${top0}px 0px ${bot0}px 0px)`, ...(glow ? { filter: 'brightness(1.5)' } : {}) },
    { clipPath: `inset(${Math.round(top0 - half * 0.86)}px 0px ${Math.round(bot0 - half * 0.86)}px 0px)`, ...(glow ? { filter: 'brightness(1.1)' } : {}), offset: 0.55 },
    { clipPath: `inset(${top1}px 0px ${bot1}px 0px)`, ...(glow ? { filter: 'none' } : {}) },
  ], { duration: dur, easing: ease, fill: 'both' }));
  if (under) {
    const ur = under.getBoundingClientRect(), c = rect.top - ur.top + half;
    under.style.setProperty('--p4-t', c + 'px'); under.style.setProperty('--p4-b', c + 'px');
    under.classList.add('m-p4-holed');
    anims.push(under.animate([{ '--p4-t': c + 'px', '--p4-b': c + 'px', opacity: 1 },
      { '--p4-t': (c - half * 0.86) + 'px', '--p4-b': (c + half * 0.86) + 'px', opacity: 0.8, offset: 0.55 },
      { '--p4-t': (c - half - 2) + 'px', '--p4-b': (c + half + 2) + 'px', opacity: 0.6 }], { duration: dur, easing: ease, fill: 'both' }));
  }
  const portal = h('div', { class: 'm-p4-portal', 'aria-hidden': 'true' });
  if (host) {
    portal.classList.add('m-p4-portal-in');
    Object.assign(portal.style, { left: host.scrollLeft + 'px', top: host.scrollTop + 'px', width: host.clientWidth + 'px', height: host.clientHeight + 'px' });
  } else Object.assign(portal.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
  const veil = h('div', { class: 'm-p4-scan-veil' });
  const topEdge = h('div', { class: 'm-p4-edge m-p4-edge-top' }), botEdge = h('div', { class: 'm-p4-edge m-p4-edge-bot' });
  portal.append(veil, topEdge, botEdge);
  (host || document.body).append(portal);
  const edge = (el, sign) => el.animate([
    { transform: 'translateY(-50%) scaleX(0.35)', opacity: 1 },
    { transform: `translateY(-50%) translateY(${sign * half * 0.86}px) scaleX(1)`, opacity: 1, offset: 0.55 },
    { transform: `translateY(-50%) translateY(${sign * half}px) scaleX(1)`, opacity: 0 },
  ], { duration: dur, easing: ease, fill: 'both' });
  anims.push(edge(topEdge, -1), edge(botEdge, 1));
  anims.push(veil.animate([{ opacity: 1 }, { opacity: 0.6, offset: 0.5 }, { opacity: 0 }], { duration: dur, easing: 'ease-out', fill: 'both' }));
  // all parts start on the same frame, so the bright lines ride exactly on the opening edges
  anims[0].ready.then(() => { const t = anims[0].startTime; if (t !== null) anims.forEach((a) => { a.startTime = t; }); }).catch(() => {});
  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (p4Active === cleanup) p4Active = null;
    target.classList.remove('m-p4-revealing');
    if (under) under.classList.remove('m-p4-holed');
    anims.forEach((a) => { a.onfinish = null; a.cancel(); });
    portal.remove();
    if (onDone) onDone();
  };
  p4Active = cleanup;
  anims[0].onfinish = cleanup;
}

// Persona 6 Viridian: expanding monolith diamond-seal portal reveal. The incoming view blooms out
// from center via clip-path: polygon(...) while a pixel-synced neon viridian diamond wireframe,
// a rotating circular occult P6 seal ring, and a hairline crimson fate thread sweep across the seam.
function p6EclipsePortal(target, clipRect, dur, onDone, under) {
  document.querySelectorAll('.m-p6-portal').forEach((x) => x.remove());
  const r = clipRect || target.getBoundingClientRect();
  const tr = target.getBoundingClientRect();
  if (!r.width || !r.height) { if (onDone) onDone(); return null; }

  const W = Math.ceil(r.width), H = Math.ceil(r.height);
  const cx = Math.round(W / 2), cy = Math.round(H / 2);
  const tcx = Math.round(r.left - tr.left + cx), tcy = Math.round(r.top - tr.top + cy);
  const R = Math.ceil(cx + cy) + 28;
  const sealR = Math.round(Math.min(W, H) * 0.42);
  const threadLen = Math.ceil(Math.hypot(W, H * 0.44)) + 16;

  const NS = 'http://www.w3.org/2000/svg';
  const elNS = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };
  const pts = `${cx},${cy - R} ${cx + R},${cy} ${cx},${cy + R} ${cx - R},${cy}`;
  const diamondG = elNS('g', {});
  diamondG.style.transformOrigin = `${cx}px ${cy}px`;
  diamondG.style.transform = 'scale(0)';
  diamondG.append(
    elNS('polygon', { points: pts, class: 'm-p6-diamond-glow' }),
    elNS('polygon', { points: pts, class: 'm-p6-diamond-edge' }),
  );
  const ring = elNS('circle', { cx, cy, r: sealR, class: 'm-p6-seal-ring' });
  ring.style.transformOrigin = `${cx}px ${cy}px`;
  ring.style.transform = 'scale(0.16) rotate(-42deg)';
  ring.style.opacity = '0';

  const thread = elNS('line', {
    x1: 0, y1: Math.round(H * 0.72), x2: W, y2: Math.round(H * 0.28),
    class: 'm-p6-thread', 'stroke-dasharray': threadLen, 'stroke-dashoffset': threadLen,
  });

  const svg = elNS('svg', { class: 'm-p6-svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
  svg.append(thread, ring, diamondG);
  const portal = h('div', { class: 'm-p6-portal', 'aria-hidden': 'true' });
  Object.assign(portal.style, { left: r.left + 'px', top: r.top + 'px', width: W + 'px', height: H + 'px' });
  portal.append(svg);
  document.body.append(portal);

  target.classList.add('m-p6-revealing');
  void target.offsetWidth;
  const ease = 'cubic-bezier(.16, .84, .24, 1)';
  // the old cards underneath get a diamond hole growing with the seal, so the wall's backdrop shows inside (1.9.2)
  if (under) {
    const ur = under.getBoundingClientRect();
    const ux = Math.round(r.left - ur.left + cx), uy = Math.round(r.top - ur.top + cy);
    const big = 100000;
    const holed = (k) => `polygon(evenodd, ${-big}px ${-big}px, ${big}px ${-big}px, ${big}px ${big}px, ${-big}px ${big}px, ${-big}px ${-big}px, `
      + `${ux}px ${uy - k}px, ${ux + k}px ${uy}px, ${ux}px ${uy + k}px, ${ux - k}px ${uy}px, ${ux}px ${uy - k}px)`;
    under.animate([{ clipPath: holed(0) }, { clipPath: holed(R) }], { duration: dur, easing: 'cubic-bezier(.16, .84, .24, 1)', fill: 'forwards' });
  }
  const reveal = target.animate([
    { clipPath: `polygon(${tcx}px ${tcy}px, ${tcx}px ${tcy}px, ${tcx}px ${tcy}px, ${tcx}px ${tcy}px)` },
    { clipPath: `polygon(${tcx}px ${tcy - R}px, ${tcx + R}px ${tcy}px, ${tcx}px ${tcy + R}px, ${tcx - R}px ${tcy}px)` },
  ], { duration: dur, easing: ease, fill: 'forwards' });
  const diamondScale = diamondG.animate([
    { transform: 'scale(0)' },
    { transform: 'scale(1)' },
  ], { duration: dur, easing: ease, fill: 'both' });
  const diamondFade = diamondG.animate([
    { opacity: 0.96 },
    { opacity: 0.9, offset: 0.74 },
    { opacity: 0 },
  ], { duration: dur, easing: 'linear', fill: 'both' });
  const ringAnim = ring.animate([
    { transform: 'scale(0.16) rotate(-42deg)', opacity: 0.92 },
    { transform: 'scale(0.82) rotate(8deg)', opacity: 0.72, offset: 0.52 },
    { transform: 'scale(1.22) rotate(36deg)', opacity: 0 },
  ], { duration: Math.round(dur * 0.96), easing: ease, fill: 'both' });
  const threadAnim = thread.animate([
    { strokeDashoffset: threadLen, opacity: 0.9 },
    { strokeDashoffset: 0, opacity: 0.85, offset: 0.45 },
    { strokeDashoffset: -threadLen, opacity: 0 },
  ], { duration: Math.round(dur * 0.92), easing: 'cubic-bezier(.2, .85, .3, 1)', fill: 'both' });

  reveal.ready.then(() => {
    if (reveal.startTime !== null) {
      diamondScale.startTime = reveal.startTime;
      diamondFade.startTime = reveal.startTime;
      ringAnim.startTime = reveal.startTime;
      threadAnim.startTime = reveal.startTime;
    }
  }).catch(() => {});

  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    target.classList.remove('m-p6-revealing');
    reveal.cancel();
    diamondScale.cancel();
    diamondFade.cancel();
    ringAnim.cancel();
    threadAnim.cancel();
    portal.remove();
    if (onDone) onDone();
  };
  reveal.onfinish = cleanup;
  reveal.oncancel = cleanup;
  return { reveal, portal, cleanup };
}

// A frozen copy of a node at its place on screen, for an exit animation. With a host, the copy is placed inside
// it (absolutely, the host being positioned) so the page's styles still reach it: a card copied out of the
// list keeps its columns, a compact card its layout and pictures, a title its ink block.
// Cover pictures in a copy load at once: a lazy copy stays blank for a moment while it waits its turn (1.9.4).
function eagerImgs(node) { node.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; }); }
// The main area's own background and decorations as a fixed layer of the same size and place: copies of the
// old view lie on it during a change of page, so the background never turns to plain colour (1.9.4).
function backdropLayer() {
  const r = $('main').getBoundingClientRect();
  const d = h('div', { class: 'main m-backdrop', 'aria-hidden': 'true' });
  Object.assign(d.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: Math.max(0, innerWidth - r.left) + 'px', height: r.height + 'px',
    margin: '0', pointerEvents: 'none', overflow: 'hidden', zIndex: 'auto' });
  return d;
}
// animate the copies of the old view, not the backdrop they lie on
function animateCopies(shot, frames, opts) {
  let last = null;
  [...shot.children].filter((c) => !c.classList.contains('m-backdrop')).forEach((c) => { last = c.animate(frames, opts); });
  return last;
}
// A change of the card list (another state, category, filter): rows above the cards (filter chips, selection
// bar) take their new height at once, so the new cards do not slide up or down after they arrive (1.9.4).
let swapUntil = 0;
function markSwap() { swapUntil = performance.now() + 150; }
const swapping = () => performance.now() < swapUntil;

function ghostOf(node, rect, host) {
  const g = node.cloneNode(true);
  eagerImgs(g);
  g.removeAttribute('id'); g.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
  g.removeAttribute('data-id'); g.setAttribute('aria-hidden', 'true'); g.classList.add('m-ghost');
  g.getAnimations && g.getAnimations().forEach((a) => a.cancel());
  const at = host ? host.getBoundingClientRect() : { left: 0, top: 0 };
  Object.assign(g.style, { position: host ? 'absolute' : 'fixed', left: rect.left - at.left + 'px', top: rect.top - at.top + 'px', width: rect.width + 'px', height: rect.height + 'px',
    margin: '0', zIndex: '40', pointerEvents: 'none', transform: 'none', opacity: '1' });
  (host || document.body).append(g);
  return g;
}
// ---------------------------------------------------------------- cards
// renderWall and renderResults call captureCards() before they replace the cards and playCards() after.
function captureCards() {
  const grid = $('grid'), box = $('wall-scroll');
  if (!grid || !box || !motionOn()) return null;
  const nodes = [...grid.querySelectorAll(':scope > .card')];
  return { cls: grid.className, all: nodes.map((n) => n.dataset.id), seen: nodes.filter((n) => onScreen(n, box)).slice(0, 80).map((n) => ({ id: n.dataset.id, node: n, rect: n.getBoundingClientRect() })) };
}
let cardRun = 0;
function playCards(shot, user) {
  if (!shot || !motionOn()) return;
  const grid = $('grid'), box = $('wall-scroll'); if (!grid || !box) return;
  const run = ++cardRun;
  document.querySelectorAll('.m-ghost-layer').forEach((g) => g.remove());   // leftovers of an overtaken change
  const nodes = [...grid.querySelectorAll(':scope > .card')], ids = nodes.map((n) => n.dataset.id);
  if (ids.length === shot.all.length && ids.every((id, i) => id === shot.all[i]) && shot.cls === grid.className) return;   // same list: nothing moves
  // Leaving cards are drawn in a layer beside the grid (in the scroll box) that carries the grid's old classes
  // (list, compact…), so they look exactly as they did even when the view changes; the layer has no frame.
  let layer = null;
  const leave = (items) => items.forEach(({ node, rect }) => {
    if (!layer) { layer = h('div', { class: shot.cls + ' m-ghost-layer', 'aria-hidden': 'true' }); box.append(layer); setTimeout(() => layer.remove(), mms(460) + 50); }
    const g = ghostOf(node, rect, layer);
    if (isReload()) {
      g.animate([
        { opacity: 1, transform: 'none', filter: 'blur(0px)' },
        { opacity: 0, transform: 'translateY(28px) scale(0.965)', filter: 'blur(4px)' },
      ], { duration: mms(260), easing: EASE_FLUID, fill: 'forwards' }).onfinish = () => g.remove();
      return;
    }
    const leaveTransform = isPhantom() ? 'translateX(44px) skewX(-12deg) rotate(1deg)' : 'translateX(36px) skewX(-8deg)';
    g.animate([{ opacity: 1, transform: 'none' }, { opacity: 1, offset: 0.4 }, { opacity: 0, transform: leaveTransform }],
      { duration: mms(130), easing: EASE_IN, fill: 'forwards' }).onfinish = () => g.remove();
  });
  const enterTransform = isReload() ? 'translateY(22px) scale(0.985)' : isPhantom() ? 'translateX(-44px) skewX(-12deg) rotate(-1deg)' : 'translateX(-36px) skewX(-8deg)';
  const enterEase = isReload() ? EASE_FLUID : isPhantom() ? EASE_SNAP : EASE_OUT;
  const enterDur = isReload() ? 240 : 200;
  const visible = nodes.filter((n) => onScreen(n, box));
  if (shot.cls !== grid.className) {
    // another view (large cards, compact, list): the old layout fades where it is, the new one slides/surfaces in
    if (shot.seen.length) {
      layer = h('div', { class: shot.cls + ' m-ghost-layer', 'aria-hidden': 'true' }); box.append(layer);
      shot.seen.forEach(({ node, rect }) => ghostOf(node, rect, layer));
      const head = grid.querySelector(':scope > .row-head');
      layer.animate(isReload() ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(14px)' }] : [{ opacity: 1 }, { opacity: 0 }],
        { duration: mms(isReload() ? 150 : 110), easing: 'ease-out', fill: 'forwards' }).onfinish = () => layer.remove();
      if (head) head.animate([{ opacity: 0 }, { opacity: 1 }], { duration: mms(160), delay: mms(90), fill: 'backwards' });
    }
    const ys = [...new Set(visible.map((n) => n.offsetTop))].sort((a, b) => a - b);
    visible.forEach((n) => {
      n.animate([{ opacity: 0, transform: enterTransform }, { opacity: 1, offset: 0.65 }, { opacity: 1, transform: 'none' }],
        { duration: mms(enterDur), delay: mms(90 + Math.min(ys.indexOf(n.offsetTop) * 22, 200)), easing: enterEase, fill: 'backwards' });
    });
    return;
  }
  if (user) {
    if (isReload()) {
      // If #main is already mid-portal reveal from a page switch, let that single portal reveal the new cards cleanly.
      if ($('main') && $('main').classList.contains('m-p3-revealing')) return;
      // P3 Reload: the old cards stay behind in a sinking/drowning layer while the new grid expands
      // out from inside a randomized circular water ripple portal right over them.
      if (shot.seen.length) {
        layer = h('div', { class: shot.cls + ' m-ghost-layer m-p3-under', 'aria-hidden': 'true' });
        box.append(layer);
        shot.seen.forEach(({ node, rect }) => ghostOf(node, rect, layer));
        layer.animate([
          { opacity: 1, transform: 'none', filter: 'blur(0px)' },
          { opacity: 0.25, transform: 'translateY(14px) scale(0.985)', filter: 'blur(4px)' },
        ], { duration: mms(380), easing: EASE_FLUID, fill: 'forwards' });
      }
      grid.getAnimations().forEach((a) => a.cancel());
      p3RipplePortal(grid, box.getBoundingClientRect(), mms(420), () => { if (layer) layer.remove(); }, layer);
      sinkIn(visible, mms(40));
      return;
    }
    if (isViridian()) {
      if ($('main') && $('main').classList.contains('m-p6-revealing')) return;
      if (shot.seen.length) {
        layer = h('div', { class: shot.cls + ' m-ghost-layer m-p6-under', 'aria-hidden': 'true' });
        box.append(layer);
        shot.seen.forEach(({ node, rect }) => ghostOf(node, rect, layer));
        layer.animate([
          { opacity: 1, filter: 'none' },
          { opacity: 0.25, filter: 'grayscale(1) brightness(0.75)' },
        ], { duration: mms(360), easing: EASE_OUT, fill: 'forwards' });
      }
      grid.getAnimations().forEach((a) => a.cancel());
      p6EclipsePortal(grid, box.getBoundingClientRect(), mms(380), () => { if (layer) layer.remove(); }, layer);
      return;
    }
    if (isRevival()) {
      if ($('main') && $('main').classList.contains('m-p4-revealing')) return;
      if (shot.seen.length) {
        layer = h('div', { class: shot.cls + ' m-ghost-layer m-p4-under', 'aria-hidden': 'true' });
        box.append(layer);
        shot.seen.forEach(({ node, rect }) => ghostOf(node, rect, layer));
      }
      grid.getAnimations().forEach((a) => a.cancel());
      p4Aperture(grid, box.getBoundingClientRect(), mms(330), () => { if (layer) layer.remove(); }, layer, box);
      return;
    }
    if (isPhantom()) {
      // If #main is already mid-portal reveal from a page switch, let that single cut reveal the new cards cleanly.
      if ($('main') && $('main').classList.contains('m-p5-revealing')) return;
      // P5R: crisp jagged comic-blade slices away the old card layer and reveals the new grid seamlessly.
      if (shot.seen.length) {
        layer = h('div', { class: shot.cls + ' m-ghost-layer m-p5-under', 'aria-hidden': 'true' });
        box.append(layer);
        shot.seen.forEach(({ node, rect }) => ghostOf(node, rect, layer));
      }
      grid.getAnimations().forEach((a) => a.cancel());
      p5SlashPortal(grid, box.getBoundingClientRect(), 'left', mms(300), () => { if (layer) layer.remove(); }, layer);
      return;
    }
    // the user changed the list: what was on screen leaves to the right, the new list sweeps in from the
    // top left, one diagonal at a time (row + column), so a full screen takes about one row plus one column
    leave(shot.seen);
    const wait = shot.seen.length ? mms(130) : 0;
    const xs = [...new Set(visible.map((n) => n.offsetLeft))].sort((a, b) => a - b);
    const ys = [...new Set(visible.map((n) => n.offsetTop))].sort((a, b) => a - b);
    visible.forEach((n) => {
      const step = xs.indexOf(n.offsetLeft) + ys.indexOf(n.offsetTop);
      n.animate([{ opacity: 0, transform: enterTransform }, { opacity: 1, offset: 0.65 }, { opacity: 1, transform: 'none' }],
        { duration: mms(enterDur), delay: wait + mms(Math.min(step * 24, 240)), easing: enterEase, fill: 'backwards' });
    });
    return;
  }
  // something else changed the list (a card was organized, deleted, merged): the cards that went away
  // leave to the right and the others glide into the gaps; new arrivals simply appear
  const now = new Set(ids);
  const gone = shot.seen.filter((s) => !now.has(s.id));
  if (!gone.length || gone.length > 12) return;
  leave(gone);
  const before = new Map(shot.seen.map((s) => [s.id, s.rect]));
  visible.forEach((n) => {
    const a = before.get(n.dataset.id); if (!a || run !== cardRun) return;
    const b = n.getBoundingClientRect();
    if (Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1) return;
    n.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }],
      { duration: mms(220), delay: mms(60), easing: GLIDE, fill: 'backwards' });
  });
}
// Cards keep their places on screen while the layout changes under them (the detail panel opening or closing).
function glideCards(change, base = 240) {
  const grid = $('grid'), box = $('wall-scroll');
  if (!motionOn() || !grid || !box) { change(); return; }
  // the list's header row changes width together with the rows, not ahead of them
  const before = new Map([...grid.querySelectorAll(':scope > .card, :scope > .row-head')].filter((n) => onScreen(n, box)).slice(0, 80).map((n) => [n, n.getBoundingClientRect()]));
  // the title row, search box, toolbar, filter row and selection bar narrow or widen at the same pace as the
  // cards (by width, so their text is not stretched), instead of jumping to the new width first
  const wall = $('wall');
  const frame = wall ? [...wall.children].filter((n) => n !== box && !n.hidden && n.offsetWidth).map((n) => [n, n.offsetWidth]) : [];
  change();
  frame.forEach(([n, w]) => {
    const now = n.offsetWidth;
    if (!n.isConnected || !now || Math.abs(now - w) < 1) return;
    n.animate([{ width: w + 'px', boxSizing: 'border-box' }, { width: now + 'px', boxSizing: 'border-box' }], { duration: mms(base), easing: GLIDE });
  });
  before.forEach((a, n) => {
    if (!n.isConnected) return;
    const b = n.getBoundingClientRect(); if (!b.width) return;
    if (Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1) return;
    n.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, transformOrigin: 'top left' },
      { transform: 'none', transformOrigin: 'top left' }], { duration: mms(base), easing: GLIDE });
  });
}

// ---------------------------------------------------------------- page title
// The old title slides out to the right while the new one waits, then comes in from the left.
function playTitle(oldTitle) {
  if (!oldTitle || !motionOn()) return;
  const h1 = document.querySelector('.wall-head h1');
  if (!h1 || h1.textContent === oldTitle.text) return;
  const g = ghostOf(oldTitle.node, oldTitle.rect, h1.parentNode);
  if (isViridian()) {
    g.animate([{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(4px)' }], { duration: mms(150), easing: EASE_OUT, fill: 'forwards' }).onfinish = () => g.remove();
    h1.animate([{ opacity: 0, transform: 'translateY(8px)', filter: 'blur(3px)' }, { opacity: 1, transform: 'none', filter: 'blur(0px)' }],
      { duration: mms(220), delay: mms(100), easing: EASE_FLUID, fill: 'backwards' });
    return;
  }
  if (isRevival()) {
    g.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scaleY(0.2)' }], { duration: mms(120), easing: EASE_IN, fill: 'forwards' }).onfinish = () => g.remove();
    h1.animate([{ opacity: 0, transform: 'scaleY(0.25) translateY(-6px)' }, { opacity: 1, offset: 0.65 }, { opacity: 1, transform: 'none' }],
      { duration: mms(210), delay: mms(90), easing: EASE_SNAP, fill: 'backwards' });
    return;
  }
  if (isReload()) {
    g.animate([{ opacity: 1, transform: 'none', filter: 'blur(0px)' }, { opacity: 0, transform: 'translateY(14px)', filter: 'blur(3px)' }], { duration: mms(170), easing: EASE_FLUID, fill: 'forwards' }).onfinish = () => g.remove();
    h1.animate([{ opacity: 0, transform: 'translateY(14px)', filter: 'blur(3px)' }, { opacity: 1, transform: 'none', filter: 'blur(0px)' }],
      { duration: mms(230), delay: mms(90), easing: EASE_FLUID, fill: 'backwards' });
    return;
  }
  g.animate([{ opacity: 1, transform: isPhantom() ? 'rotate(-1.6deg)' : 'none' }, { opacity: 0, transform: isPhantom() ? 'translateX(48px) skewX(-16deg)' : 'translateX(36px) skewX(-10deg)' }], { duration: mms(130), easing: EASE_IN, fill: 'forwards' }).onfinish = () => g.remove();
  h1.animate([{ opacity: 0, transform: isPhantom() ? 'translateX(-48px) skewX(-16deg) scale(1.06)' : 'translateX(-36px) skewX(-10deg)' }, { opacity: 1, offset: 0.6 }, { opacity: 1, transform: isPhantom() ? 'rotate(-1.6deg)' : 'none' }],
    { duration: mms(220), delay: mms(130), easing: isPhantom() ? EASE_SNAP : EASE_OUT, fill: 'backwards' });
  // The stripe under the title (.title-row::after) is part of the new header, so it used to sit there on its own
  // while the old title left and before the new one came in (1.8.8). It now goes out to the right with the old
  // title and is wiped back in from the left with the new one.
  const row = h1.closest('.title-row');
  if (row && getComputedStyle(row, '::after').content !== 'none') {
    const t = 130 / 350;
    row.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 0 100%)', offset: t }, { clipPath: 'inset(0 100% 0 0)', offset: t },
      { clipPath: 'inset(0 0 0 0)' }], { duration: mms(350), easing: 'linear', pseudoElement: '::after' });
  }
}
function captureTitle() {
  const h1 = document.querySelector('.wall-head h1');
  return h1 && motionOn() ? { text: h1.textContent, node: h1, rect: h1.getBoundingClientRect() } : null;
}

// ---------------------------------------------------------------- detail panel
// Opening: the panel (background and text together) slides in from the right over the wall, which keeps its
// width under it; once the panel is in place the cards glide into the narrower room. (1.8.6: before, the wall
// was cut to its new width at once while the panel was still on its way, which left an empty strip between
// them for a moment.) Switching cards while it is open: no animation, the content just changes. Closing: it
// slides out first, then the cards take the room back.
let detailRun = 0;
function detailIn(render) {
  const el = $('detail'), app = $('app'), wasOpen = !el.hidden;
  if (wasOpen && el.classList.contains('detail-arriving')) { render(); return; }   // still sliding in: it settles by itself
  const run = ++detailRun;
  el.getAnimations().forEach((a) => a.cancel());
  if (wasOpen || !motionOn()) { el.classList.remove('detail-arriving'); render(); return; }
  render();
  if (el.hidden) return;
  if (getComputedStyle(el).position === 'fixed') {   // narrow window: the panel always lies over the cards
    el.animate(isReload() ? [{ transform: 'translateX(48px)', opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ transform: 'translateX(100%)' }, { transform: 'none' }],
      { duration: mms(260), easing: isReload() ? EASE_FLUID : EASE_OUT });
    return;
  }
  el.classList.add('detail-arriving'); app.classList.remove('has-detail');
  el.animate(isReload() ? [{ transform: 'translateX(56px)', opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ transform: 'translateX(100%)' }, { transform: 'none' }],
    { duration: mms(isReload() ? 230 : 200), easing: isReload() ? EASE_FLUID : EASE_OUT }).onfinish = () => {
    if (run !== detailRun || el.hidden) return;
    glideCards(() => { el.classList.remove('detail-arriving'); app.classList.add('has-detail'); }, 200);
  };
}
function detailOut(render) {
  const el = $('detail');
  if (el.hidden || !motionOn()) { el.classList.remove('detail-arriving'); render(); return; }
  const run = ++detailRun;
  el.getAnimations().forEach((a) => a.cancel());
  // 1.9.4: the panel leaves over the wall, which widens under it at the same time; before, it slid away first
  // and uncovered an empty strip (no backdrop) until the cards widened.
  if (getComputedStyle(el).position !== 'fixed') {
    glideCards(() => { el.classList.add('detail-arriving'); $('app').classList.remove('has-detail'); }, isReload() ? 220 : 180);
  }
  el.animate(isReload() ? [{ transform: 'none', opacity: 1 }, { transform: 'translateX(42px) translateY(18px)', opacity: 0 }] : [{ transform: 'none' }, { transform: 'translateX(100%)' }],
    { duration: mms(isReload() ? 200 : 150), easing: isReload() ? EASE_FLUID : EASE_IN, fill: 'forwards' }).onfinish = (e) => {
    if (run !== detailRun) return;
    el.classList.remove('detail-arriving'); render();
    e.target.cancel();
  };
}

// ---------------------------------------------------------------- side rail selection (1.9.4)
// When another item of the side rail becomes the selected one, it arrives in the style's own way: a calling
// card slammed down from outside the screen (P5), a channel tuning in with its colour fringe (P4), or sinking
// into place with bubbles rising (P3). Called after each drawing of the rail; nothing moves if it is the same.
let railActiveKey;
function railSelect() {
  // the wall and a category can both be selected: each item that was not selected before arrives
  const els = [...document.querySelectorAll('#rail .nav-active:not(.nav-recent)')];
  const keys = new Set(els.map((e) => e.textContent));
  const prev = railActiveKey; railActiveKey = keys;
  if (prev === undefined || !motionOn()) return;
  els.filter((e) => !prev.has(e.textContent)).forEach(railArrive);
}
function railArrive(el) {
  if (isPhantom()) {
    el.animate([
      { opacity: 0, transform: 'translateY(-10px) scale(1.5) rotate(-9deg)' },
      { opacity: 1, transform: 'scale(0.95) rotate(-0.4deg)', offset: 0.62 },
      { opacity: 1, transform: 'scale(1.03) rotate(-1.4deg)', offset: 0.82 },
      { opacity: 1, transform: 'none' },
    ], { duration: mms(200), easing: 'cubic-bezier(.3, .7, .3, 1)' });
  } else if (isRevival()) {
    const cs = getComputedStyle(document.documentElement);
    const a = cs.getPropertyValue('--p4-fringe-a').trim() || '#2BE07A', b = cs.getPropertyValue('--p4-fringe-b').trim() || '#FF2E4D';
    const fringe = (d) => `drop-shadow(${-d}px 0 0 ${a}) drop-shadow(${d}px 0 0 ${b})`;
    el.animate([
      { opacity: 0.2, transform: 'translateX(-16px) skewX(-12deg) scaleY(0.4)', filter: fringe(7) },
      { opacity: 1, transform: 'translateX(5px) skewX(4deg) scaleY(1.06)', filter: fringe(4), offset: 0.4 },
      { opacity: 0.75, transform: 'translateX(-2px) skewX(-1deg)', filter: fringe(2), offset: 0.62 },
      { opacity: 1, transform: 'none', filter: fringe(0.01) },
    ], { duration: mms(260), easing: 'cubic-bezier(.2, .8, .3, 1)' });
  } else if (isReload()) {
    el.animate([
      { opacity: 0, transform: 'translateY(-16px)', filter: 'blur(3px)' },
      { opacity: 1, transform: 'translateY(3px)', filter: 'blur(0px)', offset: 0.7 },
      { opacity: 1, transform: 'none', filter: 'blur(0px)' },
    ], { duration: mms(340), easing: EASE_FLUID });
    const r = el.getBoundingClientRect();
    const host = h('div', { class: 'm-p3-bubble-host', 'aria-hidden': 'true' });
    document.body.append(host);
    p3Bubbles(host, r.left + 34, r.top + r.height / 2, 5, 60, mms(420));
    setTimeout(() => host.remove(), mms(420) + 60);
  }
}

// ---------------------------------------------------------------- Phantom page entrance (1.9.0)
// Instead of a colour wipe over the whole screen (it flashed), the excitement is in the content: the title
// lands like a stamp on a calling card — big and tilted, slammed down to size with a small overshoot — the
// stripe under it slices in, and the panels below are dealt in one after another from the left.
function phantomStamp(h1, delay, elapsed = 0) {
  if (!h1) return;
  const at = (anim) => { if (elapsed) anim.currentTime = elapsed; };
  at(h1.animate([
    { opacity: 0, transform: 'scale(1.45) rotate(-9deg)' },
    { opacity: 1, transform: 'scale(0.94) rotate(-0.6deg)', offset: 0.62 },
    { opacity: 1, transform: 'scale(1.02) rotate(-2deg)', offset: 0.82 },
    { opacity: 1, transform: 'rotate(-1.6deg)' },
  ], { duration: mms(190), delay, easing: 'cubic-bezier(.3, .7, .3, 1)', fill: 'backwards' }));
  const stripeOf = h1.closest('.title-row') || h1.closest('.title-block');
  if (stripeOf && getComputedStyle(stripeOf, '::after').content !== 'none') {
    at(stripeOf.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
      { duration: mms(110), delay: delay + mms(120), easing: EASE_OUT, fill: 'backwards', pseudoElement: '::after' }));
  }
}
let phantomWatch = null;
function phantomEnter(page, t0 = null, delay = 0) {
  if (!page || !isPhantom() || !motionOn()) return;
  const first = t0 === null;
  if (first) t0 = performance.now();
  const elapsed = first ? 0 : performance.now() - t0;
  phantomStamp(page.querySelector('.page-head h1'), delay, elapsed);
  // Pages such as Settings draw at once and again when their data has arrived, replacing the title;
  // the new one carries on from the same moment instead of popping in whole.
  if (first) {
    if (phantomWatch) phantomWatch.disconnect();
    const until = delay + mms(190) + 50;
    const watch = phantomWatch = new MutationObserver(() => {
      if (performance.now() - t0 > until) { watch.disconnect(); return; }
      phantomEnter(page, t0, delay);
    });
    watch.observe(page, { childList: true });
    setTimeout(() => watch.disconnect(), until);
  }
}

// ---------------------------------------------------------------- pages
// Going to a page (settings, watched folders, import, the editor…) slides it in from the right over what was
// there; once covered, the old page is gone. Going back to the wall slides the page away to the right.
let pageRun = 0;
async function pageSlide(from, to, draw) {
  p4Stop();
  document.querySelectorAll('.m-shot, .m-p3-portal, .m-p4-portal, .m-p5-portal, .m-p6-portal').forEach((x) => x.remove());
  $('main').classList.remove('m-p3-revealing', 'm-p4-revealing', 'm-p5-revealing', 'm-p6-revealing');
  $('main').getAnimations().forEach((a) => a.cancel());
  if (!motionOn() || from === to || !S.overview || !S.overview.archive) { await draw(); return; }
  const run = ++pageRun;
  const shot = h('div', { class: 'm-shot', 'aria-hidden': 'true' });
  const freeze = (node) => {
    if (!node || node.hidden) return;
    const r = node.getBoundingClientRect(); if (!r.width) return;
    const copy = node.cloneNode(true);
    copy.removeAttribute('id'); copy.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    eagerImgs(copy);
    // the copy keeps the original's own background (none for the wall: the backdrop layer shows through)
    const cs = getComputedStyle(node);
    Object.assign(copy.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: '0', overflow: 'hidden',
      backgroundColor: cs.backgroundColor, backgroundImage: cs.backgroundImage });
    shot.append(copy);
    // a copy starts scrolled to the top: put the scrolled parts back where they were
    const src = [node, ...node.querySelectorAll('*')], dst = [copy, ...copy.querySelectorAll('*')];
    src.forEach((s, i) => { if (s.scrollTop > 0 && dst[i]) dst[i].dataset.mScroll = s.scrollTop; });
  };
  shot.append(backdropLayer());
  freeze(from === 'wall' ? $('wall') : $('page')); freeze($('detail'));
  if (shot.children.length < 2) { await draw(); return; }
  document.body.append(shot);
  if (isViridian()) {
    // Persona 6 Viridian: departing view desaturates into monochrome shadow while the new view blooms
    // through an expanding neon-viridian diamond seal + rotating occult ring + crimson fate thread.
    shot.classList.add('m-shot-under');
    shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
    const main = $('main');
    await draw();
    if (run !== pageRun) { shot.remove(); return; }
    const dur = mms(420);
    animateCopies(shot, [
      { opacity: 1, filter: 'none' },
      { opacity: 0.35, filter: 'grayscale(1) brightness(0.72)' },
    ], { duration: dur, easing: EASE_OUT, fill: 'forwards' });
    p6EclipsePortal(main, main.getBoundingClientRect(), dur, () => {
      if (run === pageRun) shot.remove();
    });
    return;
  }
  if (isReload()) {
    // P3 Reload true ripple-mask transition: the frozen old page stays underneath and gently sinks/blurs
    // ("drowning out") while the new page expands out of a randomized circular water ripple right over it.
    shot.classList.add('m-shot-under');
    shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
    const main = $('main');
    await draw();
    if (run !== pageRun) { shot.remove(); return; }
    const dur = mms(460);
    animateCopies(shot, [
      { opacity: 1, transform: 'none', filter: 'blur(0px)' },
      { opacity: 0.3, transform: 'translateY(34px) scale(0.975)', filter: 'blur(6px)' },
    ], { duration: dur, easing: EASE_FLUID, fill: 'forwards' });
    p3RipplePortal(main, main.getBoundingClientRect(), dur, () => {
      if (run === pageRun) shot.remove();
    });
    sinkIn(sinkTargets(), mms(30));
    return;
  }
  if (isRevival()) {
    // P4 Revival: the new page opens from the middle of the screen like an old TV picture (1.9.4); the old
    // page stays underneath, on its own backdrop, and dims.
    shot.classList.add('m-shot-under');
    shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
    const main = $('main');
    await draw();
    if (run !== pageRun) { shot.remove(); return; }
    const dur = mms(380);
    animateCopies(shot, [{ opacity: 1, filter: 'none' }, { opacity: 0.55, filter: 'brightness(0.7) saturate(0.6)' }], { duration: dur, easing: 'ease-out', fill: 'forwards' });
    p4Aperture(main, main.getBoundingClientRect(), dur, () => { if (run === pageRun) shot.remove(); });
    return;
  }
  if (isPhantom()) {
    // P5R true jagged comic-blade transition: the old page stays underneath and kicks back slightly
    // while a pixel-synced crimson + pitch-black + white paper-cut blade slices open the new page.
    shot.classList.add('m-shot-under');
    shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
    const main = $('main');
    await draw();
    if (run !== pageRun) { shot.remove(); return; }
    const dir = to === 'wall' ? 'right' : 'left';
    const dur = mms(360);
    animateCopies(shot, [
      { opacity: 1, transform: 'none' },
      { opacity: 0.65, transform: `translateX(${dir === 'right' ? 24 : -24}px)` },
    ], { duration: dur, easing: 'cubic-bezier(.16, .88, .26, 1)', fill: 'forwards' });
    p5SlashPortal(main, main.getBoundingClientRect(), dir, dur, () => {
      if (run === pageRun) shot.remove();
    });
    // the title lands like a stamp once the blade has gone past it (1.9.2); a page drawn again with its data
    // keeps the stamp going (phantomEnter)
    if (to === 'wall') phantomStamp(document.querySelector('.wall-head h1'), dur * 0.45);
    else phantomEnter($('page'), null, dur * 0.45);
    return;
  }
  // the copy stays above the new page while it is drawn when going back to the wall (it then slides away),
  // below it when a page comes in (it slides over the copy)
  shot.classList.add(to === 'wall' ? 'm-shot-over' : 'm-shot-under');
  // here the old page slides away over the wall (or the new page over it): the copy needs its own solid floor
  [...shot.children].forEach((c) => { if (!c.classList.contains('m-backdrop') && c.style.backgroundColor === 'rgba(0, 0, 0, 0)' && c.style.backgroundImage === 'none') c.style.backgroundColor = 'var(--bg)'; });
  shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
  if (to === 'wall') {
    // Back to the wall: the wall as it was is uncovered at once and the page starts sliding away in the next
    // frame, without waiting for the fresh results (which come in under it as they arrive). Waiting for them
    // first is what made going back feel stuck, and on a busy machine the slide was over before it was seen.
    $('page').hidden = true;
    if ($('grid')) $('wall').hidden = false;
    requestAnimationFrame(() => {
      if (run !== pageRun || !shot.isConnected) { shot.remove(); return; }
      shot.animate([{ transform: 'none' }, { transform: 'translateX(105vw)' }], { duration: mms(170), easing: EASE_IN, fill: 'forwards' }).onfinish = () => shot.remove();
    });
    await draw();
    return;
  }
  await draw();
  if (run !== pageRun) { shot.remove(); return; }
  {
    const main = $('main');
    main.classList.add('m-sliding');
    // 1.8.7: no full-screen red-and-black wipe over the page any more (it flashed on every page change), and no
    // overshoot for a whole page; in Phantom the moving page's edge carries the colour stripes (app.css).
    main.animate([{ transform: 'translateX(105%)' }, { transform: 'none' }], { duration: mms(280), easing: EASE_OUT }).onfinish = () => {
      if (run !== pageRun) return;
      main.classList.remove('m-sliding'); shot.remove();
    };
  }
}

// ---------------------------------------------------------------- filter menus
// A menu unfolds from the button that opened it (downwards, or upwards when it opens above) and folds back
// when it closes. pop is already in place when popIn runs.
function popIn(pop, up) {
  if (!motionOn()) return;
  const shut = up ? 'polygon(0 100%, 100% 100%, 100% 100%, 0 100%)' : 'polygon(0 0, 100% 0, 100% 0, 0 0)';
  pop.animate([{ clipPath: shut, transform: `translateY(${up ? 10 : -10}px)`, opacity: 0.4 }, { clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)', transform: 'none', opacity: 1 }],
    { duration: mms(150), easing: EASE_OUT });
}
function popOut(pop) {
  if (!motionOn() || !pop.isConnected) return;
  const r = pop.getBoundingClientRect();
  pop.classList.add('m-leaving'); pop.removeAttribute('role');
  Object.assign(pop.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  document.body.append(pop);                         // out of the layer, which is emptied right after
  pop.animate([{ clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)', opacity: 1 }, { clipPath: 'polygon(0 0, 100% 0, 100% 0, 0 0)', opacity: 0.2 }],
    { duration: mms(100), easing: EASE_IN, fill: 'forwards' }).onfinish = () => pop.remove();
}

// ---------------------------------------------------------------- active filters
// The chips under the toolbar: a new one slides in from the left, a removed one slides out to the right.
function captureChips() {
  const box = $('active');
  if (!box || !motionOn()) return null;
  return [...box.children].filter((n) => !n.classList.contains('m-ghost')).map((n) => ({ key: n.className + '|' + n.textContent, node: n, rect: n.getBoundingClientRect() }));
}
function playChips(shot, oldHeight) {
  const box = $('active');
  if (!shot || !box || !motionOn()) return;
  box.querySelectorAll(':scope > .m-ghost').forEach((g) => g.remove());
  // The row itself opens and closes (with the gap under it), so the cards below move down or up smoothly
  // instead of jumping.
  const gap = parseFloat(getComputedStyle($('wall')).rowGap) || 0;
  const swap = swapping();
  const opening = !swap && !shot.length && box.children.length, closing = !swap && shot.length && !box.children.length;
  if (opening) {
    const h1 = box.offsetHeight;
    box.animate([{ height: '0px', marginBottom: -gap + 'px', overflow: 'hidden' }, { height: h1 + 'px', marginBottom: '0px', overflow: 'hidden' }], { duration: mms(160), easing: EASE_OUT });
  }
  const was = new Set(shot.map((x) => x.key)), now = new Set();
  [...box.children].forEach((n, i) => {
    const key = n.className + '|' + n.textContent; now.add(key);
    if (was.has(key)) return;
    n.animate([{ opacity: 0, transform: 'translateX(-24px) skewX(-10deg)' }, { opacity: 1, transform: 'none' }],
      { duration: mms(160), delay: mms(Math.min(i, 6) * 18), easing: EASE_OUT, fill: 'backwards' });
  });
  if (closing && oldHeight) {
    box.animate([{ height: oldHeight + 'px', marginBottom: '0px', overflow: 'hidden' }, { height: '0px', marginBottom: -gap + 'px', overflow: 'hidden' }],
      { duration: mms(120), easing: EASE_IN, fill: 'forwards' }).onfinish = (e) => { box.querySelectorAll(':scope > .m-ghost').forEach((g) => g.remove()); e.target.cancel(); };
  }
  shot.filter((x) => !now.has(x.key)).forEach(({ node, rect }) => {
    const g = ghostOf(node, rect, box);
    g.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(24px) skewX(-10deg)' }], { duration: mms(120), easing: EASE_IN, fill: 'forwards' }).onfinish = () => g.remove();
  });
}

// ---------------------------------------------------------------- selection bar
// The bar for ticked cards opens downwards, pushing the cards along, and closes the same way.
const barRect = (bar) => { const cs = getComputedStyle(bar); return { h: bar.offsetHeight + 'px', pt: cs.paddingTop, pb: cs.paddingBottom }; };
// A list in the rail folding open or shut (Recently opened). Without motion it simply shows or hides.
function foldOpen(el) {
  if (!motionOn()) return;
  el.getAnimations().forEach((a) => a.cancel());
  el.animate([{ height: '0px', opacity: 0, overflow: 'hidden' }, { height: el.offsetHeight + 'px', opacity: 1, overflow: 'hidden' }], { duration: mms(150), easing: EASE_OUT });
  [...el.children].forEach((n, i) => n.animate([{ opacity: 0, transform: 'translateX(-24px) skewX(-8deg)' }, { opacity: 1, transform: 'none' }],
    { duration: mms(150), delay: mms(Math.min(i * 22, 110)), easing: EASE_OUT, fill: 'backwards' }));
}
function foldClose(el) {
  if (!motionOn()) { el.hidden = true; return; }
  el.getAnimations().forEach((a) => a.cancel());
  el.animate([{ height: el.offsetHeight + 'px', opacity: 1, overflow: 'hidden' }, { height: '0px', opacity: 0, overflow: 'hidden' }],
    { duration: mms(110), easing: EASE_IN, fill: 'forwards' }).onfinish = (e) => {
    const group = el.closest('.rail-recent');
    if (group && group.classList.contains('rail-folded')) el.hidden = true;   // opened again meanwhile: it stays
    e.target.cancel();
  };
}
function barIn(bar) {
  if (!motionOn()) return;
  if (swapping()) {   // arrives with a new list: in place at once, only fading in
    bar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: mms(160), easing: EASE_OUT });
    return;
  }
  const r = barRect(bar);
  bar.animate([{ height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0, transform: 'translateX(-30px) skewX(-8deg)', overflow: 'hidden' },
    { height: r.h, paddingTop: r.pt, paddingBottom: r.pb, opacity: 1, transform: 'none', overflow: 'hidden' }], { duration: mms(170), easing: EASE_OUT });
}
function barOut(bar) {
  if (!motionOn()) { bar.hidden = true; return; }
  if (bar.classList.contains('m-leaving')) return;
  if (swapping()) { bar.hidden = true; return; }
  const r = barRect(bar);
  bar.classList.add('m-leaving');
  bar.animate([{ height: r.h, paddingTop: r.pt, paddingBottom: r.pb, opacity: 1, transform: 'none', overflow: 'hidden' },
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0, transform: 'translateX(30px) skewX(-8deg)', overflow: 'hidden' }],
  { duration: mms(130), easing: EASE_IN, fill: 'forwards' }).onfinish = (e) => {
    if (!bar.classList.contains('m-leaving')) return;      // ticked again meanwhile: it stays
    bar.classList.remove('m-leaving'); bar.hidden = true; e.target.cancel();
  };
}
function barStay(bar) {
  if (bar.classList.contains('m-leaving')) { bar.classList.remove('m-leaving'); bar.getAnimations().forEach((a) => a.cancel()); }
  bar.hidden = false;
}

// ---------------------------------------------------------------- toasts
// Toasts arrive with a CSS animation (app.css) and leave here: slowing in, then sliding away.
function dropToast(node) {
  if (!node.isConnected) return;
  if (!motionOn()) { node.remove(); return; }
  const out = isReload() ? 'translateY(14px) scale(0.97)' : 'translateX(-60px) skewX(-8deg)';
  node.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: out }],
    { duration: mms(300), easing: isReload() ? EASE_FLUID : EASE_IN, fill: 'forwards' }).onfinish = () => node.remove();
}
