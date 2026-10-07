// GLSL for the Backline studio. Everything is lit by an analytic light rig
// (ceiling softbox, two wall strips, a travelling gantry line and a hand lamp
// that follows the cursor) so reflections stay parallax-correct as the car turns.

export const VERT = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
varying vec3 vObj;
#ifdef BODY
attribute float aS;
varying float vS;
#endif
void main(){
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
  m = modelMatrix * instanceMatrix;
  #endif
  vec4 w = m * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(m) * normal);
  vObj = position;
  #ifdef BODY
  vS = aS;
  #endif
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const RIG = /* glsl */ `
uniform float uKey, uSide, uAmb, uStripeX, uStripeI, uTime, uCurI, uMirror;
uniform vec3 uCur;
varying vec3 vW;
varying vec3 vN;
varying vec3 vObj;

const vec3 KEYC = vec3(1.0, 0.985, 0.96);
const vec3 SIDEC = vec3(0.94, 0.97, 1.0);
const vec3 LAMPC = vec3(1.0, 0.95, 0.88);
const vec3 STRIPEC = vec3(1.0, 0.94, 0.88);

float box(vec2 p, vec2 h, float s){
  vec2 d = abs(p) - h;
  return (1.0 - smoothstep(-s, s, d.x)) * (1.0 - smoothstep(-s, s, d.y));
}

// Radiance arriving along R at P from the studio rig.
vec3 studio(vec3 P, vec3 R, float rough){
  vec3 c = vec3(0.0);
  float s0 = 0.035 + rough * 3.0;
  if (R.y > 1e-3) {
    float t = (3.4 - P.y) / R.y;
    vec3 h = P + R * t;
    float s = s0 * (1.0 + t * 0.12);
    c += KEYC * box(h.xz - vec2(0.0, 0.3), vec2(3.7, 0.85), s) * uKey * 11.0;
    float g = (1.0 - smoothstep(0.03, 0.07 + s * 0.2, abs(h.x - uStripeX))) * (1.0 - smoothstep(5.0, 5.6, abs(h.z)));
    c += STRIPEC * g * uStripeI * 40.0 / (1.0 + rough * 10.0);
  }
  if (abs(R.z) > 1e-3) {
    float sz = sign(R.z);
    float t = (sz * 5.6 - P.z) / R.z;
    vec3 h = P + R * t;
    float s = s0 * (1.0 + t * 0.12);
    c += SIDEC * box(h.xy - vec2(0.0, 1.55), vec2(7.0, 0.42), s) * uSide * (sz > 0.0 ? 9.0 : 4.5);
    if (sz < 0.0) {
      float g = (1.0 - smoothstep(0.03, 0.07 + s * 0.2, abs(h.x - uStripeX))) * step(0.0, h.y) * (1.0 - smoothstep(3.3, 3.5, h.y));
      c += STRIPEC * g * uStripeI * 40.0 / (1.0 + rough * 10.0);
    }
  }
  c += vec3(0.018, 0.02, 0.024) * (0.35 + 0.65 * smoothstep(-0.4, 1.0, R.y)) * uAmb;
  return c;
}

// Hand lamp: x = diffuse, y = mirror image of the lamp disc.
vec2 lamp(vec3 P, vec3 N, vec3 R, float rough){
  vec3 L = uCur - P;
  float d = length(L);
  float att = 1.0 / (1.0 + d * d * 1.4);
  float dif = max(dot(N, L / d), 0.0) * att;
  float along = dot(L, R);
  float dr = length(L - R * along);
  float rad = 0.15 + rough * 1.3;
  float f = step(0.0, along);
  float sp = (1.0 - smoothstep(rad * 0.5, rad, dr)) * f / (1.0 + rough * 8.0);
  sp += exp(-dr * dr / (rad * rad * 7.0)) * 0.1 * f;
  return vec2(dif, sp) * uCurI;
}

vec3 irradiance(vec3 N, float lampDif){
  float up = N.y * 0.5 + 0.5;
  return KEYC * uKey * up * up * 1.15
       + SIDEC * uSide * 0.3 * (abs(N.z) * 0.7 + 0.15)
       + vec3(0.02, 0.022, 0.026) * uAmb
       + LAMPC * lampDif * 3.2;
}

vec3 shade(vec3 P, vec3 N, vec3 V, vec3 base, float rough, float metal, float coat, float coatR){
  float NdV = clamp(dot(N, V), 0.0, 1.0);
  vec3 R = reflect(-V, N);
  float fr = pow(1.0 - NdV, 5.0);
  vec2 lp = lamp(P, N, R, rough);
  vec3 F0 = mix(vec3(0.04), base, metal);
  vec3 F = F0 + (1.0 - F0) * fr;
  vec3 col = base * (1.0 - metal) * irradiance(N, lp.x);
  col += (studio(P, R, rough) + LAMPC * lp.y * 11.0) * F / (1.0 + rough * 5.0);
  if (coat > 0.0) {
    vec2 lc = lamp(P, N, R, coatR);
    float Fc = (0.04 + 0.96 * fr) * coat;
    col = col * (1.0 - Fc) + (studio(P, R, coatR) + LAMPC * lc.y * 11.0) * Fc;
  }
  return col;
}

// Resolve world-space P/N/V; reflections are shaded as the real car seen from under the floor.
void frame(out vec3 P, out vec3 N, out vec3 V){
  P = vW; N = normalize(vN);
  vec3 C = cameraPosition;
  if (uMirror > 0.5) { P.y = -P.y; N.y = -N.y; C.y = -C.y; }
  V = normalize(C - P);
}
`;

// One bad pixel (NaN or a runaway highlight) is smeared across the whole frame by the bloom
// blur and shows up as a full-screen blink, so every shader sanitises its output first.
const TAIL = /* glsl */ `
  if (any(isnan(gl_FragColor.rgb)) || any(isinf(gl_FragColor.rgb))) gl_FragColor.rgb = vec3(0.0);
  gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0.0, 48.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

export const FRAG_GENERIC = /* glsl */ `
${RIG}
uniform vec3 uBase, uEmis;
uniform float uRough, uMetal, uCoat;
void main(){
  vec3 P, N, V; frame(P, N, V);
  if (!gl_FrontFacing) N = -N;
  vec3 col = shade(P, N, V, uBase, uRough, uMetal, uCoat, 0.03) + uEmis;
  gl_FragColor = vec4(col, 1.0);
  ${TAIL}
}
`;

export const FRAG_BODY = /* glsl */ `
${RIG}
uniform vec3 uColA, uColB, uCarX;
uniform float uWrap, uSatin, uPpf, uDamage, uSplit, uDRL, uTail;
uniform vec2 uRes;
uniform vec4 uRip[4];
varying float vS;

float aa(float d){ float w = fwidth(d) + 1e-5; return smoothstep(-w, w, d); }
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

float hexEdge(vec2 p){
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(p, r) - h;
  vec2 b = mod(p - h, r) - h;
  vec2 g = abs(dot(a, a) < dot(b, b) ? a : b);
  float d = max(dot(g, normalize(r)), g.x);
  return smoothstep(0.43, 0.5, d);
}

// Wash-marring: short random grooves that only light up when they sit square to a light.
float swirls(vec2 uv, vec3 P, vec3 N, vec3 V, vec3 t1, vec3 t2, out float deep){
  vec3 Ll = uCur - P;
  float dl = length(Ll);
  vec3 Hl = Ll / max(dl, 1e-4) + V;
  Hl /= max(length(Hl), 1e-4);
  vec3 Hk = normalize(vec3(0.0, 3.4, 0.3) - P) + V;
  Hk /= max(length(Hk), 1e-4);
  float wl = uCurI * 3.0 / (1.0 + dl * dl * 1.5) * pow(max(dot(N, Hl), 0.0), 6.0);
  float wk = uKey * 0.6 * pow(max(dot(N, Hk), 0.0), 10.0);
  float acc = 0.0;
  for (int i = 0; i < 3; i++) {
    float sc = 42.0 * pow(1.9, float(i));
    vec2 q = uv * sc + float(i) * 17.3;
    vec2 id = floor(q);
    vec2 f = fract(q) - 0.5;
    float a = h21(id) * 3.14159;
    vec2 d = vec2(cos(a), sin(a));
    float dist = abs(dot(f, vec2(-d.y, d.x)) - (h21(id + 3.7) - 0.5) * 0.6);
    float w = length(fwidth(q));
    float m = (1.0 - smoothstep(0.0, 0.03 + w, dist)) * (0.03 / (0.03 + w)) * step(0.2, h21(id + 9.1));
    vec3 T = normalize(t1 * d.x + t2 * d.y);
    float tl = dot(T, Hl), tk = dot(T, Hk);
    acc += m * (exp(-tl * tl * 220.0) * wl + exp(-tk * tk * 220.0) * wk);
  }
  // a few long keyed-in scratches
  vec2 q = uv * 2.6 + 4.1;
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  float a = (h21(id) - 0.5) * 0.9;
  vec2 d = vec2(cos(a), sin(a));
  float dist = abs(dot(f, vec2(-d.y, d.x)) - (h21(id + 1.3) - 0.5) * 0.5);
  float w = length(fwidth(q));
  float m = (1.0 - smoothstep(0.0, 0.004 + w, dist)) * (0.006 / (0.004 + w)) * step(0.45, h21(id + 5.5));
  m *= smoothstep(0.5, 0.35, abs(dot(f, d)));
  vec3 T = normalize(t1 * d.x + t2 * d.y);
  float tl = dot(T, Hl);
  deep = clamp(m, 0.0, 1.0);
  acc += deep * exp(-tl * tl * 60.0) * wl * 2.0;
  return acc;
}

void main(){
  // wheel arches
  float ra = min(length(vObj.xy - vec2(1.24, 0.345)), length(vObj.xy - vec2(-1.21, 0.345)));
  float outer = step(0.5, abs(vObj.z));
  if (outer > 0.5 && ra < 0.392) discard;
  if (!gl_FrontFacing) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  vec3 P, N, V; frame(P, N, V);
  float s7 = vS * 7.0;
  float az = abs(vObj.z);

  // ---- glazing
  float sLow = 5.08 + smoothstep(-0.35, -1.3, vObj.x) * 0.64;
  float xFront = 0.66 - (s7 - 5.0) * 0.5;
  float win = aa(s7 - sLow) * aa(5.9 - s7) * aa(xFront - vObj.x) * aa(vObj.x + 1.32);
  float ws = aa(s7 - 6.1) * aa(0.76 - vObj.x) * aa(vObj.x - 0.17);
  float rw = aa(s7 - (6.12 + smoothstep(-1.0, -1.5, vObj.x) * 0.3)) * aa(-0.74 - vObj.x) * aa(vObj.x + 1.5);
  float glass = max(win, max(ws, rw));

  // ---- lamps
  vec2 hp = vec2((vObj.x - 1.82) / 0.17, (az - 0.62) / 0.12);
  float hl = aa(1.0 - length(hp)) * step(0.5, vObj.y) * step(3.5, s7);
  vec2 hq = abs(hp) - vec2(0.4, 0.42);
  float drl = (1.0 - smoothstep(0.1, 0.2, length(hq))) * hl;
  float tb = aa(0.012 - abs(vObj.y - 0.705)) * aa(-2.08 - vObj.x);

  // ---- trim
  float intake = aa(vObj.x - 2.02) * aa(0.42 - vObj.y) * aa(vObj.y - 0.2) * aa(0.74 - az);
  float diffuser = aa(-2.02 - vObj.x) * aa(0.37 - vObj.y);
  float sill = aa(0.215 - vObj.y);
  float grille = aa(vObj.x + 1.93) * aa(-1.57 - vObj.x) * aa(0.36 - az) * step(6.0, s7);
  float trim = max(max(intake, diffuser), max(sill, grille));
  float sideBand = step(0.24, vObj.y) * step(s7, 5.02) * outer;
  float seam = (1.0 - aa(abs(vObj.x - 0.76) - 0.004)) * sideBand;
  seam += (1.0 - aa(abs(vObj.x + 0.34 + (vObj.y - 0.5) * 0.1) - 0.004)) * sideBand;
  seam += (1.0 - aa(abs(vObj.y - 0.25) - 0.004)) * step(-0.36, vObj.x) * step(vObj.x, 0.76) * outer;
  seam = clamp(seam, 0.0, 1.0);
  float lip = smoothstep(0.425, 0.393, ra) * outer;

  // ---- colour-change film, wiped along the car
  float e = vObj.x + (vObj.y - 0.6) * 0.3;
  float xw = mix(-2.75, 2.75, uWrap);
  float wm = 1.0 - aa(e - xw);
  float wrapOn = smoothstep(0.0, 0.02, uWrap) * (1.0 - smoothstep(0.98, 1.0, uWrap));
  float wedge = exp(-abs(e - xw) * 60.0) * wrapOn;
  vec3 paint = mix(uColA, uColB, wm);
  float satin = uSatin * wm;

  // ---- before / after split, in screen space
  float bf = uDamage * step(gl_FragCoord.x, uSplit * uRes.x);

  float coatR = mix(0.014, 0.3, satin);
  coatR = mix(coatR, max(coatR, 0.12), bf);
  vec3 col = shade(P, N, V, paint * (1.0 + 1.4 * 0.55), 0.42, 0.55, 1.0, coatR);
  col += paint * irradiance(N, 0.0) * 0.5;
  col = mix(col, col * 0.55 + vec3(0.006), bf * 0.6);

  // Evaluated for every pixel while the chapter is active (not only left of the line):
  // the swirl pattern needs screen-space derivatives, and those are undefined at the edge
  // of a per-pixel branch, which is exactly where the line sits while it is dragged.
  if (uDamage > 0.0) {
    vec3 t1 = uCarX - N * dot(N, uCarX);
    float tl = length(t1);
    t1 = tl > 1e-3 ? t1 / tl : normalize(cross(N, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
    vec3 t2 = cross(N, t1);
    float deep;
    float sw = min(swirls(vec2(vObj.x, vS * 2.3), P, N, V, t1, t2, deep), 6.0);
    col += LAMPC * sw * 1.15 * bf;
    col += vec3(0.5) * deep * (0.05 * uKey + 0.02) * bf;
  }

  // ---- protection film laying front to rear
  float xe = mix(2.9, -2.9, uPpf);
  float act = smoothstep(0.0, 0.03, uPpf) * (1.0 - smoothstep(0.97, 1.0, uPpf));
  float behind = step(xe, vObj.x);
  float trail = exp(-max(vObj.x - xe, 0.0) * 5.0) * behind;
  vec2 huv = abs(N.y) > 0.6 ? vObj.xz : vObj.xy + vec2(0.0, az * 0.4);
  float hx = hexEdge(huv * 34.0);
  vec3 filmC = vec3(0.62, 0.86, 1.0);
  col += filmC * (exp(-abs(vObj.x - xe) * 110.0) * 3.0 + trail * hx * 0.5 + trail * 0.03) * act;

  // ---- impacts dissipating in the film
  for (int i = 0; i < 4; i++) {
    float age = uTime - uRip[i].w;
    if (age > 0.0 && age < 2.2) {
      float d = length(vObj - uRip[i].xyz);
      float ring = exp(-pow((d - age * 0.85) * 26.0, 2.0)) * exp(-age * 2.4);
      float fill = smoothstep(age * 0.85, age * 0.85 - 0.25, d) * exp(-age * 3.5);
      col += filmC * (ring * 1.4 + fill * hx * 0.9) + vec3(1.0) * exp(-d * 60.0) * exp(-age * 14.0) * 4.0;
    }
  }

  col += mix(uColA, uColB, 0.5) * 6.0 * wedge + vec3(0.9) * wedge * 0.5;

  // ---- overrides, most specific last
  col *= 1.0 - 0.75 * seam;
  col *= 1.0 - 0.45 * lip;
  if (glass > 0.0) {
    vec3 g = shade(P, N, V, vec3(0.004), 0.3, 0.0, 1.0, 0.012);
    col = mix(col, g, glass);
  }
  if (trim > 0.0) {
    float slat = grille > 0.5 ? step(0.5, fract(vObj.z * 34.0)) : step(0.35, fract(vObj.y * 30.0));
    vec3 tcol = shade(P, N, V, vec3(0.012) * (0.4 + 0.6 * slat), 0.6, 0.0, 0.0, 0.0);
    col = mix(col, tcol, trim);
  }
  if (hl > 0.0) {
    vec3 g = shade(P, N, V, vec3(0.02), 0.3, 0.0, 1.0, 0.02);
    g += vec3(0.85, 0.92, 1.0) * drl * uDRL * 9.0 + vec3(0.85, 0.92, 1.0) * uDRL * 0.05;
    col = mix(col, g, hl);
  }
  if (tb > 0.0) {
    vec3 g = vec3(0.05, 0.0, 0.0) + vec3(1.0, 0.07, 0.03) * uTail * 7.0;
    col = mix(col, g, tb);
  }
  // spill from the light bar onto the tail
  col += vec3(1.0, 0.06, 0.02) * uTail * 0.35 * exp(-abs(vObj.y - 0.705) * 9.0) * smoothstep(-1.75, -2.2, vObj.x) * (1.0 - tb);

  gl_FragColor = vec4(col, 1.0);
  ${TAIL}
}
`;

export const FRAG_FLOOR = /* glsl */ `
${RIG}
uniform float uYaw, uBack, uBackAll, uTail;
uniform vec3 uTint;
void main(){
  vec3 P = vW;
  vec3 N = vec3(0.0, 1.0, 0.0);
  vec3 V = normalize(cameraPosition - P);
  float NdV = clamp(dot(N, V), 0.0, 1.0);
  float fr = pow(1.0 - NdV, 5.0);
  vec3 R = reflect(-V, N);
  vec2 lp = lamp(P, N, R, 0.2);
  vec3 col = vec3(0.016) * irradiance(N, lp.x * 0.4) * 1.4;
  col += (studio(P, R, 0.3) * 0.08 + LAMPC * lp.y * 0.15) * (0.04 + 0.96 * fr);

  float c = cos(uYaw), s = sin(uYaw);
  vec2 q = vec2(c * P.x - s * P.z, s * P.x + c * P.z);
  float d = length(max(abs(q) - vec2(1.95, 0.7), 0.0));
  float shadow = smoothstep(0.75, 0.0, d);
  col *= 1.0 - 0.94 * shadow;

  // turntable
  float r = length(P.xz);
  float wr = fwidth(r);
  float ring = 1.0 - smoothstep(0.004, 0.004 + wr, abs(r - 3.05));
  float ang = atan(q.y, q.x);
  float ta = abs(fract(ang * 36.0 / 6.2831853) - 0.5);
  float tick = (1.0 - smoothstep(0.02, 0.02 + fwidth(ang * 36.0 / 6.2831853), ta)) * step(3.05, r) * step(r, 3.14);
  col += vec3(0.5, 0.52, 0.55) * (ring + tick * 0.7) * 0.05 * (uKey + uSide + 0.15);

  // tail-light spill and horizon glow
  vec2 back = vec2(-c, s) ; // car -x in world xz
  float tl = max(dot(normalize(P.xz - back * 2.2 + 1e-4), back), 0.0);
  col += vec3(1.0, 0.05, 0.02) * uTail * 0.05 * pow(tl, 3.0) * exp(-length(P.xz - back * 2.4) * 0.55);
  float reveal = mix(smoothstep(uStripeX + 0.2, uStripeX - 3.5, P.x), 1.0, uBackAll);
  float fade = (1.0 - smoothstep(5.0, 17.0, r)) * (1.0 - smoothstep(2.8, 5.7, -P.z));
  col *= fade;
  // meet the back wall's glow so there is no seam where they join
  col += uTint * 0.035 * uBack * reveal * exp(-P.x * P.x * 0.012) * pow(smoothstep(0.5, -5.75, P.z), 2.0) * (1.0 - smoothstep(1.4, 3.0, cameraPosition.y));
  float mirror = (0.07 + 0.36 * fr) * (1.0 - 0.6 * shadow);
  gl_FragColor = vec4(col, 1.0 - mirror);
  ${TAIL}
}
`;

export const FRAG_BACK = /* glsl */ `
uniform float uStripeX, uStripeI, uBack, uBackAll;
uniform vec3 uTint;
varying vec3 vW;
void main(){
  float horizon = exp(-max(vW.y, 0.0) * 0.5);
  float reveal = mix(smoothstep(uStripeX + 0.2, uStripeX - 3.5, vW.x), 1.0, uBackAll);
  float side = exp(-vW.x * vW.x * 0.012);
  float low = 1.0 - smoothstep(1.4, 3.0, cameraPosition.y);
  vec3 col = uTint * 0.035 * horizon * side * reveal * uBack * low;
  col += vec3(1.0, 0.94, 0.88) * uStripeI * 0.1 * exp(-abs(vW.x - uStripeX) * 1.3) * horizon;
  gl_FragColor = vec4(col, 1.0);
  ${TAIL}
}
`;

export const FRAG_STRIPE = /* glsl */ `
uniform float uStripeI;
varying vec3 vW;
void main(){
  float v = smoothstep(0.0, 0.25, vW.y) * (1.0 - smoothstep(3.0, 3.4, vW.y)) * 0.6 + 0.4;
  gl_FragColor = vec4(vec3(1.0, 0.94, 0.88) * 9.0 * uStripeI * v, 1.0);
  ${TAIL}
}
`;

export const FRAG_BEAD = /* glsl */ `
${RIG}
void main(){
  vec3 P, N, V; frame(P, N, V);
  float NdV = clamp(dot(N, V), 0.0, 1.0);
  vec3 R = reflect(-V, N);
  float F = 0.03 + 0.97 * pow(1.0 - NdV, 3.0);
  vec2 lp = lamp(P, N, R, 0.02);
  vec3 col = (studio(P, R, 0.03) + LAMPC * lp.y * 16.0) * F;
  col += vec3(0.8, 0.9, 1.0) * smoothstep(0.35, 1.0, 1.0 - NdV) * 0.05 * (uKey + uCurI * lp.x * 4.0);
  float a = clamp(F * 0.9 + dot(col, vec3(0.4)) + 0.05, 0.0, 1.0);
  gl_FragColor = vec4(col, a);
  ${TAIL}
}
`;
