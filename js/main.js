import { createEngine } from './engine.js';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = window.matchMedia('(max-width: 760px)').matches;

// Station labels for the exploded view: what the part does, and my link to it.
const STATION_TEXT = {
  fan:     { name: 'Fan', what: 'Moves most of the air; in a high-bypass engine it makes most of the thrust.', me: 'Blade aero: BladeGen and CFX thesis' },
  lpc:     { name: 'Booster (LPC)', what: 'Low-pressure compressor on the fan shaft.', me: 'Compressor maps, surge to choke' },
  hpc:     { name: 'High-pressure compressor', what: 'Raises pressure stage by stage before combustion.', me: '960-case CFD and ML surrogate' },
  comb:    { name: 'Combustor', what: 'Fuel burns at near-constant pressure.', me: 'M.Sc.: fuel cells and hybrid-electric propulsion' },
  turb:    { name: 'HP and LP turbines', what: 'Extract work to drive the compressors and fan.', me: 'AxiDisc disc lifing · GE90 and GEnx overhaul training' },
  nozzle:  { name: 'Exhaust nozzle', what: 'Expands the core flow into a jet.', me: 'Brayton cycle model in Python' },
  nacelle: { name: 'Nacelle', what: 'Aerodynamic casing and bypass duct.', me: 'Composite structures in ANSYS ACP' },
};

const canvas = document.getElementById('engine-canvas');
let engine = null;
try {
  engine = createEngine(canvas, { mobile, reducedMotion });
} catch (err) {
  console.error('WebGL engine failed to start', err);
  document.body.classList.add('no-webgl');
}

// ---------- Loader (driven by the engine's spool-up intro)
const pctEl = document.getElementById('loaderPct');
const barEl = document.getElementById('loaderBar');
let loaderDone = false;
function finishLoader() {
  if (loaderDone) return;
  loaderDone = true;
  document.body.classList.remove('is-loading');
  document.body.classList.add('is-ready');
}
if (engine) {
  document.getElementById('pcount').textContent = engine.particleCount.toLocaleString('en-US');
  engine.onFrame = (intro) => {
    if (!loaderDone) {
      const p = Math.round(intro * 100);
      pctEl.textContent = String(p).padStart(3, '0');
      barEl.style.transform = `scaleX(${intro})`;
      if (intro >= 0.62) finishLoader();
    }
    updateLabels();
  };
} else {
  finishLoader();
}
setTimeout(finishLoader, 4000); // never trap the visitor behind the loader

// ---------- Throttle
const thr = document.getElementById('throttle');
const n1 = document.getElementById('n1');
thr.addEventListener('input', () => {
  const v = thr.value / 100;
  n1.textContent = `N1 ${thr.value}%`;
  engine?.setThrottle(v);
});

// ---------- Labels
const labelsEl = document.getElementById('labels');
const labelEls = {};
for (const [id, t] of Object.entries(STATION_TEXT)) {
  const el = document.createElement('div');
  el.className = 'label';
  el.dataset.id = id;
  el.innerHTML = `<i class="label__dot"></i><i class="label__line"></i>
    <div class="label__card"><b>${t.name}</b><span>${t.what}</span><em>${t.me}</em></div>`;
  labelsEl.appendChild(el);
  labelEls[id] = el;
}
let labelsOn = false;
function updateLabels() {
  if (!engine) return;
  const show = engine.explode > 0.82 && labelsOn;
  labelsEl.classList.toggle('is-on', show);
  document.body.classList.toggle('labels-on', show);
  if (!show) return;
  const LEN = mobile ? 26 : 46;
  const W = window.innerWidth;
  const sideCount = { u: 0, d: 0 };
  for (const s of engine.projectStations()) {
    const el = labelEls[s.id];
    // Dominant direction decides which way the card hangs off the anchor.
    const horiz = Math.abs(s.dx) > Math.abs(s.dy);
    el.dataset.dir = horiz ? (s.dx > 0 ? 'r' : 'l') : (s.dy > 0 ? 'd' : 'u');
    el.style.transform = `translate(${s.x}px, ${s.y}px)`;
    const dir = el.dataset.dir;
    // On phones, stagger line lengths so neighbouring cards on the same side don't overlap.
    let len = LEN;
    if (mobile && (dir === 'u' || dir === 'd') && el.dataset.id !== 'nacelle') {
      len = sideCount[dir]++ % 2 ? 124 : 24;
    }
    el.style.setProperty('--len', `${len}px`);
    // Keep cards inside the viewport.
    const room = dir === 'r' ? W - s.x - len - 8 : dir === 'l' ? s.x - len - 8 : 9999;
    const cw = Math.max(96, Math.min(mobile ? 128 : 210, room));
    el.style.setProperty('--cw', `${cw}px`);
    let sx = 0;
    if (dir === 'u' || dir === 'd') {
      const left = s.x - cw / 2;
      sx = Math.min(Math.max(left, 8), W - 8 - cw) - left;
    }
    el.style.setProperty('--sx', `${sx}px`);
  }
}

// ---------- Scroll choreography
const hero = document.querySelector('.hero');
const anatomy = document.querySelector('.anatomy');
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function onScroll() {
  if (!engine) return;
  const vh = window.innerHeight;
  const heroH = hero.offsetHeight;
  const y = window.scrollY;
  const r = anatomy.getBoundingClientRect();
  const span = Math.max(1, r.height - vh);
  const p = Math.min(1, Math.max(0, -r.top / span));      // 0..1 through the sticky section
  const layout = smooth(heroH * 0.25, heroH * 0.95, y);
  const explode = smooth(0.12, 0.55, p);
  // Fade the engine out as the anatomy section leaves the screen.
  const opacity = r.bottom < vh ? smooth(vh * 0.05, vh * 0.75, r.bottom) : 1;
  engine.setTargets({ layout, explode, opacity });
  labelsOn = p > 0.45 && r.bottom > vh * 0.4;
  document.body.classList.toggle('past-hero', y > heroH * 0.5);
}
window.addEventListener('scroll', onScroll, { passive: true });
window.addEventListener('resize', onScroll);
onScroll();

// ---------- Reveal on scroll + counters
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('is-in');
    e.target.querySelectorAll('[data-count]').forEach(countUp);
    io.unobserve(e.target);
  }
}, { threshold: 0.15 });
document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

function countUp(el) {
  const target = Number(el.dataset.count);
  if (reducedMotion) { el.textContent = target.toLocaleString('en-US'); return; }
  const t0 = performance.now(), dur = 1400;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(target * e).toLocaleString('en-US');
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- Nav highlight
const navLinks = [...document.querySelectorAll('.nav nav a')];
const sections = navLinks.map((a) => document.querySelector(a.getAttribute('href')));
const navIO = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const i = sections.indexOf(e.target);
    navLinks.forEach((a, j) => a.classList.toggle('is-active', i === j));
  }
}, { rootMargin: '-45% 0px -50% 0px' });
sections.forEach((s) => s && navIO.observe(s));

document.getElementById('year').textContent = new Date().getFullYear();
