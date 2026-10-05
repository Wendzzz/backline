import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VERT, FRAG_BODY, FRAG_GENERIC } from './shaders.js';

// A rear-engined coupé, lofted from a handful of profile curves.
// x runs along the car (nose at +x), y is up, z is across.
const XF = 2.27, XR = -2.27;
const YB = 0.165;
export const AXLE_F = 1.24, AXLE_R = -1.21, WHEEL_R = 0.345;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function spline(pts) {
  const n = pts.length;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const m = xs.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    return (ys[b] - ys[a]) / (xs[b] - xs[a]);
  });
  return x => {
    x = clamp(x, xs[0], xs[n - 1]);
    let k = 0;
    while (k < n - 2 && x > xs[k + 1]) k++;
    const h = xs[k + 1] - xs[k], t = (x - xs[k]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k]
         + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
  };
}

// centre-line: hood, screen, roof, the long fall to the tail
const yTop = spline([[-2.27, 0.855], [-2.05, 0.905], [-1.7, 0.99], [-1.3, 1.095], [-0.9, 1.19], [-0.5, 1.265], [-0.1, 1.3],
  [0.15, 1.275], [0.4, 1.17], [0.62, 1.05], [0.85, 0.925], [1.24, 0.82], [1.6, 0.74], [1.95, 0.665], [2.27, 0.6]]);
// fender crest / beltline
const ySh = spline([[-2.27, 0.84], [-2.0, 0.875], [-1.6, 0.925], [-1.21, 0.95], [-0.8, 0.935], [-0.3, 0.915], [0.3, 0.905],
  [0.85, 0.915], [1.24, 0.875], [1.6, 0.82], [1.9, 0.74], [2.27, 0.6]]);
const wMax = spline([[-2.27, 0.9], [-1.9, 0.935], [-1.21, 0.955], [-0.3, 0.9], [0.5, 0.895], [1.24, 0.915], [2.27, 0.86]]);
const wShF = spline([[-2.27, 0.85], [-1.2, 0.88], [-0.6, 0.93], [0.4, 0.93], [0.9, 0.86], [1.5, 0.78], [2.27, 0.75]]);
const zBelt = spline([[-2.27, 0.46], [-1.9, 0.5], [-1.4, 0.58], [-0.9, 0.68], [-0.4, 0.74], [0.3, 0.755], [0.8, 0.74], [1.5, 0.55], [2.27, 0.5]]);
const dBelt = spline([[-2.27, 0.01], [-1.2, 0.02], [0.4, 0.02], [0.75, 0.0], [1.0, -0.012], [2.27, -0.01]]);
const zRoof = spline([[-2.27, 0.38], [-1.9, 0.4], [-1.4, 0.45], [-0.9, 0.52], [-0.3, 0.57], [0.1, 0.6], [0.45, 0.64], [0.8, 0.68], [1.1, 0.5], [1.6, 0.4], [2.27, 0.36]]);
const dRoof = spline([[-2.27, 0.01], [-1.9, 0.02], [-1.4, 0.04], [-0.9, 0.05], [-0.3, 0.055], [0.1, 0.05], [0.45, 0.03], [0.8, 0.0], [1.1, -0.01], [2.27, 0.0]]);

const endF = (x, L, p) => { const t = clamp((x - (XF - L)) / L, 0, 1); return Math.pow(1 - Math.pow(t, p), 1 / p); };
const endR = (x, L, p) => { const t = clamp(((XR + L) - x) / L, 0, 1); return Math.pow(1 - Math.pow(t, p), 1 / p); };

function sectionCtrl(x) {
  const eW = endF(x, 0.6, 3.0) * endR(x, 0.6, 3.0);
  const eH = endF(x, 0.28, 2.8) * endR(x, 0.3, 3.2);
  const yc = 0.6 + (0.47 - 0.6) * (x - XR) / (XF - XR);
  const w = wMax(x) * eW, ysh = ySh(x), ytop = yTop(x);
  const c = [
    [0, YB],
    [0.76 * w, YB],
    [0.965 * w, YB + 0.085],
    [w, YB + 0.52 * (ysh - YB)],
    [wShF(x) * w, ysh],
    [zBelt(x) * eW, ysh + dBelt(x)],
    [zRoof(x) * eW, ytop - dRoof(x)],
    [0, ytop],
  ];
  for (const p of c) p[1] = yc + (p[1] - yc) * eH;
  return c;
}

// centripetal Catmull-Rom through the control polygon, mirrored across z = 0
function sectionPoint(c, s, out) {
  const f = clamp(s, 0, 1) * 7;
  const k = Math.min(6, Math.floor(f)), t = f - k;
  const P = i => i < 0 ? [-c[1][0], c[1][1]] : i > 7 ? [-c[6][0], c[6][1]] : c[i];
  const p0 = P(k - 1), p1 = P(k), p2 = P(k + 1), p3 = P(k + 2);
  const dt = (a, b) => Math.max(1e-4, Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5));
  const t0 = 0, t1 = t0 + dt(p0, p1), t2 = t1 + dt(p1, p2), t3 = t2 + dt(p2, p3);
  const u = t1 + (t2 - t1) * t;
  for (let d = 0; d < 2; d++) {
    const A1 = (t1 - u) / (t1 - t0) * p0[d] + (u - t0) / (t1 - t0) * p1[d];
    const A2 = (t2 - u) / (t2 - t1) * p1[d] + (u - t1) / (t2 - t1) * p2[d];
    const A3 = (t3 - u) / (t3 - t2) * p2[d] + (u - t2) / (t3 - t2) * p3[d];
    const B1 = (t2 - u) / (t2 - t0) * A1 + (u - t0) / (t2 - t0) * A2;
    const B2 = (t3 - u) / (t3 - t1) * A2 + (u - t1) / (t3 - t1) * A3;
    out[d] = (t2 - u) / (t2 - t1) * B1 + (u - t1) / (t2 - t1) * B2;
  }
  return out;
}

function buildLoft(NS, M) {
  const NR = 2 * M + 1;
  const pos = new Float32Array((NS + 1) * NR * 3);
  const nor = new Float32Array((NS + 1) * NR * 3);
  const aS = new Float32Array((NS + 1) * NR);
  const xs = new Float32Array(NS + 1);
  const tmp = [0, 0];
  for (let i = 0; i <= NS; i++) {
    const u = i / NS;
    const x = XR + (XF - XR) * (0.3 * u + 0.7 * (0.5 - 0.5 * Math.cos(Math.PI * u)));
    xs[i] = x;
    const c = sectionCtrl(x);
    for (let j = 0; j < NR; j++) {
      const s = j <= M ? j / M : (2 * M - j) / M;
      sectionPoint(c, s, tmp);
      const o = (i * NR + j) * 3;
      pos[o] = x; pos[o + 1] = tmp[1]; pos[o + 2] = j <= M ? tmp[0] : -tmp[0];
      aS[i * NR + j] = s;
    }
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  const at = (i, j, v) => v.fromArray(pos, (i * NR + j) * 3);
  for (let i = 0; i <= NS; i++) {
    for (let j = 0; j < NR; j++) {
      const o = (i * NR + j) * 3;
      if (i === 0 || i === NS) { nor[o] = i === 0 ? -1 : 1; nor[o + 1] = 0; nor[o + 2] = 0; continue; }
      at(i + 1, j, a).sub(at(i - 1, j, b));
      const j0 = j === 0 ? NR - 2 : j - 1, j1 = j === NR - 1 ? 1 : j + 1;
      at(i, j1, n).sub(at(i, j0, b));
      n.cross(a);
      // orient away from the car's spine
      const cy = 0.6;
      if (n.x * 0 + n.y * (pos[o + 1] - cy) + n.z * pos[o + 2] < 0) n.negate();
      n.normalize();
      nor[o] = n.x; nor[o + 1] = n.y; nor[o + 2] = n.z;
    }
  }
  const idx = [];
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NR - 1; j++) {
      const p = i * NR + j, q = (i + 1) * NR + j;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
  geo.setIndex(idx);
  // make sure "front" is the outside
  const i = (NS >> 1), j = M >> 1, p = i * NR + j, q = (i + 1) * NR + j;
  at(0, 0, a); // unused warm-up
  const v0 = new THREE.Vector3().fromArray(pos, p * 3), v1 = new THREE.Vector3().fromArray(pos, (p + 1) * 3), v2 = new THREE.Vector3().fromArray(pos, q * 3);
  const fn = v1.sub(v0).cross(v2.sub(v0));
  if (fn.dot(new THREE.Vector3().fromArray(nor, p * 3)) < 0) {
    const arr = geo.index.array;
    for (let k = 0; k < arr.length; k += 3) { const t = arr[k + 1]; arr[k + 1] = arr[k + 2]; arr[k + 2] = t; }
  }
  geo.computeBoundingSphere();
  return { geo, grid: { pos, nor, xs, NS, NR, M } };
}

// ---- surface lookups on the loft grid (used by water beads and callouts)
export function makeSurface(grid) {
  const { pos, nor, xs, NS, NR, M } = grid;
  const lerp3 = (arr, u, v, out) => {
    u = clamp(u, 0, NS - 1e-4); v = clamp(v, 0, NR - 1 - 1e-4);
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const o00 = (i * NR + j) * 3, o01 = o00 + 3, o10 = ((i + 1) * NR + j) * 3, o11 = o10 + 3;
    for (let d = 0; d < 3; d++) {
      out[d] = (arr[o00 + d] * (1 - fv) + arr[o01 + d] * fv) * (1 - fu) + (arr[o10 + d] * (1 - fv) + arr[o11 + d] * fv) * fu;
    }
    return out;
  };
  const xToU = x => {
    let lo = 0, hi = NS;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] > x) hi = mid; else lo = mid; }
    return lo + (x - xs[lo]) / (xs[hi] - xs[lo]);
  };
  return {
    NS, NR, M,
    P: (u, v, out) => lerp3(pos, u, v, out),
    N: (u, v, out) => lerp3(nor, u, v, out),
    xToU,
    sToV: (s7, side) => side > 0 ? s7 / 7 * M : 2 * M - s7 / 7 * M,
    vToS7: v => (v <= M ? v / M : (2 * M - v) / M) * 7,
  };
}

function wheelParts(width) {
  const hw = width / 2, face = hw * 0.8;
  const prof = new THREE.SplineCurve([[0.262, -hw], [0.3, -hw * 1.02], [0.33, -hw * 0.94], [0.345, -hw * 0.68], [0.347, 0],
    [0.345, hw * 0.68], [0.33, hw * 0.94], [0.3, hw * 1.02], [0.262, hw]].map(p => new THREE.Vector2(p[0], p[1])));
  const tire = new THREE.LatheGeometry(prof.getPoints(36), 72).rotateX(Math.PI / 2);
  const barrel = new THREE.CylinderGeometry(0.262, 0.262, width * 0.92, 56, 1, true).rotateX(Math.PI / 2);

  const alloy = [];
  alloy.push(new THREE.RingGeometry(0.236, 0.266, 72).translate(0, 0, face));
  alloy.push(new THREE.TorusGeometry(0.262, 0.007, 8, 72).translate(0, 0, face));
  for (let i = 0; i < 5; i++) {
    for (const off of [-0.13, 0.13]) {
      const g = new THREE.BoxGeometry(0.2, 0.021, 0.026).translate(0.148, 0, 0);
      g.rotateY(0.12).rotateZ(i / 5 * Math.PI * 2 + off).translate(0, 0, face - 0.03);
      alloy.push(g);
    }
  }
  alloy.push(new THREE.CylinderGeometry(0.058, 0.074, 0.045, 36).rotateX(Math.PI / 2).translate(0, 0, face - 0.038));
  const rim = mergeGeometries(alloy.map(g => g.toNonIndexed ? g.toNonIndexed() : g));
  const cap = new THREE.CircleGeometry(0.032, 28).translate(0, 0, face - 0.014);
  const disc = new THREE.CylinderGeometry(0.2, 0.2, 0.024, 56).rotateX(Math.PI / 2).translate(0, 0, face - 0.1);
  const caliper = new THREE.BoxGeometry(0.07, 0.15, 0.06).translate(-0.17, 0.03, face - 0.085);
  return { tire, barrel, rim, cap, disc, caliper };
}

export function createCar(U) {
  const loft = buildLoft(240, 70);
  const proxyLoft = buildLoft(64, 14);
  const surface = makeSurface(loft.grid);

  const generic = (mirror, base, rough, metal, coat = 0, side = THREE.FrontSide) => new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG_GENERIC, side,
    uniforms: {
      ...U, uMirror: { value: mirror },
      uBase: { value: new THREE.Color().setRGB(base[0], base[1], base[2]) },
      uEmis: { value: new THREE.Color(0, 0, 0) },
      uRough: { value: rough }, uMetal: { value: metal }, uCoat: { value: coat },
    },
  });

  const mirrorGeo = new THREE.SphereGeometry(1, 28, 20).scale(0.105, 0.06, 0.085);
  const stalkGeo = new THREE.BoxGeometry(0.03, 0.025, 0.11);
  const pipeGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.14, 28, 1, true).rotateZ(Math.PI / 2);
  const wf = wheelParts(0.245), wr = wheelParts(0.305);

  const steerables = [];

  function build(mirror) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(loft.geo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG_BODY, side: THREE.DoubleSide, defines: { BODY: 1 },
      uniforms: { ...U, uMirror: { value: mirror } },
    }));
    g.add(body);

    const m = {
      tire: generic(mirror, [0.012, 0.012, 0.013], 0.75, 0, 0, THREE.DoubleSide),
      barrel: generic(mirror, [0.03, 0.03, 0.032], 0.5, 1, 0, THREE.DoubleSide),
      rim: generic(mirror, [0.42, 0.42, 0.44], 0.28, 1, 0, THREE.DoubleSide),
      cap: generic(mirror, [0.02, 0.02, 0.02], 0.3, 0, 1),
      disc: generic(mirror, [0.25, 0.25, 0.26], 0.45, 1),
      caliper: generic(mirror, [0.75, 0.52, 0.02], 0.4, 0, 1),
      dark: generic(mirror, [0.01, 0.01, 0.011], 0.5, 0),
      chrome: generic(mirror, [0.5, 0.5, 0.52], 0.2, 1, 0, THREE.DoubleSide),
      paint: generic(mirror, [0.012, 0.012, 0.014], 0.42, 0.55, 1),
    };
    // the mirror caps follow the wrap colour once the film has passed them
    m.paint.uniforms.uBase = U.uCapCol;

    const addWheel = (parts, x, zc, side) => {
      const w = new THREE.Group();
      for (const k of ['tire', 'barrel', 'rim', 'cap', 'disc', 'caliper']) w.add(new THREE.Mesh(parts[k], m[k]));
      w.position.set(x, WHEEL_R, side * zc);
      w.userData.base = side > 0 ? 0 : Math.PI;
      w.rotation.y = w.userData.base;
      g.add(w);
      return w;
    };
    steerables.push(addWheel(wf, AXLE_F, 0.782, 1), addWheel(wf, AXLE_F, 0.782, -1));
    addWheel(wr, AXLE_R, 0.79, 1); addWheel(wr, AXLE_R, 0.79, -1);

    for (const side of [1, -1]) {
      const cap = new THREE.Mesh(mirrorGeo, m.paint);
      cap.position.set(0.6, 0.965, side * 0.945);
      const stalk = new THREE.Mesh(stalkGeo, m.dark);
      stalk.position.set(0.6, 0.93, side * 0.86);
      const pipe = new THREE.Mesh(pipeGeo, m.chrome);
      pipe.position.set(-2.2, 0.335, side * 0.3);
      g.add(cap, stalk, pipe);
    }
    return g;
  }

  const car = build(0);
  const reflection = build(1);
  reflection.scale.y = -1;

  const proxy = new THREE.Mesh(proxyLoft.geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  proxy.visible = false;
  car.add(proxy);

  return {
    car, reflection, proxy, surface,
    setSteer(a) { for (const w of steerables) w.rotation.y = w.userData.base + a; },
  };
}
