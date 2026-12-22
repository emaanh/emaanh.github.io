// Works out, for one pixel, where its ray of light meets the disk.
import { CLOSE, COLS, CRIT, INNER, OUTER, SHALLOW, SHELLS, STEEP, THICK, WIDEST } from '../constants.js';
import { DISK } from './disk.js';

export const BEND = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
#define RINGOUT 0.17   // how much wider than the circling ray, and how much nearer, an aim can be and still go right round the hole
#define RINGIN 0.045
#define LEAST 1e-4   // (aims closer to the circling ray than this are left out: next to no light comes that way)
#define TRIES 48
#define SOFT 0.64      // how far the thin ring's light is spread to either side, in pixels (as wide, all told, as the two pixels it was spread over before)
#define REACH 3.0     // further than this many pixels from the ring none of its light is drawn
#define FLOOR 3.392e-04   // (what the spread has fallen to by there: taken off, so that it ends at nothing)
#define SPREADS 1.27775   // (all of the spread added up)
#define APART 0.8     // how far apart, in pixels, the rays added up for the thin ring land, at most
#define CROWD 0.27    // and how fast they crowd together towards the ring's middle
#define SHELLS ${SHELLS.length}
#define HOP 0.6
#define FULL 10.0
#define SHALLOW ${SHALLOW.toFixed(3)}
#define STEEP ${STEEP.toFixed(3)}
#define TALL ${THICK.toFixed(3)}
uniform float uR;
uniform float uLow;              // how far above level the camera is (below, if negative): 0 when level, 4 from one degree up
uniform sampler2D uEnds, uPath, uShell;   // the table of light paths: for each ray, where along its path the camera is and where the path ends; the paths themselves; and where each path crosses each shell
uniform sampler2D uWA, uWB; uniform float uCoarse;   // the small picture of what walking gives (see borrow), and whether there is one
uniform float uReach;             // how wide of the hole a ray leaving the camera at a right angle to it would be aimed
layout(location = 0) out vec4 oA;   // first and second meeting with the disk: radius and angle of each; or, for a ray that only gets away, where on the sky it points
layout(location = 1) out vec4 oB;   // how squarely each was met (how little gas the ray went through), whether the ray got away, the thin ring
layout(location = 2) out vec4 oC;   // for each of the two meetings, how high in the disk the ray ran (see note), or 0 if it went through
${DISK}
const float CRIT = ${CRIT.toFixed(9)}, CLOSE = ${CLOSE.toExponential(1)}, INNER = ${INNER.toFixed(1)}, OUTER = ${OUTER.toFixed(1)}, COLS = ${COLS.toFixed(1)}, WIDEST = ${WIDEST.toFixed(6)};
const float GAPIN = ${(Math.log(CRIT / CLOSE) / (INNER - 1)).toFixed(9)}, GAPOUT = ${(Math.log(WIDEST / CLOSE) / (OUTER - 1)).toFixed(9)};   // how far apart neighbouring rows of the table are aimed, as a ratio (its logarithm)
// where on the sky a ray points once it has got away, having turned through phi about the hole: (east-west, 0, north-south)
vec4 sky(float phi, vec3 er, vec3 et) {
  vec3 way = cos(phi) * er + sin(phi) * et;
  return vec4(0.0, atan(way.z, way.x), 0.0, asin(clamp(way.y, -1.0, 1.0)));
}
// Which two rows of the table a ray aimed b wide of the hole lies between: the first of them, and how far on
// towards the second it is. The rows crowd together around the ray that would circle the hole for ever, where
// a hair of difference in the aim changes where the ray goes.
vec2 rows(float b) {
  float off = b - CRIT, gap, row;
  if (off < 0.0) { gap = -GAPIN; row = clamp(INNER - 1.0 - log(clamp(-off, CLOSE, CRIT) / CLOSE) / GAPIN, 0.0, INNER - 1.001); }
  else { gap = GAPOUT; row = INNER + min(log(clamp(off, CLOSE, WIDEST) / CLOSE) / GAPOUT, OUTER - 1.001); }
  float i = floor(row), t = row - i;
  return vec2(i, t * (1.0 + 0.5 * gap * (t - 1.0)));   // (the rows are evenly spaced by ratio; this makes the share an even one by distance)
}
// A place in the table holds how near the hole the ray is there (as u = 1 / radius) and how fast that is
// changing. The path of light obeys u'' = -u + 3 u^2 (the Schwarzschild metric, with the angle round the hole
// as the clock), and from that both are known a little further along: by df, as a share of the whole path,
// which turns through the angle E.
vec2 along(vec2 p, float E, float df) {
  float EE = E * E, a = -p.x + 3.0 * p.x * p.x, k = 6.0 * p.x - 1.0;
  return vec2(p.x + df * (p.y + df * EE * (0.5 * a + df * k * p.y / 6.0)), p.y + df * EE * (a + df * (0.5 * k * p.y + df * (6.0 * p.y * p.y + k * EE * a) / 6.0)));
}
// u, and how fast it changes with the angle round the hole, for a ray lying between two rows of the table, at
// a share f of the way along its path. (E: the angle the whole path turns through, for the ray itself and for each of the two rows)
vec2 state(vec2 row, vec3 E, float f) {
  float x = clamp(f, 0.0, 1.0) * (COLS - 1.0), j = floor(x + 0.5), df = (x - j) / (COLS - 1.0);
  ivec2 at = ivec2(int(j), int(row.x));
  vec2 s = mix(along(texelFetch(uPath, at, 0).rg, E.y, df), along(texelFetch(uPath, at + ivec2(0, 1), 0).rg, E.z, df), row.y);
  return vec2(s.x, s.y / E.x);
}

// (a smooth stand-in for the error function, good to about one part in ten thousand)
float bell(float x) { float q = x * x; return sign(x) * sqrt(1.0 - exp(-q * (1.2732395 + 0.147 * q) / (1.0 + 0.147 * q))); }
// Of gas spread in a bell shape along the ray, with a cut-off z widths away from its middle: the share that
// is left, and how far (in widths) the middle of what is left has moved away from the cut-off.
vec2 cut(float z) { float kept = 0.5 + 0.5 * bell(0.70711 * z); return vec2(kept, 0.39894 * exp(-0.5 * z * z) / max(kept, 1e-3)); }
// (the share of a bell-shaped spread that lies more than z widths out from its middle, good far out into its thin end)
float thinEnd(float z) { float x = 0.70711 * z, t = 1.0 / (1.0 + 0.3275911 * x); return 0.5 * t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * exp(-x * x); }
// how high over the middle of the disk the ray is at an angle round the hole, and how steeply it is rising there
// (as a sine), given u and its rate of change
vec2 height(float phi, float u, float v, vec3 er, vec3 et) {
  float cs = cos(phi), sn = sin(phi), y = (cs * er.y + sn * et.y) / u;
  return vec2(y, (cs * et.y - sn * er.y - v * y) / sqrt(1.0 + v * v / (u * u)));
}
// For a ray that travels nearly within the disk, the disk's thickness shows, and what the ray meets is added up
// along its path, piece by piece. The pieces are not steps of the pixel's own: each runs from one shell to the
// next (rings round the hole at fixed distances, closer together where the gas changes fast), so neighbouring
// pixels cut the gas up in the same places and their answers differ only as smoothly as their rays do.
const float SHELL[SHELLS] = float[SHELLS](${SHELLS.map((r) => r.toFixed(2)).join(', ')});
// how the gas lies at a height y over the middle of the disk: the height itself, how dense the gas is there (1 in
// the middle, falling off in a bell shape), and the share of all the gas that lies higher still
vec3 level(float y) {
  float z = abs(y) / TALL, g = exp(-0.5 * z * z), t = 1.0 / (1.0 + 0.2316419 * z);
  float q = 0.5 * t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * g;
  return vec3(y, g, y > 0.0 ? q : 1.0 - q);
}
// One of the first two meetings of the ray with the disk is over: note where it was and how much gas the ray
// went through. deep is that amount as a multiple of what a ray going squarely through the disk would meet,
// so 1 / deep plays the part mu plays for a flat sheet; for a ray that only brushes the top of the disk it
// is below 1. For a ray that runs along inside the disk, how high it runs is noted too (rise): there the streaks
// are drawn in layers, one above the other. The heights are counted from the face of the disk turned away from the
// camera (or from the middle, when the camera is level), so that across the picture the layers follow one another
// the same way as the radius does. (Counted the other way the two would cancel out along a line, and leave a row
// of dashes there.)
// (sp is where it was as seen in the plane the ray moves in; ex and ey turn that into a place on the disk)
void note(int which, inout vec4 a, inout vec2 gas, inout vec2 rise, float deep, float share, float sr, vec2 sp, float sy, vec2 ex, vec2 ey) {
  if (deep < 2e-4 || share <= 0.0) return;
  float r = sr / share, y = sy / share;
  sp = sp.x * ex + sp.y * ey;
  deep *= smoothstep(RIN - 0.35, RIN + 0.35, r);   // (the disk has an inner edge)
  if (deep < 2e-4) return;
  if (which == 0) { a.xy = vec2(r, atan(sp.y, sp.x)); gas.x = deep; rise.x = y; }
  else { a.zw = vec2(r, atan(sp.y, sp.x)); gas.y = deep; rise.y = y; }
}
// One piece of the path, taken as straight, from one place to the next (p: where each is, in the plane the ray
// moves in; h: how the gas lies at its height). Adds what the piece goes through to the sums for the meeting
// under way: deep, all the gas; share, sr and sp, where that gas is, as far as it can be seen; veil and clear,
// how much has hidden what lies beyond, and what share of the light still gets through; sy, how high in the
// disk the ray runs, as far as it runs along it (see note). (bow: see below; fast: so much is hidden already that only the amount of gas still matters)
void piece(vec2 p0, vec3 h0, vec2 p1, vec3 h1, float bow, bool fast, inout float deep, inout float share, inout float sr, inout vec2 sp, inout float sy, inout float veil, inout float clear) {
  if (min(abs(h0.x), abs(h1.x)) >= 5.5 * TALL && h0.x * h1.x > 0.0) return;   // (well clear of the gas all the way)
  float len = distance(p0, p1), dy = h1.x - h0.x, w, t;
  if (abs(dy) > 0.1 * TALL) {
    float span = h0.z - h1.z;   // (the share of the gas lying between the two heights)
    w = len * abs(span / dy);
    t = abs(span) > 1e-12 ? clamp((0.39894 * TALL * (h0.y - h1.y) / span - h0.x) / dy, 0.0, 1.0) : 0.5;   // where along the piece the gas lay
  } else {   // (nearly level: the same sums, worked out a way that stays exact when the two heights are almost one)
    float ym = 0.5 * (h0.x + h1.x) / TALL, dz = dy / TALL;
    w = len * sqrt(h0.y * h1.y) * (1.0 + 0.125 * dz * dz) * (1.0 + dz * dz * (ym * ym - 1.0) / 24.0) / (2.50663 * TALL);
    t = clamp(0.5 - ym * dz / 12.0, 0.0, 1.0);
  }
  // (the hole bends the path, so between its two ends it bows outwards from the straight piece: at the middle, by
  // 3/8 of the square of the angle it turns through round the hole)
  vec2 pm = mix(p0, p1, t); pm *= 1.0 + bow * t * (1.0 - t) / max(length(pm), 1.0);
  float rm = length(pm);   // (how far from the hole that gas was)
  if (rm > ROUT || rm < 3.0) w *= smoothstep(2.2, 3.0, rm) * (1.0 - smoothstep(ROUT, ROUT + 1.0, rm));   // (no further in or out than gas could be)
  deep += w;
  if (fast) return;
  // a ray skimming along the disk sees only as far in as the gas lets it, so for it the place noted is the first thick gas
  float slope = abs(dy) / max(len, 1e-6), skim = 1.0 - smoothstep(0.21 * TALL, 0.64 * TALL, slope), thin = column(rm), hid = 4.0 * skim * w * thin, seen = 1.0, left = 1.0 - hid;
  if (hid > 1e-3) { left = exp(-hid); seen = (1.0 - left) / hid; t = mix(t, 1.0 / hid - left / (1.0 - left), skim); pm = mix(p0, p1, t); pm *= 1.0 + bow * t * (1.0 - t) / max(length(pm), 1.0); rm = length(pm); }
  float weight = w * mix(1.0, thin + 0.003, skim) * seen * clear;
  veil += hid; clear *= left; share += weight; sr += weight * rm; sp += weight * pm; sy += weight * (1.0 + abs(mix(h0.x, h1.x, t) / TALL + uLow)) * (1.0 - smoothstep(0.27 * TALL, 0.78 * TALL, slope));
}
// Adds up the gas along the ray, one meeting with the disk at a time. A meeting is everything the ray passes
// from half way before one crossing of the middle to half way before the next (edge is where the meeting under
// way ends). A ray that travels almost within the disk has no clear crossings, so for it the meetings end at
// fixed places instead: three quarters of the way round the hole, and every half turn after. Where a meeting
// is noted to have been is the middle of the gas crossed, or for a skimming ray the first thick gas. All this
// is for the first two meetings, the ones that are seen as pictures of the disk.
// (row, E: the ray's place in the table; cam: the angle at which it passes the camera; closest: how near the hole
// it comes, if it gets away; a: the radius and angle of each meeting; gas: how much gas each went through, 0 for
// none; rise: how high in the disk the ray ran, see note)
void walk(vec2 row, vec3 E, float cam, float closest, bool away, vec3 er, vec3 et, float edge, out vec4 a, out vec2 gas, out vec2 rise) {
  a = vec4(0.0); gas = vec2(0.0); rise = vec2(0.0);
  ivec2 at = ivec2(0, int(row.x));
  float mid = 0.5 * E.x - cam;   // the angle round the hole, counted from the camera, at which the ray is nearest the hole
  vec2 up = vec2(er.y, et.y);    // (turns a place in the plane the ray moves in into a height over the disk)
  int j = 0, way = 1, which = 0;   // the shell that comes next, and whether the ray is on its way in (1) or out again (-1)
  float phi0 = 0.0, r0 = 0.0; vec2 p0 = vec2(0.0); vec3 h0 = vec3(0.0);
  bool fast = false, begun = false;
  float deep = 0.0, share = 0.0, sr = 0.0, sy = 0.0, veil = 0.0, clear = 1.0; vec2 sp = vec2(0.0);
  for (int n = 0; n < 2 * SHELLS + 24; n++) {
    // the next place along the path: the next shell, or the ray's nearest point, where it turns back out
    // (once the gas hides everything beyond, the shells in the body of the disk are passed over: the amount of gas is as good from longer pieces)
    float phi1, r1; bool shell = true, back = false; int k = j;
    if (fast) while (k > 0 && k < SHELLS && SHELL[k] < ROUT - 0.05 && SHELL[k] > 3.45 && (way < 0 || !away || SHELL[k] > closest)) k += way;
    if (way > 0 && (k >= SHELLS || (away && SHELL[k] <= closest))) {
      if (!away || k == 0) break;   // (fallen in past the last of the gas; or never within reach of it)
      phi1 = mid; r1 = closest; back = true;
    } else if (k < 0) break;        // (out past the gas again)
    else {
      float q = mix(texelFetch(uShell, at + ivec2(k, 0), 0).r, texelFetch(uShell, at + ivec2(k, 1), 0).r, row.y);
      phi1 = away ? mid - float(way) * sqrt(max(q, 0.0)) : q - cam; r1 = SHELL[k];
    }
    // ...unless the meeting ends first, or that is too far round the hole for a straight piece: then a place on the way, from the table of paths
    if (begun) {
      float stop = min(edge, phi0 + clamp(0.08 * r0, 0.2, HOP));   // (near the hole, where the path curves most, the pieces are kept shorter)
      if (phi1 > stop + 1e-5) { phi1 = stop; r1 = 1.0 / state(row, E, (cam + phi1) / E.x).x; shell = false; }
    }
    vec2 p1 = r1 * vec2(cos(phi1), sin(phi1));
    vec3 h1 = level(dot(p1, up));
    if (begun) piece(p0, h0, p1, h1, 1.5 * (phi1 - phi0) * (phi1 - phi0), fast, deep, share, sr, sp, sy, veil, clear);
    begun = true; p0 = p1; h0 = h1; phi0 = phi1; r0 = r1;
    if (veil > FULL) fast = true;
    if (phi1 >= edge - 1e-5) {   // one meeting is over, the next begins
      note(which, a, gas, rise, deep, share, sr, sp, sy, er.xz, et.xz);
      if (++which == 2) return;
      edge += PI; deep = 0.0; share = 0.0; sr = 0.0; sy = 0.0; veil = 0.0; clear = 1.0; sp = vec2(0.0);
      if (fast && !shell) {   // (shells were being passed over: the next one is the first that still lies ahead)
        if (way > 0) { while (j < SHELLS && SHELL[j] > r1 - 1e-4) j++; } else { while (j >= 0 && SHELL[j] < r1 + 1e-4) j--; }
      }
      fast = false;
    }
    if (shell) { if (back) { way = -1; j = k - 1; } else j = k + way; }
  }
  note(which, a, gas, rise, deep, share, sr, sp, sy, er.xz, et.xz);
}
// Walking is the costly part, and what it gives changes only gently from one pixel to the next. So when many
// rays need it (seen from near level), every other ray each way is walked first, into a small picture. Where
// the four of those round a pixel agree well enough, the pixel takes its answer from between them, and only
// where they do not (at an edge of the gas, at the rim of the shadow) is its own ray walked.
// (at: the pixel; away: whether its ray misses the hole. Gives false when the ray has to be walked after all.)
bool borrow(vec2 at, bool away, out vec4 fat, out vec2 gas, out vec2 rise) {
  fat = vec4(0.0); gas = vec2(0.0); rise = vec2(0.0);
  vec2 c = 0.5 * (at - 1.0), base = floor(c), f = c - base;
  ivec2 top = textureSize(uWB, 0) - 1;
  vec4 A[4], B[4];
  for (int i = 0; i < 4; i++) {
    ivec2 q = clamp(ivec2(base) + ivec2(i & 1, i >> 1), ivec2(0), top);
    A[i] = texelFetch(uWA, q, 0); B[i] = texelFetch(uWB, q, 0);
    if (B[i].x < 0.0 || (B[i].z > 0.0) != away) return false;   // (not walked there; or on the other side of the shadow's rim)
  }
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  for (int m = 0; m < 2; m++) {
    vec4 g = vec4(B[0][m], B[1][m], B[2][m], B[3][m]);
    float least = min(min(g.x, g.y), min(g.z, g.w)), most = max(max(g.x, g.y), max(g.z, g.w));
    if (most <= 0.0) continue;   // (no gas for any of the four)
    if (least <= 0.0 || most > 1.50 * least) return false;
    vec2 p0 = m == 0 ? A[0].xy : A[0].zw, p1 = m == 0 ? A[1].xy : A[1].zw, p2 = m == 0 ? A[2].xy : A[2].zw, p3 = m == 0 ? A[3].xy : A[3].zw;
    vec2 span = max(max(p0, p1), max(p2, p3)) - min(min(p0, p1), min(p2, p3));
    if (max(span.x, span.y) > 0.4) return false;
    vec2 p = w.x * p0 + w.y * p1 + w.z * p2 + w.w * p3;
    if (m == 0) { fat.xy = vec2(length(p), atan(p.y, p.x)); gas.x = dot(w, g); } else { fat.zw = vec2(length(p), atan(p.y, p.x)); gas.y = dot(w, g); }
  }
  rise = vec2(dot(w, abs(vec4(B[0].z, B[1].z, B[2].z, B[3].z)) - 8.0), dot(w, vec4(B[0].w, B[1].w, B[2].w, B[3].w)));
  return true;
}
// Whether a ray has to be walked on account of where it comes within reach of the gas (hs: its height there and
// how steeply it is rising): it does if it passes at a shallow angle and is in the gas there, or is heading
// down into it. (1 if so, 0 if not. This is asked only of a ray that does not go on from there to cross the
// middle of the disk at a place the table gives.)
float brush(vec2 hs) {
  float clear = hs.x * hs.y >= 0.0 ? abs(hs.x) : abs(hs.x) - 31.0 * abs(hs.y);   // (the gas reaches no further than 31 across)
  return (1.0 - smoothstep(SHALLOW, STEEP, abs(hs.y))) * (1.0 - smoothstep(3.6 * TALL, 4.4 * TALL, clear));
}
// one meeting, from the two answers for it (the place and the amount of gas, first with the disk's thickness
// worked out, then with the disk taken as a flat sheet) and how much the second is to count
void join(vec2 fat, float gasFat, vec2 thin, float gasThin, float sheet, out vec2 place, out float m) {
  float deep = mix(gasFat, gasThin, sheet);
  place = vec2(0.0); m = 1.0;
  if (deep <= 0.0) return;
  if (gasFat > 0.0 && gasThin > 0.0) { float by = thin.y - fat.y; by -= TAU * round(by / TAU); place = vec2(mix(fat.x, thin.x, sheet), fat.y + sheet * by); }
  else place = gasFat > 0.0 ? fat : thin;
  m = 1.0 / deep;
}

// which of the aims added up for the thin ring is x steps away from the circling ray (see main)
float number(float x) { x *= CROWD; return (x + log(1.0 - exp(-x))) / CROWD; }
// Finds where the ray of one pixel goes. With lite set, only the light of the thin ring is wanted (the later meetings).
// (rise: for each of the first two meetings, how high in the disk the ray ran, see note)
void follow(vec2 at, bool lite, out vec4 a, out vec2 mu, out float esc, out float ring, out vec2 rise) {
  a = vec4(0.0); mu = vec2(1.0); esc = 0.0; ring = 0.0; rise = vec2(0.0);
#ifdef COARSE
  mu = vec2(-1.0);   // (in the small picture: nothing walked here, unless it is set below)
#endif
  vec3 dir = normalize(uCam * vec3(at - uCentre, uF));
  float d = length(uPos);
  vec3 er = uPos / d;
  float c = -dot(dir, er);
  vec3 tv = dir + c * er;
  float s = max(length(tv), 1e-5);
  vec3 et = tv / s;
  float b = uReach * s;   // how wide of the hole the ray is aimed
  // from the table: the angle round the hole (counted from far away) at which the ray passes the camera, the angle
  // at which its path ends, and the angle at which it comes within reach of the disk's gas
  vec2 row = rows(b);
  vec4 e0 = texelFetch(uEnds, ivec2(0, int(row.x)), 0), e1 = texelFetch(uEnds, ivec2(0, int(row.x) + 1), 0), e = mix(e0, e1, row.y);
  vec3 E = vec3(max(e.y, 1e-7), e0.y, e1.y);
  float last = E.x - e.x;   // the angle round the hole, counted from the camera, at which the ray is lost: away to the sky, or into the hole
  if (b > ROUT + 1.5) {   // it passes too wide of the hole to meet the disk: all there is to know is where it ends up pointing
    esc = 1.0;
    if (!lite) a = sky(last, er, et);
    return;
  }
  if (lite && last < TAU) return;   // (the thin ring is made by light that has been right round the hole)
  float turn = mod(atan(-er.y, et.y), PI);   // angle around the hole at which the ray first crosses the middle of the disk
  if (turn < 1e-3) turn += PI;
  float lean = length(vec2(er.y, et.y));   // how much the plane the ray moves in is tilted against the disk
  float edge = mix(turn + 0.5 * PI, 1.5 * PI, 1.0 - smoothstep(0.02, 0.055, lean));   // where the first meeting ends (see walk, above)
  if (!lite) {
    // The first two meetings are the ones seen as pictures of the disk. A ray that goes through the disk at a
    // fair angle sees it as good as a flat sheet: where it crosses, and how squarely, come straight from the
    // table. A ray that passes through at a shallow angle, or runs along in the gas, is walked (need: how much so).
    float uin = 1.0 / (ROUT + 1.0), vin = sqrt(max(1.0 / (b * b) - uin * uin + 2.0 * uin * uin * uin, 0.0));   // (u and its rate of change where the ray comes within reach of the gas)
    float reach = e.z - e.x, leave = E.x - e.z - e.x;   // the angles round the hole at which it comes within reach, and (if it gets away) goes out of reach again
    vec2 hin = height(reach, uin, vin, er, et), hout = height(leave, uin, -vin, er, et);
    hout.y = -hout.y;   // (the way out is looked at backwards, so that it reads as a way in)
    // which crossing of the middle the ray is heading for as it comes within reach (and has just come from as it
    // leaves); -1 if it is heading away from the middle there
    float kin = hin.x * hin.y < 0.0 ? ceil((reach - turn) / PI) : -1.0, kout = hout.x * hout.y < 0.0 ? floor((leave - turn) / PI) : -1.0;
    float need = 0.0;
    vec4 thin = vec4(0.0), fat = vec4(0.0); vec2 gasThin = vec2(0.0), gasFat = vec2(0.0), riseFat = vec2(0.0);
    for (int k = 0; k < 2; k++) {
      float phi = turn + float(k) * PI;
      if (phi >= last) break;
      vec2 st = state(row, E, (e.x + phi) / E.x);
      float r = 1.0 / st.x, about = 1.0 / (1.0 + st.y * st.y / (st.x * st.x));   // (about: how much of its way the ray is going round the hole there and not towards or away from it, as a square)
      float slant = lean * sqrt(about);   // how squarely it goes through
      if (r < ROUT + 2.0) {
        need = max(need, 1.0 - smoothstep(SHALLOW, STEEP, slant));
        if (float(k) == kin) kin = -2.0;     // (the gas it meets on its way in belongs to this crossing, which the table gives)
        if (float(k) == kout) kout = -2.0;   // (and likewise on its way out)
      }
      // The gas is spread a little way along the ray to either side of the crossing, so the place to note is the
      // middle of the gas the ray goes through, and that is not quite the crossing: the path is curved, and near
      // the disk's inner and outer edges part of the spread is missing. (These are the answers walking the ray gives, worked out on paper.)
      float spread = TALL * TALL / (lean * lean), wide = spread * st.y * st.y / (st.x * st.x);   // (wide: how far the gas is spread towards and away from the hole, as a square)
      float mean = r + 0.5 * st.x * (1.0 - 9.0 * st.x + 6.0 * st.x * about) * spread;
      float wi = inversesqrt(wide + 0.03), wo = inversesqrt(wide + 0.05);
      vec2 inside = cut((mean - 2.55) * wi), outside = cut((ROUT + 0.5 - mean) * wo);   // (no gas lies nearer the hole than about 2.55, or further out than just past the disk's edge)
      float pull = inside.y * wi - outside.y * wo;
      // (a crossing out past the last of the gas only finds what the thin end of the spread reaches back to: hardly any, and soon none)
      float past = (mean - ROUT - 1.0) * inversesqrt(wide + 1e-6);
      if (past > 0.0) { float m = 1.0 / (past + 2.0 / (past + 1.6)), g = 6.0 * wide * m * m; outside.x = min(outside.x, thinEnd(past) * g / (1.0 + g)); }
      mean += wide * pull;
      // how much gas it goes through: more the less squarely it goes, and a little more again because its path curves; less by what the edges cut off
      float deep = inside.x * outside.x * smoothstep(RIN - 0.35, RIN + 0.35, mean) * (1.0 + spread * st.x * st.x * st.x * (7.5 * (1.0 - about) + 4.5 * st.x * about * about)) / slant;   // (the disk has an inner edge)
      if (deep >= 2e-4) {
        float on = phi + spread * st.y * (3.0 * st.x * st.x * about - pull);   // (how far round the hole that middle is)
        vec2 p = cos(on) * er.xz + sin(on) * et.xz;
        if (k == 0) { thin.xy = vec2(mean, atan(p.y, p.x)); gasThin.x = deep; } else { thin.zw = vec2(mean, atan(p.y, p.x)); gasThin.y = deep; }
      }
    }
    if (kin != -2.0) need = max(need, brush(hin));
    if (kout != -2.0 && b > CRIT) need = max(need, brush(hout));
#ifdef COARSE
    // (the small picture: only what walking gives, kept as places on the disk so that it can be averaged)
    if (need > 0.0) { walk(row, E, e.x, 1.0 / max(e.w, 1e-6), b > CRIT, er, et, edge, fat, gasFat, riseFat); mu = gasFat; }
    a = vec4(fat.x * cos(fat.y), fat.x * sin(fat.y), fat.z * cos(fat.w), fat.z * sin(fat.w)); rise = riseFat; esc = b > CRIT ? 1.0 : 0.0;
    return;
#else
    if (need > 0.0 && !(uCoarse > 0.5 && borrow(at, b > CRIT, fat, gasFat, riseFat))) walk(row, E, e.x, 1.0 / max(e.w, 1e-6), b > CRIT, er, et, edge, fat, gasFat, riseFat);
#endif
    rise = need * riseFat;   // (a flat sheet has no height)
    join(fat.xy, gasFat.x, thin.xy, gasThin.x, 1.0 - need, a.xy, mu.x);
    join(fat.zw, gasFat.y, thin.zw, gasThin.y, 1.0 - need, a.zw, mu.y);
  }
  if (b > CRIT && last < edge + 3.0 * PI) {   // it gets away (a ray that circles the hole more than twice first is left to the thin ring)
    esc = 1.0;
    if (!lite && a.x == 0.0 && a.z == 0.0) a = sky(last, er, et);
  }
  // the later meetings are squeezed into the thin ring. For them the disk is a flat sheet: where each crossing
  // is comes straight from the table, and how squarely the sheet is met
  for (int k = 2; k < 6; k++) {
    float phi = turn + float(k) * PI, which = max(ceil((phi - edge) / PI), 0.0);   // (which: how many meetings were over before this crossing)
    if (phi >= last || which > 3.5) break;
    if (which < 1.5) continue;
    vec2 st = state(row, E, (e.x + phi) / E.x);
    float r = 1.0 / st.x;
    if (r > RIN && r < ROUT) { float pass = 1.0; ring += 1.6 * layer(r, lean / sqrt(1.0 + st.y * st.y / (st.x * st.x)), 0.0, vec2(0.0), 1.0, pass).r; }
  }
}
#ifdef COARSE
// the small picture: one ray for every four pixels of the full one, the one through the corner they share
void main() {
  vec4 a; vec2 mu, rise; float esc, ring;
  follow(2.0 * gl_FragCoord.xy, false, a, mu, esc, ring, rise);
  oA = a; oB = vec4(mu, (rise.x + 8.0) * (esc > 0.5 ? 1.0 : -1.0), rise.y); oC = vec4(0.0);
}
#else
void main() {
  vec4 a; vec2 mu, rise, s2; float esc, ring;
  follow(gl_FragCoord.xy, false, a, mu, esc, ring, rise);
  // Light that circles the hole before leaving makes a ring far thinner than a pixel. What a pixel shows of it is
  // that light spread a little to either side, the way a lens spreads a bright line: most of it within a pixel,
  // dying away smoothly beyond. (That gives the ring the soft width it has on film, and gives a very bright
  // stretch of it a soft edge where a sharp-sided spread would give a hard, stepped one.) The light depends on
  // how wide of the hole a ray is aimed, and crowds in towards the aim of the ray that circles for ever, from
  // both sides. So the rays added up are a fixed set of aims, ever closer together towards that one and never a
  // pixel apart, taken along the line from the hole's centre through the pixel. Every pixel round the ring adds
  // up the same rays, so the line comes out even, with nothing left to chance.
  ring = 0.0;
  vec2 from = gl_FragCoord.xy - uCentre;
  float far = length(from), room = uReach * uReach - CRIT * CRIT, per = uF * uReach * uReach / (room * sqrt(room));   // (per: how many pixels further out a ray lands for being aimed one unit wider)
  if (far + REACH > uR - RINGIN * per && far - REACH < uR + RINGOUT * per) {
    vec2 n = from / max(far, 1e-3);
    vec4 a2; vec2 m2; float e2, r2;
    // The aims are numbered: number s is aimed h * log(1 + exp(CROWD * s)) / CROWD away from the circling ray.
    // Far from it that puts them APART pixels apart; close to it, each a fixed share closer than the last.
    float h = APART / per;
    for (int side = 0; side < 2; side++) {
      float dirn = side == 0 ? 1.0 : -1.0;   // (wider than the circling ray first, then nearer)
      // only the aims whose light lands within reach of this pixel
      float lo = max(max(dirn * (far - uR) - REACH, 0.0) / per, LEAST), hi = min((dirn * (far - uR) + REACH) / per, side == 0 ? RINGOUT : RINGIN);
      if (hi <= lo) continue;
      float s = floor(number(hi / h)), stop = number(lo / h);
      for (int i = 0; i < TRIES && s >= stop; i++) {
        float grow = exp(CROWD * s), b = CRIT + dirn * h * (grow < 1e-3 ? grow : log(1.0 + grow)) / CROWD;
        float land = uF * b / sqrt(uReach * uReach - b * b), k = 1.0 / cosh((land - far) / SOFT);   // (land: how far from the hole's centre that ray is on the screen)
        follow(uCentre + n * land, true, a2, m2, e2, r2, s2);
        ring += r2 * max(k * k - FLOOR, 0.0) * h * grow / (1.0 + grow) * per;   // (its light, the share of it that reaches this pixel, and how much room there is between it and the next aim)
        s -= 1.0;
      }
    }
    ring /= SPREADS;
  }
  oA = a; oB = vec4(mu, esc, ring); oC = vec4(rise, 0.0, 1.0);
}
#endif`;

// the same, for the small picture that is walked first when the disk is seen from near level (see borrow, above)
export const WALK = BEND.replace('#version 300 es', '#version 300 es\n#define COARSE 1');
