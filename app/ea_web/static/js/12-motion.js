/* Engineering Archive — Motion for the 斜鋒 (Slash) style: cards leaving and arriving, the detail panel
   and pages sliding, toasts. The full planar portals are optional. Small feedback also supports Standard.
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
const isNeko = () => S.style === 'neko';
const isCyberpunk = () => S.style === 'cyberpunk';
const isPaper = () => S.style === 'paper';
const isDragon = () => S.style === 'dragon';
const motionOn = () => S.style !== 'standard' && motionScale() > 0.01;
const mms = (base) => base * motionScale();
// Smaller in-wall transitions run at a clearly readable, tactile pace (~420–620ms wall-clock under
// --motion: 2.25) while still collapsing to 0 under Standard / reduced motion.
const sms = (base) => Math.round(base * Math.min(motionScale(), 2.0));
const EASE_OUT = 'cubic-bezier(.15, .7, .3, 1)';     // arrives fast, settles
const EASE_SNAP = 'cubic-bezier(.12, .95, .24, 1.08)'; // Crimson Comic snappy comic overshoot
const EASE_FLUID = 'cubic-bezier(.22, .61, .36, 1)';   // Abyssal Glass calm submerged buoyancy
const EASE_BOUNCE = 'cubic-bezier(.22, 1.32, .36, 1)'; // Starlight Neko zero-G springy bounce
const EASE_CYBER = 'cubic-bezier(.12, .92, .22, 1)';   // Voltage Terminal crisp Optical optic hardware lock
const EASE_IN = 'cubic-bezier(.7, 0, .85, .3)';      // leaves slowly, speeds away
const GLIDE = 'cubic-bezier(.2, .8, .2, 1)';
const onScreen = (node, box) => { const r = node.getBoundingClientRect(), b = box.getBoundingClientRect(); return r.width > 0 && r.bottom > b.top && r.top < b.bottom; };

// Phantom Royal (Crimson Comic): true jagged comic-blade portal reveal. The incoming view (`target`) slices open
// via a kinked diagonal polygon clip-path while a pixel-synced crimson + pitch-black + hairline-white
// paper-cut blade rides the exact leading edge (no blinding flash; crisp on both dark and light themes).
// When `underLayer` is supplied (e.g. departing grid ghosts behind a transparent incoming grid), it is
// clipped to the exact complementary side of the blade so old cards vanish cleanly right on the cut seam.
let p5Active = null;
function p5Stop() { if (p5Active) p5Active(); }
// A decoration that rides the edge of a clip-path reveal (P3 ring, P5 blade, Viridian diamond, Neko star) must move on the same
// clock as that edge. WebKit (the Linux WebKitGTK window) runs transform/opacity animations on its compositor
// but clip-path and masks on the main thread, so whenever the main thread is busy the revealed content's edge
// trailed behind the ring/blade (1.9.7). The decoration's transform is therefore written in terms of the
// registered number --m-t (app.css @property), and only --m-t is animated: custom properties are never handed
// to the compositor, so edge and decoration update in the same frame in every engine. `at(t)` returns the
// transform for a CSS number expression t; without @property support the plain transform animation is used.
const LOCKSTEP = !!(window.CSS && CSS.supports && window.CSSPropertyRule);
function lockstep(el, at, opts) {
  if (!LOCKSTEP) return el.animate([{ transform: at('0') }, { transform: at('1') }], opts);
  el.style.transform = at('var(--m-t)');
  return el.animate([{ '--m-t': 0 }, { '--m-t': 1 }], opts);
}
// 1.9.6: animations of a transition are all started in the same task, so they already share one start time.
// Never re-assign startTime afterwards: Chrome restarts a running clip-path animation when its start time is
// set, which left one frame with no clip at all (old and new cards on top of each other: the flash).
function p5SlashPortal(target, clipRect, dir, dur, onDone, underLayer) {
  p5Stop();
  document.querySelectorAll('.m-p5-portal').forEach((x) => x.remove());
  const targets = (Array.isArray(target) ? target : [target]).filter(Boolean);
  if (!targets.length) { if (onDone) onDone(); return null; }
  const r = clipRect || targets[0].getBoundingClientRect();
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
  const targetSide = dir === 'right' ? 'left' : 'right';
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

  targets.forEach((t) => t.classList.add('m-p5-revealing'));
  void targets[0].offsetWidth;
  const ease = 'cubic-bezier(.16, .88, .26, 1)';
  const reveals = targets.map((t) => {
    const poly = makePoly(t.getBoundingClientRect(), targetSide);
    return t.animate([{ clipPath: poly(x0) }, { clipPath: poly(x1) }], { duration: dur, easing: ease, fill: 'both' });
  });
  const reveal = reveals[0];
  const underAnim = (underLayer && polyUnder) ? underLayer.animate([
    { clipPath: polyUnder(x0) },
    { clipPath: polyUnder(x1) },
  ], { duration: dur, easing: ease, fill: 'both' }) : null;
  const bladeAnim = lockstep(g, (t) => `translateX(calc(${x0}px + ${x1 - x0}px * ${t}))`, { duration: dur, easing: ease, fill: 'both' });


  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (p5Active === cleanup) p5Active = null;
    reveal.onfinish = reveal.oncancel = null;
    targets.forEach((t) => t.classList.remove('m-p5-revealing'));
    reveals.forEach((a) => a.cancel());
    if (underAnim) underAnim.cancel();
    bladeAnim.cancel();
    portal.remove();
    if (onDone) onDone();
  };
  p5Active = cleanup;
  reveal.onfinish = cleanup;
  reveal.oncancel = cleanup;
  return { reveal, portal, cleanup };
}

// Abyssal Glass: graphic underwater particles (crisp hollow rings, pinpoint micro-specks, soft bokeh)
// drifting smoothly upward where a water ripple opens or a rail item settles.
function p3Bubbles(host, x, y, n, rise, dur, opts = {}) {
  const spreadX = opts.spreadX ?? 36;
  const spreadY = opts.spreadY ?? 16;
  const radial = opts.radial ?? 0;
  const compact = !!opts.compact;
  const maxEnd = Math.round(dur * (opts.budget ?? 1.02));
  const anims = [];

  for (let i = 0; i < n; i++) {
    // Curated mix: pinpoint flecks + hairline hollow rings + occasional soft depth-of-field bokeh
    const roll = (i + Math.random() * 0.6) / n;
    const kind = compact
      ? (roll < 0.42 ? 'ring' : 'dot')
      : (roll < 0.34 ? 'ring' : roll < 0.82 ? 'dot' : 'bokeh');
    const size = kind === 'ring'
      ? (compact ? 5 + Math.round(Math.random() * 4) : 7 + Math.round(Math.random() * 7))
      : kind === 'dot'
        ? (compact ? 2 + Math.round(Math.random() * 1.5) : 2 + Math.round(Math.random() * 2.5))
        : (6 + Math.round(Math.random() * 6));

    let sx, sy, pushX = 0, pushY = 0;
    if (radial > 0) {
      const angle = (Math.PI * 2 * (i + Math.random() * 0.75)) / n;
      const dist = radial * (0.18 + Math.random() * 0.82);
      sx = x + Math.cos(angle) * dist;
      sy = y + Math.sin(angle) * dist * 0.72;
      const push = 10 + Math.random() * 22;
      pushX = Math.cos(angle) * push;
      pushY = Math.sin(angle) * push * 0.45;
    } else {
      const frac = n > 1 ? (i + 0.15 + Math.random() * 0.7) / n : 0.5;
      sx = x + (frac - 0.5) * spreadX;
      sy = y + (Math.random() - 0.5) * spreadY;
    }

    const b = h('div', { class: `m-p3-bubble m-p3-bubble-${kind}` });
    Object.assign(b.style, {
      left: Math.round(sx) + 'px',
      top: Math.round(sy) + 'px',
      width: size + 'px',
      height: size + 'px',
    });
    host.append(b);

    // Smooth single-arc submerged drift; rings & bokeh rise slightly further than fine dust
    const sway = (Math.random() - 0.5) * (compact ? 10 : 20);
    const arc = (Math.random() - 0.5) * (compact ? 5 : 10);
    const up = rise * (kind === 'dot' ? 0.55 + Math.random() * 0.4 : 0.7 + Math.random() * 0.35);
    const peakOpacity = kind === 'bokeh'
      ? +(0.48 + Math.random() * 0.2).toFixed(2)
      : kind === 'ring'
        ? (compact ? 0.72 : 0.82)
        : (compact ? 0.82 : 0.9);
    const s0 = kind === 'ring' ? 0.55 : 0.45;
    const s1 = kind === 'ring' ? 1.08 : kind === 'bokeh' ? 1.12 : 0.7;
    const sMid = +((1 + s1) / 2).toFixed(2);

    // Guarantee every particle fades out cleanly before its portal/host is removed
    const delay = Math.round(Math.random() * dur * 0.16);
    const cap = Math.max(60, maxEnd - delay);
    const pDur = Math.max(60, Math.min(cap, Math.round(dur * (0.58 + Math.random() * 0.3))));
    const a = b.animate([
      { transform: `translate(-50%, -50%) scale(${s0})`, opacity: 0 },
      { transform: `translate(calc(-50% + ${Math.round(pushX * 0.42 + sway * 0.35 + arc * 0.8)}px), calc(-50% + ${Math.round(pushY * 0.42 - up * 0.36)}px)) scale(1)`, opacity: peakOpacity, offset: 0.28 },
      { transform: `translate(calc(-50% + ${Math.round(pushX * 0.82 + sway * 0.78 + arc * 0.55)}px), calc(-50% + ${Math.round(pushY * 0.82 - up * 0.78)}px)) scale(${sMid})`, opacity: +(peakOpacity * 0.52).toFixed(2), offset: 0.72 },
      { transform: `translate(calc(-50% + ${Math.round(pushX + sway)}px), calc(-50% + ${Math.round(pushY - up)}px)) scale(${s1})`, opacity: 0 },
    ], { duration: pDur, delay, easing: EASE_FLUID, fill: 'both' });
    a.onfinish = () => b.remove();
    anims.push(a);
  }
  return anims;
}
// Keep the sticky action bar visible and clickable from the first frame.
// The two clockwise subpaths form a union, including where the wave crosses
// the bar. Other controls remain hit-testable only as the ripple reveals them.
function rippleBounds(target, rect, x, y) {
  const footer = target.querySelector('#page:not([hidden]) .page-foot');
  const bar = footer?.getBoundingClientRect();
  if (!bar?.height) return r => 'circle(' + r + 'px at ' + x + 'px ' + y + 'px)';
  const cut = Math.max(0, Math.floor(bar.top - rect.top));
  const strip = 'M0 ' + cut + 'H' + Math.ceil(rect.width) + 'V' + Math.ceil(rect.height) + 'H0Z ';
  const reveal = r => {
    r = Math.max(0.01, r);
    const arc = 'A' + r + ' ' + r + ' 0 0 1 ';
    return 'path("' + strip + 'M' + (x-r) + ' ' + y + arc + (x+r) + ' ' + y + arc + (x-r) + ' ' + y + 'Z")';
  };
  return CSS.supports('clip-path',reveal(1)) ? reveal : () => 'none';
}

// Abyssal Glass: true circular water-ripple portal reveal. The incoming view expands from a randomized point
// (ox, oy) inside `target` via clip-path: circle(0 -> maxR), while a pixel-synced water-refraction wavefront
// ring (and trailing echo ring) rides the exact portal boundary. Works seamlessly in both light and dark themes.
let p3Active = null;
function p3Stop() { if (p3Active) p3Active(); }
function AbyssalipplePortal(target, clipRect, dur, onDone, under) {
  p3Stop();
  document.querySelectorAll('.m-p3-portal').forEach((x) => x.remove());
  const targets = (Array.isArray(target) ? target : [target]).filter(Boolean);
  if (!targets.length) { if (onDone) onDone(); return null; }
  const r = clipRect || targets[0].getBoundingClientRect();
  if (!r.width || !r.height) { if (onDone) onDone(); return null; }
  // Randomized impact point comfortably inside the visible FOV
  const ox = Math.round(r.width * (0.2 + Math.random() * 0.6));
  const oy = Math.round(r.height * (0.2 + Math.random() * 0.56));
  const maxR = Math.ceil(Math.hypot(Math.max(ox, r.width - ox), Math.max(oy, r.height - oy))) + 24;

  const portal = h('div', { class: 'm-p3-portal', 'aria-hidden': 'true' });
  Object.assign(portal.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  const dia = maxR * 2 + 'px';
  const lead = h('div', { class: 'm-p3-wave m-p3-wave-lead' });
  const echo = h('div', { class: 'm-p3-wave m-p3-wave-echo' });
  [lead, echo].forEach((w) => Object.assign(w.style, { left: ox + 'px', top: oy + 'px', width: dia, height: dia }));
  portal.append(lead, echo);
  document.body.append(portal);
  p3Bubbles(portal, ox, oy, 14, Math.min(180, r.height * 0.3), dur, {
    radial: Math.min(150, Math.min(r.width, r.height) * 0.24),
    budget: 1.04,
  });

  targets.forEach((t) => t.classList.add('m-p3-revealing'));
  // Flush layout before starting both animations so compositor transform (lead) and main-thread clip-path
  // start on the exact same frame with zero lead-ring drift.
  void targets[0].offsetWidth;
  const ease = 'cubic-bezier(.22, .61, .36, 1)';
  // What lies under the new view (the old cards, sinking) gets a hole of the same circle, so inside the ripple
  // the wall's own backdrop shows — never a flat box (1.9.1: the new grid used to carry a solid background).
  let underAnim = null;
  if (under) {
    const ur = under.getBoundingClientRect();
    under.style.setProperty('--p3-x', Math.round(r.left - ur.left + ox) + 'px');
    under.style.setProperty('--p3-y', Math.round(r.top - ur.top + oy) + 'px');
    under.classList.add('m-p3-holed');
    underAnim = under.animate([{ '--p3-r': '0px' }, { '--p3-r': maxR + 'px' }], { duration: dur, easing: ease, fill: 'forwards' });
  }
  const reveals = targets.map((t) => {
    const tr = t.getBoundingClientRect();
    const tox = Math.round(r.left - tr.left + ox);
    const toy = Math.round(r.top - tr.top + oy);
    const bounds = rippleBounds(t, tr, tox, toy);
    return t.animate([{ clipPath: bounds(0) }, { clipPath: bounds(maxR) }],
      { duration: dur, easing: ease, fill: 'both' });
  });
  const reveal = reveals[0];

  // Leading refraction ring uses the EXACT same 2-keyframe curve & startTime as clipPath
  const leadScale = lockstep(lead, (t) => `translate(-50%, -50%) scale(${t})`, { duration: dur, easing: ease, fill: 'both' });
  const leadFade = lead.animate([
    { opacity: 0.96 },
    { opacity: 0.92, offset: 0.55 },
    { opacity: 0 },
  ], { duration: dur, easing: 'linear', fill: 'both' });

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
    if (p3Active === stop) p3Active = null;
    reveal.onfinish = reveal.oncancel = null;
    targets.forEach((t) => t.classList.remove('m-p3-revealing'));
    reveals.forEach((a) => a.cancel());
    if (underAnim) underAnim.cancel();
    if (onDone) onDone();
  };
  const stop = () => {
    echoAnim.onfinish = echoAnim.oncancel = null;
    portal.remove();
    cleanup();
  };
  p3Active = stop;
  reveal.onfinish = cleanup;
  reveal.oncancel = cleanup;
  echoAnim.onfinish = () => portal.remove();
  echoAnim.oncancel = () => portal.remove();
  return { reveal, portal, cleanup };
}

// Retro Broadcast: CRT channel-tune vertical-aperture reveal built with two pure-transform curtain halves
// holding the stationary previous view. As the top half sweeps up and the bottom half sweeps down,
// counter-transforms keep the old view motionless while uncovering the already-painted new view underneath.
// Because both curtains and twin full-width scanlines animate pure GPU transforms (zero clip-path on
// #main/#grid), WebKitGTK, WKWebView, and Chromium stay 100% pixel-synced with zero lag or leftovers.
let p4Active = null;
let p4PageActive = false;
function p4Stop() { p4PageActive = false; if (p4Active) p4Active(); }
function p4Aperture(rect, dur, oldContent, onDone) {
  p4Stop();
  document.querySelectorAll('.m-p4-portal').forEach((x) => x.remove());
  if (!rect || !rect.width || !rect.height || !oldContent) { if (onDone) onDone(); return; }
  const W = Math.ceil(rect.width), H = Math.ceil(rect.height);
  const topH = Math.ceil(H / 2), botH = H - topH;
  const ease = 'cubic-bezier(.18, .88, .26, 1)';

  const portal = h('div', { class: 'm-p4-portal', 'aria-hidden': 'true' });
  Object.assign(portal.style, { left: Math.round(rect.left) + 'px', top: Math.round(rect.top) + 'px', width: W + 'px', height: H + 'px' });

  const topHalf = h('div', { class: 'm-p4-half' });
  Object.assign(topHalf.style, { top: '0px', height: topH + 'px' });
  const topInner = h('div', { class: 'm-p4-half-inner' });
  Object.assign(topInner.style, { top: '0px', width: W + 'px', height: H + 'px' });
  // the dimming filter sits on its own wrapper: animated together with the counter-move, a filter kept the inner
  // layer on WebKit's main thread, so the old picture trailed behind the curtain edge (1.9.7)
  const topDim = h('div', { class: 'm-p4-dim' });
  topDim.append(oldContent);
  topInner.append(topDim);
  topHalf.append(topInner);

  const botHalf = h('div', { class: 'm-p4-half' });
  Object.assign(botHalf.style, { top: topH + 'px', height: botH + 'px' });
  const botInner = h('div', { class: 'm-p4-half-inner' });
  Object.assign(botInner.style, { top: (-topH) + 'px', width: W + 'px', height: H + 'px' });
  const botDim = h('div', { class: 'm-p4-dim' });
  botDim.append(oldContent.cloneNode(true));
  botInner.append(botDim);
  botHalf.append(botInner);

  const veil = h('div', { class: 'm-p4-scan-veil' });
  const topEdge = h('div', { class: 'm-p4-edge m-p4-edge-top' });
  const botEdge = h('div', { class: 'm-p4-edge m-p4-edge-bot' });
  topEdge.style.top = topH + 'px';
  botEdge.style.top = topH + 'px';

  portal.append(topHalf, botHalf, veil, topEdge, botEdge);
  document.body.append(portal);
  // Restore scroll positions on both halves (cloneNode resets scrollTop to 0)
  portal.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
  void portal.offsetWidth;

  const dim = fadeOld('brightness(0.65) saturate(0.7)');
  const anims = [
    // Curtain halves sweep apart from the center line while inner content counter-translates to stay stationary
    topHalf.animate([{ transform: 'translateY(0px)' }, { transform: `translateY(${-topH}px)` }], { duration: dur, easing: ease, fill: 'forwards' }),
    topInner.animate([{ transform: 'translateY(0px)' }, { transform: `translateY(${topH}px)` }], { duration: dur, easing: ease, fill: 'forwards' }),
    topDim.animate([{ filter: 'none' }, { filter: dim }], { duration: dur, easing: ease, fill: 'forwards' }),
    botHalf.animate([{ transform: 'translateY(0px)' }, { transform: `translateY(${botH}px)` }], { duration: dur, easing: ease, fill: 'forwards' }),
    botInner.animate([{ transform: 'translateY(0px)' }, { transform: `translateY(${-botH}px)` }], { duration: dur, easing: ease, fill: 'forwards' }),
    botDim.animate([{ filter: 'none' }, { filter: dim }], { duration: dur, easing: ease, fill: 'forwards' }),
    // Twin full-width scanlines ride the exact curtain edges on the same GPU transform curve
    topEdge.animate([{ transform: 'translateY(-50%)' }, { transform: `translateY(calc(-50% - ${topH}px))` }], { duration: dur, easing: ease, fill: 'forwards' }),
    botEdge.animate([{ transform: 'translateY(-50%)' }, { transform: `translateY(calc(-50% + ${botH}px))` }], { duration: dur, easing: ease, fill: 'forwards' }),
    topEdge.animate([{ opacity: 1 }, { opacity: 0.95, offset: 0.65 }, { opacity: 0 }], { duration: dur, easing: 'linear', fill: 'forwards' }),
    botEdge.animate([{ opacity: 1 }, { opacity: 0.95, offset: 0.65 }, { opacity: 0 }], { duration: dur, easing: 'linear', fill: 'forwards' }),
    veil.animate([{ opacity: 0.9 }, { opacity: 0.45, offset: 0.45 }, { opacity: 0 }], { duration: dur, easing: 'ease-out', fill: 'forwards' }),
  ];
  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (p4Active === cleanup) p4Active = null;
    anims.forEach((a) => { a.onfinish = null; a.cancel(); });
    portal.remove();
    if (onDone) onDone();
  };
  p4Active = cleanup;
  anims[0].onfinish = cleanup;
}

// Viridian Monolith Viridian: expanding monolith diamond-seal portal reveal. The incoming view blooms out
// from center via clip-path: polygon(...) while a pixel-synced neon viridian diamond wireframe,
// a rotating circular occult Viridian seal ring, and a hairline crimson fate thread sweep across the seam.
let p6Active = null;
function p6Stop() { if (p6Active) p6Active(); }
function p6EclipsePortal(target, clipRect, dur, onDone, under) {
  p6Stop();
  document.querySelectorAll('.m-p6-portal').forEach((x) => x.remove());
  const targets = (Array.isArray(target) ? target : [target]).filter(Boolean);
  if (!targets.length) { if (onDone) onDone(); return null; }
  const r = clipRect || targets[0].getBoundingClientRect();
  if (!r.width || !r.height) { if (onDone) onDone(); return null; }

  const W = Math.ceil(r.width), H = Math.ceil(r.height);
  const cx = Math.round(W / 2), cy = Math.round(H / 2);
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

  targets.forEach((t) => t.classList.add('m-p6-revealing'));
  void targets[0].offsetWidth;
  const ease = 'cubic-bezier(.16, .84, .24, 1)';
  // the old cards underneath get a diamond hole growing with the seal, so the wall's backdrop shows inside (1.9.2)
  let underAnim = null;
  if (under) {
    const ur = under.getBoundingClientRect();
    const ux = Math.round(r.left - ur.left + cx), uy = Math.round(r.top - ur.top + cy);
    // the outer ring only needs to cover the layer (1.9.7): a 100 000 px polygon made the first frame of the
    // mask slow to draw on the GPU, and the old cards could vanish for a frame
    const big = Math.ceil(Math.max(ur.width, ur.height) + Math.abs(ux) + Math.abs(uy) + 400);
    const holed = (k) => `polygon(evenodd, ${-big}px ${-big}px, ${big}px ${-big}px, ${big}px ${big}px, ${-big}px ${big}px, ${-big}px ${-big}px, `
      + `${ux}px ${uy - k}px, ${ux + k}px ${uy}px, ${ux}px ${uy + k}px, ${ux - k}px ${uy}px, ${ux}px ${uy - k}px)`;
    underAnim = under.animate([{ clipPath: holed(0) }, { clipPath: holed(R) }], { duration: dur, easing: ease, fill: 'both' });
  }
  const reveals = targets.map((t) => {
    const tr = t.getBoundingClientRect();
    const tcx = Math.round(r.left - tr.left + cx), tcy = Math.round(r.top - tr.top + cy);
    return t.animate([
      { clipPath: `polygon(${tcx}px ${tcy}px, ${tcx}px ${tcy}px, ${tcx}px ${tcy}px, ${tcx}px ${tcy}px)` },
      { clipPath: `polygon(${tcx}px ${tcy - R}px, ${tcx + R}px ${tcy}px, ${tcx}px ${tcy + R}px, ${tcx - R}px ${tcy}px)` },
    ], { duration: dur, easing: ease, fill: 'both' });
  });
  const reveal = reveals[0];
  const diamondScale = lockstep(diamondG, (t) => `scale(${t})`, { duration: dur, easing: ease, fill: 'both' });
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


  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (p6Active === cleanup) p6Active = null;
    reveal.onfinish = reveal.oncancel = null;
    targets.forEach((t) => t.classList.remove('m-p6-revealing'));
    reveals.forEach((a) => a.cancel());
    if (underAnim) underAnim.cancel();
    diamondScale.cancel();
    diamondFade.cancel();
    ringAnim.cancel();
    threadAnim.cancel();
    portal.remove();
    if (onDone) onDone();
  };
  p6Active = cleanup;
  reveal.onfinish = cleanup;
  reveal.oncancel = cleanup;
  return { reveal, portal, cleanup };
}

// Starlight Neko: pixel-synced expanding 8-vertex 4-point Starlight sparkle-star portal reveal.
// The incoming view(s) bloom out through a 4-point ACG sparkle-star (`clip-path: polygon(...)`)
// bordered by Sakura Pink + Orbital Sky-Cyan non-scaling SVG strokes, twin counter-rotating
// zero-G orbital rings, and 8 floating micro-sparkles. Any under-layer gets a matching evenodd hole.
let nekoActive = null;
function nekoStop() { if (nekoActive) nekoActive(); }
function nekoStarPortal(target, clipRect, dur, onDone, under) {
  nekoStop();
  document.querySelectorAll('.m-neko-portal').forEach((x) => x.remove());
  const targets = (Array.isArray(target) ? target : [target]).filter(Boolean);
  if (!targets.length) { if (onDone) onDone(); return null; }
  const r = clipRect || targets[0].getBoundingClientRect();
  if (!r.width || !r.height) { if (onDone) onDone(); return null; }

  const W = Math.ceil(r.width), H = Math.ceil(r.height);
  const cx = Math.round(W / 2), cy = Math.round(H / 2);
  const dMax = Math.max(cx, cy) + 36;
  const roMax = Math.ceil(dMax * 2.35);

  const starVerts = (x, y, ro, d) => [
    [x, y - ro],
    [x + d, y - d],
    [x + ro, y],
    [x + d, y + d],
    [x, y + ro],
    [x - d, y + d],
    [x - ro, y],
    [x - d, y - d],
  ];
  const polyStr = (verts) => `polygon(${verts.map(([x, y]) => `${x}px ${y}px`).join(', ')})`;
  const svgPts = (verts) => verts.map(([x, y]) => `${x},${y}`).join(' ');

  const NS = 'http://www.w3.org/2000/svg';
  const elNS = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };

  const fullPts = svgPts(starVerts(cx, cy, roMax, dMax));
  const starG = elNS('g', {});
  starG.style.transformOrigin = `${cx}px ${cy}px`;
  starG.style.transform = 'scale(0)';
  starG.append(
    elNS('polygon', { points: fullPts, class: 'm-neko-star-glow' }),
    elNS('polygon', { points: fullPts, class: 'm-neko-star-outer' }),
    elNS('polygon', { points: fullPts, class: 'm-neko-star-inner' }),
  );

  // Twin zero-G counter-rotating orbital rings
  const orbRx = Math.round(Math.min(W, H) * 0.44);
  const orbRy = Math.round(orbRx * 0.42);
  const orbitA = elNS('ellipse', { cx, cy, rx: orbRx, ry: orbRy, class: 'm-neko-orbit-a' });
  orbitA.style.transformOrigin = `${cx}px ${cy}px`;
  orbitA.style.transform = 'scale(0.18) rotate(-26deg)';
  const orbitB = elNS('ellipse', { cx, cy, rx: Math.round(orbRx * 0.84), ry: Math.round(orbRy * 0.88), class: 'm-neko-orbit-b' });
  orbitB.style.transformOrigin = `${cx}px ${cy}px`;
  orbitB.style.transform = 'scale(0.14) rotate(34deg)';

  // 8 floating 4-point Starlight micro-sparkles bursting outward
  const sparkSpecs = [
    [-0.30, -0.26, 13, 'pink'],
    [0.32, -0.22, 11, 'cyan'],
    [-0.36, 0.24, 10, 'cyan'],
    [0.29, 0.28, 14, 'pink'],
    [0.02, -0.36, 9, 'lilac'],
    [-0.06, 0.35, 10, 'lilac'],
    [-0.18, -0.14, 7, 'cyan'],
    [0.19, 0.13, 8, 'pink'],
  ];
  const sparks = sparkSpecs.map(([fx, fy, sz, tone]) => {
    const sx = cx + Math.round(W * fx), sy = cy + Math.round(H * fy);
    const sp = elNS('polygon', {
      points: svgPts(starVerts(sx, sy, sz, Math.round(sz * 0.28))),
      class: `m-neko-spark m-neko-spark-${tone}`,
    });
    sp.style.transformOrigin = `${sx}px ${sy}px`;
    sp.style.opacity = '0';
    return { node: sp, dx: Math.round(fx * 96), dy: Math.round(fy * 96) };
  });

  const svg = elNS('svg', { class: 'm-neko-svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
  svg.append(orbitA, orbitB, starG, ...sparks.map((s) => s.node));
  const portal = h('div', { class: 'm-neko-portal', 'aria-hidden': 'true' });
  Object.assign(portal.style, { left: r.left + 'px', top: r.top + 'px', width: W + 'px', height: H + 'px' });
  portal.append(svg);
  document.body.append(portal);

  targets.forEach((t) => t.classList.add('m-neko-revealing'));
  void targets[0].offsetWidth;
  const ease = 'cubic-bezier(.32, .08, .22, 1)';

  let holeAnim = null;
  if (under) {
    const ur = under.getBoundingClientRect();
    const ux = Math.round(r.left - ur.left + cx), uy = Math.round(r.top - ur.top + cy);
    const big = 100000;
    const holed = (ro, d) => {
      const sv = starVerts(ux, uy, ro, d);
      sv.push(sv[0]);
      return `polygon(evenodd, ${-big}px ${-big}px, ${big}px ${-big}px, ${big}px ${big}px, ${-big}px ${big}px, ${-big}px ${-big}px, `
        + sv.map(([x, y]) => `${x}px ${y}px`).join(', ') + ')';
    };
    holeAnim = under.animate([
      { clipPath: holed(0, 0) },
      { clipPath: holed(roMax, dMax) },
    ], { duration: dur, easing: ease, fill: 'forwards' });
  }

  const reveals = targets.map((t) => {
    const tr = t.getBoundingClientRect();
    const tcx = Math.round(r.left - tr.left + cx), tcy = Math.round(r.top - tr.top + cy);
    return t.animate([
      { clipPath: polyStr(starVerts(tcx, tcy, 0, 0)) },
      { clipPath: polyStr(starVerts(tcx, tcy, roMax, dMax)) },
    ], { duration: dur, easing: ease, fill: 'forwards' });
  });
  const reveal = reveals[0];
  // the star outline traces the clip edge: same clock as the clip (lockstep, 1.9.7); orbits and sparkles float free
  const starScale = lockstep(starG, (t) => `scale(${t})`, { duration: dur, easing: ease, fill: 'both' });
  const starFade = starG.animate([
    { opacity: 0.98 },
    { opacity: 0.94, offset: 0.78 },
    { opacity: 0 },
  ], { duration: dur, easing: 'linear', fill: 'both' });
  const orbitAAnim = orbitA.animate([
    { transform: 'scale(0.18) rotate(-26deg)', opacity: 0.92 },
    { transform: 'scale(0.86) rotate(12deg)', opacity: 0.78, offset: 0.54 },
    { transform: 'scale(1.32) rotate(44deg)', opacity: 0 },
  ], { duration: Math.round(dur * 0.96), easing: ease, fill: 'both' });
  const orbitBAnim = orbitB.animate([
    { transform: 'scale(0.14) rotate(34deg)', opacity: 0.90 },
    { transform: 'scale(0.82) rotate(-8deg)', opacity: 0.72, offset: 0.54 },
    { transform: 'scale(1.26) rotate(-42deg)', opacity: 0 },
  ], { duration: Math.round(dur * 0.96), easing: ease, fill: 'both' });
  const sparkAnims = sparks.map(({ node, dx, dy }, idx) => node.animate([
    { transform: 'scale(0) rotate(-30deg)', opacity: 0 },
    { transform: `translate(${Math.round(dx * 0.45)}px, ${Math.round(dy * 0.45)}px) scale(1.18) rotate(24deg)`, opacity: 0.95, offset: 0.42 },
    { transform: `translate(${dx}px, ${dy}px) scale(0.4) rotate(75deg)`, opacity: 0 },
  ], { duration: Math.round(dur * 0.88), delay: Math.round(dur * (0.04 + (idx % 3) * 0.04)), easing: ease, fill: 'both' }));

  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (nekoActive === cleanup) nekoActive = null;
    reveal.onfinish = reveal.oncancel = null;
    targets.forEach((t) => t.classList.remove('m-neko-revealing'));
    reveals.forEach((a) => a.cancel());
    if (holeAnim) holeAnim.cancel();
    starScale.cancel();
    starFade.cancel();
    orbitAAnim.cancel();
    orbitBAnim.cancel();
    sparkAnims.forEach((a) => a.cancel());
    portal.remove();
    if (onDone) onDone();
  };
  nekoActive = cleanup;
  reveal.onfinish = cleanup;
  reveal.oncancel = cleanup;
  return { reveal, portal, cleanup };
}

// Starlight Neko: playful burst of 5 twinkling 4-point sparkles when a side-rail pill is selected
function nekoRailSparks(el) {
  const r = el.getBoundingClientRect();
  const rail = $('rail');
  const rr = rail ? rail.getBoundingClientRect() : null;
  if (!r.width || !rr || !rr.width) return;
  const host = h('div', { class: 'm-neko-rail-host', 'aria-hidden': 'true' });
  Object.assign(host.style, { left: rr.left + 'px', top: rr.top + 'px', width: rr.width + 'px', height: rr.height + 'px' });
  document.body.append(host);
  const ox = (r.left - rr.left) + r.width * 0.5;
  const oy = (r.top - rr.top) + r.height * 0.5;
  const specs = [
    [-0.36, -0.35, 9, -14, -18, 'cyan'],
    [0.34, -0.32, 10, 16, -16, 'pink'],
    [-0.22, 0.34, 7, -12, 14, 'lilac'],
    [0.26, 0.30, 8, 14, 15, 'cyan'],
    [0.04, -0.42, 8, 2, -20, 'pink'],
  ];
  const dur = mms(320);
  const anims = specs.map(([fx, fy, sz, dx, dy, tone], i) => {
    const sp = h('div', { class: `m-neko-rail-spark m-neko-rail-spark-${tone}` });
    Object.assign(sp.style, {
      left: Math.round(ox + r.width * fx) + 'px',
      top: Math.round(oy + r.height * fy) + 'px',
      width: sz + 'px',
      height: sz + 'px',
    });
    host.append(sp);
    const a = sp.animate([
      { transform: 'translate(-50%, -50%) scale(0) rotate(-25deg)', opacity: 0 },
      { transform: `translate(calc(-50% + ${Math.round(dx * 0.55)}px), calc(-50% + ${Math.round(dy * 0.55)}px)) scale(1.15) rotate(20deg)`, opacity: 0.95, offset: 0.42 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.35) rotate(70deg)`, opacity: 0 },
    ], { duration: dur, delay: Math.round(i * mms(18)), easing: EASE_FLUID, fill: 'both' });
    a.onfinish = () => sp.remove();
    return a;
  });
  Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(() => host.remove());
}

// Voltage Terminal (Optical HUD / Breach Protocol): pixel-synced stepped angular chamfer-scanner
// portal reveal. The incoming view sweeps open across a notched tactical 45°-stepped HUD seam while
// a lockstep SVG optical laser (Scanner Cyan leading edge + Voltage Yellow bracket step + Optical
// Crimson chromatic wake) and brief telemetry glitch-bars flash cleanly across the viewport.
let cpActive = null;
function cpStop() { if (cpActive) cpActive(); }
function cpBreachPortal(target, clipRect, dir, dur, onDone, underLayer) {
  cpStop();
  document.querySelectorAll('.m-cp-portal').forEach((x) => x.remove());
  const targets = (Array.isArray(target) ? target : [target]).filter(Boolean);
  if (!targets.length) { if (onDone) onDone(); return null; }
  const r = clipRect || targets[0].getBoundingClientRect();
  if (!r.width || !r.height) { if (onDone) onDone(); return null; }

  const W = Math.ceil(r.width), H = Math.ceil(r.height);
  // Signature stepped CPTerminal visor notch (two crisp 45° tactical jogs down the vertical scan seam)
  const jog = Math.round(Math.min(W * 0.045, 34));
  const y1 = Math.round(H * 0.24);
  const y2 = y1 + jog;
  const y3 = Math.round(H * 0.72);
  const y4 = y3 + jog;
  const dxA = dir === 'right' ? jog : -jog;
  const dxB = 0;

  const pad = jog + 44;
  const x0 = dir === 'right' ? -pad : W + pad;
  const x1 = dir === 'right' ? W + pad : -pad;

  const makePoly = (rect, side) => {
    const ox = Math.round(r.left - rect.left), oy = Math.round(r.top - rect.top);
    const L = ox - pad - 120, R = ox + W + pad + 120;
    const tY = oy, bY = oy + H;
    return (x) => {
      const p0 = `${ox + x + dxA}px ${tY}px`;
      const p1 = `${ox + x + dxA}px ${oy + y1}px`;
      const p2 = `${ox + x + dxB}px ${oy + y2}px`;
      const p3 = `${ox + x + dxB}px ${oy + y3}px`;
      const p4 = `${ox + x + dxA}px ${oy + y4}px`;
      const p5 = `${ox + x + dxA}px ${bY}px`;
      return side === 'left'
        ? `polygon(${L}px ${tY}px, ${p0}, ${p1}, ${p2}, ${p3}, ${p4}, ${p5}, ${L}px ${bY}px)`
        : `polygon(${p0}, ${R}px ${tY}px, ${R}px ${bY}px, ${p5}, ${p4}, ${p3}, ${p2}, ${p1})`;
    };
  };
  const targetSide = dir === 'right' ? 'left' : 'right';
  const polyUnder = underLayer ? makePoly(underLayer.getBoundingClientRect(), dir === 'right' ? 'right' : 'left') : null;

  const NS = 'http://www.w3.org/2000/svg';
  const elNS = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };
  const d = `M ${dxA} -8 L ${dxA} ${y1} L ${dxB} ${y2} L ${dxB} ${y3} L ${dxA} ${y4} L ${dxA} ${H + 8}`;
  const wake = dir === 'right' ? -9 : 9;
  const leadOff = dir === 'right' ? 3 : -3;
  const beamG = elNS('g', { class: 'm-cp-beam' });
  beamG.style.transform = `translateX(${x0}px)`;
  beamG.append(
    elNS('path', { d, class: 'm-cp-edge-glow', transform: `translate(${Math.round(wake * 0.5)}, 0)` }),
    elNS('path', { d, class: 'm-cp-edge-crimson', transform: `translate(${wake}, 0)` }),
    elNS('path', { d, class: 'm-cp-edge-yellow' }),
    elNS('path', { d, class: 'm-cp-edge-cyan', transform: `translate(${leadOff}, 0)` }),
  );
  const svg = elNS('svg', { class: 'm-cp-svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
  svg.append(beamG);

  // Brief horizontal Optical telemetry glitch slices flashing along the sweep
  const portal = h('div', { class: 'm-cp-portal', 'aria-hidden': 'true' });
  Object.assign(portal.style, { left: r.left + 'px', top: r.top + 'px', width: W + 'px', height: H + 'px' });
  portal.append(svg);

  const sliceSpecs = [
    [0.14, 0.12, 128, 3, 'yellow'],
    [0.58, 0.28, 164, 2, 'cyan'],
    [0.24, 0.52, 96, 3, 'crimson'],
    [0.68, 0.74, 148, 2, 'yellow'],
    [0.36, 0.86, 112, 2, 'cyan'],
  ];
  const sliceAnims = sliceSpecs.map(([fx, fy, w, ht, tone], i) => {
    const bar = h('div', { class: `m-cp-glitch m-cp-glitch-${tone}` });
    Object.assign(bar.style, {
      left: Math.round(W * fx) + 'px',
      top: Math.round(H * fy) + 'px',
      width: w + 'px',
      height: ht + 'px',
    });
    portal.append(bar);
    const shift = (dir === 'right' ? 1 : -1) * (28 + (i % 3) * 18);
    return bar.animate([
      { transform: `translateX(${-shift}px) scaleX(0.3)`, opacity: 0 },
      { transform: 'translateX(0px) scaleX(1)', opacity: 0.85, offset: 0.32 },
      { transform: `translateX(${shift}px) scaleX(0.45)`, opacity: 0 },
    ], { duration: Math.round(dur * 0.52), delay: Math.round(dur * (0.06 + i * 0.07)), easing: EASE_CYBER, fill: 'both' });
  });

  document.body.append(portal);
  targets.forEach((t) => t.classList.add('m-cp-revealing'));
  void targets[0].offsetWidth;

  const ease = EASE_CYBER;
  const reveals = targets.map((t) => {
    const poly = makePoly(t.getBoundingClientRect(), targetSide);
    return t.animate([{ clipPath: poly(x0) }, { clipPath: poly(x1) }], { duration: dur, easing: ease, fill: 'forwards' });
  });
  const reveal = reveals[0];
  const underAnim = (underLayer && polyUnder) ? underLayer.animate([
    { clipPath: polyUnder(x0) },
    { clipPath: polyUnder(x1) },
  ], { duration: dur, easing: ease, fill: 'forwards' }) : null;
  const beamAnim = lockstep(beamG, (t) => `translateX(calc(${x0}px + ${x1 - x0}px * ${t}))`, { duration: dur, easing: ease, fill: 'both' });

  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (cpActive === cleanup) cpActive = null;
    reveal.onfinish = reveal.oncancel = null;
    targets.forEach((t) => t.classList.remove('m-cp-revealing'));
    reveals.forEach((a) => a.cancel());
    if (underAnim) underAnim.cancel();
    beamAnim.cancel();
    sliceAnims.forEach((a) => a.cancel());
    portal.remove();
    if (onDone) onDone();
  };
  cpActive = cleanup;
  reveal.onfinish = cleanup;
  reveal.oncancel = cleanup;
  return { reveal, portal, cleanup };
}

// Voltage Terminal: Optical target-lock telemetry ping on side-rail item selection
function cpRailPing(el) {
  const r = el.getBoundingClientRect();
  const rail = $('rail');
  const rr = rail ? rail.getBoundingClientRect() : null;
  if (!r.width || !rr || !rr.width) return;
  const host = h('div', { class: 'm-cp-rail-host', 'aria-hidden': 'true' });
  Object.assign(host.style, { left: rr.left + 'px', top: rr.top + 'px', width: rr.width + 'px', height: rr.height + 'px' });
  const ping = h('div', { class: 'm-cp-rail-ping' });
  Object.assign(ping.style, {
    left: Math.round(r.left - rr.left + 8) + 'px',
    top: Math.round(r.top - rr.top + 2) + 'px',
    width: Math.max(24, Math.round(r.width - 16)) + 'px',
    height: Math.max(20, Math.round(r.height - 4)) + 'px',
  });
  host.append(ping);
  document.body.append(host);
  const a = ping.animate([
    { transform: 'scaleX(0.18)', opacity: 0.95 },
    { transform: 'scaleX(1.02)', opacity: 0.72, offset: 0.45 },
    { transform: 'scaleX(1.06)', opacity: 0 },
  ], { duration: sms(210), easing: EASE_CYBER, fill: 'both' });
  a.onfinish = () => host.remove();
  a.oncancel = () => host.remove();
}

// Voltage Terminal: beam-locked Optical optical scan-wipe for in-wall switches (workspaces, categories,
// filters, view modes). The departing cards wipe away on the trailing edge of the laser beam while
// gliding/fading out, and the incoming cards wipe in on the exact leading edge of the beam while
// gliding/fading into lock-on — pixel-synced via lockstep() on both Chromium and WebKitGTK.
let cpSmallActive = null;
function cpSmallStop() { if (cpSmallActive) cpSmallActive(); }
function playCyberScan(wall, box, grid, shot, visible, emptyEl, head, leaveBatch) {
  cpSmallStop();
  document.querySelectorAll('.m-cp-scan-host').forEach((x) => x.remove());
  const wr = wall.getBoundingClientRect();
  const oldRect = shot.boxRect || box.getBoundingClientRect();
  const newRect = box.getBoundingClientRect();
  const gr = grid.getBoundingClientRect();
  const W = Math.ceil(newRect.width);
  if (!W || !newRect.height) return;

  const dur = sms(360);
  const ease = 'cubic-bezier(.22, .68, .28, 1)';
  const anims = [];
  const cleanNodes = [];
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    if (cpSmallActive === cleanup) cpSmallActive = null;
    anims.forEach((a) => { a.onfinish = a.oncancel = null; a.cancel(); });
    cleanNodes.forEach((n) => n.remove());
  };
  cpSmallActive = cleanup;

  // 1. Mount departing layer + ghost cards AND scanner beam host first, then flush layout once so
  //    exitClip wipe, grid reveal, and lockstep(beam) start on the exact same frame with 0px drift.
  const leaving = shot.seen.length ? shot.seen : (shot.empty ? [shot.empty] : []);
  let exitClip = null;
  const ghosts = [];
  const oW = Math.ceil(oldRect.width);
  const oH = Math.ceil(oldRect.height);
  if (leaving.length) {
    exitClip = h('div', { class: 'm-wall-exit-clip', 'aria-hidden': 'true' });
    Object.assign(exitClip.style, {
      left: Math.round(oldRect.left - wr.left) + 'px',
      top: Math.round(oldRect.top - wr.top) + 'px',
      width: oW + 'px',
      height: oH + 'px',
    });
    const layer = h('div', { class: shot.cls + ' m-ghost-layer', 'aria-hidden': 'true' });
    exitClip.append(layer);
    wall.append(exitClip);
    cleanNodes.push(exitClip);
    leaving.forEach(({ node, rect }) => {
      ghosts.push({ g: ghostOf(node, rect, layer), rect });
    });
  }
  leaveBatch();

  const hostTop = Math.min(oldRect.top, newRect.top);
  const hostBot = Math.max(oldRect.bottom, newRect.bottom);
  const host = h('div', { class: 'm-cp-scan-host', 'aria-hidden': 'true' });
  Object.assign(host.style, {
    left: Math.round(newRect.left) + 'px',
    top: Math.round(hostTop) + 'px',
    width: W + 'px',
    height: Math.ceil(hostBot - hostTop) + 'px',
  });
  const beam = h('div', { class: 'm-cp-scan-beam' });
  host.append(beam);
  document.body.append(host);
  cleanNodes.push(host);

  const gx0 = Math.round(newRect.left - gr.left);
  const gx1 = gx0 + W;
  const gLeft = gx0 - 24;
  const gH = Math.ceil(Math.max(gr.height, newRect.height)) + 64;
  const incoming = visible.length ? visible : (emptyEl ? [emptyEl] : []);
  const incomingRects = incoming.map((n) => ({ n, r: n.getBoundingClientRect() }));

  // Single layout flush right before launching every synchronized animation in one task
  void grid.offsetWidth;

  // 2. Departing layer wipes out on the trailing edge of the beam while old cards drift & fade out
  if (exitClip) {
    anims.push(exitClip.animate([
      { clipPath: `polygon(0px 0px, ${oW}px 0px, ${oW}px ${oH}px, 0px ${oH}px)` },
      { clipPath: `polygon(${W}px 0px, ${Math.max(oW, W)}px 0px, ${Math.max(oW, W)}px ${oH}px, ${W}px ${oH}px)` },
    ], { duration: dur, easing: ease, fill: 'forwards' }));
    ghosts.forEach(({ g, rect }) => {
      const frac = Math.max(0, Math.min(0.85, (rect.left - oldRect.left) / W));
      const d0 = Math.round(dur * frac * 0.55);
      const cdur = Math.max(100, Math.round(dur * 0.48));
      anims.push(g.animate([
        { transform: 'none', opacity: 1 },
        { transform: 'translateX(22px) scale(0.985)', opacity: 0.18 },
      ], { duration: cdur, delay: d0, easing: EASE_IN, fill: 'forwards' }));
    });
  }

  // 3. Incoming grid wipes in on the exact leading edge of the beam while new cards glide & materialize
  const revealAnim = grid.animate([
    { clipPath: `polygon(${gLeft}px -32px, ${gx0}px -32px, ${gx0}px ${gH}px, ${gLeft}px ${gH}px)` },
    { clipPath: `polygon(${gLeft}px -32px, ${gx1}px -32px, ${gx1}px ${gH}px, ${gLeft}px ${gH}px)` },
  ], { duration: dur, easing: ease, fill: 'forwards' });
  anims.push(revealAnim);

  if (head) {
    anims.push(head.animate([
      { transform: 'translateX(-16px)', opacity: 0.35 },
      { transform: 'none', opacity: 1 },
    ], { duration: Math.round(dur * 0.55), easing: EASE_CYBER, fill: 'backwards' }));
  }
  incomingRects.forEach(({ n, r }) => {
    const frac = Math.max(0, Math.min(0.80, (r.left - newRect.left) / W));
    const d0 = Math.round(dur * frac * 0.68);
    anims.push(n.animate([
      { transform: 'translateX(-22px) scale(0.985)', opacity: 0.22 },
      { transform: 'translateX(2px)', opacity: 1, offset: 0.74 },
      { transform: 'none', opacity: 1 },
    ], { duration: sms(210), delay: d0, easing: EASE_CYBER, fill: 'backwards' }));
  });

  // 4. Pixel-locked Optical optical scanner beam riding the exact wipe seam via lockstep()
  anims.push(lockstep(beam, (t) => `translateX(calc(${W}px * ${t}))`, { duration: dur, easing: ease, fill: 'both' }));
  anims.push(beam.animate([
    { opacity: 0.96 },
    { opacity: 0.94, offset: 0.84 },
    { opacity: 0 },
  ], { duration: dur, easing: 'linear', fill: 'both' }));

  revealAnim.onfinish = cleanup;
  revealAnim.oncancel = cleanup;
}

// A frozen copy of a node at its place on screen, for an exit animation. With a host, the copy is placed inside
// it (absolutely, the host being positioned) so the page's styles still reach it: a card copied out of the
// list keeps its columns, a compact card its layout and pictures, a title its ink block.
// Cover pictures in a copy load at once: a lazy copy stays blank for a moment while it waits its turn (1.9.4).
// 1.9.7: and decode in step with the page: the picture is already decoded for the original, but a copy with
// decoding="async" could still show a blank card for a frame or two (seen as a flash, mostly right after a style
// switch, when every picture had just been redrawn).
function eagerImgs(node) { node.querySelectorAll('img').forEach((i) => { i.loading = 'eager'; i.decoding = 'sync'; }); }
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
// Light themes (1.9.5): the old view fades toward the backdrop instead of being darkened. Darkening a light
// screen and then showing the bright new view reads as a flash.
const lightTheme = () => ['light', 'warm'].includes(document.documentElement.dataset.theme);
const fadeOld = (dark) => (lightTheme() ? dark.replace(/\s*brightness\([^)]*\)/g, '').trim() || 'none' : dark);
let swapUntil = 0;
function markSwap() { swapUntil = performance.now() + 150; }
const swapping = () => performance.now() < swapUntil;

function ghostOf(node, rect, host) {
  const g = node.cloneNode(true);
  g.inert=true;
  g.querySelectorAll('.ea-imprint,.ea-glimpse,.ea-read-mark,source').forEach(el=>el.remove());
  eagerImgs(g);
  g.removeAttribute('id'); g.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
  g.removeAttribute('data-id'); g.setAttribute('aria-hidden', 'true'); g.classList.add('m-ghost');
  g.getAnimations && g.getAnimations().forEach((a) => a.cancel());
  const at = host ? host.getBoundingClientRect() : { left: 0, top: 0 };
  Object.assign(g.style, { position: host ? 'absolute' : 'fixed', left: rect.left - at.left + 'px', top: rect.top - at.top + 'px', width: rect.width + 'px', height: rect.height + 'px',
    margin: '0', zIndex: '40', pointerEvents: 'none', transform: 'none', opacity: '1' });
  (host || document.body).append(g);
  // 1.9.6: the host is not always the box its absolute children are placed in (the chip row is not positioned,
  // .wall is): put the copy back exactly where the original was, wherever it actually landed.
  if (host) {
    const got = g.getBoundingClientRect();
    const dx = rect.left - got.left, dy = rect.top - got.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      g.style.left = parseFloat(g.style.left) + dx + 'px';
      g.style.top = parseFloat(g.style.top) + dy + 'px';
    }
  }
  return g;
}
// ---------------------------------------------------------------- cards (smaller in-wall transitions)
// Full-screen route switches (Wall ↔ Settings / Watched / Import / Editor / Trash / Vocab) use each
// theme's signature full-viewport portal in pageSlide(). Smaller in-wall switches (Work wall ↔ Inbox ↔
// Ignored, categories, saved views, filters, search, sort) use a snappy, game-authentic per-theme
// mechanism (comic paper-cut wipe, hydro-glass shard, 3D Shuffle-Time card flip, monolith shutter,
// holographic 3D gacha-card pop, drafting louver) instead of a dull slide or cropped full-screen portal.
function captureCards() {
  const grid = $('grid'), box = $('wall-scroll');
  if (!grid || !box || !Studio.enabled()) return null;
  const nodes = [...grid.querySelectorAll(':scope > .card')];
  const bar = $('batch');
  const batch = bar && !bar.hidden && bar.offsetHeight ? { node: bar, rect: bar.getBoundingClientRect() } : null;
  const emptyEl = grid.querySelector(':scope > .empty');
  const empty = emptyEl && onScreen(emptyEl, box) ? { node: emptyEl, rect: emptyEl.getBoundingClientRect() } : null;
  return {
    cls: grid.className, query: S.query,
    all: nodes.map((n) => n.dataset.id),
    boxRect: box.getBoundingClientRect(),
    batch,
    empty,
    seen: nodes.filter((n) => onScreen(n, box)).slice(0, 80).map((n) => ({ id: n.dataset.id, node: n, rect: n.getBoundingClientRect() })),
  };
}

// Retro Broadcast: Theme-adaptive Tarot-inspired Arcana Tarot Card Back (adapts seamlessly to Light & Dark themes
// via --tarot-* CSS variables in app.css). Inspired by classic dual-tone duotone tarot backs & golden P4 cards.
let tarotActive = null;
function tarotStop() { if (tarotActive) tarotActive(); }
function tarotBackNode(flipX) {
  const NS = 'http://www.w3.org/2000/svg';
  const elNS = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };
  const svg = elNS('svg', { class: 'm-tarot-svg', viewBox: '0 0 180 240', preserveAspectRatio: 'xMidYMid meet' });
  const frame = 'var(--tarot-frame)';
  const frame2 = 'var(--tarot-frame-2)';
  const light = 'var(--tarot-light)';
  const dark = 'var(--tarot-dark)';
  const clipL = 'm-tarot-l-' + Math.random().toString(36).slice(2, 7);
  const clipR = 'm-tarot-r-' + Math.random().toString(36).slice(2, 7);

  const defs = elNS('defs', {});
  const cL = elNS('clipPath', { id: clipL });
  cL.append(elNS('rect', { x: 0, y: 0, width: 90, height: 240 }));
  const cR = elNS('clipPath', { id: clipR });
  cR.append(elNS('rect', { x: 90, y: 0, width: 90, height: 240 }));
  defs.append(cL, cR);
  svg.append(defs);

  // Clean outer double-filigree Arcana border + Art-Deco corner crests
  svg.append(
    elNS('rect', { x: 11, y: 11, width: 158, height: 218, rx: 3, fill: 'none', stroke: frame, 'stroke-width': 1.5, opacity: 0.92 }),
    elNS('rect', { x: 17, y: 17, width: 146, height: 206, rx: 2, fill: 'none', stroke: frame2, 'stroke-width': 0.9, opacity: 0.72 }),
    // Symmetrical corner fan-brackets (nod to classic tarot corner ornaments, kept crisp & modern)
    elNS('path', { d: 'M17 42 Q30 30 42 17 M17 32 Q25 25 32 17', fill: 'none', stroke: frame, 'stroke-width': 1.4 }),
    elNS('path', { d: 'M138 17 Q150 30 163 42 M148 17 Q155 25 163 32', fill: 'none', stroke: frame, 'stroke-width': 1.4 }),
    elNS('path', { d: 'M17 198 Q30 210 42 223 M17 208 Q25 215 32 223', fill: 'none', stroke: frame, 'stroke-width': 1.4 }),
    elNS('path', { d: 'M138 223 Q150 210 163 198 M148 223 Q155 215 163 208', fill: 'none', stroke: frame, 'stroke-width': 1.4 }),
    // Top & bottom Arcana crest emblems
    elNS('circle', { cx: 90, cy: 33, r: 7, fill: 'none', stroke: frame, 'stroke-width': 1.3 }),
    elNS('polygon', { points: '90,28 93,33 90,38 87,33', fill: frame }),
    elNS('path', { d: 'M56 33 H78 M102 33 H124', fill: 'none', stroke: frame2, 'stroke-width': 1, opacity: 0.75 }),
    elNS('circle', { cx: 90, cy: 207, r: 7, fill: 'none', stroke: frame, 'stroke-width': 1.3 }),
    elNS('polygon', { points: '90,202 93,207 90,212 87,207', fill: frame }),
    elNS('path', { d: 'M56 207 H78 M102 207 H124', fill: 'none', stroke: frame2, 'stroke-width': 1, opacity: 0.75 }),
  );

  // Subtle central halo rings
  svg.append(
    elNS('circle', { cx: 90, cy: 120, r: 58, fill: 'none', stroke: frame, 'stroke-width': 1.1, opacity: 0.55 }),
    elNS('circle', { cx: 90, cy: 120, r: 53, fill: 'none', stroke: frame2, 'stroke-width': 0.9, 'stroke-dasharray': '3 4', opacity: 0.65 }),
  );

  // Duotone split Duotone Sun-Eclipse Medallion (left = light disk with dark rays, right = dark disk with light rays)
  const med = elNS('g', {});
  const leftDisk = elNS('circle', { cx: 90, cy: 120, r: 46, fill: light, 'clip-path': `url(#${clipL})` });
  const rightDisk = elNS('circle', { cx: 90, cy: 120, r: 46, fill: dark, 'clip-path': `url(#${clipR})` });
  med.append(leftDisk, rightDisk);

  // 16 crisp tapered sun-rays around the medallion, inverting tone across the vertical meridian
  for (let i = 0; i < 16; i++) {
    const ang = (i * Math.PI * 2) / 16 - Math.PI / 2;
    const a1 = ang - 0.11, a2 = ang + 0.11;
    const rOut = 44, rIn = 31;
    const xTip = (90 + Math.cos(ang) * rOut).toFixed(1), yTip = (120 + Math.sin(ang) * rOut).toFixed(1);
    const x1 = (90 + Math.cos(a1) * rIn).toFixed(1), y1 = (120 + Math.sin(a1) * rIn).toFixed(1);
    const x2 = (90 + Math.cos(a2) * rIn).toFixed(1), y2 = (120 + Math.sin(a2) * rIn).toFixed(1);
    const onLeft = Math.cos(ang) < -0.01;
    const onRight = Math.cos(ang) > 0.01;
    if (onLeft || onRight) {
      med.append(elNS('polygon', { points: `${xTip},${yTip} ${x1},${y1} ${x2},${y2}`, fill: onLeft ? dark : light }));
    } else {
      // Meridian top & bottom rays split cleanly down the middle
      med.append(
        elNS('polygon', { points: `${xTip},${yTip} ${x1},${y1} ${x2},${y2}`, fill: dark, 'clip-path': `url(#${clipL})` }),
        elNS('polygon', { points: `${xTip},${yTip} ${x1},${y1} ${x2},${y2}`, fill: light, 'clip-path': `url(#${clipR})` }),
      );
    }
  }
  // Inner split core + stylized geometric eclipse eye/crescent motif (abstract, refined, not literal)
  med.append(
    elNS('circle', { cx: 90, cy: 120, r: 29, fill: light, 'clip-path': `url(#${clipL})` }),
    elNS('circle', { cx: 90, cy: 120, r: 29, fill: dark, 'clip-path': `url(#${clipR})` }),
    elNS('circle', { cx: 90, cy: 120, r: 29, fill: 'none', stroke: frame, 'stroke-width': 1.2 }),
    elNS('line', { x1: 90, y1: 74, x2: 90, y2: 166, stroke: frame, 'stroke-width': 1.1, opacity: 0.75 }),
    // Inverted inner crescents/diamonds on each half
    elNS('path', { d: 'M74 114 Q81 120 74 126 Q67 120 74 114 Z', fill: dark }),
    elNS('path', { d: 'M106 114 Q113 120 106 126 Q99 120 106 114 Z', fill: light }),
    elNS('circle', { cx: 90, cy: 120, r: 46, fill: 'none', stroke: frame, 'stroke-width': 1.6 }),
  );
  svg.append(med);

  const back = h('div', { class: 'm-tarot-face m-tarot-back' + (flipX ? ' m-tarot-back-x' : '') });
  back.append(svg);
  return back;
}

// True 2-sided 3D Duotone Tarot flip for Retro Broadcast smaller transitions:
// departing cards flip 0° → 180° revealing the Duotone Tarot back and exit cleanly BEFORE incoming cards
// flip -180° → +5° → 0° from their Tarot back face-up into the new cards.
function playTarotFlip(wall, box, shot, visible, emptyEl, head, leaveBatch) {
  tarotStop();
  const wr = wall.getBoundingClientRect();
  const oldRect = shot.boxRect || box.getBoundingClientRect();
  const newRect = box.getBoundingClientRect();
  const flipX = shot.cls.includes('rows') || $('grid').className.includes('rows');
  const axis = flipX ? 'rotateX' : 'rotateY';

  const layers = [];
  const hiddenLive = [];
  const anims = [];
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (tarotActive === cleanup) tarotActive = null;
    anims.forEach((a) => { a.onfinish = a.oncancel = null; a.cancel(); });
    hiddenLive.forEach((n) => { n.style.visibility = ''; });
    layers.forEach((l) => l.remove());
  };
  tarotActive = cleanup;

  const makeLayer = (clipRect, cls) => {
    const l = h('div', { class: 'm-tarot-layer ' + (cls || ''), 'aria-hidden': 'true' });
    Object.assign(l.style, {
      left: Math.round(clipRect.left - wr.left) + 'px',
      top: Math.round(clipRect.top - wr.top) + 'px',
      width: Math.ceil(clipRect.width) + 'px',
      height: Math.ceil(clipRect.height) + 'px',
    });
    wall.append(l);
    layers.push(l);
    return l;
  };
  const makeTarotStage = (node, rect, clipRect, parentLayer) => {
    const stage = h('div', { class: 'm-tarot-stage' });
    Object.assign(stage.style, {
      left: Math.round(rect.left - clipRect.left) + 'px',
      top: Math.round(rect.top - clipRect.top) + 'px',
      width: Math.round(rect.width) + 'px',
      height: Math.round(rect.height) + 'px',
    });
    const card = h('div', { class: 'm-tarot-card' });
    const front = h('div', { class: 'm-tarot-face m-tarot-front' });
    const clone = node.cloneNode(true);
    eagerImgs(clone);
    clone.removeAttribute('id'); clone.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    clone.removeAttribute('data-id'); clone.setAttribute('aria-hidden', 'true');
    clone.style.visibility = '';
    front.append(clone);
    card.append(front, tarotBackNode(flipX));
    stage.append(card);
    parentLayer.append(stage);
    return { stage, card };
  };

  // Phase 1: ONLY real .card elements flip as Tarot cards; .empty uses a clean CRT flick (never a full-width tarot card!)
  if (shot.seen.length) {
    const exitLayer = makeLayer(oldRect, shot.cls);
    const ys = [...new Set(shot.seen.map((x) => Math.round(x.rect.top)))].sort((a, b) => a - b);
    const leaveDur = sms(200);
    shot.seen.forEach(({ node, rect }) => {
      const { stage, card } = makeTarotStage(node, rect, oldRect, exitLayer);
      const delay = sms(Math.min(ys.indexOf(Math.round(rect.top)) * 16, 48));
      const a = card.animate([
        { transform: `${axis}(0deg) scale(1)`, opacity: 1 },
        { transform: `${axis}(110deg) translateY(-6px) scale(0.96)`, opacity: 1, offset: 0.5 },
        { transform: `${axis}(180deg) translateY(-4px) scale(0.94)`, opacity: 1, offset: 0.78 },
        { transform: `${axis}(180deg) translateY(-12px) scale(0.88)`, opacity: 0 },
      ], { duration: leaveDur, delay, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
      a.onfinish = () => stage.remove();
      anims.push(a);
    });
  } else if (shot.empty) {
    const exitLayer = makeLayer(oldRect, shot.cls);
    const g = ghostOf(shot.empty.node, shot.empty.rect, exitLayer);
    const a = g.animate([
      { transform: 'none', opacity: 1 },
      { transform: 'scaleY(0.12)', opacity: 0 },
    ], { duration: sms(120), easing: EASE_IN, fill: 'forwards' });
    a.onfinish = () => g.remove();
    anims.push(a);
  }
  leaveBatch();

  // Phase 2: arriving .card elements flip from Duotone Tarot back (-180°) face-up (0°); .empty snaps in cleanly
  const hadLeaving = shot.seen.length > 0 || !!shot.empty;
  const wait = shot.seen.length ? sms(185) : (shot.empty ? sms(115) : 0);
  if (head) {
    anims.push(head.animate([
      { transform: 'scaleY(0.01)', opacity: 1 },
      { transform: 'none', opacity: 1 },
    ], { duration: sms(210), delay: wait, easing: EASE_SNAP, fill: 'backwards' }));
  }
  if (visible.length) {
    const enterLayer = makeLayer(newRect, $('grid').className);
    const xs = [...new Set(visible.map((n) => n.offsetLeft))].sort((a, b) => a - b);
    const ys = [...new Set(visible.map((n) => n.offsetTop))].sort((a, b) => a - b);
    const enterDur = sms(275);
    let pending = visible.length;
    visible.forEach((n) => {
      const rect = n.getBoundingClientRect();
      const { stage, card } = makeTarotStage(n, rect, newRect, enterLayer);
      n.style.visibility = 'hidden';
      hiddenLive.push(n);
      const step = xs.indexOf(n.offsetLeft) + ys.indexOf(n.offsetTop);
      const delay = wait + sms(Math.min(step * 26, 150));
      const a = card.animate([
        { transform: `${axis}(-180deg) translateY(8px) scale(0.92)`, opacity: 0 },
        { transform: `${axis}(-172deg) translateY(6px) scale(0.94)`, opacity: 1, offset: 0.12 },
        { transform: `${axis}(-85deg) translateY(-8px) scale(0.97)`, opacity: 1, offset: 0.50 },
        { transform: `${axis}(5deg) translateY(0px) scale(1.015)`, opacity: 1, offset: 0.82 },
        { transform: `${axis}(0deg) scale(1)`, opacity: 1 },
      ], { duration: enterDur, delay, easing: 'cubic-bezier(.22, .68, .28, 1)', fill: 'both' });
      a.onfinish = () => {
        n.style.visibility = '';
        stage.remove();
        if (--pending <= 0) cleanup();
      };
      anims.push(a);
    });
  } else {
    if (emptyEl) {
      anims.push(emptyEl.animate([
        { transform: 'scaleY(0.01)', opacity: 1 },
        { transform: 'scaleY(1.04)', opacity: 1, offset: 0.76 },
        { transform: 'none', opacity: 1 },
      ], { duration: sms(210), delay: wait, easing: EASE_SNAP, fill: 'backwards' }));
    }
    if (hadLeaving || emptyEl) Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(cleanup);
    else cleanup();
  }
}

function smallLeaveFrames() {
  if (isDragon()) return {
    frames: [{transform:'none', opacity:1}, {transform:'translate(-1px,2px) rotate(-.7deg)',opacity:1,offset:.32},
      {transform:'translate(10px,-22px) rotate(2deg)',opacity:0}],
    dur:112,easing:EASE_IN,step:6,maxStagger:26
  };
  if (isPaper()) return {
    frames: [{transform:'none', opacity:1}, {transform:'translate(3px,-6px) rotate(1.2deg)', opacity:1,offset:.33},
      {transform:'translate(32px,10px) rotate(4deg)', opacity:0}],
    dur:130, easing:EASE_IN, step:8, maxStagger:28
  };
  if (isPhantom()) return {
    // Crimson Comic: crisp fast diagonal calling-card whip-out so old cards clear completely before new ones arrive
    frames: [
      { transform: 'none', opacity: 1 },
      { transform: 'translate(26px, -8px) skewX(-12deg) rotate(2deg)', opacity: 1, offset: 0.4 },
      { transform: 'translate(72px, -20px) skewX(-16deg) rotate(4.5deg) scale(0.92)', opacity: 0 },
    ],
    dur: 125, easing: EASE_IN, step: 10, maxStagger: 30,
  };
  if (isReload()) return {
    // Abyssal Glass: smooth submerged sink-out (never touches clip-path so .card's chamfer corner stays 100% intact)
    frames: [
      { transform: 'none', filter: 'blur(0px)', opacity: 1 },
      { transform: 'translateY(28px) scale(0.96)', filter: 'blur(3px)', opacity: 0 },
    ],
    dur: 185, easing: EASE_FLUID, step: 14, maxStagger: 42,
  };
  if (isRevival()) return {
    frames: [
      { transform: 'perspective(900px) rotateY(0deg) scale(1)', opacity: 1 },
      { transform: 'perspective(900px) rotateY(90deg) scale(0.93)', opacity: 0 },
    ],
    dur: 145, easing: EASE_IN, step: 12, maxStagger: 36,
  };
  if (isViridian()) return {
    // Viridian Viridian: architectural monolith center-split shutter closing to a vertical slit
    frames: [
      { clipPath: 'inset(0 0% 0 0%)', transform: 'none', opacity: 1 },
      { clipPath: 'inset(0 48% 0 48%)', transform: 'scale(0.97)', opacity: 0.9, offset: 0.84 },
      { clipPath: 'inset(0 50% 0 50%)', transform: 'scale(0.96)', opacity: 0 },
    ],
    dur: 165, easing: EASE_IN, step: 12, maxStagger: 36,
  };
  if (isNeko()) return {
    // Starlight Neko: buoyant zero-G shrink-pop exit (no WebKitGTK perspective-opacity glitch)
    frames: [
      { transform: 'none', opacity: 1 },
      { transform: 'translateY(-16px) scale(0.84)', opacity: 0 },
    ],
    dur: 135, easing: EASE_IN, step: 10, maxStagger: 30,
  };
  if (isCyberpunk()) return {
    // Voltage Terminal: used for #batch bar & single-card removals (workspace switches use playCyberScan);
    // negative inset margins preserve the 3px crimson offset shadow during the wipe.
    frames: [
      { clipPath: 'inset(-12px -16px -16px 0%)', transform: 'none', opacity: 1 },
      { clipPath: 'inset(-12px -16px -16px 100%)', transform: 'translateX(14px)', opacity: 0.2 },
    ],
    dur: 360, easing: 'cubic-bezier(.22, .68, .28, 1)', step: 10, maxStagger: 32,
  };
  // Slash: crisp angled drafting-louver wipe-shut
  return {
    frames: [
      { clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)', transform: 'none', opacity: 1 },
      { clipPath: 'polygon(100% 0, 100% 0, 90% 100%, 90% 100%)', transform: 'translateX(20px)', opacity: 0 },
    ],
    dur: 145, easing: EASE_IN, step: 12, maxStagger: 36,
  };
}

function smallEnterSpec() {
  if (isDragon()) return {
    frames: [{transform:'translate(-9px,21px) rotate(-1.8deg)',opacity:0},
      {transform:'translate(1px,-2px) rotate(.37deg)',opacity:1,offset:.65},{transform:'none',opacity:1}],
    dur:186,wait:66,easing:EASE_OUT,mode:'diag',step:15,maxStagger:73,hideWhileWaiting:true
  };
  if (isPaper()) return {
    frames: [{transform:'perspective(860px) translate(-15px,-15px) rotateX(12deg) rotate(-3deg)',opacity:0},
      {transform:'perspective(860px) translate(1px,2px) rotateX(-1deg) rotate(.32deg)',opacity:1,offset:.72},
      {transform:'none',opacity:1}],
    dur:225, wait:95, easing:EASE_OUT, mode:'diag', step:21, maxStagger:105, hideWhileWaiting:true
  };
  if (isPhantom()) return {
    // Crimson Comic: calling-card SLAM/DROP onto the table from above (big tilted drop + crisp bounce settle, full opacity!)
    frames: [
      { transform: 'translateY(-30px) scale(1.16) rotate(-5deg)', opacity: 1 },
      { transform: 'translateY(3px) scale(0.96) rotate(0.8deg)', opacity: 1, offset: 0.62 },
      { transform: 'translateY(-1px) scale(1.015) rotate(-0.4deg)', opacity: 1, offset: 0.82 },
      { transform: 'none', opacity: 1 },
    ],
    dur: 230, wait: 135, easing: 'cubic-bezier(.22, .85, .3, 1)', mode: 'diag', step: 26, maxStagger: 150, hideWhileWaiting: true,
  };
  if (isReload()) return {
    // Abyssal Glass: calm submerged buoyant float-in (never overrides .card's clip-path; full explicit keyframes)
    frames: [
      { transform: 'translateY(-24px) scale(0.975)', filter: 'blur(2.5px)', opacity: 0 },
      { transform: 'translateY(-14px) scale(0.985)', filter: 'blur(1.2px)', opacity: 1, offset: 0.28 },
      { transform: 'translateY(3px) scale(1)', filter: 'blur(0px)', opacity: 1, offset: 0.80 },
      { transform: 'none', filter: 'blur(0px)', opacity: 1 },
    ],
    dur: 270, wait: 165, easing: EASE_FLUID, mode: 'diag', step: 28, maxStagger: 165,
  };
  if (isRevival()) return {
    // Used for #batch bar & fallback in Retro Broadcast (grid cards use playTarotFlip)
    frames: [
      { transform: 'scaleY(0.01)', opacity: 1 },
      { transform: 'scaleY(1.04)', opacity: 1, offset: 0.78 },
      { transform: 'none', opacity: 1 },
    ],
    dur: 225, wait: 185, easing: EASE_SNAP, mode: 'diag', step: 26, maxStagger: 150,
  };
  if (isViridian()) return {
    // Viridian Viridian: monolith center-split shutter unfolding cleanly from a zero-width vertical slit
    frames: [
      { clipPath: 'inset(0 50% 0 50%)', transform: 'scale(0.97)', opacity: 1 },
      { clipPath: 'inset(0 0% 0 0%)', transform: 'none', opacity: 1 },
    ],
    dur: 255, wait: 155, easing: EASE_FLUID, mode: 'diag', step: 28, maxStagger: 165,
  };
  if (isNeko()) return {
    // Starlight Neko: zero-G bubble spring-pop (scale 0 → 1.04 → 1, opacity: 1 throughout — zero dimming in WebKitGTK!)
    frames: [
      { transform: 'translateY(22px) scale(0.01)', opacity: 1 },
      { transform: 'translateY(-4px) scale(1.04)', opacity: 1, offset: 0.72 },
      { transform: 'none', opacity: 1 },
    ],
    dur: 255, wait: 145, easing: EASE_BOUNCE, mode: 'diag', step: 26, maxStagger: 155,
  };
  if (isCyberpunk()) return {
    // Voltage Terminal: used for #batch bar reveal in sync with playCyberScan;
    // negative inset margins preserve the 3px crimson offset shadow from frame 0.
    frames: [
      { clipPath: 'inset(-12px 100% -16px -12px)', transform: 'translateX(-12px)', opacity: 1 },
      { clipPath: 'inset(-12px -16px -16px -12px)', transform: 'none', opacity: 1 },
    ],
    dur: 360, wait: 0, easing: 'cubic-bezier(.22, .68, .28, 1)', mode: 'diag', step: 22, maxStagger: 135,
  };
  // Slash: crisp architectural louver wipe-open
  return {
    frames: [
      { clipPath: 'polygon(0 0, 0 0, 0 100%, 0 100%)', transform: 'translateX(-18px)', opacity: 1 },
      { clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)', transform: 'none', opacity: 1 },
    ],
    dur: 230, wait: 145, easing: EASE_OUT, mode: 'diag', step: 26, maxStagger: 150,
  };
}

// Lightweight feathered atmospheric accents for smaller in-wall switches (zero stray bars or cropped portals)
function playSmallFx(box) {
  const r = box.getBoundingClientRect();
  if (!r.width || !r.height) return;
  if (isReload()) {
    const host = h('div', { class: 'm-small-fx', 'aria-hidden': 'true' });
    Object.assign(host.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    const caustic = h('div', { class: 'm-p3-caustic' });
    host.append(caustic);
    document.body.append(host);
    const dur = sms(360);
    const cAnim = caustic.animate([
      { transform: 'translateX(0px) skewX(-18deg)', opacity: 0 },
      { transform: `translateX(${Math.round(r.width * 0.45)}px) skewX(-18deg)`, opacity: 0.9, offset: 0.45 },
      { transform: `translateX(${Math.round(r.width * 1.25)}px) skewX(-18deg)`, opacity: 0 },
    ], { duration: sms(310), delay: sms(35), easing: EASE_FLUID, fill: 'both' });
    const anims = p3Bubbles(host, r.width * 0.5, Math.min(r.height * 0.4, 220), 9, Math.min(92, r.height * 0.18), dur, {
      spreadX: Math.max(80, r.width * 0.72),
      spreadY: Math.min(130, r.height * 0.34),
      compact: true,
      budget: 1.0,
    });
    Promise.all([cAnim, ...anims].map((a) => a.finished.catch(() => {}))).then(() => host.remove());
    return;
  }
  if (isViridian()) {
    const host = h('div', { class: 'm-small-fx', 'aria-hidden': 'true' });
    Object.assign(host.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    const glint = h('div', { class: 'm-p6-glint' });
    host.append(glint);
    document.body.append(host);
    const a = glint.animate([
      { transform: 'translateX(0px)', opacity: 0 },
      { transform: `translateX(${Math.round(r.width * 0.16)}px)`, opacity: 0.88, offset: 0.18 },
      { transform: `translateX(${Math.round(r.width * 0.84)}px)`, opacity: 0.72, offset: 0.84 },
      { transform: `translateX(${Math.round(r.width)}px)`, opacity: 0 },
    ], { duration: sms(300), delay: sms(40), easing: EASE_FLUID, fill: 'both' });
    a.onfinish = () => host.remove();
    a.oncancel = () => host.remove();
    return;
  }
  if (isNeko()) {
    const host = h('div', { class: 'm-small-fx', 'aria-hidden': 'true' });
    Object.assign(host.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    const sweep = h('div', { class: 'm-neko-holo-sweep' });
    host.append(sweep);
    document.body.append(host);
    const sAnim = sweep.animate([
      { transform: 'translateX(0px) skewX(-18deg)', opacity: 0 },
      { transform: `translateX(${Math.round(r.width * 0.48)}px) skewX(-18deg)`, opacity: 0.92, offset: 0.45 },
      { transform: `translateX(${Math.round(r.width * 1.28)}px) skewX(-18deg)`, opacity: 0 },
    ], { duration: sms(320), delay: sms(35), easing: EASE_FLUID, fill: 'both' });
    const specs = [
      [0.16, 0.18, 10, -10, -22, 'cyan'],
      [0.34, 0.28, 12, 8, -24, 'pink'],
      [0.52, 0.16, 9, -6, -22, 'lilac'],
      [0.70, 0.26, 11, 10, -20, 'cyan'],
      [0.84, 0.18, 10, 10, -22, 'pink'],
      [0.28, 0.44, 8, -10, -18, 'lilac'],
      [0.64, 0.42, 9, 8, -18, 'pink'],
    ];
    const dur = sms(350);
    const anims = specs.map(([fx, fy, sz, dx, dy, tone], i) => {
      const sp = h('div', { class: `m-neko-rail-spark m-neko-rail-spark-${tone}` });
      Object.assign(sp.style, {
        left: Math.round(r.width * fx) + 'px',
        top: Math.round(Math.min(r.height * fy, 250)) + 'px',
        width: sz + 'px',
        height: sz + 'px',
      });
      host.append(sp);
      const a = sp.animate([
        { transform: 'translate(-50%, -50%) scale(0) rotate(-25deg)', opacity: 0 },
        { transform: `translate(calc(-50% + ${Math.round(dx * 0.5)}px), calc(-50% + ${Math.round(dy * 0.5)}px)) scale(1.15) rotate(22deg)`, opacity: 0.92, offset: 0.42 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.3) rotate(72deg)`, opacity: 0 },
      ], { duration: dur, delay: sms(35 + i * 20), easing: EASE_FLUID, fill: 'both' });
      a.onfinish = () => sp.remove();
      return a;
    });
    Promise.all([sAnim, ...anims].map((a) => a.finished.catch(() => {}))).then(() => host.remove());
  }
}

let cardRun = 0;
const pendingDrops = new Set();
function clearPendingDrops() {
  for (const a of pendingDrops) a.cancel();
  pendingDrops.clear();
}
function runEnter(node, enter, delay, runId) {
  if (runId !== cardRun || !node.isConnected) return;
  // Only the paint may wait for its cue. The live card and its controls
  // must be available immediately, even in slow motion or on a busy frame.
  const frames = enter.frames.map(f => ({...f,filter:'none'}));
  if (enter.hideWhileWaiting && (frames[0].opacity ?? 1)===1) {
    frames[0].opacity=0;
    frames.splice(1,0,{offset:.11,opacity:1});
  }
  const a=node.animate(frames,{duration:sms(enter.dur),delay,easing:enter.easing,fill:'backwards'});
  pendingDrops.add(a);
  a.onfinish=a.oncancel=()=>pendingDrops.delete(a);
}
function endWallMotion() {
  WallFlow.finish();++cardRun;
  tarotStop(); cpSmallStop(); clearPendingDrops(); clearBarDrop(); clearPendingTitle();
  Gestures.clean();
  document.querySelectorAll('.m-ghost-layer, .m-wall-exit-clip, .m-tarot-layer, .m-under-clip, .m-small-fx, .m-chip-ghost').forEach(el=>el.remove());
  for (const el of document.querySelectorAll('#grid > .card, #grid > .empty, #grid > .row-head')) {
    for (const a of el.getAnimations()) if (a.constructor === Animation) a.cancel();
  }
}
function playCards(shot, user) {
  const bar = $('batch');
  if (bar) delete bar.dataset.mPortal;
  tarotStop();
  cpSmallStop();
  clearPendingDrops();
  if (!shot || !Studio.enabled() || Space.active()) return;
  // If a full-screen pageSlide portal/slide is already revealing the wall, let that single transition own it.
  if (pageSliding || p4PageActive) return;
  const main = $('main');
  if (main && (main.classList.contains('m-p3-revealing') || main.classList.contains('m-p5-revealing')
    || main.classList.contains('m-p6-revealing') || main.classList.contains('m-neko-revealing')
    || main.classList.contains('m-cp-revealing') || main.classList.contains('m-sliding'))) return;
  const grid = $('grid'), box = $('wall-scroll'), wall = $('wall'); if (!grid || !box || !wall) return;
  const run = ++cardRun;
  document.querySelectorAll('.m-ghost-layer, .m-wall-exit-clip, .m-tarot-layer, .m-under-clip, .m-small-fx').forEach((g) => g.remove());   // leftovers of an overtaken change
  const nodes = [...grid.querySelectorAll(':scope > .card')], ids = nodes.map((n) => n.dataset.id);
  const batchLeaving = !!(shot.batch && (!bar || bar.hidden));
  if (ids.length === shot.all.length && ids.every((id, i) => id === shot.all[i]) && shot.cls === grid.className && !batchLeaving) return;   // same list: nothing moves
  const drawn = nodes.filter(n=>onScreen(n,box));
  const typing = document.activeElement === $('search') || S.query !== shot.query;
  const shared = new Set(shot.seen.map(c=>c.id));
  if (S.style === 'standard' || (user && shot.cls === grid.className &&
      (typing || !!shot.empty || !drawn.length || drawn.some(c=>shared.has(c.dataset.id))))) {
    if (user || S.style === 'standard') Gestures.reflow(shot, drawn, grid.querySelector(':scope > .empty'));
    return;
  }
  // Mount departing card ghosts in a clip box on #wall pinned to the OLD #wall-scroll rect (shot.boxRect),
  // never inside the new #wall-scroll: when #batch appears/disappears (Work wall ↔ Inbox), #wall-scroll
  // shifts vertically by ~52px, which used to slice the top 52px straight off departing ghost cards.
  let exitClip = null, layer = null;
  const leaveSpec = smallLeaveFrames();
  const leave = (items, stagger) => {
    if (!items.length) return;
    const wr = wall.getBoundingClientRect(), br = box.getBoundingClientRect(), old=shot.boxRect||br;
    const left=Math.max(old.left,br.left), top=Math.max(old.top,br.top);
    const width=Math.min(old.right,br.right)-left, height=Math.min(old.bottom,br.bottom)-top;
    if (width<1||height<1) return;
    // Clip to the intersection. Newly added filter chips and the batch
    // toolbar must never have an outgoing card drawn on top of them.
    exitClip=h('div',{class:'m-wall-exit-clip','aria-hidden':'true'});
    exitClip.inert=true;
    Object.assign(exitClip.style,{left:(left-wr.left)+'px',top:(top-wr.top)+'px',width:width+'px',height:height+'px'});
    layer=h('div',{class:shot.cls+' m-ghost-layer ea-index-leaf','aria-hidden':'true'});
    exitClip.append(layer);
    wall.append(exitClip);
    for(const {node,rect} of items)ghostOf(node,rect,layer);
    // An opaque leaf moves across the incoming cards. An opacity dissolve
    // here previously overprinted the two versions of each label.
    const ms=sms(leaveSpec.dur+(stagger?leaveSpec.maxStagger:0)+18);
    const frames=Array.from({length:9},(_,i)=>({clipPath:Gestures.panelMask(i/8)}));
    const a=layer.animate(frames,{duration:ms,easing:'cubic-bezier(.35,.03,.41,.98)',fill:'forwards'});
    const remove=()=>exitClip.remove();
    a.oncancel=a.onfinish=remove;
    setTimeout(remove,ms+180);
  };
  const leaveBatch = () => {
    if (!batchLeaving || !shot.batch) return;
    const wLayer = h('div', { class: 'm-ghost-layer', 'aria-hidden': 'true' });
    wall.append(wLayer);
    const g = ghostOf(shot.batch.node, shot.batch.rect, wLayer);
    g.animate(leaveSpec.frames, { duration: sms(leaveSpec.dur), easing: leaveSpec.easing, fill: 'forwards' }).onfinish = () => wLayer.remove();
  };
  const enter = smallEnterSpec();
  // Let the new sheet settle just behind the advancing cut.
  enter.wait=Math.min(enter.wait,23);
  enter.maxStagger=Math.min(enter.maxStagger,66);
  const visible = drawn;
  if (shot.cls !== grid.className) {
    if (isCyberpunk()) {
      const emptyEl = visible.length ? null : grid.querySelector(':scope > .empty');
      const head = grid.querySelector(':scope > .row-head');
      playCyberScan(wall, box, grid, shot, visible, emptyEl, head, leaveBatch);
      return;
    }
    // another view (large cards, compact, list): old layout exits in-theme and the new layout enters in-theme
    leave(shot.seen, false);
    const wait = shot.seen.length ? sms(enter.wait) : 0;
    const head = grid.querySelector(':scope > .row-head');
    if (head) runEnter(head, enter, wait, run);
    const ys = [...new Set(visible.map((n) => n.offsetTop))].sort((a, b) => a - b);
    visible.forEach((n) => {
      runEnter(n, enter, wait + sms(Math.min(ys.indexOf(n.offsetTop) * 24, 150)), run);
    });
    return;
  }
  if (user) {
    if (isRevival()) {
      const emptyEl = visible.length ? null : grid.querySelector(':scope > .empty');
      const head = grid.querySelector(':scope > .row-head');
      playTarotFlip(wall, box, shot, visible, emptyEl, head, leaveBatch);
      return;
    }
    if (isCyberpunk()) {
      const emptyEl = visible.length ? null : grid.querySelector(':scope > .empty');
      const head = grid.querySelector(':scope > .row-head');
      playCyberScan(wall, box, grid, shot, visible, emptyEl, head, leaveBatch);
      return;
    }
    const leaving = shot.seen.length ? shot.seen : (shot.empty ? [shot.empty] : []);
    leave(leaving, true);
    leaveBatch();
    playSmallFx(box);
    const wait = (leaving.length || batchLeaving) ? sms(enter.wait) : 0;
    const head = grid.querySelector(':scope > .row-head');
    if (head) runEnter(head, enter, wait, run);
    if (visible.length) {
      const xs = [...new Set(visible.map((n) => n.offsetLeft))].sort((a, b) => a - b);
      const ys = [...new Set(visible.map((n) => n.offsetTop))].sort((a, b) => a - b);
      visible.forEach((n) => {
        const step = enter.mode === 'row' ? ys.indexOf(n.offsetTop) : (xs.indexOf(n.offsetLeft) + ys.indexOf(n.offsetTop));
        runEnter(n, enter, wait + sms(Math.min(step * enter.step, enter.maxStagger)), run);
      });
    } else {
      const emptyEl = grid.querySelector(':scope > .empty');
      if (emptyEl) runEnter(emptyEl, enter, wait, run);
    }
    return;
  }
  // something else changed the list (a card was organized, deleted, merged): the cards that went away
  // leave in-theme and the others glide into the gaps; new arrivals simply appear
  const now = new Set(ids);
  const gone = shot.seen.filter((s) => !now.has(s.id));
  if (!gone.length || gone.length > 12) return;
  // Single-record changes keep their neighbours legible while closing a gap.
  Gestures.reflow(shot,visible,grid.querySelector(':scope > .empty'));
}
// Anchor the header buttons and query field to the reader's edge.
function followPanel(base,lead=0){
  const nodes=[...document.querySelectorAll('#wall>.lab-search-row,#wall>.wall-head .head-actions,#wall>.toolbar>.toolbar-group:last-child')];
  const before=nodes.map(el=>el.getBoundingClientRect());
  // The parent container crosses several compact breakpoints during a
  // turn. Interpolate the true widths of icons, labels and gaps instead
  // of toggling all four button labels in the first paint.
  const measure=el=>{
    const r=el.getBoundingClientRect(),cs=getComputedStyle(el);
    return {width:r.width+'px',paddingLeft:cs.paddingLeft,paddingRight:cs.paddingRight,
      columnGap:cs.columnGap,opacity:r.width?1:0};
  };
  const tools=[...document.querySelectorAll('#wall>.lab-search-row>.lab-button,#wall>.lab-search-row>.lab-button>span,#wall>.lab-search-row .kbd')];
  const styleA=tools.map(measure);
  for(const el of nodes)for(const ani of el.getAnimations())if(ani.id==='ea-dock')ani.cancel();
  return ()=>{
    const after=nodes.map(el=>el.getBoundingClientRect()),tracks=[];
    const styleB=tools.map(measure);
    tools.forEach((el,i)=>{
      const a=styleA[i],b=styleB[i],label=!el.classList.contains('lab-button');
      if(a.width===b.width&&a.paddingLeft===b.paddingLeft||!el.isConnected)return;
      if(label){
        for(const p of [a,b]){
          p.display='block';p.overflow='hidden';p.flexShrink='0';p.whiteSpace='nowrap';
          if(!p.opacity){p.paddingLeft='0px';p.paddingRight='0px'}
        }
      }else{
        const text=tools.findIndex(n=>n.parentElement===el);
        for(const [p,all] of [[a,styleA],[b,styleB]]){
          p.minWidth='0px';p.flexShrink='0';
          if(text>=0&&!all[text].opacity)p.columnGap='0px';
        }
      }
      tracks.push(el.animate([a,b],{id:'ea-dock',duration:Studio.delay(base),delay:Studio.delay(lead),
        fill:'both',easing:'cubic-bezier(.32,.06,.27,1)'}));
    });
    nodes.forEach((el,i)=>{
      const a=before[i],b=after[i],w=b.width-a.width;
      if(!el.isConnected||!b.width||!a.width)return;
      const dx=a.left-b.left,dy=a.top-b.top,search=el.classList.contains('lab-search-row');
      if(Math.abs(dx)+Math.abs(dy)+Math.abs(w)<1)return;
      // Clear the first line vertically before travelling across it. The
      // live controls remain legible, addressable, and on top of the lip.
      const wrapped=!search&&Math.abs(dy)>12;
      const ease=(t,a,b)=>{const u=Math.max(0,Math.min(1,(t-a)/(b-a)));return u*u*(3-2*u)};
      const frames=search?[{width:a.width+'px'},{width:b.width+'px'}]:wrapped?
        Array.from({length:21},(_,j)=>{
          const s=dy<0?j/20:1-j/20;
          const x=ease(s,.215,.89),y=ease(s,.009,.527);
          return {translate:dx*(dy<0?1-x:x)+'px '+dy*(dy<0?1-y:y)+'px'};
        }):[{translate:dx+'px '+dy+'px'},{translate:'0 0'}];
      tracks.push(el.animate(frames,{id:'ea-dock',duration:Studio.delay(base),delay:Studio.delay(lead),fill:'backwards',
        easing:wrapped?'linear':'cubic-bezier(.32,.06,.27,1)'}));
    });
    return tracks;
  };
}
// ---------------------------------------------------------------- page title
// Transitions the entire .title-block (eyebrow + h1 + count together) so the new eyebrow/count never
// appear beside the departing title. In Crimson Comic Phantom, the new calling-card title slams down right on
// top of the departing title block just like the original Crimson Comic overlay stamp.
let titleRun = 0;
let pendingTitle = null;
function clearPendingTitle() {
  if (pendingTitle) { clearTimeout(pendingTitle.timer); if (pendingTitle.node) pendingTitle.node.style.visibility = ''; pendingTitle = null; }
}
function playTitle(oldTitle) {
  clearPendingTitle();
  if (!oldTitle || !motionOn() || pageSliding) return;
  const block = document.querySelector('.wall-head .title-block');
  const h1 = block && block.querySelector('h1');
  if (!block || !h1 || h1.textContent === oldTitle.text) return;
  const run = ++titleRun;
  const head = block.parentNode;
  head.querySelectorAll(':scope > .m-ghost').forEach((x) => x.remove());
  const g = ghostOf(oldTitle.node, oldTitle.rect, head);
  // Give the title ghost max-content width & nowrap so subpixel rounding never wraps CJK titles onto 2 lines!
  g.style.width = 'max-content';
  g.querySelectorAll('h1, .count, .eyebrow').forEach((n) => { n.style.whiteSpace = 'nowrap'; });
  if (isPhantom()) {
    // True Crimson Comic calling-card DROP / SLAM: old title whips out cleanly first, then the new calling-card title
    // drops straight down from above (big tilted slam + bounce settle) at full 100% brightness (zero overlap!).
    block.style.visibility = 'hidden';
    const out = g.animate([
      { transform: 'none', opacity: 1 },
      { transform: 'translateX(56px) skewX(-16deg)', opacity: 0 },
    ], { duration: sms(105), easing: EASE_IN, fill: 'forwards' });
    out.onfinish = () => g.remove();
    const timer = setTimeout(() => {
      block.style.visibility = '';
      if (run !== titleRun || !block.isConnected) return;
      block.animate([
        { transform: 'translateY(-22px) scale(1.42) rotate(-7.5deg)', opacity: 1 },
        { transform: 'translateY(2px) scale(0.94) rotate(-0.5deg)', opacity: 1, offset: 0.58 },
        { transform: 'scale(1.02) rotate(-1.5deg)', opacity: 1, offset: 0.80 },
        { transform: 'none', opacity: 1 },
      ], { duration: sms(225), easing: 'cubic-bezier(.25, .8, .3, 1)' });
      const row = h1.closest('.title-row');
      if (row && getComputedStyle(row, '::after').content !== 'none') {
        row.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
          { duration: sms(140), delay: sms(85), easing: EASE_OUT, fill: 'backwards', pseudoElement: '::after' });
      }
    }, sms(95));
    pendingTitle = { timer, node: block };
    return;
  }
  if (isReload()) {
    g.animate([
      { transform: 'none', filter: 'blur(0px)', opacity: 1 },
      { transform: 'translateY(16px)', filter: 'blur(3px)', opacity: 0 },
    ], { duration: sms(160), easing: EASE_FLUID, fill: 'forwards' }).onfinish = () => g.remove();
    block.animate([
      { transform: 'translateY(-14px)', filter: 'blur(2.5px)', opacity: 0 },
      { transform: 'translateY(-8px)', filter: 'blur(1px)', opacity: 1, offset: 0.28 },
      { transform: 'none', filter: 'blur(0px)', opacity: 1 },
    ], { duration: sms(230), delay: sms(145), easing: EASE_FLUID, fill: 'backwards' });
    return;
  }
  if (isRevival()) {
    g.animate([
      { transform: 'none', opacity: 1 },
      { transform: 'scaleY(0.08) scaleX(1.06)', opacity: 0 },
    ], { duration: sms(135), easing: EASE_IN, fill: 'forwards' }).onfinish = () => g.remove();
    block.animate([
      { transform: 'scaleY(0.01) scaleX(1.05)', opacity: 1 },
      { transform: 'scaleY(1.05) scaleX(1)', opacity: 1, offset: 0.74 },
      { transform: 'none', opacity: 1 },
    ], { duration: sms(215), delay: sms(145), easing: EASE_SNAP, fill: 'backwards' });
    return;
  }
  if (isViridian()) {
    g.animate([
      { clipPath: 'inset(0 0% 0 0%)', opacity: 1 },
      { clipPath: 'inset(0 50% 0 50%)', opacity: 0 },
    ], { duration: sms(150), easing: EASE_IN, fill: 'forwards' }).onfinish = () => g.remove();
    block.animate([
      { clipPath: 'inset(0 50% 0 50%)', opacity: 1 },
      { clipPath: 'inset(0 0% 0 0%)', opacity: 1 },
    ], { duration: sms(225), delay: sms(150), easing: EASE_FLUID, fill: 'backwards' });
    return;
  }
  if (isNeko()) {
    g.animate([
      { transform: 'none', opacity: 1 },
      { transform: 'translateY(-12px) scale(0.86)', opacity: 0 },
    ], { duration: sms(125), easing: EASE_IN, fill: 'forwards' }).onfinish = () => g.remove();
    block.animate([
      { transform: 'translateY(14px) scale(0.01)', opacity: 1 },
      { transform: 'translateY(-2px) scale(1.04)', opacity: 1, offset: 0.72 },
      { transform: 'none', opacity: 1 },
    ], { duration: sms(230), delay: sms(130), easing: EASE_BOUNCE, fill: 'backwards' });
    return;
  }
  if (isCyberpunk()) {
    // Crisp left-to-right optical scan wipe on the title block with zero filter/drop-shadow
    // so the title text keeps its exact natural brightness without flashing bright-then-dim.
    const wipeEase = 'cubic-bezier(.22, .68, .28, 1)';
    g.animate([
      { clipPath: 'inset(-8px -12px -8px 0%)', transform: 'none', opacity: 1 },
      { clipPath: 'inset(-8px -12px -8px 100%)', transform: 'translateX(14px)', opacity: 0.25 },
    ], { duration: sms(190), easing: wipeEase, fill: 'forwards' }).onfinish = () => g.remove();
    block.animate([
      { clipPath: 'inset(-8px 100% -8px -12px)', transform: 'translateX(-14px)', opacity: 1 },
      { clipPath: 'inset(-8px -12px -8px -12px)', transform: 'none', opacity: 1 },
    ], { duration: sms(240), delay: sms(45), easing: wipeEase, fill: 'backwards' });
    return;
  }
  g.animate([
    { clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)', transform: 'none', opacity: 1 },
    { clipPath: 'polygon(100% 0, 100% 0, 90% 100%, 90% 100%)', transform: 'translateX(18px)', opacity: 0 },
  ], { duration: sms(135), easing: EASE_IN, fill: 'forwards' }).onfinish = () => g.remove();
  block.animate([
    { clipPath: 'polygon(0 0, 0 0, 0 100%, 0 100%)', transform: 'translateX(-16px)', opacity: 1 },
    { clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)', transform: 'none', opacity: 1 },
  ], { duration: sms(215), delay: sms(135), easing: EASE_OUT, fill: 'backwards' });
}
function captureTitle() {
  const block = document.querySelector('.wall-head .title-block');
  const h1 = block && block.querySelector('h1');
  return block && h1 && motionOn() ? { text: h1.textContent, node: block, rect: block.getBoundingClientRect() } : null;
}

// ---------------------------------------------------------------- detail panel
// A record can be opened, replaced while the inspector remains open, or
// closed while another response is pending. Only the current action settles.
function detailIn(render,source=null,lead=0) {
  const el=$('detail'),app=$('app'),wall=$('wall');
  const exiting=Folio.phase==='close';
  const opened=()=>{
    wall?.classList.remove('wall-narrowing');
    el.classList.remove('detail-arriving');
    app.classList.toggle('has-detail',!el.hidden&&S.route==='wall');
  };
  if(!lead&&!el.hidden&&Folio.redirect('open',opened)){
    Folio.retarget(el,render);return;
  }
  Folio.settle();
  const wasOpen=!el.hidden&&!exiting,swapping=wasOpen&&el.dataset.card!==S.detailId;
  if(!Studio.enabled()||!swapping&&wasOpen){
    el.classList.remove('detail-arriving');wall?.classList.remove('wall-narrowing');
    render();return;
  }
  endWallMotion();
  const old=swapping?Folio.prior(el):null;
  el.classList.remove('detail-arriving');
  const floating=getComputedStyle(el).position==='fixed';
  // Mount as an overlay before drawing. A one-layout excursion through a
  // narrower grid would otherwise clamp the previous virtual scroll offset.
  if(!floating&&!swapping)el.classList.add('detail-arriving');
  render();
  if(el.hidden)return;
  if(swapping){
    Folio.play(el,'switch',source,old,()=>{},lead);return;
  }
  if(!floating&&wall)WallFlow.change(()=>wall.classList.add('wall-narrowing'),true,S.detailId,lead);
  Folio.play(el,'open',source,null,opened,lead);
}
function detailOut(render) {
  const el=$('detail'),wall=$('wall');
  const closed=()=>{
    el.classList.remove('detail-arriving');wall?.classList.remove('wall-narrowing');
    render();
  };
  if(!el.hidden&&Folio.redirect('close',closed))return;
  Folio.settle();
  if(el.hidden||!Studio.enabled()){
    el.classList.remove('detail-arriving');wall?.classList.remove('wall-narrowing');
    render();return;
  }
  if(wall?.classList.contains('wall-narrowing')||getComputedStyle(el).position!=='fixed'){
    WallFlow.change(()=>{
      wall?.classList.remove('wall-narrowing');
      el.classList.add('detail-arriving');
      $('app').classList.remove('has-detail');
    },false,el.dataset.card);
  }
  Folio.play(el,'close',null,null,closed);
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
  const fresh = els.filter((e) => !prev.has(e.textContent));
  if (fresh.length && isReload()) document.querySelectorAll('.m-p3-bubble-host-rail').forEach((x) => x.remove());
  if (fresh.length && isNeko()) document.querySelectorAll('.m-neko-rail-host').forEach((x) => x.remove());
  if (fresh.length && isCyberpunk()) document.querySelectorAll('.m-cp-rail-host').forEach((x) => x.remove());
  fresh.forEach(railArrive);
}
function railArrive(el) {
  if (isDragon()) {
    el.animate([{transform:'translate(-4px,4px)'},{transform:'translate(1px,-1px)',offset:.67},{transform:'none'}],
      {duration:sms(136),easing:EASE_FLUID});
    return;
  }
  if (isPaper()) {
    el.animate([{transform:'translateX(-7px)'},{transform:'translateX(2px)',offset:.72},{transform:'none'}],
      {duration:sms(175),easing:EASE_OUT});
    return;
  }
  // Always keep opacity: 1 from frame 0 so the clicked sidebar item never flashes blank in WebKitGTK or Chromium.
  if (isPhantom()) {
    // True Crimson Comic calling-card DROP / SLAM onto the side rail (full opacity from frame 0, never flashes blank!)
    el.animate([
      { transform: 'translateY(-12px) scale(1.24) rotate(-5.5deg)' },
      { transform: 'scale(0.95) rotate(-0.4deg)', offset: 0.58 },
      { transform: 'scale(1.03) rotate(-1.3deg)', offset: 0.80 },
      { transform: 'none' },
    ], { duration: sms(150), easing: 'cubic-bezier(.28, .78, .3, 1)' });
  } else if (isRevival()) {
    const cs = getComputedStyle(document.documentElement);
    const a = cs.getPropertyValue('--p4-fringe-a').trim() || '#2BE07A', b = cs.getPropertyValue('--p4-fringe-b').trim() || '#FF2E4D';
    const fringe = (d) => `drop-shadow(${-d}px 0 0 ${a}) drop-shadow(${d}px 0 0 ${b})`;
    el.animate([
      { transform: 'translateX(-7px) skewX(-6deg) scaleY(0.86)', filter: fringe(5) },
      { transform: 'translateX(3px) skewX(2deg) scaleY(1.03)', filter: fringe(2.5), offset: 0.45 },
      { transform: 'none', filter: fringe(0.01) },
    ], { duration: sms(140), easing: EASE_SNAP });
  } else if (isReload()) {
    el.animate([
      { transform: 'translateY(-7px)' },
      { transform: 'translateY(1.5px)', offset: 0.68 },
      { transform: 'none' },
    ], { duration: sms(150), easing: EASE_FLUID });
    const r = el.getBoundingClientRect();
    const rail = $('rail');
    const rr = rail ? rail.getBoundingClientRect() : null;
    const host = h('div', { class: 'm-p3-bubble-host m-p3-bubble-host-rail', 'aria-hidden': 'true' });
    if (rr && rr.width) {
      Object.assign(host.style, { left: rr.left + 'px', top: rr.top + 'px', width: rr.width + 'px', height: rr.height + 'px' });
    }
    document.body.append(host);
    const ox = rr ? (r.left - rr.left) + r.width * 0.5 : r.left + r.width * 0.5;
    const oy = rr ? (r.top - rr.top) + r.height * 0.35 : r.top + r.height * 0.35;
    const anims = p3Bubbles(host, ox, oy, 6, 26, sms(185), {
      spreadX: Math.max(18, r.width - 36),
      spreadY: Math.max(6, r.height * 0.4),
      compact: true,
      budget: 1.05,
    });
    Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(() => host.remove());
  } else if (isViridian()) {
    el.animate([
      { transform: 'translateX(-6px)' },
      { transform: 'none' },
    ], { duration: sms(125), easing: EASE_FLUID });
  } else if (isNeko()) {
    el.animate([
      { transform: 'translateX(-6px) scale(0.95)' },
      { transform: 'translateX(2px) scale(1.03)', offset: 0.58 },
      { transform: 'none' },
    ], { duration: sms(140), easing: EASE_BOUNCE });
    nekoRailSparks(el);
  } else if (isCyberpunk()) {
    el.animate([
      { transform: 'translateX(-8px)' },
      { transform: 'translateX(2px)', offset: 0.52 },
      { transform: 'none' },
    ], { duration: sms(135), easing: EASE_CYBER });
    cpRailPing(el);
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
// Full content area right of the side rail: both #main and (when open on the wall) #detail, so page
// transitions coming back from Settings/etc. with a card open sweep across the whole screen instead of
// stopping at #main's edge and letting #detail pop in afterwards.
function pageRevealArea() {
  const main = $('main'), detail = $('detail');
  const mr = main.getBoundingClientRect();
  const targets = [main];
  let right = mr.right;
  if (detail && !detail.hidden) {
    const dr = detail.getBoundingClientRect();
    if (dr.width > 0) {
      targets.push(detail);
      right = Math.max(right, dr.right);
    }
  }
  return { targets, rect: { left: mr.left, top: mr.top, right, bottom: mr.bottom, width: Math.max(0, right - mr.left), height: mr.height } };
}

let pageRun = 0;
let pageSliding = false;
async function pageSlide(from, to, draw) {
  Folio.settle();
  const bridge=Space.leave(from===to?'category':'page');
  Studio.cancelTurn();
  p3Stop(); p4Stop(); p5Stop(); p6Stop(); nekoStop(); cpStop(); cpSmallStop(); tarotStop(); clearPendingDrops(); clearPendingTitle(); clearBarDrop();
  document.querySelectorAll('.m-shot, .m-under-clip, .m-wall-exit-clip, .m-tarot-layer, .m-small-fx, .m-ghost-layer, .m-p3-portal, .m-p4-portal, .m-p5-portal, .m-p6-portal, .m-neko-portal, .m-cp-portal, .m-cp-scan-host').forEach((x) => x.remove());
  [$('main'), $('detail'), $('batch')].forEach((n) => {
    if (!n) return;
    n.classList.remove('m-p3-revealing', 'm-p4-revealing', 'm-p5-revealing', 'm-p6-revealing', 'm-neko-revealing', 'm-cp-revealing');
    n.getAnimations().forEach((a) => a.cancel());
  });
  // The departing object already covers the outgoing wall. Taking the
  // conventional *post*-teardown page shot would show the wrong source.
  if(bridge){
    const run=++pageRun;
    pageSliding=true;
    try{await draw()}
    finally{
      if(run===pageRun){
        pageSliding=false;
        if(Bridge.live(bridge)&&from!==to&&to!=='wall')Gestures.play($('page'),'in',16,1.31);
        Bridge.show(bridge);
      }else Bridge.cancel(bridge);
    }
    return;
  }
  if (!motionOn() || from === to || !S.overview || !S.overview.archive) { await draw(); return; }
  const run = ++pageRun;
  pageSliding = true;
  const runDraw = async () => { await draw(); };
  try {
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
    if (isDragon()) {
      shot.querySelectorAll('[data-m-scroll]').forEach(x=>{x.scrollTop=Number(x.dataset.mScroll)});
      shot.classList.add('m-shot-over');
      try { await runDraw(); }
      catch (error) { shot.remove();throw error; }
      if (run!==pageRun||!shot.isConnected) {shot.remove();return}
      const back=to==='wall';
      const leave=shot.animate([{transform:'none',opacity:1},
        {transform:'translate(0,2px) rotate(-.12deg)',opacity:.96,offset:.15},
        {transform:'translate('+(back?'-3%,-13%':'3%,13%')+') rotate('+(back?-1.8:1.8)+'deg)',opacity:0}],
        {duration:sms(172),easing:EASE_FLUID,fill:'forwards'});
      leave.onfinish=leave.oncancel=()=>shot.remove();
      return;
    }
    if (isPaper()) {
      shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
      try { await runDraw(); }
      catch (error) { shot.remove(); throw error; }
      if (run !== pageRun || !shot.isConnected) { shot.remove(); return; }
      Studio.turn(shot, to === 'wall', mms(305));
      return;
    }
    if (isCyberpunk()) {
      // Voltage Terminal: departing view briefly de-syncs underneath while the new view sweeps open
      // behind a lockstep stepped Optical optical laser seam (Cyan + Voltage Yellow + Crimson wake).
      shot.classList.add('m-shot-under');
      shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
      await runDraw();
      if (run !== pageRun) { shot.remove(); return; }
      const { targets, rect } = pageRevealArea();
      const dir = to === 'wall' ? 'right' : 'left';
      const dur = mms(360);
      animateCopies(shot, [
        { opacity: 1, transform: 'none', filter: 'none' },
        { opacity: 0.42, transform: `translateX(${dir === 'right' ? 14 : -14}px) scale(0.992)`, filter: fadeOld('saturate(0.72) brightness(0.76)') },
      ], { duration: dur, easing: EASE_CYBER, fill: 'forwards' });
      cpBreachPortal(targets, rect, dir, dur, () => {
        if (run === pageRun) shot.remove();
      });
      return;
    }
    if (isNeko()) {
      // Starlight Neko: departing page softly floats back while the incoming view (full width including
      // #detail when open) bursts open through an expanding 4-point Sakura/Sky-Cyan sparkle-star portal
      // + twin counter-rotating orbital rings.
      shot.classList.add('m-shot-under');
      shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
      await runDraw();
      if (run !== pageRun) { shot.remove(); return; }
      const { targets, rect } = pageRevealArea();
      const dur = mms(520);
      animateCopies(shot, [
        { opacity: 1, transform: 'none' },
        { opacity: 0.36, transform: 'scale(0.982)' },
      ], { duration: dur, easing: EASE_OUT, fill: 'forwards' });
      nekoStarPortal(targets, rect, dur, () => {
        if (run === pageRun) shot.remove();
      });
      return;
    }
    if (isViridian()) {
      // Viridian Monolith Viridian: departing view desaturates into monochrome shadow while the new view blooms
      // through an expanding neon-viridian diamond seal + rotating occult ring + crimson fate thread.
      shot.classList.add('m-shot-under');
      shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
      await runDraw();
      if (run !== pageRun) { shot.remove(); return; }
      const { targets, rect } = pageRevealArea();
      const dur = mms(420);
      animateCopies(shot, [
        { opacity: 1, filter: 'none' },
        { opacity: 0.35, filter: fadeOld('grayscale(1) brightness(0.72)') },
      ], { duration: dur, easing: EASE_OUT, fill: 'forwards' });
      p6EclipsePortal(targets, rect, dur, () => {
        if (run === pageRun) shot.remove();
      });
      return;
    }
    if (isReload()) {
      // Abyssal Glass true ripple-mask transition: the frozen old page stays underneath and gently sinks/blurs
      // ("drowning out") while the new page expands out of a randomized circular water ripple right over it.
      shot.classList.add('m-shot-under');
      shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
      await runDraw();
      if (run !== pageRun) { shot.remove(); return; }
      const { targets, rect } = pageRevealArea();
      const dur = mms(460);
      animateCopies(shot, [
        { opacity: 1, transform: 'none', filter: 'blur(0px)' },
        { opacity: 0.3, transform: 'translateY(34px) scale(0.975)', filter: 'blur(6px)' },
      ], { duration: dur, easing: EASE_FLUID, fill: 'forwards' });
      AbyssalipplePortal(targets, rect, dur, () => {
        if (run === pageRun) shot.remove();
      });
      // The portal is the only reveal. Never reset cards or buttons to
      // transparent, or move the action bar as the pointer approaches.
      return;
    }
    if (isRevival()) {
      // Retro Broadcast: hold the frozen old page on top while drawing, then split it into two pure-transform
      // curtain halves that pull apart from the center line — 100% pixel-synced on WebKitGTK, WKWebView, and Chromium.
      shot.classList.add('m-shot-over');
      shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
      await runDraw();
      if (run !== pageRun) { shot.remove(); return; }
      const { rect } = pageRevealArea();
      const oldContent = h('div', { class: 'm-p4-ghost-wrap' });
      [...shot.children].forEach((c) => {
        Object.assign(c.style, {
          position: 'absolute',
          left: (parseFloat(c.style.left) - rect.left) + 'px',
          top: (parseFloat(c.style.top) - rect.top) + 'px',
        });
        oldContent.append(c);
      });
      shot.remove();
      p4PageActive = true;
      p4Aperture(rect, mms(340), oldContent, () => { p4PageActive = false; });
      return;
    }
    if (isPhantom()) {
      // Crimson Comic true jagged comic-blade transition: the old page stays underneath and kicks back slightly
      // while a pixel-synced crimson + pitch-black + white paper-cut blade slices open the new page.
      shot.classList.add('m-shot-under');
      shot.querySelectorAll('[data-m-scroll]').forEach((x) => { x.scrollTop = Number(x.dataset.mScroll); });
      await runDraw();
      if (run !== pageRun) { shot.remove(); return; }
      const { targets, rect } = pageRevealArea();
      const dir = to === 'wall' ? 'right' : 'left';
      const dur = mms(360);
      animateCopies(shot, [
        { opacity: 1, transform: 'none' },
        { opacity: 0.65, transform: `translateX(${dir === 'right' ? 24 : -24}px)` },
      ], { duration: dur, easing: 'cubic-bezier(.16, .88, .26, 1)', fill: 'forwards' });
      p5SlashPortal(targets, rect, dir, dur, () => {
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
      await runDraw();
      return;
    }
    await runDraw();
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
  } finally {
    if (run === pageRun) pageSliding = false;
  }
}

// ---------------------------------------------------------------- filter menus
// A menu unfolds from the button that opened it (downwards, or upwards when it opens above) and folds back
// when it closes. pop is already in place when popIn runs.
function popIn(pop, up) {
  Gestures.play(pop,'in',up ? -12 : 12,.86);
}
function popOut(pop) {
  if (!motionOn() || !pop.isConnected) return;
  const r = pop.getBoundingClientRect();
  pop.classList.add('m-leaving'); pop.removeAttribute('role');
  Object.assign(pop.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  document.body.append(pop);                         // out of the layer, which is emptied right after
  pop.animate([{ clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)', opacity: 1 }, { clipPath: 'polygon(0 0, 100% 0, 100% 0, 0 0)', opacity: 0.2 }],
    { duration: mms(100), easing: EASE_IN, fill: 'both' }).onfinish = () => pop.remove();
}

// ---------------------------------------------------------------- active filters
// The chips under the toolbar: a new one slides in from the left, a removed one slides out to the right.
function captureChips() {
  const box = $('active');
  if (!box || !Studio.enabled()) return null;
  return [...box.children].filter((n) => !n.classList.contains('m-ghost')).map((n) => ({ key: n.className + '|' + n.textContent, node: n, rect: n.getBoundingClientRect() }));
}
function playChips(shot, oldHeight) {
  const box = $('active');
  if (!shot || !box || !Studio.enabled()) return;
  document.querySelectorAll('.m-chip-ghost').forEach((g) => g.remove());
  // The row itself opens and closes (with the gap under it), so the cards below move down or up smoothly
  // instead of jumping.
  const gap = parseFloat(getComputedStyle($('wall')).rowGap) || 0;
  const swap = swapping();
  const opening = !swap && !shot.length && box.children.length, closing = !swap && shot.length && !box.children.length;
  if (opening) {
    const h1 = box.offsetHeight;
    box.animate([{ height: '0px', marginBottom: -gap + 'px', overflow: 'hidden' }, { height: h1 + 'px', marginBottom: '0px', overflow: 'hidden' }], { duration: Studio.delay(160), easing: EASE_OUT });
  }
  const was = new Set(shot.map((x) => x.key)), now = new Set();
  [...box.children].forEach((n, i) => {
    const key = n.className + '|' + n.textContent; now.add(key);
    if (was.has(key)) return;
    Gestures.play(n,'in',13,.93,Math.min(i,5)*12);
  });
  if (closing && oldHeight) {
    box.animate([{ height: oldHeight + 'px', marginBottom: '0px', overflow: 'hidden' }, { height: '0px', marginBottom: -gap + 'px', overflow: 'hidden' }],
      { duration: Studio.delay(120), easing: EASE_IN, fill: 'forwards' }).onfinish = (e) => { document.querySelectorAll('.m-chip-ghost').forEach((g) => g.remove()); e.target.cancel(); };
  }
  // 1.9.7: leaving chips fade out on the wall, not inside the row: a row holding them is not :empty, so it kept
  // its height through the whole change and the new cards jumped up when they were gone
  shot.filter((x) => !now.has(x.key)).forEach(({ node, rect }) => {
    const g = ghostOf(node, rect, $('wall') || box);
    g.classList.add('m-chip-ghost');
    const a=Gestures.play(g,'out',12,.75); if(a)a.finished.then(()=>g.remove(),()=>g.remove()); else g.remove();
  });
}

// ---------------------------------------------------------------- selection bar
// The bar for ticked cards opens downwards, pushing the cards along, and closes the same way.
// Capture before replacing the contents or cancelling a running height.
// The same selection can reverse more than once in a frame. The endpoints
// include the flex gap and borders that still occupy space at zero height.
const batchSlides = new WeakMap();
function barPose(bar) {
  const s=getComputedStyle(bar);
  return {height:s.height,paddingTop:s.paddingTop,paddingBottom:s.paddingBottom,
    marginTop:s.marginTop,opacity:s.opacity,transform:s.transform,overflow:'hidden'};
}
function pauseBar(bar) {
  const a=batchSlides.get(bar);
  if (!a) return null;
  const pose=barPose(bar);
  batchSlides.delete(bar);
  a.onfinish=a.oncancel=null;
  a.cancel();
  return pose;
}
function barSlide(bar,closing,from) {
  const cs=getComputedStyle(bar);
  const inset=(parseFloat(getComputedStyle(bar.parentElement).rowGap)||0)+
    parseFloat(cs.borderTopWidth)+parseFloat(cs.borderBottomWidth);
  const shown=barPose(bar);
  const folded={height:'0px',paddingTop:'0px',paddingBottom:'0px',marginTop:-inset+'px',
    opacity:'0',transform:'translateY(-3px)',overflow:'hidden'};
  const to=closing?folded:shown;
  const left=from?Math.abs(Number(to.opacity)-Number(from.opacity)):1;
  const ms=(closing?125:155)*(from ? .22+.78*left : 1);
  const slide=bar.animate([from||(closing?shown:folded),to],{
    duration:Studio.delay(ms),easing:closing?'cubic-bezier(.33,.02,.62,.95)':'cubic-bezier(.29,.15,.49,1)',
    fill:closing?'forwards':'none'
  });
  batchSlides.set(bar,slide);
  const done=()=>{
    if(batchSlides.get(bar)!==slide)return;
    batchSlides.delete(bar);
    slide.oncancel=slide.onfinish=null;
    if(closing){
      bar.classList.remove('m-leaving');
      bar.hidden=true;
      slide.cancel();
    }
  };
  slide.onfinish=slide.oncancel=done;
}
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
let barDropTimer = null;
function clearBarDrop(bar) {
  if (barDropTimer) { clearTimeout(barDropTimer); barDropTimer = null; }
  const b = bar || $('batch');
  if (b) b.style.visibility = '';
}
function barIn(bar, interrupted) {
  clearBarDrop(bar);
  if (!Studio.enabled() || pageSliding) return;
  if (swapping() && motionOn()) {
    if (isCyberpunk()) {
      // Wipe #batch open left-to-right in exact sync with playCyberScan's laser sweep,
      // keeping negative inset padding so the crimson shadow redline reveals immediately with no pop-in delay.
      bar.animate([
        { clipPath: 'inset(-12px 100% -16px -12px)', transform: 'translateX(-12px)', opacity: 1 },
        { clipPath: 'inset(-12px -16px -16px -12px)', transform: 'none', opacity: 1 },
      ], { duration: sms(360), easing: 'cubic-bezier(.22, .68, .28, 1)', fill: 'backwards' });
      return;
    }
    // Workspace switch: arrive in sync with the incoming cards (after departing cards have cleared).
    const enter = smallEnterSpec();
    const delay = sms(enter.wait);
    if (enter.hideWhileWaiting && delay > 0) {
      bar.style.visibility = 'hidden';
      barDropTimer = setTimeout(() => {
        barDropTimer = null;
        bar.style.visibility = '';
        if (!bar.isConnected || bar.hidden) return;
        bar.animate(enter.frames, { duration: sms(Math.min(enter.dur, 210)), easing: enter.easing });
      }, delay);
      return;
    }
    bar.animate(enter.frames, { duration: sms(Math.min(enter.dur, 210)), delay, easing: enter.easing, fill: 'backwards' });
    return;
  }
  barSlide(bar,false,interrupted);
  Gestures.play(bar.firstElementChild,'in',12,1.08,14);
}
function barOut(bar) {
  clearBarDrop(bar);
  if (bar.classList.contains('m-leaving')) return;
  const interrupted=pauseBar(bar);
  bar.inert=true;
  if (!Studio.enabled() || swapping()) { bar.hidden=true; return; }
  bar.classList.add('m-leaving');
  barSlide(bar,true,interrupted);
}
function barStay(bar) {
  const interrupted=pauseBar(bar);
  bar.classList.remove('m-leaving');
  bar.inert=false;
  bar.hidden=false;
  return interrupted;
}

// ---------------------------------------------------------------- toasts
// Toasts arrive with a CSS animation (app.css) and leave here: slowing in, then sliding away.
function dropToast(node) {
  if (!node.isConnected) return;
  if (!motionOn()) { node.remove(); return; }
  const out = isReload() ? 'translateY(14px) scale(0.97)' : isNeko() ? 'translateY(-14px) scale(0.94)' : isCyberpunk() ? 'translateX(-48px) skewX(-6deg)' : 'translateX(-60px) skewX(-8deg)';
  node.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: out }],
    { duration: mms(isCyberpunk() ? 220 : 300), easing: (isReload() || isNeko()) ? EASE_FLUID : EASE_IN, fill: 'forwards' }).onfinish = () => node.remove();
}
