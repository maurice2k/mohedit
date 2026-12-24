/** core/light.ts and core/bounce.ts for the graphics card. The rules are explained there; both must give the same light. */
import { AROUND } from '../core/sheets.ts';
import { BLOCK, TIE } from '../core/net.ts';
export const RAYS = 96;
const TREE = /* wgsl */`
struct Params { ambient: vec4f, sunDir: vec4f, sunColor: vec4f, sky: vec4f, /* first, count, lamps, quality */ a: vec4u, /* -; directions of a q3map2 sky, kept after the lamps; where the sky's tree begins, 0 for none; 1 for q3map2 */ b: vec4u, /* scale, loss, from, - */ c: vec4f }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> nodes: array<vec4f>;
@group(0) @binding(2) var<storage, read> items: array<vec4i>;
@group(0) @binding(3) var<storage, read> data: array<f32>;
const FAR = 60000.0;
fn inv(v: f32) -> f32 { return 1.0 / select(v, select(-1e-20, 1e-20, v >= 0.0), abs(v) < 1e-20); }
fn oct(u: u32) -> vec3f { let e = unpack2x16snorm(u); var v = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); if (v.z < 0.0) { let s = select(vec2f(-1.0), vec2f(1.0), v.xy >= vec2f(0.0)); v = vec3f((1.0 - abs(v.yx)) * s, v.z); } return normalize(v); }
fn enters(n: u32, p: vec3f, i: vec3f, far: f32) -> bool { let a = (nodes[n * 2u].xyz - p) * i; let b = (nodes[n * 2u + 1u].xyz - p) * i; let lo = min(a, b); let hi = max(a, b); return max(max(lo.x, lo.y), max(lo.z, 0.0)) <= min(min(hi.x, hi.y), min(hi.z, far)); }
struct Solid { hit: bool, t: f32, side: i32 }
fn solid(o: i32, n: i32, p: vec3f, d: vec3f, far: f32) -> Solid {
  var t0 = 0.0; var t1 = far; var in0 = 0.0; var out1 = 0.0; var side = -1;
  for (var j = 0; j < n; j++) { let k = o + j * 5; let N = vec3f(data[k], data[k + 1], data[k + 2]); let q = dot(N, d); let r = data[k + 3] - dot(N, p); if (abs(q) < 1e-7) { if (r < 0.0) { return Solid(false, 0.0, -1); } } else { let u = r / q; if (q < 0.0) { if (u > t0) { t0 = u; in0 = data[k + 4]; side = j; } } else if (u < t1) { t1 = u; out1 = data[k + 4]; } } if (t0 > t1) { return Solid(false, 0.0, -1); } }
  return Solid(t1 - t0 > 0.02 && !(in0 > 0.5 && out1 > 0.5), t0, side);
}
/** Distance, u and v; the distance is negative for a miss. */
fn triangle(o: i32, p: vec3f, d: vec3f, far: f32) -> vec3f {
  let e = vec3f(data[o + 3], data[o + 4], data[o + 5]); let f = vec3f(data[o + 6], data[o + 7], data[o + 8]); let h = cross(d, f); let k = dot(e, h); if (abs(k) < 1e-7) { return vec3f(-1.0); } let s = p - vec3f(data[o], data[o + 1], data[o + 2]); let u = dot(s, h) / k; if (u < 0.0 || u > 1.0) { return vec3f(-1.0); } let q = cross(s, e); let w = dot(d, q) / k; if (w < 0.0 || u + w > 1.0) { return vec3f(-1.0); } let r = dot(f, q) / k; return select(vec3f(r, u, w), vec3f(-1.0), r <= 0.05 || r >= far);
}
const NONE = 1e9;
fn dip(a: f32, b: f32) -> f32 { if (a <= 0.0) { if (b > 0.0) { return NONE; } return select(NONE, 0.0, a >= -32.0 || b >= -32.0); } if (b >= 0.125 || b >= a) { return NONE; } return max(0.0, (a - 0.125) / (a - b)); }
fn slope(s: vec2f, z0: f32, a: vec3f, b: vec3f) -> f32 { let l = sqrt(dot(s, s) + 1.0); return dip((a.z - z0 - dot(s, a.xy)) / l, (b.z - z0 - dot(s, b.xy)) / l); }
/** Where a ray meets one of the items that follow MOHlight, and the place on a triangle. See meets() in core/light.ts. */
fn meets(it: vec4i, p: vec3f, d: vec3f, seg: f32) -> vec3f {
  let o = it.y; let no = vec3f(NONE, 0.0, 0.0);
  if (it.x == 3) { var t0 = 0.0; var t1 = seg; for (var j = 0; j < it.z; j++) { let k = o + j * 5; let N = vec3f(data[k], data[k + 1], data[k + 2]); let q = dot(N, d); let r = data[k + 3] - dot(N, p); if (abs(q) < 1e-7) { if (r < 0.0) { return no; } } else { let u = r / q; if (q < 0.0) { t0 = max(t0, u); } else { t1 = min(t1, u); } } if (t0 > t1) { return no; } } return vec3f(select(NONE, t0, t1 - t0 > 0.02), 0.0, 0.0); }
  if (it.x == 4) { var t0 = -NONE; var t1 = NONE; var in0 = NONE; var out1 = NONE; let n = it.z & 0xffff;
    for (var j = 0; j < n; j++) { let k = o + j * 5; let N = vec3f(data[k], data[k + 1], data[k + 2]); let q = dot(N, d); let a = dot(N, p) - data[k + 3]; if (abs(q) < 1e-7) { if (a > 0.1) { return no; } continue; } let u = (0.1 - a) / q; let w = select(u, NONE, data[k + 4] > 0.5 || abs(a) < 0.999 || abs(a + q * seg) < 0.999); if (q < 0.0) { if (u > t0) { t0 = u; in0 = w; } } else if (u < t1) { t1 = u; out1 = w; } if (t0 > t1) { return no; } }
    if (in0 > 0.0 && in0 < NONE) { return vec3f(in0, 0.0, 0.0); } return vec3f(select(NONE, out1, out1 > 0.0), 0.0, 0.0); }
  if (it.x == 7) {
    let a = data[o + 2]; let b = data[o + 3]; let c = data[o + 4]; let e = data[o + 5]; let odd = (it.z & 1) == 1; let s = p - vec3f(data[o], data[o + 1], 0.0); let f = s + d * seg;
    let g1 = vec2f(e - c, select(c - a, e - b, odd)) / 64.0; let z1 = select(a, e - (g1.x + g1.y) * 64.0, odd); let g2 = vec2f(b - a, select(e - b, c - a, odd)) / 64.0; var one = NONE; var two = NONE; if ((it.z & 2) != 0) { one = slope(g1, z1, s, f); } if ((it.z & 4) != 0) { two = slope(g2, a, s, f); }
    let both = (it.z & 6) == 6; let below = select(b < z1 + g1.x * 64.0, a < z1, odd); let r = select(min(one, two), max(one, two), both && below); if (r >= NONE) { return no; } let h = s.xy + (f.xy - s.xy) * r; if (h.x < 0.0 || h.y < 0.0 || h.x > 64.0 || h.y > 64.0) { return no; } if (!both) { let side = select(h.y - h.x, h.x + h.y - 64.0, odd); if (select(side > 0.0, side < 0.0, (it.z & 2) != 0)) { return no; } } return vec3f(r * seg, 0.0, 0.0); }
  let e = vec3f(data[o + 3], data[o + 4], data[o + 5]); let f = vec3f(data[o + 6], data[o + 7], data[o + 8]); let h = cross(d, f); let k = dot(e, h); if (abs(k) < 1e-7) { return no; } let s = p - vec3f(data[o], data[o + 1], data[o + 2]); let u = dot(s, h) / k; if (u < -1e-5 || u > 1.00001) { return no; } let g = cross(s, e); let w = dot(d, g) / k; if (w < -1e-5 || u + w > 1.00001) { return no; }
  let n = normalize(cross(e, f)); let a = dot(n, s); let q = dot(n, d); if (abs(a) < 0.999 || abs(a + q * seg) < 0.999) { return no; } let r = (0.1 - a) / q; if (r <= 0.0 || r >= seg) { return no; } return vec3f(r, u, w);
}
fn buried(p: vec3f) -> bool { return within(p, false); }
fn within(p: vec3f, walls: bool) -> bool {
  if (arrayLength(&nodes) < 4u && nodes[1].w == 0.0) { return false; } var stack: array<u32, 40>; var sp = 1; stack[0] = 0u;
  while (sp > 0) { sp--; let n = stack[sp]; if (any(p < nodes[n * 2u].xyz) || any(p > nodes[n * 2u + 1u].xyz)) { continue; } let v = bitcast<i32>(nodes[n * 2u].w); if (v > 0) { stack[sp] = u32(v); stack[sp + 1] = n + 1u; sp += 2; continue; }
    let i0 = -1 - v; let i1 = i0 + bitcast<i32>(nodes[n * 2u + 1u].w); for (var i = i0; i < i1; i++) { let it = items[i]; if (it.x != 0 && it.x != 3 && (it.x != 4 || walls || it.z > 0xffff)) { continue; } let deep = select(select(0.1, -1e-3, it.x == 3), 0.01, it.x == 0); var inside = true; for (var j = 0; j < (it.z & 0xffff); j++) { let k = it.y + j * 5; if (dot(vec3f(data[k], data[k + 1], data[k + 2]), p) > data[k + 3] - deep) { inside = false; break; } } if (inside) { return true; } } }
  return false;
}
`;
const DIRECT = /* wgsl */`
@group(0) @binding(4) var<storage, read> veils: array<u32>;
@group(0) @binding(5) var<storage, read> lamps: array<vec4f>;
/** What a picture lets through at a place on its triangle. */
fn clear(it: vec4i, u: f32, v: f32) -> f32 { let o = it.y; let a = vec2f(data[o + 9], data[o + 10]); let st = fract(a + (vec2f(data[o + 11], data[o + 12]) - a) * u + (vec2f(data[o + 13], data[o + 14]) - a) * v); let m = u32(it.z) * 3u; let w = veils[m]; let H = veils[m + 1u]; let x = min(u32(st.x * f32(w)), w - 1u); let y = min(u32(st.y * f32(H)), H - 1u); let b = veils[m + 2u] * 4u + y * w + x; return 1.0 - f32((veils[b / 4u] >> ((b % 4u) * 8u)) & 255u) / 255.0; }
fn passes(p: vec3f, d: vec3f, far: f32) -> f32 { return along(p, d, far, far, false); }
fn skyward(p: vec3f, d: vec3f) -> f32 {
  let i3 = vec3f(inv(d.x), inv(d.y), inv(d.z)); var best = 16384.0; var stack: array<u32, 40>; var sp = 1; stack[0] = P.b.z;
  while (sp > 0) { sp--; let n = stack[sp]; if (!enters(n, p, i3, best)) { continue; } let v = bitcast<i32>(nodes[n * 2u].w); if (v > 0) { stack[sp] = u32(v); stack[sp + 1] = n + 1u; sp += 2; continue; } let i0 = -1 - v; let i1 = i0 + bitcast<i32>(nodes[n * 2u + 1u].w); for (var i = i0; i < i1; i++) { best = min(best, meets(items[i], p, d, 16384.0).x); } }
  return select(0.0, best, best < 16384.0);
}
fn fromSky(p: vec3f, d: vec3f, bare: bool) -> f32 { if (P.b.w == 1u) { return passes(p, d, FAR); } var far = 16384.0; if (P.b.z > 0u) { far = skyward(p, d); if (far <= 0.0) { return 0.0; } } return along(p, d, far, 16384.0, bare); }
fn along(p: vec3f, d: vec3f, far: f32, seg: f32, bare: bool) -> f32 {
  let i3 = vec3f(inv(d.x), inv(d.y), inv(d.z)); var left = 1.0; var stack: array<u32, 40>; var sp = 1; stack[0] = 0u;
  while (sp > 0) { sp--; let n = stack[sp]; if (!enters(n, p, i3, far)) { continue; } let v = bitcast<i32>(nodes[n * 2u].w); if (v > 0) { stack[sp] = u32(v); stack[sp + 1] = n + 1u; sp += 2; continue; }
    let i0 = -1 - v; let i1 = i0 + bitcast<i32>(nodes[n * 2u + 1u].w);
    for (var i = i0; i < i1; i++) { let it = items[i]; if (it.x > 2) { if (it.x == 6 && bare) { continue; } let h = meets(it, p, d, seg); if (h.x >= far) { continue; } if (it.x != 6) { return 0.0; } left *= clear(it, h.y, h.z); if (left <= 0.0) { return 0.0; } continue; }
      if (it.x == 0) { if (solid(it.y, it.z, p, d, far).hit) { return 0.0; } continue; } let h = triangle(it.y, p, d, far); if (h.x < 0.0) { continue; } if (it.x == 1) { return 0.0; }
      left *= clear(it, h.y, h.z); if (left < 0.01) { return 0.0; } } }
  return left;
}
fn strength(k: f32, range: f32, d: f32) -> f32 { let u = d / sqrt(k); if (range == 1.0) { return 1.0 / (u * u); } let B = 1.0 / sqrt(255.0); let V = 1.0 / sqrt(40.0); let q = V - range * B; let w = B + (u - range * B) * (V - B) / select(q, 1e-9, q == 0.0); return 1.0 / max(w * w, 1e-9); }
const DOME = array<vec4f, __N__>(__DOME__);
fn lightAt(p: vec3f, n: vec3f, quality: u32) -> vec3f {
  var sum = vec3f(0.0);
  for (var i = 0u; i < P.a.z; i++) { let A = lamps[i * 4u]; let v3 = A.xyz - p; let d2 = dot(v3, v3); let E = lamps[i * 4u + 3u]; if (d2 > E.y * E.y) { continue; } let d = max(sqrt(d2), 0.01); let a = dot(v3, n) / d; if (a <= 0.0) { continue; } let C = lamps[i * 4u + 1u]; var v: f32; if (C.w > 0.0) { v = A.w / 8000.0 * a - d * C.w; } else { v = strength(A.w, E.x, max(d, E.w)) * a; }
    let S = lamps[i * 4u + 2u]; if (E.z > 0.5) { let h = -dot(v3, S.xyz); if (h <= 0.0) { continue; } let r = sqrt(max(0.0, d2 - h * h)); let edge = S.w * h; if (r >= edge) { continue; } if (r > edge - 32.0) { v *= (edge - r) / 32.0; } } if (v <= 1.0) { continue; } sum += C.xyz * v * passes(p, v3 / d, d); }
  if (P.sunDir.w > 0.5) { let a = dot(P.sunDir.xyz, n); if (a > select(1e-4, 0.0, P.b.w == 1u)) { sum += P.sunColor.xyz * a * fromSky(p, P.sunDir.xyz, false); } }
  if (P.sky.w > 1.5) { var k = 0.0; for (var i = 0u; i < P.b.y; i++) { let o = lamps[P.a.z * 4u + i].xyz; let a = dot(o, n); if (a > 0.0) { k += a * passes(p, o, FAR); } } sum += P.sky.xyz * k / f32(max(P.b.y, 1u)); }
  else if (P.sky.w > 0.5) { var k = 0.0; for (var i = 0u; i < __N__u; i++) { let o = DOME[i]; if (u32(o.w) > quality) { continue; } let a = dot(o.xyz, n); if (a > 0.0) { k += (0.5 + 0.5 * a) * fromSky(p + n, o.xyz, true); } } sum += P.sky.xyz * k * f32(4u >> quality) * 2.3 / 92.0; }
  return sum;
}
`;
const LOOK = /* wgsl */`
@group(0) @binding(6) var<storage, read> surfs: array<u32>;
@group(0) @binding(7) var<storage, read> sides: array<i32>;
struct Hit { t: f32, tag: i32, side: i32 }
fn trace(p: vec3f, d: vec3f) -> Hit {
  let i3 = vec3f(inv(d.x), inv(d.y), inv(d.z)); var best = Hit(8192.0, -1, -2); var stack: array<u32, 40>; var sp = 1; stack[0] = 0u; let up = d.x + d.y + d.z > 0.0;
  while (sp > 0) { sp--; let n = stack[sp]; if (!enters(n, p, i3, best.t)) { continue; } let v = bitcast<i32>(nodes[n * 2u].w); if (v > 0) { stack[sp] = select(n + 1u, u32(v), up); stack[sp + 1] = select(u32(v), n + 1u, up); sp += 2; continue; }
    let i0 = -1 - v; let i1 = i0 + bitcast<i32>(nodes[n * 2u + 1u].w); for (var i = i0; i < i1; i++) { let it = items[i]; if (it.x == 0) { let h = solid(it.y, it.z, p, d, best.t); if (h.hit) { best = Hit(h.t, it.w, h.side); } } else if (it.x == 1) { let h = triangle(it.y, p, d, best.t); if (h.x > 0.0) { best = Hit(h.x, it.w, -1); } } } }
  return best;
}
fn sf(i: u32) -> f32 { return bitcast<f32>(surfs[i]); }
/** The patch a ray ends on, plus one, in the lower 20 bits; how much of its light arrives in the upper 12. 0 for none. */
fn look(p: vec3f, u: vec3f, v: vec3f, n: vec3f, i: u32) -> u32 {
  let r = sqrt((f32(i) + 0.5) / ${RAYS}.0); let a = f32(i) * 2.39996322972865332; let d = u * (r * cos(a)) + v * (r * sin(a)) + n * sqrt(max(0.0, 1.0 - r * r)); let h = trace(p, d); if (h.side == -2) { return 0u; } var to = 0u;
  if (h.tag <= -2) { to = u32(-2 - h.tag); } else { if (h.tag < 0 || h.side < 0) { return 0u; } let s = sides[h.tag + h.side]; if (s < 0) { return 0u; } let f = u32(s) * 12u; let q = p + d * h.t; let x = i32(floor((dot(vec3f(sf(f + 4u), sf(f + 5u), sf(f + 6u)), q) + sf(f + 7u)))); let y = i32(floor((dot(vec3f(sf(f + 8u), sf(f + 9u), sf(f + 10u)), q) + sf(f + 11u)))); let cols = i32(surfs[f + 1u]); let rows = i32(surfs[f + 2u]); to = surfs[f] + u32(clamp(y, 0, rows - 1) * cols + clamp(x, 0, cols - 1)); }
  let w = select(pow(P.c.y, (h.t - P.c.z) / 16.0), 1.0, h.t <= P.c.z); return (to + 1u) | (u32(round(w * 4095.0)) << 20u);
}
fn side(n: vec3f) -> vec3f { return normalize(select(cross(n, vec3f(0.0, 0.0, 1.0)), cross(n, vec3f(0.0, 1.0, 0.0)), abs(n.z) > 0.9)); }
`;
/** One Spot of core/sheets.ts for each point: position and what to do with it, direction, and four more that depend on it. The answer is four numbers of 16 bits, in sixteenths of a step. */
const LIGHT = TREE + DIRECT + /* wgsl */`
const AROUND = array<vec2i, 17>(${AROUND.map(a => `vec2i(${a.join()})`).join()});
@group(0) @binding(6) var<storage, read> pts: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> out: array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= P.a.y) { return; } let how = u32(pts[i * 6u].w); var p = pts[i * 6u].xyz; var n = pts[i * 6u + 1u].xyz; let a = pts[i * 6u + 2u].xyz; let b = pts[i * 6u + 3u].xyz; var ok = true; out[i * 2u] = 0u; out[i * 2u + 1u] = 0u;
  if ((how & 16u) != 0u) { let c = pts[i * 6u + 4u].xyz; let up = vec3f(pts[i * 6u + 2u].w, pts[i * 6u + 3u].w, pts[i * 6u + 4u].w); let d = c - p; let l = max(length(d), 1e-6); if (along(p - up, d / l, l, l, true) <= 0.0) { p = c; n = pts[i * 6u + 5u].xyz; } }
  if ((how & 4u) != 0u) { ok = false; for (var j = 0u; j < 17u; j++) { let q = p + (a * f32(AROUND[j].x) + b * f32(AROUND[j].y)) / 32.0; if (!buried(q)) { p = q; ok = true; break; } } }
  else if ((how & 10u) != 0u && buried(p)) { ok = false; if ((how & 2u) != 0u) { p = a; n = b; ok = !buried(p); } }
  let model = (how & 1u) != 0u; if (!ok || (model && P.b.w == 0u && within(p, true))) { return; } var c = lightAt(p, n, P.a.w); if (model) { c *= 2.0; } c += P.ambient.xyz; let m = max(c.x, max(c.y, c.z));
  if (P.b.w == 1u) { let top = select(127.0, 255.0, model); c = floor(c * select(1.0, top / m, m > top) + 1e-4) * 16.0; } else { c *= select(16.0, 65520.0 / m, m > 4095.0); }
  out[i * 2u] = u32(c.x) | (u32(c.y) << 16u); out[i * 2u + 1u] = u32(c.z) | (255u << 16u);
}`;
const SURVEY = TREE + DIRECT + LOOK + /* wgsl */`
@group(1) @binding(0) var<storage, read> patches: array<vec4f>;
@group(1) @binding(1) var<storage, read_write> own: array<vec4f>;
@group(1) @binding(2) var<storage, read_write> hits: array<u32>;
@compute @workgroup_size(32) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.a.y) { return; } let k = P.a.x + id.x; let n = patches[k * 5u + 4u].xyz; var good: array<vec3f, 4>; var c = 0u; var sum = vec3f(0.0); for (var j = 0u; j < 4u; j++) { let p = patches[k * 5u + j].xyz; if (buried(p)) { continue; } good[c] = p; c++; sum += lightAt(p, n, 0u); }
  own[k] = vec4f(sum / f32(max(c, 1u)), f32(c)); let u = side(n); let v = cross(n, u); for (var i = 0u; i < ${RAYS}u; i++) { var h = 0u; if (c > 0u) { h = look(good[i % c], u, v, n, i); } hits[k * ${RAYS}u + i] = h; }
}`;
const SOLVE = /* wgsl */`
struct Step { n: u32, first: u32, scale: f32, /* of the first bounce */ first1: f32 }
@group(0) @binding(0) var<uniform> S: Step;
@group(0) @binding(1) var<storage, read> hits: array<u32>;
@group(0) @binding(2) var<storage, read> tint: array<vec4f>;
@group(0) @binding(3) var<storage, read> own: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> give: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> next: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> got: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> gives: array<vec4f>;
@compute @workgroup_size(64) fn begin(@builtin(global_invocation_id) id: vec3u) { let k = id.x; if (k >= S.n) { return; } give[k] = vec4f(own[k].xyz * tint[k].xyz * S.scale * S.first1, 0.0); got[k] = vec4f(0.0, 0.0, 0.0, own[k].w); gives[k] = vec4f(0.0); }
@compute @workgroup_size(64) fn bounce(@builtin(global_invocation_id) id: vec3u) { let k = id.x; if (k >= S.n) { return; } gives[k] += give[k]; var sum = vec3f(0.0); for (var i = 0u; i < ${RAYS}u; i++) { let h = hits[k * ${RAYS}u + i]; if (h == 0u) { continue; } sum += give[(h & 0xfffffu) - 1u].xyz * f32(h >> 20u); } sum /= 4095.0 * ${RAYS}.0; got[k] += vec4f(sum, 0.0); next[k] = vec4f(sum * tint[k].xyz * S.scale, 0.0); }`;
const GATHER = TREE + LOOK + /* wgsl */`
@group(0) @binding(4) var<storage, read> pts: array<vec4u>;
@group(0) @binding(5) var<storage, read> gives: array<vec4f>;
@group(0) @binding(8) var<storage, read_write> out: array<vec4f>;
@compute @workgroup_size(32) fn main(@builtin(global_invocation_id) id: vec3u) { let k = id.x; if (k >= P.a.y) { return; } let a = pts[k * 2u]; let p = bitcast<vec3f>(a.xyz); var sum = vec3f(0.0); if (!buried(p)) { let n = oct(a.w); let u = side(n); let v = cross(n, u); for (var i = 0u; i < ${RAYS}u; i++) { let h = look(p, u, v, n, i); if (h != 0u) { sum += gives[(h & 0xfffffu) - 1u].xyz * f32(h >> 20u); } } } out[k] = vec4f(sum / (4095.0 * ${RAYS}.0), 0.0); }`;
/* ---- bounced light by MOHlight's rules, see core/net.ts ---- */
const NETS = /* wgsl */`
/* two entries for each patch: place and area, direction and 1 for terrain */
struct Rule { n: u32, first: u32, count: u32, room: u32, least: f32, x: f32, fade: f32, most: f32 }
`;
/* Tells whether anything in a block of patches can be linked to one of area A at p; n is 0 for corners of models. */
const NEAR = /* wgsl */`
fn near(b: u32, p: vec3f, n: vec3f, A: f32) -> bool { let lo = blocks[b * 2u]; let hi = blocks[b * 2u + 1u]; let d = max(max(lo.xyz - p, p - hi.xyz), vec3f(0.0)); if (dot(d, d) * R.least > max(A, hi.w)) { return false; } return all(n == vec3f(0.0)) || dot(select(lo.xyz, hi.xyz, n > vec3f(0.0)) - p, n) >= 0.01; }
`;
/** First every pair that could be linked, each once. */
const PAIR = NETS + NEAR + /* wgsl */`
@group(0) @binding(0) var<uniform> R: Rule;
@group(0) @binding(1) var<storage, read> patches: array<vec4f>;
@group(0) @binding(2) var<storage, read> blocks: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> pairs: array<vec2u>;
@group(0) @binding(4) var<storage, read_write> total: atomic<u32>;
var<private> mine: array<u32, 32>;
fn flush(k: u32, c: u32) { let at = atomicAdd(&total, c); if (at + c <= R.room) { for (var i = 0u; i < c; i++) { pairs[at + i] = vec2u(k, mine[i]); } } }
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = R.first + id.x; if (id.x >= R.count) { return; } let P0 = patches[k * 2u]; let N0 = patches[k * 2u + 1u]; var c = 0u;
  for (var b = k / ${BLOCK}u; b * ${BLOCK}u < R.n; b++) { if (!near(b, P0.xyz, N0.xyz, P0.w)) { continue; }
    for (var j = max(k + 1u, b * ${BLOCK}u); j < min(R.n, (b + 1u) * ${BLOCK}u); j++) { let Q = patches[j * 2u]; let d3 = Q.xyz - P0.xyz; let a = dot(N0.xyz, d3); if (a < 0.01) { continue; } let M = patches[j * 2u + 1u]; let e = -dot(M.xyz, d3); if (e < 0.01) { continue; } let d2 = dot(d3, d3); let x = a * e / (d2 * d2); if (x < R.x || (N0.w > 0.5 && M.w > 0.5)) { continue; }
      let q = exp(R.fade * sqrt(d2)); if (min(x, R.most / P0.w) * Q.w * q < R.least && min(x, R.most / Q.w) * P0.w * q < R.least) { continue; } mine[c] = j; c++; if (c == 32u) { flush(k, c); c = 0u; } } }
  if (c > 0u) { flush(k, c); }
}`;
/** Then one ray for each. `sums` counts the links of every patch, and what it gives in 1/2^20. */
const LINK = TREE + DIRECT + NETS + /* wgsl */`
@group(1) @binding(0) var<uniform> R: Rule;
@group(1) @binding(1) var<storage, read> patches: array<vec4f>;
@group(1) @binding(2) var<storage, read_write> pairs: array<vec2u>;
@group(1) @binding(3) var<storage, read_write> sums: array<atomic<u32>>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= R.count) { return; } let k = pairs[i]; let P0 = patches[k.x * 2u]; let Q = patches[k.y * 2u]; let d3 = Q.xyz - P0.xyz; let d = length(d3); if (along(P0.xyz, d3 / d, d, d, true) <= 0.0) { pairs[i] = vec2u(0u); return; }
  let x = dot(patches[k.x * 2u + 1u].xyz, d3) * -dot(patches[k.y * 2u + 1u].xyz, d3) / (d * d * d * d); let q = exp(R.fade * d);
  if (min(x, R.most / P0.w) * Q.w * q >= R.least) { atomicAdd(&sums[k.x * 2u], 1u); atomicAdd(&sums[k.y * 2u + 1u], u32(min(x * P0.w, R.most) * 1048576.0)); }
  if (min(x, R.most / Q.w) * P0.w * q >= R.least) { atomicAdd(&sums[k.y * 2u], 1u); atomicAdd(&sums[k.x * 2u + 1u], u32(min(x * Q.w, R.most) * 1048576.0)); }
}`;
/** Last, every patch gets a list of those who give it light. `heads` holds where it begins, how many there are so far, and what the patch gives in all. */
const SORT = NETS + /* wgsl */`
@group(0) @binding(0) var<uniform> R: Rule;
@group(0) @binding(1) var<storage, read> patches: array<vec4f>;
@group(0) @binding(2) var<storage, read> pairs: array<vec2u>;
@group(0) @binding(3) var<storage, read_write> heads: array<array<atomic<u32>, 4>>;
@group(0) @binding(4) var<storage, read_write> links: array<vec2u>;
fn note(k: u32, j: u32, w: f32) { let i = atomicLoad(&heads[k][0]) + atomicAdd(&heads[k][1], 1u); if (i < R.room) { links[i] = vec2u(j, bitcast<u32>(w)); } }
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= R.count) { return; } let k = pairs[i]; if (k.y == 0u) { return; } let P0 = patches[k.x * 2u]; let Q = patches[k.y * 2u]; let d3 = Q.xyz - P0.xyz; let d = length(d3); let x = dot(patches[k.x * 2u + 1u].xyz, d3) * -dot(patches[k.y * 2u + 1u].xyz, d3) / (d * d * d * d); let q = exp(R.fade * d);
  let a = min(x, R.most / P0.w) * Q.w * q; let b = min(x, R.most / Q.w) * P0.w * q; if (a >= R.least) { note(k.x, k.y, a); } if (b >= R.least) { note(k.y, k.x, b); }
}`;
const SETTLE = NETS + /* wgsl */`
@group(0) @binding(0) var<uniform> R: Rule;
@group(0) @binding(1) var<storage, read> heads: array<vec4u>;
@group(0) @binding(2) var<storage, read> links: array<vec2u>;
/* two entries for each patch: the light it begins with, what it passes on */
@group(0) @binding(3) var<storage, read> own: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> give: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> next: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> got: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> gives: array<vec4f>;
fn part(k: u32) -> f32 { let s = bitcast<f32>(heads[k].z); return select(0.0, 1.0 / s, s > 0.0); }
@compute @workgroup_size(64) fn begin(@builtin(global_invocation_id) id: vec3u) { let k = id.x; if (k >= R.n) { return; } give[k] = own[k * 2u] * own[k * 2u + 1u] * part(k); got[k] = vec4f(0.0); }
@compute @workgroup_size(64) fn bounce(@builtin(global_invocation_id) id: vec3u) { let k = id.x; if (k >= R.n) { return; } let h = heads[k]; var sum = vec3f(0.0); for (var i = h.x; i < h.x + h.y; i++) { let l = links[i]; sum += give[l.x].xyz * bitcast<f32>(l.y); } got[k] += vec4f(sum, 0.0); next[k] = vec4f(sum * own[k * 2u + 1u].xyz * part(k), 0.0); }
@compute @workgroup_size(64) fn end(@builtin(global_invocation_id) id: vec3u) { let k = id.x; if (k >= R.n) { return; } gives[k] = own[k * 2u + 1u] * (own[k * 2u] + 0.5 * got[k]) * select(1.0, 0.0, own[k * 2u].w > 0.5); }`;
const SPREAD = NETS + /* wgsl */`
@group(0) @binding(0) var<uniform> R: Rule;
@group(0) @binding(1) var<storage, read> patches: array<vec4f>;
@group(0) @binding(2) var<storage, read> lists: array<u32>;
@group(0) @binding(3) var<storage, read> got: array<vec4f>;
/* place, and which of the groups it uses */
@group(0) @binding(4) var<storage, read> pts: array<vec4f>;
@group(0) @binding(5) var<storage, read> groups: array<vec2u>;
@group(0) @binding(6) var<storage, read_write> out: array<vec4f>;
const TIE = ${TIE};
fn gap(j: u32, p: vec3f) -> f32 { return distance(patches[j * 2u].xyz, p); }
fn within(A: vec3f, e: vec3f, w: vec3f, j: u32) -> vec4f { let f = patches[j * 2u].xyz - A; let m = cross(e, f); let l = dot(m, m); if (l < 0.01) { return vec4f(0.0); } let v = dot(cross(e, w), m) / l; let u = dot(cross(w, f), m) / l; return vec4f(1.0 - u - v, u, v, select(0.0, 1.0, u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001)); }
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= R.count) { return; } let p = pts[id.x].xyz; let g = groups[bitcast<u32>(pts[id.x].w)]; out[id.x] = vec4f(0.0); if (g.y == 0u) { return; } var D = vec3f(1e30); var I = vec3u(0u);
  for (var k = g.x; k < g.x + g.y; k++) { let j = lists[k]; let d = gap(j, p); let e = d + TIE; if (e < D.x) { D = vec3f(d, D.xy); I = vec3u(j, I.xy); } else if (e < D.y) { D = vec3f(D.x, d, D.y); I = vec3u(I.x, j, I.y); } else if (e < D.z) { D.z = d; I.z = j; } }
  if (g.y == 1u || D.x <= 1e-3 * D.y) { out[id.x] = got[I.x]; return; }
  if (g.y > 2u && D.z <= 1.01 * D.x + TIE) { var s = vec4f(0.0); var n = 0.0; for (var k = g.x; k < g.x + g.y; k++) { let j = lists[k]; if (gap(j, p) <= 1.01 * D.x + TIE) { s += got[j]; n += 1.0; } } out[id.x] = s / n; return; }
  let A = patches[I.x * 2u].xyz; let e = patches[I.y * 2u].xyz - A; let w = p - A; if (g.y > 2u) { var r = within(A, e, w, I.z); var t = I.z; if (r.w == 0.0 && g.y > 3u) { var best = 5.0 * (D.x + D.y); for (var k = g.x; k < g.x + g.y; k++) { let j = lists[k]; if (j == I.x || j == I.y || j == I.z) { continue; } let d = gap(j, p); if (d + TIE >= best) { continue; } let q = within(A, e, w, j); if (q.w > 0.0) { best = d; r = q; t = j; } } } if (r.w > 0.0) { out[id.x] = got[I.x] * r.x + got[I.y] * r.y + got[t] * r.z; return; } }
  out[id.x] = mix(got[I.x], got[I.y], clamp(dot(w, e) / max(dot(e, e), 1e-9), 0.0, 1.0));
}`;
const MODELS = TREE + DIRECT + NETS + NEAR + /* wgsl */`
@group(1) @binding(5) var<storage, read> blocks: array<vec4f>;
@group(1) @binding(0) var<uniform> R: Rule;
@group(1) @binding(1) var<storage, read> patches: array<vec4f>;
@group(1) @binding(2) var<storage, read> gives: array<vec4f>;
/* place and direction */
@group(1) @binding(3) var<storage, read> pts: array<vec4f>;
@group(1) @binding(4) var<storage, read_write> out: array<vec4f>;
@compute @workgroup_size(16) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= R.count) { return; } let i = R.first + id.x; let p = pts[i * 2u].xyz; let n = pts[i * 2u + 1u].xyz; var sum = vec3f(0.0); if (!within(p, true)) { for (var B = 0u; B * ${BLOCK}u < R.n; B++) { if (!near(B, p, vec3f(0.0), 0.0)) { continue; } for (var j = B * ${BLOCK}u; j < min(R.n, (B + 1u) * ${BLOCK}u); j++) {
    let Q = patches[j * 2u]; let d3 = Q.xyz - p; let M = patches[j * 2u + 1u]; let e = -dot(M.xyz, d3); if (e < -1.0 || M.w > 0.5) { continue; } let d = max(1.0, length(d3)); var x = abs(e * dot(n, d3)) / (d * d * d * d); if (x < R.x) { continue; } x = min(x, R.most / 4096.0); let w = min(x * Q.w, 4.0) * exp(R.fade * d); if (w < R.least || along(p, d3 / d, d, d, true) <= 0.0) { continue; } sum += gives[j].xyz * w; } } }
  out[i] = vec4f(sum, 0.0);
}`;
export const shaders = (dome: { d: number[]; q: number }[]) => { const D = dome.map(o => `vec4f(${o.d.map(v => v.toFixed(8)).join(',')},${o.q}.0)`).join(','), f = (s: string) => s.replace('__DOME__', D).replaceAll('__N__', String(dome.length)); return { light: f(LIGHT), survey: f(SURVEY), solve: SOLVE, gather: GATHER, pair: PAIR, link: f(LINK), sort: SORT, settle: SETTLE, spread: SPREAD, models: f(MODELS) }; };
