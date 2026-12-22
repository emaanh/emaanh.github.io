// The picture in the open space to the right of the column: a black hole with a glowing disk of gas around it,
// placed at the edge of the window so that about half of it is in view.
//
// Light bends near a black hole, so the far side of the disk appears lifted over the top of the hole and tucked
// under the bottom. That bending is worked out properly, for every pixel, in every frame in which the view
// changes. Following each pixel's ray of light step by step round the hole would be far too slow for that. But
// the path a ray takes depends only on how wide of the hole it is aimed, so the paths are worked out once, in
// advance, and kept in a table; a pixel then only has to look up where its ray crosses the disk (or, if it
// misses, the part of the sky it ends up pointing at). Only a ray that skims along the disk, where the disk's
// thickness shows, has the gas along its path added up piece by piece (from the same table); seen from well
// above or below there are none of those, and seen level they are the band across the middle. The answers are
// written into hidden images. After that, each frame only looks those up and slides the streaks of the disk
// along their orbits, so a frame in which the view has not changed costs very little.
//
// How the disk looks (its colours, how its brightness falls away, the glow and haze around it, its streaks) is
// matched to a still from a film. How it moves is the physics: the bending of light at every angle, the thin
// ring of light that has circled the hole, the stars bent round it, the gas on its orbits.
//
// The picture can be dragged, like turning an object over in the hand: sideways takes the camera round the hole
// (the sky turns with it), up and down carries it over the top of the disk and on round the far side, under it
// and back up again, as many times as it is taken. Let go and it coasts to a stop and stays there. Pinching on it
// (or turning the scroll wheel with Ctrl or Cmd held) moves the camera closer to the hole, and back out as far as
// where it started. While it moves, every picture the screen can show is drawn in full, exactly as it is drawn
// when it is still.
//
// Nothing here runs unless the space is showing (wide screens only), the tab is in view, and the browser can do it.
//
// Where things are:
//   main.js       when to draw: starts, stops, follows the size of the space, runs the loop (this file)
//   renderer.js   what is drawn, step by step; gl.js is the WebGL under it, shaders/ the work done for each pixel
//   paths.js      the table of light paths; streaks.js, the pattern the disk's streaks are taken from
//   camera.js     where the camera is and what it sees; motion.js, how it moves; gestures.js, what moves it
//   constants.js  the measurements they share
import { watchGestures } from './gestures.js';
import { createMotion } from './motion.js';
import { createRenderer } from './renderer.js';

const MOST = 3.2e6;                 // never draw more pixels than this, however large the window
// A graphics chip too slow for this would show it as a slide show. A picture that takes longer than SLOW (in
// thousandths of a second) is late; after this many late ones in a row while the camera is being moved, the
// picture is drawn at half the sharpness (a quarter of the work) for as long as the page stays open.
const SLOW = 50, TRIES = 20;

const side = document.getElementById('side'), canvas = side && side.querySelector('canvas');
if (canvas && window.ResizeObserver) start();

function start() {
  const still = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)');
  let renderer = null;              // (null until it is needed, and again if the graphics card is lost)
  let ground = null;                // what the picture lies on (see look)
  let shown = false, wait = 0;      // whether the space is showing; the timer that waits for a resize to settle
  let raf = 0, last = 0, clock = 0; // the loop: the frame asked for, when the last one was, and how long the gas has been turning
  let sharp = 2, late = 0;          // the most pixels of the screen drawn for each of the page's, each way; how many pictures in a row were late

  const motion = createMotion(still);
  const gestures = watchGestures(side, motion, { over, radius() { return renderer.radius(motion.pose.near); }, go });

  function ready() { return !!renderer && renderer.ready(); }

  // The colour the picture's black has to match: the page, or the frame when the space has one of its own.
  function look() {
    const own = getComputedStyle(side).backgroundColor, framed = !/transparent|, 0\)$/.test(own);
    const colour = framed ? own : getComputedStyle(document.body).backgroundColor;
    return { framed, back: colour.match(/[\d.]+/g).slice(0, 3).map((n) => n / 255) };
  }

  // whether an event is on the picture itself (the hole and its disk) and not on the empty sky around it
  function over(e) {
    if (!ready()) return false;
    if (ground.framed) return true;   // in its frame, the whole frame counts
    const box = canvas.getBoundingClientRect();
    return renderer.covers(e.clientX - box.left, e.clientY - box.top, motion.pose.near);
  }

  // draws the picture at the size the space has now
  function fit() {
    const first = !ready();
    if (!renderer) {
      try { renderer = createRenderer(canvas); }
      catch (e) { side.hidden = true; return; }   // no way to draw it: leave the space empty
    }
    side.classList.add('on');
    side.style.pointerEvents = 'auto';   // the style sheet lets clicks pass through; once the picture is drawn it takes them
    side.style.touchAction = 'pan-y';    // a finger still scrolls the page up and down
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (cw < 1 || ch < 1) return;
    let scale = Math.min(window.devicePixelRatio || 1, sharp);
    if (cw * ch * scale * scale > MOST) scale = Math.sqrt(MOST / (cw * ch));
    const w = Math.round(cw * scale), h = Math.round(ch * scale);
    ground = look();
    if (!renderer.fits(w, h)) { renderer.resize(w, h, scale); renderer.bend(motion.pose); }
    renderer.paint(clock, ground);
    if (first && !still.matches && side.animate) side.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'ease-out' });
    go();
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    // while the camera is moving, a picture is drawn every time the screen can show one; otherwise sixty a second is plenty
    const busy = gestures.dragging() || gestures.zooming() || motion.coasting() || motion.zooming();
    if (!busy && last && now - last < 15) return;
    late = busy && last && now - last > SLOW ? late + 1 : 0;
    if (late >= TRIES && sharp > 1) { sharp = 1; late = 0; fit(); }   // too slow, time after time: draw it less sharp from now on
    const dt = last ? Math.min(now - last, 100) / 1000 : 0;
    last = now;
    if (!still.matches) clock += dt;
    const turning = gestures.dragging() || motion.coast(dt);
    const zooming = motion.zoom(dt, gestures.zooming()) || gestures.zooming();
    if (!renderer.shows(motion.pose)) renderer.bend(motion.pose);   // the camera has moved: the bending is worked out afresh, in full
    renderer.paint(clock, ground);
    if (still.matches && !turning && !zooming) stop();   // a still picture: nothing more to draw
  }
  // whether there is anything to draw a new picture for (the gas is always moving, unless the reader wants less motion)
  function moving() { return !still.matches || gestures.dragging() || gestures.wheeling() || motion.zooming() || !renderer.shows(motion.pose); }
  function go() { if (!raf && shown && ready() && !document.hidden && moving()) { last = 0; raf = requestAnimationFrame(tick); } }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

  // start when the space appears, stop when it goes, and follow its size (waiting until a resize settles)
  new ResizeObserver((entries) => {
    const box = entries[0].contentRect;
    clearTimeout(wait);
    shown = box.width >= 1 && box.height >= 1;
    if (!shown) { stop(); return; }
    if (ready()) wait = setTimeout(fit, 120); else fit();
  }).observe(side);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else go(); });
  still.addEventListener('change', go);   // (the loop stops itself when there is nothing left to move)
  dark.addEventListener('change', () => { if (shown && ready()) fit(); });   // new colours, and perhaps a new shape
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); renderer = null; gestures.drop(); });
  canvas.addEventListener('webglcontextrestored', () => { if (shown) fit(); });
}
