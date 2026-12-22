// Draws the picture. When the camera has moved, bend works out where every pixel's ray of light meets the disk and
// keeps the answers in hidden images; paint then only looks those up, and can be called every frame.
import { camera, clamp, diskReach, ease, flat, high, range, seen, way } from './camera.js';
import { COLS, DEG, FAR, LAYER, ROWS, SHELLS, THICK } from './constants.js';
import { toolkit } from './gl.js';
import { aim, lightPaths } from './paths.js';
import { BEND, WALK } from './shaders/bend.js';
import { FRAME } from './shaders/frame.js';
import { BLUR, MEAN } from './shaders/glow.js';
import { streaks } from './streaks.js';

const SPIN = 1.6;           // speed of the orbits (the inner edge goes round in about half a minute)
// the picture: the hole's centre sits this far inside the right-hand edge (in widths of its shadow), half way down
const INSIDE = 0.1;
const ROOM = 0.2;           // the share of the space kept clear between the text and the disk's left end, however it is turned
const TALL = 0.245;         // the shadow's radius as a share of the height: as large as lets the arcs over and under it fit at the start
const THIN = 0.7;           // zoomed right in, the disk reaches past the space: the share of the width, from the text, over which it thins away to nothing
// Seen from this near level (the sine of the camera's height over the disk), so many rays skim the disk that a
// small picture of them is walked first (see borrow, in shaders/bend.js).
const LOW = 0.75 * THICK;

// how much of each width of blur goes into the glow, tightest first, and in what colour:
// warm white close to the light, a dim grey-blue further from it (the haze over the hole)
const GLOW = [[0.012, 0.0108, 0.009], [0.016, 0.0144, 0.0118], [0.02, 0.018, 0.015], [0.05, 0.0475, 0.044], [0.022, 0.0245, 0.0295], [0.009, 0.0102, 0.0125]];
const NONE = [0, 0, 0];
const WIDER = 2;            // zoomed in, the hole is larger and so is its glow: this many more widths are kept ready for that
// how much of one width of blur goes into the glow (the widths in between two of the list take some of each)
function glow(i) {
  const j = Math.floor(i), f = i - j, a = GLOW[j] || NONE, b = GLOW[j + 1] || NONE;
  return a.map((from, k) => from + (b[k] - from) * f);
}

// what the shaders need to know of how high the camera is over the disk
function tilt(lift) { return { uHigh: high(lift), uFlat: flat(lift), uWay: way(lift) }; }

// (throws if the browser cannot draw it)
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false });
  const exact = gl && gl.getExtension('EXT_color_buffer_float');
  if (!gl || !(exact || gl.getExtension('EXT_color_buffer_half_float'))) throw new Error('no WebGL 2');
  const { program, texture, target, discard, pass } = toolkit(gl);

  const programs = { bend: program(BEND), walk: program(WALK), mean: program(MEAN), blur: program(BLUR), frame: program(FRAME) };
  const pattern = streaks();
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const noise = texture(pattern.w, pattern.h, 'rg8', { smooth: true, repeat: true, data: pattern.data });
  // the table of light paths, and the three images that hold it for the graphics card
  const table = lightPaths();
  const ends = texture(1, ROWS, 'rgba32f', { data: table.ends });
  const paths = texture(COLS, ROWS, 'rg32f', { data: table.paths });
  const rings = texture(SHELLS.length, ROWS, 'r32f', { data: table.rings });
  let aimed = 0;       // the camera distance the table is set up for

  let size = null;     // the picture's, in its own pixels, and how many of those there are to each of the page's (scale)
  let view = null;     // where the hole sits (cx, cy), how large its shadow is (R), and the lens (F), before any zooming
  let full = null;     // for every pixel, where its ray met the disk
  let small = null;    // the small picture of what walking gives
  let chain = null;    // the images the glow is built from, each half the size of the one before: on the way down, and back up again
  let drawn = null;    // where the camera was when the bending was last worked out

  // the radius of the shadow on the picture when zoomed in by so much, in the picture's pixels
  function shadow(near) { return view.F * Math.tan(seen(range(near))); }

  // where the hole sits and how large it is before any zooming. This never depends on how the picture has been
  // turned, and zooming only moves the camera: the hole's centre and the lens (F) stay as they are.
  function frame({ w, h }) {
    // as large as the height allows, but never so large that the disk's left end comes near the text
    const R = Math.min(TALL * h, (1 - ROOM) * w / (diskReach(FAR) + INSIDE));
    return { R, F: R / Math.tan(seen(FAR)), cx: w - INSIDE * R, cy: 0.5 * h };
  }

  // the images whose size follows the picture's: the full lookup, and the small ones the glow is built from
  function resize(w, h, scale) {
    canvas.width = w; canvas.height = h;
    size = { w, h, scale };
    view = frame(size);
    if (full) discard(full);
    if (small) discard(small);
    if (chain) chain.down.concat(chain.up).forEach(discard);
    full = target(w, h, [exact ? 'rgba32f' : 'rgba16f', 'rgba16f', 'rg16f']);
    // (half the size each way, and one more, so that its rays reach round every pixel)
    small = exact ? target((w >> 1) + 1, (h >> 1) + 1, ['rgba32f', 'rgba16f']) : null;
    const step = Math.max(2, view.R / 64);
    chain = { step, down: [], up: [] };
    let cw = Math.max(1, Math.floor(w / step)), ch = Math.max(1, Math.floor(h / step));
    for (;;) {
      chain.down.push(target(cw, ch, ['rgba16f'], { smooth: true }));
      chain.up.push(target(cw, ch, ['rgba16f'], { smooth: true }));
      if (chain.down.length >= GLOW.length + WIDER || Math.min(cw, ch) <= 3) break;
      cw = Math.max(1, cw >> 1); ch = Math.max(1, ch >> 1);
    }
  }

  // what the shaders need to know of where the camera is
  function place(pose) {
    const cam = camera(pose);
    return { uCentre: [view.cx, size.h - view.cy], uF: view.F, uPos: cam.pos, uCam: cam.right.concat(cam.up, cam.ahead) };
  }

  // works out the bending of light for where the camera is now, and from it the glow
  function bend(pose) {
    const far = range(pose.near), above = Math.sin(pose.lift);
    if (far !== aimed) {
      aim(table, far);
      gl.bindTexture(gl.TEXTURE_2D, ends);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, ROWS, gl.RGBA, gl.FLOAT, table.ends);
      aimed = far;
    }
    const low = !!small && Math.abs(above) < LOW;
    const light = { uEnds: ends, uPath: paths, uShell: rings };
    const uniforms = {
      ...place(pose), uR: shadow(pose.near), uReach: far / Math.sqrt(1 - 2 / far), ...tilt(pose.lift),
      uCoarse: low ? 1 : 0, uLow: clamp(above / Math.sin(DEG) * 4, -4, 4)
    };
    if (low) pass(programs.walk, small, light, uniforms);
    const [walkA, walkB] = low ? small.images : [ends, ends];   // (something has to be there, even when it is not looked at)
    pass(programs.bend, full, { ...light, uWA: walkA, uWB: walkB }, uniforms);
    spread(pose);
    drawn = { ...pose };
  }

  // the glow: a small copy of the picture, blurred wider and wider, then all the widths added together
  function spread(pose) {
    const { down, up, step } = chain;
    pass(programs.mean, down[0], { uA: full.images[0], uB: full.images[1] }, { ...place(pose), uStep: step, ...tilt(pose.lift) });
    const wider = Math.max(0, Math.log(shadow(pose.near) / view.R) / Math.LN2);   // how many doublings larger the hole is than at the start
    const last = Math.min(down.length, Math.ceil(GLOW.length + wider)) - 1;       // (the widest blurs are only made when zoomed in far enough to use them)
    for (let i = 1; i <= last; i++) blur(down[i - 1], down[i], down[i - 1], 1, NONE);
    blur(down[last], up[last], down[last], 0, glow(last - wider));
    for (let i = last - 1; i >= 0; i--) blur(up[i + 1], up[i], down[i], 1, glow(i - wider));
  }
  // draws one image blurred into another (so much of it: mix), and adds a third one as it is (so much of each colour: gain)
  function blur(from, to, base, mix, gain) {
    pass(programs.blur, to, { uT: from.images[0], uBase: base.images[0] }, { uSize: [to.w, to.h], uTexel: [1 / from.w, 1 / from.h], uMix: mix, uGain: gain });
  }

  // Draws the picture onto the canvas, as it was last bent, with the gas where it has got to on its orbits (clock).
  // Its black is given the colour of what it lies on (back), and unless it is in a frame of its own (framed)
  // it fades out towards the text.
  function paint(clock, { back, framed }) {
    const glowing = chain.up[0], canvasItself = { w: size.w, h: size.h, buffer: null };
    // zoomed in, the disk thins away towards the text over a share of that distance that grows with the zoom (none at the start)
    const thin = framed ? 0 : THIN * ease(clamp(drawn.near / 0.7, 0, 1));
    pass(programs.frame, canvasItself, { uA: full.images[0], uB: full.images[1], uC: full.images[2], uNoise: noise, uGlow: glowing.images[0] }, {
      uStar: size.scale,   // how large a star is drawn: about one pixel of the page
      uLayer: LAYER * 0.8 * range(drawn.near) / (view.F * THICK),   // how much of the layers one pixel takes in, about where the disk is nearest
      // how much sky one pixel would take in if light did not bend (or 0, for no stars, where the graphics card cannot keep
      // the places on the sky exactly enough: they would come out as specks)
      uSky: exact ? 1 / (view.F * view.F) : 0,
      uGlowSize: [glowing.w, glowing.h], uStep: chain.step,
      ...place(drawn), uTime: clock, uSpin: SPIN, ...tilt(drawn.lift),
      uFade: framed ? 0 : view.cx,   // how far the hole is from the side by the text (nothing, when the picture has a frame of its own)
      uThin: [thin ? 1 - 0.05 * thin : 0, 1 - thin],
      uBack: back
    });
  }

  return {
    resize, bend, paint,
    // whether there is anything to paint yet
    ready() { return !!full; },
    fits(w, h) { return !!size && w === size.w && h === size.h; },
    // whether the bending was last worked out for the camera where it is now
    shows(pose) { return pose.turn === drawn.turn && pose.lift === drawn.lift && pose.near === drawn.near; },
    // the radius of the hole's shadow in the page's pixels
    radius(near) { return shadow(near) / size.scale; },
    // whether a spot (in the page's pixels, from the canvas's corner) is on the hole or its disk and not on the empty sky around them
    covers(left, top, near) {
      // (the disk reaches so many widths of the hole's shadow from the hole, however far the camera has been zoomed in)
      const far = (diskReach(range(near)) + 0.1) * shadow(near) / size.scale;
      const x = left - view.cx / size.scale, y = top - view.cy / size.scale;
      return x * x + y * y < far * far;
    }
  };
}
