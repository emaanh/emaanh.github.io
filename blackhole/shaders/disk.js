// How the disk looks: its colours, how its brightness falls away, how much light gets through it. This is not a
// shader of its own; it is put into each of the others that need to know (see bend, glow and frame).
import { OUT } from '../constants.js';

export const DISK = /* glsl */ `const float PI = 3.14159265, TAU = 6.2831853;
const float RIN = 4.0, ROUT = ${OUT.toFixed(1)};   // where the disk starts and ends
const float CONTRAST = 2.4, EXPOSURE = 1.0;
uniform vec2 uCentre; uniform float uF; uniform vec3 uPos; uniform mat3 uCam;   // where the camera is and how it is turned
uniform float uHigh;   // how far up over the disk the camera is: 0 when low, 1 from straight above
uniform float uFlat;   // 1 when the camera is level with the disk, 0 from a few degrees above or below it
uniform float uWay;    // 1 the right way up, -1 once the camera has gone over the top or under the bottom and sees the disk upside down
// colour of the glow at radius r: peach near the hole, deeper orange at the edge
vec3 tint(float r) { return mix(vec3(1.0, 0.34, 0.2), vec3(1.0, 0.21, 0.06), smoothstep(6.5, 10.8, r)); }
// strength of the glow at radius r: far stronger near the hole, where the picture burns out to white as film
// does, and fading to brown past the edge. Seen nearly edge on (small mu) the gas is brighter still, the
// innermost most of all: white either way, but that extra light is what throws the bloom and the haze over
// the hole. From high above the disk it is turned down, so that it does not all burn out to white.
// (facing is 1 for the part of the disk in front of the hole, 0 round at its sides: in the film the bloom
// comes off the band in front. It is left out when the camera is level, and comes in over the first few degrees)
float power(float r, float mu, float facing) {
  float edgeOn = 1.0 - smoothstep(0.12, 0.22, mu);
  return max(8.5 * pow(6.0 / max(r, mix(6.5, 4.4, edgeOn)), 3.2), 2.8) * (1.0 - 0.7 * smoothstep(9.0, 13.0, r))
    * (1.0 + edgeOn * (2.2 + 26.0 * (1.0 - uFlat) * facing * (1.0 - smoothstep(4.5, 7.5, r)))) * (1.0 - 0.5 * uHigh);
}
// One sheet of the disk, as the film shows it. g.x is the streak at this spot (above zero where the gas is
// denser), g.y the widest streaks alone, mu is how squarely the ray meets the sheet (a grazing ray passes
// through more gas), and where is the spot's angle round the disk from the side nearest the camera.
// The gas is solid near the hole and thins out fast past about 9. Beyond that lies a thin field of grains;
// in the film it shows to the front and left, so that is where it is put, whichever way the disk is turned.
// second is 1 for the sheet seen the second time a ray meets the disk (the arc tucked under the hole): in the
// film that arc is wider and reaches closer in than a thin sheet would show, so there the disk is taken as larger.
vec3 layer(float r, float mu, float where, vec2 g, float second, inout float through) {
  second *= 1.0 - uFlat;   // (seen level, the pictures of the far side above and below the hole are mirror images, so they are drawn alike)
  float rr = r - 0.26 * second * max(1.0 - 3.0 * uHigh, 0.0) * max(r - 3.5, 0.0);   // (only for low views, as in the film)
  float edge = smoothstep(3.9 - 1.7 * second, 4.9 + 0.6 * second, r);
  float edgeOn = 1.0 - smoothstep(0.12, 0.22, mu);
  float side = abs(where - TAU * round(where / TAU));   // how far round from the front, 0 to half a turn
  float thin = smoothstep(9.0, 11.5, rr) * edgeOn;   // (the thin outer gas, where it is seen at a glancing angle)
  float calm = max(0.5 * second, 0.6 * smoothstep(9.5, 11.0, rr) * (1.0 - edgeOn));   // (gentler under the hole, and where the thin gas is seen more squarely)
  float dens = exp2(mix(CONTRAST, 4.5, thin) * g.x * (1.0 - calm));
  float body = exp(-2.5 * max(rr - 0.6 * g.x - 8.9 - 0.2 * edgeOn, 0.0));
  float turn = where - 0.5 * uWay - TAU * round((where - 0.5 * uWay) / TAU);   // (left on the screen is the other way round the disk when it is seen upside down)
  float field = 0.014 * dens * smoothstep(9.5, 11.0, rr) * (1.0 - smoothstep(12.5, 13.8, rr)) * mix(exp(-turn * turn / 0.25), 0.25, uHigh);
  float t = exp(-4.0 * edge * edge * (body + field) * (1.0 - smoothstep(13.0, ROUT, r)) * dens / (mu + 0.04));
  float lane = smoothstep(0.02, -0.3, g.y) * smoothstep(5.5, 7.5, rr);   // darker, pinker lanes between the bright streaks
  vec3 c = mix(tint(rr), vec3(1.0, 0.17, 0.05), 0.25 * lane) * power(rr, mu, 1.0 - smoothstep(0.6, 1.4, side)) * pow(dens, mix(1.1, 0.5, thin)) * (1.0 - 0.3 * lane) * (1.0 - t) * through;
  through *= t;
  return c;
}
// roughly how much gas the disk holds at radius r, without its streaks (used to tell how far into the disk a ray skimming along it can see)
float column(float r) {
  float e = smoothstep(3.9, 4.9, r);
  return e * e * (exp(-2.5 * max(r - 8.9, 0.0)) + 0.007 * smoothstep(9.5, 11.0, r) * (1.0 - smoothstep(12.5, 13.8, r))) * (1.0 - smoothstep(13.0, ROUT, r));
}
// the angle round the disk of the side nearest the camera
float front() { return atan(uPos.z, uPos.x); }`;
