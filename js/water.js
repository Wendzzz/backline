import * as THREE from 'three';
import { VERT, FRAG_BEAD } from './shaders.js';

// Rain lands on the upper surfaces, pulls into beads, then runs off downhill
// along the real loft surface until it drops past the widest point of the body.
const COUNT = 900, DROPS = 240;

export function createWater(car, surface, U) {
  const geo = new THREE.SphereGeometry(1, 12, 8).scale(1, 0.55, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG_BEAD, transparent: true, depthWrite: false,
    uniforms: { ...U, uMirror: { value: 0 } },
  });
  const beads = new THREE.InstancedMesh(geo, mat, COUNT);
  beads.frustumCulled = false;
  beads.count = 0;
  car.add(beads);

  const rainPos = new Float32Array(DROPS * 6);
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.5, 0.56, 0.62), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  car.add(rain);
  const drops = Array.from({ length: DROPS }, () => ({ x: 0, z: 0, y: -1, v: 0 }));

  const b = Array.from({ length: COUNT }, () => ({ u: 0, v: 0, r: 0, born: 1e9, release: 0, sp: 0, k: 0, dead: true }));
  const p = [0, 0, 0], n = [0, 0, 0], a = [0, 0, 0], c = [0, 0, 0];
  const up = new THREE.Vector3(0, 1, 0), nv = new THREE.Vector3(), dummy = new THREE.Object3D();
  let burstAt = -1e9, raining = 0;

  function burst(t) {
    burstAt = t;
    for (const d of b) {
      const x = -2.05 + Math.random() * 4.15;
      d.u = surface.xToU(x);
      d.v = surface.sToV(3.7 + Math.pow(Math.random(), 0.8) * 3.3, Math.random() < 0.5 ? 1 : -1);
      d.r = 0.008 + Math.pow(Math.random(), 2.0) * 0.02;
      d.born = t + 0.25 + Math.random() * 2.0;
      d.release = d.born + 1.3 + Math.random() * 2.6;
      d.sp = 0; d.k = 1; d.dead = false;
    }
  }

  function update(t, dt, active) {
    const since = t - burstAt;
    raining += ((active && since < 2.4 ? 1 : 0) - raining) * Math.min(1, dt * 6);
    rainMat.opacity = raining * 0.5;
    rain.visible = raining > 0.01;
    if (rain.visible) {
      for (let i = 0; i < DROPS; i++) {
        const d = drops[i];
        if (d.y < 0.1) { d.x = -2.3 + Math.random() * 4.6; d.z = -1.0 + Math.random() * 2.0; d.y = 2.2 + Math.random() * 1.6; d.v = 7 + Math.random() * 3; }
        d.y -= d.v * dt;
        const o = i * 6;
        rainPos[o] = d.x; rainPos[o + 1] = d.y; rainPos[o + 2] = d.z;
        rainPos[o + 3] = d.x; rainPos[o + 4] = d.y + 0.16; rainPos[o + 5] = d.z;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }

    let live = 0;
    for (let i = 0; i < COUNT; i++) {
      const d = b[i];
      if (d.dead || t < d.born) continue;
      let scale = d.r * Math.min(1, (t - d.born) / 0.14);
      if (t > d.release) {
        surface.P(d.u + 0.5, d.v, a); surface.P(d.u - 0.5, d.v, c);
        const ux = a[0] - c[0], uy = a[1] - c[1], uz = a[2] - c[2];
        surface.P(d.u, d.v + 0.5, a); surface.P(d.u, d.v - 0.5, c);
        const vx = a[0] - c[0], vy = a[1] - c[1], vz = a[2] - c[2];
        d.sp = Math.min(d.sp + dt * 2.2, 1.5);
        d.u -= d.sp * dt * uy / (ux * ux + uy * uy + uz * uz + 1e-6);
        d.v -= d.sp * dt * vy / (vx * vx + vy * vy + vz * vz + 1e-6);
        const s7 = surface.vToS7(d.v);
        const gone = s7 < 2.9 || d.u < 2 || d.u > surface.NS - 2 || t > d.release + 3.6;
        if (gone) d.k -= dt * 7;
        if (d.k <= 0) { d.dead = true; continue; }
        scale *= d.k;
      }
      surface.P(d.u, d.v, p); surface.N(d.u, d.v, n);
      nv.set(n[0], n[1], n[2]).normalize();
      dummy.position.set(p[0], p[1], p[2]);
      dummy.quaternion.setFromUnitVectors(up, nv);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      beads.setMatrixAt(live++, dummy.matrix);
    }
    beads.count = live;
    beads.visible = live > 0;
    if (live) beads.instanceMatrix.needsUpdate = true;
    return { raining, live };
  }

  return { burst, update, get lastBurst() { return burstAt; } };
}
