// What is drawn every frame: the disk with its streaks moved along their orbits, the stars, the glow and the film grain.
import { LAYER } from '../constants.js';
import { DISK } from './disk.js';

export const FRAME = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uA, uB, uC, uNoise, uGlow;
uniform vec2 uGlowSize, uThin; uniform float uTime, uSpin, uLayer, uFade, uStep, uStar, uSky; uniform vec3 uBack;
out vec4 o;
${DISK}
const float LAYER = ${LAYER.toFixed(3)};
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// the streaks: the disk is cut into thin rings, each turning at the speed of its own orbit, at four finenesses
const float DENS[4] = float[4](6.0, 18.0, 54.0, 160.0);
const float WRAP[4] = float[4](1.0, 1.0, 2.0, 4.0);
const float GAIN[4] = float[4](0.4, 0.6, 0.6, 0.35);
const float FINE[4] = float[4](0.3, 0.5, 1.6, 2.4);    // out where the gas is broken up, the wide streaks count for less
const float BREAK[4] = float[4](0.0, 0.15, 0.5, 0.6);   // and how broken each fineness becomes there
const float SLOW = 9.0;      // how many rings the slow unevenness has (for each step in the logarithm of the radius)
const float WIDTHS = 0.05;   // how much it squeezes the outer filaments together here and spreads them there
const float LIGHTS = 1.5;    // and how much it makes some stretches of them stand out and others fade
// one ring of the streak image: x is its long smooth streak here, y its short broken one
vec2 ring(float i, float d, float wrap, float th, float k) {
  float w = uSpin * exp(-1.5 * (i + 0.5) / d);
  return textureLod(uNoise, vec2((th + w * uTime) * wrap / TAU + fract(i * 0.6180339), (mod(i + k * 61.0, 256.0) + 0.5) / 256.0), 0.0).rg - 0.5;
}
// a slow, wide unevenness over the disk, turning with the gas (about -0.5 to 0.5)
float uneven(float lr, float th, float k) {
  float q = lr * SLOW, i = floor(q), f = q - i, s = f * f * (3.0 - 2.0 * f);
  return (ring(i, SLOW, 1.0, th, k).x * (1.0 - s) + ring(i + 1.0, SLOW, 1.0, th, k).x * s) * inversesqrt((1.0 - s) * (1.0 - s) + s * s);
}
// x: the streak at this spot; y: the widest streaks alone (they make the dark lanes)
vec2 streaks(float r, float mu, float lr, float th, float fl, float ft) {
  float g = 0.0, lane = 0.0, wander = 0.0;
  // long filaments with a little turbulence in the body of the disk; broken, grainy ones in the thin field beyond
  // it, where it is seen at a glancing angle (from above it stays long filaments)
  float rough = 0.15 + 0.85 * smoothstep(9.5, 11.5, r) * (1.0 - smoothstep(0.14, 0.24, mu));
  float grains = rough * smoothstep(0.13, 0.18, mu);   // (at a shallower angle still the grains line up into filaments: broken, they would show as specks)
  // towards the outside the filaments differ in width and brightness, so that they do not lie there like combed hair
  float vary = smoothstep(6.0, 9.0, r) * (1.0 - smoothstep(0.3, 0.9, fl * SLOW)) * (1.0 - smoothstep(0.08, 0.3, ft)), light = 0.0;
  if (vary > 0.0) { lr += WIDTHS * vary * uneven(lr, th, 4.0); light = vary * uneven(lr, th, 5.0); }
  for (int k = 0; k < 4; k++) {
    // a fineness too small to see at this spot is left out, so nothing shimmers
    float lod = (1.0 - smoothstep(0.3, 0.9, fl * DENS[k])) * (1.0 - smoothstep(0.08, 0.3, ft * WRAP[k]));
    if (lod <= 0.0) continue;
    float q = (lr + wander) * DENS[k], i = floor(q), f = q - i, s = f * f * (3.0 - 2.0 * f);
    vec2 n = (ring(i, DENS[k], WRAP[k], th, float(k)) * (1.0 - s) + ring(i + 1.0, DENS[k], WRAP[k], th, float(k)) * s) * inversesqrt((1.0 - s) * (1.0 - s) + s * s);
    float broken = 1.3 * n.y * (1.0 - smoothstep(0.004, 0.012, ft * WRAP[k]));
    g += GAIN[k] * mix(1.0, FINE[k], rough) * lod * mix(n.x, broken, grains * BREAK[k]);
    if (k == 0) wander = 0.07 * lod * n.x;   // the widest streaks bend the finer ones, so the filaments wander
    if (k < 2) lane += (k == 0 ? 0.5 : 0.7) * lod * n.x;
  }
  return vec2(g * max(1.0 + LIGHTS * light, 0.5) + 0.2 * light, lane);
}
// a slow drift from 0 to 1 over the sky, which gathers the stars loosely together here and thins them out there
float drift(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  vec4 z = vec4(i.z, i.z, i.z + 1.0, i.z + 1.0) * 57.0 + vec4(0.0, 1.0, 0.0, 1.0) + i.x;   // (the corners of the box round this spot)
  vec4 low = vec4(hash(vec2(z.x, i.y)), hash(vec2(z.y, i.y)), hash(vec2(z.z, i.y)), hash(vec2(z.w, i.y)));
  vec4 top = vec4(hash(vec2(z.x, i.y + 1.0)), hash(vec2(z.y, i.y + 1.0)), hash(vec2(z.z, i.y + 1.0)), hash(vec2(z.w, i.y + 1.0)));
  vec4 m = mix(low, top, f.y);
  return mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.z);
}
// The stars, fixed on the sky. The sky is cut into small squares (cells of them each way on the six faces of a box
// around the camera) and a share of them hold a star. d is where on the sky this pixel's ray ends up pointing; dx
// and dy are how that changes from this pixel to the next across and up. A star is a point of light, so however
// much the hole bends and stretches the sky, it is drawn as a small round dot at the place it is bent to.
// As in the real sky most are faint and few are bright: least is the light of the faintest, most of the brightest.
// glow is how much of a star's light is spread softly around it, as a lens does (it only shows round bright ones).
vec3 stars(vec3 d, vec3 dx, vec3 dy, float cells, float share, float least, float most, float glow) {
  vec3 m = abs(d); vec2 uv; float face;
  if (m.x >= m.y && m.x >= m.z) { uv = d.yz / m.x; face = d.x > 0.0 ? 0.0 : 1.0; }
  else if (m.y >= m.z) { uv = d.xz / m.y; face = d.y > 0.0 ? 2.0 : 3.0; }
  else { uv = d.xy / m.z; face = d.z > 0.0 ? 4.0 : 5.0; }
  vec2 cell = floor((uv * 0.5 + 0.5) * cells), id = cell + face * 211.0 + cells;
  float roll = hash(id) / share;
  if (roll > 1.0) return vec3(0.0);
  vec2 p = (cell + 0.25 + 0.5 * vec2(hash(id + 7.1), hash(id + 3.7))) * 2.0 / cells - 1.0;
  float side = mod(face, 2.0) < 0.5 ? 1.0 : -1.0, near = 1.0 / (1.0 + dot(p, p));
  vec3 at = (face < 2.0 ? vec3(side, p) : face < 4.0 ? vec3(p.x, side, p.y) : vec3(p, side)) * sqrt(near);
  // (squares towards the corners of a face cover less of the sky, so fewer of them get a star; and so do those where the stars are thin)
  if (roll > near * sqrt(near) * mix(0.4, 1.0, smoothstep(0.3, 0.7, drift(3.5 * at + 40.0)))) return vec3(0.0);
  // how many pixels away the star is: the change of direction from pixel to pixel, turned round
  vec3 off = at - d;
  float aa = dot(dx, dx), ab = dot(dx, dy), bb = dot(dy, dy), det = aa * bb - ab * ab;
  if (det <= 0.0) return vec3(0.0);
  vec2 to = vec2(bb * dot(dx, off) - ab * dot(dy, off), aa * dot(dy, off) - ab * dot(dx, off)) / det;
  float away = length(to), wide = cells * sqrt(aa + bb), light = min(least * pow(hash(id + 1.3), -0.75), most);   // (wide: how much of a square one pixel takes in)
  // the bending also gathers or thins the light of a star: brighter where the sky is stretched out, fainter where it is
  // squeezed together (and left out right beside the hole, where a pixel takes in so much sky they would only flicker)
  light *= min(uSky / sqrt(det), 2.5) * (1.0 - smoothstep(0.15, 0.4, wide));
  float point = max(0.36 * uStar, 0.55), warm = 2.0 * hash(id + 5.9);
  vec3 hue = mix(mix(vec3(0.5, 0.7, 1.0), vec3(1.0, 0.97, 0.93), min(warm, 1.0)), vec3(1.0, 0.66, 0.38), max(warm - 1.0, 0.0));   // (from blue-white through white to amber)
  return light * hue * (exp(-0.5 * away * away / (point * point)) + glow * exp(-away / (1.2 * uStar)) * (1.0 - smoothstep(0.02, 0.05, wide)));
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uA, at, 0), b = texelFetch(uB, at, 0);
  vec2 rise = texelFetch(uC, at, 0).rg;
  float l1 = a.x > 0.0 ? log(a.x) - LAYER * rise.x : 0.0, l2 = a.z > 0.0 ? log(a.z) - LAYER * rise.y : 0.0;
  float f1 = max(fwidth(l1), uLayer * min(rise.x, 1.0)), f2 = max(fwidth(l2), uLayer * min(rise.y, 1.0));   // (how much of that one pixel takes in; never less than it does of the layers)
  vec2 t1 = vec2(dFdx(a.y), dFdy(a.y)), t2 = vec2(dFdx(a.w), dFdy(a.w));
  t1 -= TAU * round(t1 / TAU); t2 -= TAU * round(t2 / TAU);
  vec3 point = vec3(cos(a.w) * cos(a.y), sin(a.w), cos(a.w) * sin(a.y));   // (for a ray that got away: where on the sky it points)
  vec3 px = dFdx(point), py = dFdy(point);
  vec3 c = vec3(0.0); float through = 1.0;
  if (a.x > 0.0) c += layer(a.x, b.x, a.y - front(), streaks(a.x, b.x, l1, a.y, f1, abs(t1.x) + abs(t1.y)), 0.0, through);
  if (a.z > 0.0) c += layer(a.z, b.y, a.w - front(), streaks(a.z, b.y, l2, a.w, f2, abs(t2.x) + abs(t2.y)), 1.0, through);
  c += through * b.a * tint(5.0);
  // Beside the page nothing may show where the picture ends: its sky has to be the page's own colour there, with
  // no edge on the way. So everything that lifts the sky (the haze, the grain on it, the stars) dies away in
  // rings round the hole, as the glow of a light does, and is gone before the side by the text.
  // (out: how far this spot is from the hole, as a share of the way from the hole to that side)
  float out_ = uFade > 0.0 ? length(gl_FragCoord.xy - uCentre) / uFade : 0.0;
  float sky = 1.0 - smoothstep(0.5, 0.97, out_); sky *= sky * sky;
  if (a.x == 0.0 && a.z == 0.0 && b.z > 0.5 && out_ < 0.97) {   // (a great many faint ones, and a few bright ones)
    vec3 far = stars(point, px, py, 130.0, 0.36, 0.09, 1.6, 0.0) + stars(point, px, py, 24.0, 0.6, 1.6, 12.0, 0.045);
    c += far * (1.0 - smoothstep(0.6, 0.97, out_));
  }
  vec3 haze = texture(uGlow, gl_FragCoord.xy / (uGlowSize * uStep)).rgb;
  c += sky * haze / (1.0 + 0.25 * dot(haze, vec3(0.3, 0.6, 0.1)));   // (eased off a little where it is strongest)
  // zoomed in, the disk reaches towards the text: its light is thinned away well before it gets there, in rings
  // round the hole as well (the faint parts go first and the bright core last, the way gas thins out, so that
  // no edge shows)
  if (uThin.x > 0.0) { float thin = clamp((uThin.x - out_) / (uThin.x - uThin.y), 0.0, 1.0); c *= thin * thin * thin; }
  c = pow(1.0 - exp(-c * EXPOSURE), vec3(1.0 / 2.2));   // the exposure: bright light rolls off towards white, as on film
  float grain = hash(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0) - 0.5;
  // (film grain: strongest in the middle greys, and next to none in the black sky or where the picture burns out
  // to white. As much as the film still has; what is left everywhere is half a level, which only hides banding.)
  float grey = dot(c, vec3(0.3, 0.6, 0.1));
  c += grain * 0.0204 * pow(max(4.0 * grey * (1.0 - grey), 0.0), 0.8);
  o = vec4(uBack + (1.0 - uBack) * clamp(c, 0.0, 1.0) + grain / 255.0, 1.0);
}`;
