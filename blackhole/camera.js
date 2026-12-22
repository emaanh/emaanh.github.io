// Where the camera is and what it sees from there. A pose is how far round the hole it is (turn), how high over the
// disk (lift), and how far zoomed in (near: 0 at the start, 1 closest).
import { CRIT, DEG, FAR, NEAR, OUT } from './constants.js';

const ROLL = 8 * DEG;   // tilt of the camera, so the disk's left end dips a little

// rises smoothly from 0 to 1 as t does
export function ease(t) { return t * t * (3 - 2 * t); }
export function clamp(x, least, most) { return Math.max(least, Math.min(most, x)); }

// how far from the hole the camera is when zoomed in by so much (each equal step of zoom brings it closer by the same share)
export function range(near) { return FAR * Math.pow(NEAR / FAR, near); }
// how large the hole's shadow looks from a distance, as an angle
export function seen(far) { return Math.asin(CRIT * Math.sqrt(1 - 2 / far) / far); }
// how far the disk reaches from the hole, in widths of the hole's shadow, at its widest (seen from straight
// above). The gas has faded to nothing a little inside its outer edge, which allows for light's bending
// making it look about one unit larger than it is.
export function diskReach(far) { return OUT / far / Math.tan(seen(far)); }

// the camera, looking at the hole: its place, and which way its right, its up and its view point
export function camera({ turn, lift, near }) {
  const far = range(near);
  const s = Math.sin(lift), c = Math.cos(lift), st = Math.sin(turn), ct = Math.cos(turn), sr = Math.sin(ROLL), cr = Math.cos(ROLL);
  const across = [ct, 0, -st], above = [-st * s, c, -ct * s];   // its right and its up before it is rolled
  return {
    pos: [far * st * c, far * s, far * ct * c],
    right: across.map((a, i) => cr * a - sr * above[i]),
    up: across.map((a, i) => sr * a + cr * above[i]),
    ahead: [-st * c, -s, -ct * c]
  };
}

// how far up over the disk the camera is, as the light is turned down: nothing below about 17 degrees, fully from about 65
export function high(lift) { return ease(clamp((Math.abs(Math.sin(lift)) - 0.3) / 0.6, 0, 1)); }
// ...and how nearly level with the disk: 1 when level, 0 from five degrees above or below
export function flat(lift) { return 1 - ease(Math.min(1, Math.abs(raised(lift)) / (5 * DEG))); }
// how far above the disk the camera is (below, if negative), however many times it has been taken over the top
function raised(lift) { return Math.asin(Math.sin(lift)); }
// whether the camera sees the disk the right way up (1) or, having gone over the top or under the bottom, upside down (-1)
export function way(lift) { return Math.cos(lift) < 0 ? -1 : 1; }
