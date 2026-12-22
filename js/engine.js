// Particle turbofan: procedurally sampled points, one draw call for the engine,
// one for the flow (inlet stream, bypass and core jets). Engine axis = local X,
// intake at -X, exhaust at +X. Units are arbitrary (fan tip radius ~1).
import * as THREE from 'three';

const TAU = Math.PI * 2;

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Piecewise-linear radius profile r(x) from [[x, r], ...]
function profile(pts) {
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (x <= pts[i][0]) {
        const [x0, r0] = pts[i - 1];
        const [x1, r1] = pts[i];
        return lerp(r0, r1, (x - x0) / (x1 - x0));
      }
    }
    return pts[pts.length - 1][1];
  };
}

class Cloud {
  constructor() {
    this.pos = []; this.col = []; this.spin = []; this.expl = []; this.glow = [];
  }
  addPolar(x, r, phi, c, spin, ax, rad, glow) {
    const cy = Math.cos(phi), sz = Math.sin(phi);
    this.pos.push(x, r * cy, r * sz);
    this.col.push(c.r, c.g, c.b);
    this.spin.push(spin);
    this.expl.push(ax, cy * rad, sz * rad);
    this.glow.push(glow);
  }
  get count() { return this.spin.length; }
}

// Cutaway window in the static casings so the core is visible from the camera side.
const CUT_A = -0.3, CUT_B = 1.95;
const inCut = (phi) => {
  const p = ((phi % TAU) + TAU) % TAU;
  const a = ((CUT_A % TAU) + TAU) % TAU;
  return a > CUT_B ? (p >= a || p <= CUT_B) : (p >= a && p <= CUT_B);
};

function colorFn(c) {
  if (typeof c === 'function') return c;
  const col = new THREE.Color(c);
  return () => col;
}
function grad(a, b, x0, x1) {
  const ca = new THREE.Color(a), cb = new THREE.Color(b), out = new THREE.Color();
  return (x) => out.copy(ca).lerp(cb, clamp01((x - x0) / (x1 - x0)));
}

function revolve(cloud, R, o) {
  const prof = profile(o.pts);
  const x0 = o.pts[0][0], x1 = o.pts[o.pts.length - 1][0];
  let rmax = 0;
  for (let i = 0; i <= 64; i++) rmax = Math.max(rmax, prof(lerp(x0, x1, i / 64)));
  const col = colorFn(o.col);
  let n = 0, guard = 0;
  while (n < o.count && guard < o.count * 30) {
    guard++;
    const x = lerp(x0, x1, R());
    const r = prof(x);
    if (R() > r / rmax) continue;
    const phi = R() * TAU;
    if (o.cut && x > o.cutFrom && inCut(phi)) continue;
    const rr = r + (R() - 0.5) * (o.jitter ?? 0.006);
    cloud.addPolar(x, rr, phi, col(x), o.spin ?? 0, o.ax ?? 0, o.rad ?? 0, o.glow ?? 0);
    n++;
  }
}

function ring(cloud, R, o) {
  const col = colorFn(o.col);
  for (let i = 0; i < o.count; i++) {
    const phi = R() * TAU;
    if (o.cut && inCut(phi)) continue;
    const x = o.x + (R() - 0.5) * (o.dx ?? 0.02);
    const r = o.r + (R() - 0.5) * (o.dr ?? 0.02);
    cloud.addPolar(x, r, phi, col(x), o.spin ?? 0, o.ax ?? 0, o.rad ?? 0, o.glow ?? 0);
  }
}

// One row of twisted, cambered blades.
function bladeRow(cloud, R, o) {
  const col = colorFn(o.col);
  const phase = o.phase ?? R() * TAU;
  for (let b = 0; b < o.n; b++) {
    const phiB = phase + (b / o.n) * TAU;
    for (let k = 0; k < o.per; k++) {
      let s = R(), t = R() - 0.5;
      const u = R();
      if (u < 0.14) t = -0.5;          // leading edge
      else if (u < 0.22) t = 0.5;      // trailing edge
      else if (u < 0.30) s = 1;        // tip
      const r = lerp(o.hub, o.tip, s);
      const beta = lerp(o.st0, o.st1, s);
      const c = lerp(o.c0, o.c1, s);
      const cb = Math.cos(beta), sb = Math.sin(beta);
      const camber = (o.camber ?? 0.07) * c * (1 - 4 * t * t);
      const th = (R() - 0.5) * (o.thick ?? 0.006);
      let dx = t * c * cb - sb * (camber + th) + (o.sweep ?? 0) * s * s;
      let dt = t * c * sb + cb * (camber + th);
      cloud.addPolar(o.x + dx, r, phiB + dt / r, col(o.x + dx), o.spin, o.ax ?? 0, 0, o.glow ?? 0);
    }
  }
}

function buildEngine(D) {
  const R = mulberry32(7);
  const C = new Cloud();
  const N = (v) => Math.max(1, Math.round(v * D));

  // Spinner (rotates with fan)
  revolve(C, R, { pts: [[-2.08, 0.0], [-2.0, 0.13], [-1.9, 0.21], [-1.75, 0.28], [-1.62, 0.31]],
    count: N(4200), col: '#e6f2ff', spin: 1, ax: -1.75, jitter: 0.004 });

  // Fan: 22 wide-chord swept blades
  bladeRow(C, R, { x: -1.58, n: 22, per: N(1500), hub: 0.31, tip: 0.965, st0: 0.42, st1: 1.08,
    c0: 0.28, c1: 0.44, sweep: 0.07, camber: 0.08, col: grad('#bcdcff', '#f2f8ff', -1.75, -1.4),
    spin: 1, ax: -1.3, phase: 0 });

  // Nacelle (static, with cutaway window)
  const nac = { cut: true, cutFrom: -1.78, ax: -0.35, rad: 0.8 };
  revolve(C, R, { ...nac, pts: [[-2.12, 1.0], [-2.02, 1.08], [-1.7, 1.12], [-1.0, 1.1], [-0.2, 1.03], [0.72, 0.9]],
    count: N(17000), col: grad('#4d8ff0', '#2f68c4', -2.1, 0.7) });
  revolve(C, R, { ...nac, pts: [[-2.1, 0.975], [-1.5, 0.985], [-0.8, 0.965], [0.72, 0.875]],
    count: N(6000), col: '#24509a' });
  ring(C, R, { x: -2.115, r: 0.99, count: N(3600), dx: 0.03, dr: 0.03, col: '#8ec0ff', ax: -0.35, rad: 0.8 });
  ring(C, R, { x: 0.72, r: 0.89, count: N(2200), dx: 0.012, dr: 0.02, col: '#6aa6ff', ax: -0.35, rad: 0.8, cut: true });

  // Outlet guide vanes (static)
  bladeRow(C, R, { x: -0.92, n: 36, per: N(110), hub: 0.69, tip: 0.965, st0: 0.12, st1: 0.08,
    c0: 0.15, c1: 0.17, camber: 0.05, col: '#3f7fdc', spin: 0, ax: -0.8, phase: 0.1 });

  // Core cowl (splitter to core nozzle), cut away on camera side
  revolve(C, R, { pts: [[-1.28, 0.6], [-1.0, 0.68], [-0.5, 0.69], [0.3, 0.62], [1.0, 0.62], [1.4, 0.58], [1.72, 0.5]],
    count: N(14000), col: grad('#69aaff', '#7d9fd0', -1.3, 1.7), cut: true, cutFrom: -1.15, rad: 0.55 });
  ring(C, R, { x: -1.28, r: 0.6, count: N(1800), dx: 0.015, dr: 0.012, col: '#a8d2ff', rad: 0.55 });

  // Spool drum + shaft (rotating)
  revolve(C, R, { pts: [[-1.25, 0.32], [0.3, 0.36], [0.6, 0.34], [1.55, 0.32]],
    count: N(4500), col: '#4d7fc4', spin: 1, jitter: 0.004 });
  revolve(C, R, { pts: [[-1.62, 0.06], [1.62, 0.06]], count: N(2400), col: '#9fc8ff', spin: 1, jitter: 0.01 });

  // Booster / LPC: 3 stages
  for (let i = 0; i < 3; i++) {
    bladeRow(C, R, { x: -1.15 + i * 0.12, n: 34, per: N(70), hub: 0.36, tip: 0.58, st0: 0.7, st1: 0.85,
      c0: 0.07, c1: 0.075, col: '#7cc4ff', spin: 1, ax: -0.62 });
  }

  // HPC: 9 stages (faster spool)
  for (let i = 0; i < 9; i++) {
    const f = i / 8;
    bladeRow(C, R, { x: -0.72 + i * 0.1125, n: Math.round(lerp(40, 58, f)), per: N(50),
      hub: lerp(0.36, 0.4, f), tip: lerp(0.56, 0.45, f), st0: 0.75, st1: 0.9, c0: 0.06, c1: 0.055,
      col: grad('#7cc4ff', '#b4f0ff', -0.72, 0.18), spin: 1.7, ax: -0.22 });
  }

  // Combustor: annular liner + flame volume + fuel nozzles
  const comb = { ax: 0.32 };
  revolve(C, R, { ...comb, pts: [[0.27, 0.53], [0.68, 0.5]], count: N(2600), col: '#ff9a4a', glow: 0.6 });
  revolve(C, R, { ...comb, pts: [[0.27, 0.39], [0.68, 0.4]], count: N(2000), col: '#ff9a4a', glow: 0.6 });
  for (let i = 0; i < N(4200); i++) {
    const x = lerp(0.29, 0.66, Math.pow(R(), 0.8));
    const r = lerp(0.41, 0.51, R());
    C.addPolar(x, r, R() * TAU, new THREE.Color('#ff7a2e').lerp(new THREE.Color('#ffd08a'), R()), 0, 0.32, 0, 1);
  }
  for (let j = 0; j < 18; j++) {
    const phi = (j / 18) * TAU;
    for (let k = 0; k < N(40); k++) {
      C.addPolar(0.28 + (R() - 0.5) * 0.02, 0.46 + (R() - 0.5) * 0.02, phi + (R() - 0.5) * 0.03,
        new THREE.Color('#fff0cc'), 0, 0.32, 0, 1);
    }
  }

  // HPT: 2 stages
  for (let i = 0; i < 2; i++) {
    bladeRow(C, R, { x: 0.76 + i * 0.09, n: 60, per: N(45), hub: 0.38, tip: 0.5, st0: -0.9, st1: -1.0,
      c0: 0.06, c1: 0.055, col: '#ff6b3d', spin: 1.7, ax: 0.66, glow: 0.25 });
  }
  // LPT: 5 stages
  for (let i = 0; i < 5; i++) {
    const f = i / 4;
    bladeRow(C, R, { x: 0.96 + i * 0.115, n: 70, per: N(45), hub: 0.37, tip: lerp(0.5, 0.57, f), st0: -0.85, st1: -1.0,
      c0: 0.065, c1: 0.07, col: grad('#ff8a4d', '#ffbe8a', 0.96, 1.42), spin: 1, ax: 1.0, glow: 0.1 });
  }

  // Exhaust plug (static)
  revolve(C, R, { pts: [[1.5, 0.33], [1.9, 0.25], [2.2, 0.14], [2.45, 0.0]],
    count: N(3600), col: '#6f9fdc', ax: 1.55, jitter: 0.004 });

  return C;
}

function buildFlow(D) {
  const R = mulberry32(11);
  const n = Math.round(14000 * D);
  const seed = new Float32Array(n * 4);
  const type = new Float32Array(n);
  const pos = new Float32Array(n * 3); // unused, but three needs a position attribute
  for (let i = 0; i < n; i++) {
    const u = R();
    type[i] = u < 0.42 ? 1 : u < 0.72 ? 2 : 3;
    seed[i * 4] = R(); seed[i * 4 + 1] = R(); seed[i * 4 + 2] = R(); seed[i * 4 + 3] = R();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('aType', new THREE.BufferAttribute(type, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);
  return g;
}

// Shared GLSL: pointer scatter in view space, measured in NDC.
const SCATTER = /* glsl */ `
  uniform vec2 uMouse;
  uniform float uMouseStrength;
  uniform float uAspect;
  vec4 scatter(vec4 mv, vec4 rnd) {
    vec4 clip = projectionMatrix * mv;
    vec2 ndc = clip.xy / clip.w;
    vec2 d = ndc - uMouse; d.x *= uAspect;
    float dist = length(d);
    float f = smoothstep(0.07, 0.0, dist) * uMouseStrength;
    vec2 dir = d / max(dist, 1e-4);
    mv.xy += dir * f * (0.05 + rnd.x * 0.12);
    mv.z += f * (rnd.y - 0.5) * 0.3;
    return mv;
  }
`;

const ENGINE_VERT = /* glsl */ `
  uniform float uRot;
  uniform float uExplode;
  uniform float uIntro;
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uHeat;
  attribute vec3 color;
  attribute float aSpin;
  attribute vec3 aExplode;
  attribute vec4 aRand;
  attribute float aGlow;
  varying vec3 vColor;
  varying float vAlpha;
  ${SCATTER}
  void main() {
    vec3 p = position;
    float a = uRot * aSpin;
    float c = cos(a), s = sin(a);
    p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
    p += aExplode * uExplode;
    float t = clamp((uIntro - aRand.w * 0.45) / 0.55, 0.0, 1.0);
    t = t * t * (3.0 - 2.0 * t);
    vec3 start = (aRand.xyz - 0.5) * vec3(16.0, 10.0, 10.0);
    p = mix(start, p, t);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    mv = scatter(mv, aRand);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (0.55 + aRand.z * 0.9) * uPixelRatio / -mv.z;
    float flicker = 0.75 + 0.25 * sin(uTime * 9.0 + aRand.x * 40.0);
    vColor = color * (1.0 + aGlow * uHeat * flicker * 1.2);
    vAlpha = mix(0.25, 1.0, t);
  }
`;

const FLOW_VERT = /* glsl */ `
  uniform float uFlow;
  uniform float uExplode;
  uniform float uIntro;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uHeat;
  attribute vec4 aSeed;
  attribute float aType;
  varying vec3 vColor;
  varying float vAlpha;
  ${SCATTER}
  void main() {
    float ph;
    float x, r, alpha;
    vec3 col;
    float phi = aSeed.z * 6.2831853;
    if (aType < 1.5) {               // core jet
      ph = fract(uFlow * 0.55 + aSeed.x);
      x = 2.0 + ph * 3.4 + uExplode * 1.6;
      r = (0.34 + ph * 0.55) * sqrt(aSeed.y);
      col = mix(vec3(1.0, 0.62, 0.32), vec3(0.35, 0.55, 1.0), smoothstep(0.0, 0.7, ph));
      alpha = (1.0 - ph) * (0.35 + 0.65 * uHeat);
      phi += ph * 1.5;
    } else if (aType < 2.5) {        // bypass jet
      ph = fract(uFlow * 0.4 + aSeed.x);
      x = 0.74 + ph * 3.8;
      r = mix(0.74, 1.05, ph) + (aSeed.y - 0.5) * mix(0.18, 0.35, ph);
      r = max(r, 0.5);
      col = vec3(0.42, 0.66, 1.0);
      alpha = (1.0 - ph) * 0.55;
    } else {                         // inlet stream
      ph = fract(uFlow * 0.3 + aSeed.x);
      x = -5.2 + ph * 3.05;
      float r0 = 0.25 + aSeed.y * 1.6;
      r = mix(r0, min(r0, 0.95), smoothstep(0.3, 1.0, ph));
      col = vec3(0.55, 0.75, 1.0);
      alpha = sin(ph * 3.14159) * 0.45;
    }
    vec3 p = vec3(x, r * cos(phi), r * sin(phi));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    mv = scatter(mv, aSeed);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (0.5 + aSeed.w) * uPixelRatio / -mv.z;
    vColor = col;
    vAlpha = alpha * (1.0 - uExplode) * smoothstep(0.7, 1.0, uIntro);
  }
`;

const FRAG = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.05, d);
    gl_FragColor = vec4(vColor, a * vAlpha * uOpacity);
  }
`;

// Label anchors: local-space point on the component (x, radius) + its explode offset.
export const STATIONS = [
  { id: 'fan', x: -1.58, r: 0.98, ax: -1.3, rad: 0, side: 1 },
  { id: 'lpc', x: -1.03, r: 0.58, ax: -0.62, rad: 0, side: -1 },
  { id: 'hpc', x: -0.27, r: 0.5, ax: -0.22, rad: 0, side: 1 },
  { id: 'comb', x: 0.48, r: 0.53, ax: 0.32, rad: 0, side: -1 },
  { id: 'turb', x: 1.1, r: 0.55, ax: 0.85, rad: 0, side: 1 },
  { id: 'nozzle', x: 2.0, r: 0.24, ax: 1.55, rad: 0, side: -1 },
  { id: 'nacelle', x: -0.6, r: 1.07, ax: -0.35, rad: 0.8, side: 1 },
];

export function createEngine(canvas, { mobile, reducedMotion }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  const pr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pr);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0.5, 7.2);
  camera.lookAt(0, 0, 0);

  const group = new THREE.Group();
  scene.add(group);

  const D = mobile ? 0.42 : 1;
  const cloud = buildEngine(D);
  const n = cloud.count;
  const rnd = new Float32Array(n * 4);
  const R = mulberry32(3);
  for (let i = 0; i < n * 4; i++) rnd[i] = R();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(cloud.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cloud.col, 3));
  geo.setAttribute('aSpin', new THREE.Float32BufferAttribute(cloud.spin, 1));
  geo.setAttribute('aExplode', new THREE.Float32BufferAttribute(cloud.expl, 3));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(cloud.glow, 1));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);

  const shared = {
    uMouse: { value: new THREE.Vector2(9, 9) },
    uMouseStrength: { value: 0 },
    uAspect: { value: 1 },
    uExplode: { value: 0 },
    uIntro: { value: reducedMotion ? 1 : 0 },
    uPixelRatio: { value: pr },
    uOpacity: { value: 1 },
    uHeat: { value: 0.5 },
  };
  const engineMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uRot: { value: 0 }, uTime: { value: 0 }, uSize: { value: mobile ? 16 : 13 } },
    vertexShader: ENGINE_VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const flowMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uFlow: { value: 0 }, uSize: { value: mobile ? 22 : 18 } },
    vertexShader: FLOW_VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  group.add(new THREE.Points(geo, engineMat));
  group.add(new THREE.Points(buildFlow(D), flowMat));

  // --- state
  const state = {
    throttle: 0.3, rot: 0, flow: 0, time: 0,
    mouse: new THREE.Vector2(9, 9), mouseTarget: new THREE.Vector2(9, 9), strength: 0,
    parallax: new THREE.Vector2(), parallaxTarget: new THREE.Vector2(),
    explode: 0, explodeTarget: 0, opacity: 1, opacityTarget: 1, layout: 0, layoutTarget: 0,
    introStart: performance.now(), visible: true,
  };

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    shared.uAspect.value = w / h;
  }
  resize();
  window.addEventListener('resize', resize);

  let last = null;
  window.addEventListener('pointermove', (e) => {
    const x = (e.clientX / window.innerWidth) * 2 - 1;
    const y = -(e.clientY / window.innerHeight) * 2 + 1;
    if (last) {
      const v = Math.hypot(x - last.x, y - last.y);
      state.strength = Math.min(1.0, state.strength + v * (reducedMotion ? 2 : 6));
    } else {
      state.mouse.set(x, y);
    }
    state.mouseTarget.set(x, y);
    state.parallaxTarget.set(x, y);
    last = { x, y };
  }, { passive: true });
  document.addEventListener('pointerleave', () => { last = null; });

  // Layout presets: 0 = hero (engine right), 1 = anatomy (centred, side-on).
  const L = mobile
    ? [
        { x: 0.0, y: 0.95, z: -0.6, rx: 0.22, ry: -0.75, rz: 0.0, s: 0.62 },
        { x: 0.0, y: -0.1, z: 0.0, rx: 0.12, ry: -0.18, rz: 0.0, s: 0.4 }, // landscape; s is replaced by an aspect fit
      ]
    : [
        { x: 1.55, y: -0.15, z: 0, rx: 0.2, ry: -0.6, rz: 0.0, s: 1.0 },
        { x: 0.0, y: -0.5, z: 0, rx: 0.12, ry: -0.18, rz: 0.0, s: 0.68 },
      ];

  // Hero pose on desktop: the engine starts just right of the hero text and shrinks only if the
  // space left is too narrow. Extents are for scale 1: 2.4 units from its centre to the intake
  // edge, 1.7 to the last turbine stage (the exhaust may run off the screen).
  const hero = { x: L[0].x, s: L[0].s };
  function placeHero() {
    if (mobile) return;
    const range = document.createRange();
    const right = Math.max(...[...document.querySelectorAll('.hero__name .line, .highlights b, .highlights span')].map((el) => {
      range.selectNodeContents(el);
      return range.getBoundingClientRect().right;
    }));
    const halfW = Math.tan((camera.fov * Math.PI) / 360) * camera.position.length() * camera.aspect;
    const left = (((right + 32) / window.innerWidth) * 2 - 1) * halfW;
    hero.s = Math.min(1, Math.max(0.45, (halfW - left) / 4.1));
    hero.x = Math.max(L[0].x, left + 2.4 * hero.s);
  }
  placeHero();
  window.addEventListener('resize', placeHero);
  document.fonts.ready.then(placeHero);

  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

  function projectStations() {
    const e = state.explode;
    const w = window.innerWidth, h = window.innerHeight;
    return STATIONS.map((st) => {
      const r = (st.r + st.rad * e) * st.side;
      tmp.set(st.x + st.ax * e, r, 0);
      tmp2.set(st.x + st.ax * e, 0, 0);
      group.localToWorld(tmp); group.localToWorld(tmp2);
      tmp.project(camera); tmp2.project(camera);
      const ax = (tmp.x * 0.5 + 0.5) * w, ay = (-tmp.y * 0.5 + 0.5) * h;
      const cx = (tmp2.x * 0.5 + 0.5) * w, cy = (-tmp2.y * 0.5 + 0.5) * h;
      let dx = ax - cx, dy = ay - cy;
      const len = Math.hypot(dx, dy) || 1;
      return { id: st.id, x: ax, y: ay, dx: dx / len, dy: dy / len };
    });
  }

  let prev = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    state.time += dt;

    const intro = reducedMotion ? 1 : clamp01((now - state.introStart) / 2600);
    shared.uIntro.value = intro;

    // Spool: fan speed follows throttle, ramped in during the intro.
    const spool = intro * intro;
    const omega = (reducedMotion ? 0.15 : 0.25 + state.throttle * 5.5) * spool;
    state.rot += omega * dt;
    state.flow += (0.25 + state.throttle * 1.4) * dt * spool;
    shared.uHeat.value = 0.25 + state.throttle * 0.9;

    const k = 1 - Math.exp(-dt * 6);
    state.mouse.lerp(state.mouseTarget, 1 - Math.exp(-dt * 14));
    state.strength *= Math.exp(-dt * 1.8);
    state.parallax.lerp(state.parallaxTarget, 1 - Math.exp(-dt * 2.5));
    state.explode += (state.explodeTarget - state.explode) * k;
    state.opacity += (state.opacityTarget - state.opacity) * k;
    state.layout += (state.layoutTarget - state.layout) * k;

    shared.uMouse.value.copy(state.mouse);
    shared.uMouseStrength.value = state.strength;
    shared.uExplode.value = state.explode;
    shared.uOpacity.value = state.opacity;
    engineMat.uniforms.uRot.value = state.rot;
    engineMat.uniforms.uTime.value = state.time;
    flowMat.uniforms.uFlow.value = state.flow;

    const t = state.layout, a = L[0], b = L[1];
    const sway = reducedMotion ? 0 : Math.sin(state.time * 0.25) * 0.06;
    // Shrink to fit narrower-than-widescreen windows (the exploded engine is ~8 units long).
    const fit = mobile ? 1 : Math.min(1, Math.max(0.5, camera.aspect / 1.9));
    // Phones: size the exploded engine (~7.8 units long) to the screen width.
    const bS = mobile ? Math.min(0.5, camera.aspect * 0.56) : b.s * fit;
    group.position.set(lerp(hero.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t));
    group.rotation.set(
      lerp(a.rx, b.rx, t) - state.parallax.y * 0.08,
      lerp(a.ry, b.ry, t) + sway + state.parallax.x * 0.12,
      lerp(a.rz, b.rz, t)
    );
    group.scale.setScalar(lerp(hero.s, bS, t));
    group.updateMatrixWorld();

    if (state.opacity > 0.005) renderer.render(scene, camera);
    else renderer.clear();

    if (api.onFrame) api.onFrame(intro);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  const api = {
    particleCount: n,
    onFrame: null,
    setThrottle(v) { state.throttle = clamp01(v); },
    getThrottle() { return state.throttle; },
    setTargets({ explode, opacity, layout }) {
      if (explode !== undefined) state.explodeTarget = explode;
      if (opacity !== undefined) state.opacityTarget = opacity;
      if (layout !== undefined) state.layoutTarget = layout;
    },
    get explode() { return state.explode; },
    projectStations,
  };
  return api;
}
