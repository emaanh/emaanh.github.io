// The table of light paths. A ray of light passing the hole is described by u = 1 / radius as it goes round:
// u'' = -u + 3 u^2, with the angle round the hole as the clock. Far away u is 0, and how fast it grows there is
// set by how wide of the hole the ray is aimed (b). So each row of the table is one ray, followed in small
// steps from far away until it has fallen into the hole (u = 1/2) or come to its nearest point; a ray that
// misses goes out again the way it came in, mirrored.
//
// The table is in three parts:
//   ends   for each ray, four numbers: the angle at which it passes the camera (this one is filled in by aim,
//          below), the angle its whole path turns through, the angle at which it comes within reach of the disk's
//          gas, and u where it is nearest the hole
//   paths  u, and how fast u is changing, at evenly spaced shares of the way along the path
//   rings  where it crosses each shell
import { CLOSE, COLS, CRIT, INNER, OUT, OUTER, ROWS, SHELLS, WIDEST } from './constants.js';

const STEPS = 4096;           // room for the steps one ray is followed in
const GAS = 1 / (OUT + 1);    // u where a ray comes within reach of the gas: as far from the hole as the gas goes

// one step of that equation (s holds u and its rate of change; h is how far round the hole to go)
function march(s, h) {
  const u = s[0], v = s[1], au = v, av = -u + 3 * u * u;
  const u2 = u + 0.5 * h * au, v2 = v + 0.5 * h * av, bu = v2, bv = -u2 + 3 * u2 * u2;
  const u3 = u + 0.5 * h * bu, v3 = v + 0.5 * h * bv, cu = v3, cv = -u3 + 3 * u3 * u3;
  const u4 = u + h * cu, v4 = v + h * cv, du = v4, dv = -u4 + 3 * u4 * u4;
  s[0] = u + h * (au + 2 * bu + 2 * cu + du) / 6; s[1] = v + h * (av + 2 * bv + 2 * cv + dv) / 6;
}

// How wide of the hole the ray of each row is aimed: ever closer to the ray that circles for ever, from both sides.
// (the shader finds a ray's row the same way: see rows, in bend.js)
function aimOf(row) {
  return row < INNER
    ? CRIT - CLOSE * Math.exp((INNER - 1 - row) * Math.log(CRIT / CLOSE) / (INNER - 1))
    : CRIT + CLOSE * Math.exp((row - INNER) * Math.log(WIDEST / CLOSE) / (OUTER - 1));
}

function build() {
  const ends = new Float32Array(ROWS * 4), paths = new Float32Array(ROWS * COLS * 2), rings = new Float32Array(ROWS * SHELLS.length);
  const aims = new Float64Array(ROWS);
  const us = new Float64Array(STEPS), vs = new Float64Array(STEPS);   // the ray being followed: u and its rate of change after each step
  const s = [0, 0];                                                   // ...and at the place being looked at
  // looks at the place a little way (by) past step k
  function look(k, by) { s[0] = us[k]; s[1] = vs[k]; march(s, by); }

  // Follows the ray aimed b wide of the hole. Gives the size of its steps (h), the number of the last step it began
  // (end) and how far into that it went (to), the angle it has turned through by there (turns), and that of the
  // whole path (whole).
  function follow(b) {
    const h = Math.min(0.03, b / 32), falls = b < CRIT;
    let n = 0;
    s[0] = us[0] = 0; s[1] = vs[0] = 1 / b;
    while (n < STEPS - 2 && s[0] < 0.5 && s[1] > 0) { march(s, h); n++; us[n] = s[0]; vs[n] = s[1]; }
    // exactly how far into the last step the ray fell in, or was at its nearest
    const end = n - 1;
    let by = h;
    for (let i = 0; i < 6; i++) {
      look(end, by);
      by = Math.max(0, Math.min(h, by + (falls ? (0.5 - s[0]) / s[1] : s[1] / Math.max(s[0] - 3 * s[0] * s[0], 1e-9))));
    }
    const turns = end * h + by;
    return { b, h, end, falls, turns, to: turns - end * h, whole: falls ? turns : 2 * turns };
  }

  // the angle at which it comes within reach of the gas
  function reach({ h, end, turns }) {
    let k = 0;
    while (k < end && us[k + 1] < GAS) k++;
    let by = (GAS - us[k]) / vs[k];
    for (let i = 0; i < 4; i++) { look(k, by); by += (GAS - s[0]) / s[1]; }
    return Math.min(k * h + by, turns);
  }

  // u where it is nearest the hole
  function nearest({ end, to, falls }) { look(end, to); return falls ? 0.5 : s[0]; }

  // The angle at which it crosses each shell on its way in. For a ray that falls in, that angle itself is
  // kept. For one that gets away, what is kept is the square of how far round from its nearest point the
  // crossing is: that changes evenly from one ray to the next even where a ray only just reaches a shell,
  // and goes on evenly below zero for the rays that do not reach it.
  function crossings({ h, end, to, turns, falls }, most, start) {
    let k = 0;
    SHELLS.forEach((radius, j) => {
      const shell = 1 / radius;
      if (shell > most) { rings[start + j] = 2 * (most - shell) / (most - 3 * most * most); return; }
      while (k < end && us[k + 1] < shell) k++;
      let by = 0;
      for (let i = 0; i < 6; i++) {   // (finds where in the step u reaches the shell, allowing for the way u curves)
        look(k, by);
        const a = -s[0] + 3 * s[0] * s[0];
        by += Math.abs(a) < 1e-9 ? (shell - s[0]) / s[1] : (Math.sqrt(Math.max(s[1] * s[1] + 2 * a * (shell - s[0]), 0)) - s[1]) / a;
        by = Math.max(0, Math.min(k === end ? to : h, by));
      }
      const at = k * h + by;
      rings[start + j] = falls ? at : (turns - at) * (turns - at);
    });
  }

  // the places along its path
  function places({ h, end, turns, whole }, start) {
    for (let j = 0; j < COLS; j++) {
      let at = Math.min(whole, whole * j / (COLS - 1));   // (rounding can carry the last place a hair past the end of the path)
      const back = at > turns;
      if (back) at = whole - at;   // (on its way out again: the mirror image of its way in)
      const k = Math.min(end, Math.floor(at / h));
      look(k, at - k * h);
      paths[start + 2 * j] = s[0]; paths[start + 2 * j + 1] = (back ? -s[1] : s[1]) * whole;
    }
  }

  // the first row is aimed straight at the hole: it falls in without turning at all
  for (let j = 0; j < COLS; j++) { paths[2 * j] = 0.5 * j / (COLS - 1); paths[2 * j + 1] = 0.5; }
  for (let row = 1; row < ROWS; row++) {
    const b = aimOf(row), ray = follow(b);
    aims[row] = b;
    ends[4 * row + 1] = ray.whole;
    ends[4 * row + 2] = reach(ray);
    if (b > OUT + 2.3) continue;   // (aimed too wide ever to meet the disk: only where it ends up is needed)
    const most = nearest(ray);
    ends[4 * row + 3] = most;
    crossings(ray, most, row * SHELLS.length);
    places(ray, 2 * row * COLS);
  }
  return { ends, paths, rings, aims };
}

let table = null;
// the table, which is worked out the first time it is asked for
export function lightPaths() { return table || (table = build()); }

// Where along its path each ray of the table passes the camera, when the camera is so far from the hole: the
// angle the ray has turned through on its way in from far away, which is the sum of 1 / (how fast u is
// changing) from u = 0 to u = 1 / far. (Added up at eight well-chosen places, after a change of variable that
// keeps what is added up smooth.) Only this changes when the camera is moved closer.
const GAUSS = [[0.1834346424956498, 0.3626837833783620], [0.5255324099163290, 0.3137066458778873], [0.7966664774136267, 0.2223810344533745], [0.9602898564975363, 0.1012285362903763]];
export function aim({ ends, aims }, far) {
  for (let row = 1; row < ROWS; row++) {
    const b = aims[row], top = Math.asin(Math.min(b / far, 0.9999));
    let sum = 0;
    for (const [place, weight] of GAUSS) for (const side of [-1, 1]) {
      const x = 0.5 * top * (1 + side * place), sn = Math.sin(x), cs = Math.cos(x);
      sum += weight * cs / Math.sqrt(cs * cs + 2 * sn * sn * sn / b);
    }
    ends[4 * row] = 0.5 * top * sum;
  }
}
