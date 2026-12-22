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
// While nothing but the gas is moving, sixty pictures a second are plenty. A screen that is faster than that is given
// one only as often as it takes: a turn is left out if waiting for the next one still leaves no more than this
// between two pictures (in thousandths of a second: a sixtieth, and a little over for clocks that are not exact).
const PLENTY = 18;

const side = document.getElementById('side'), canvas = side && side.querySelector('canvas');
if (canvas && window.ResizeObserver) start();

function start() {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let renderer = null;              // (null until it is needed, and again if the graphics card is lost)
  let back = null;                  // the colour the picture's black has to match: the page's
  let shown = false, wait = 0;      // whether the space is showing; the timer that waits for a resize to settle
  let raf = 0, clock = 0;           // the loop: the frame asked for, and how long the gas has been turning
  let last = 0, seen = 0;           // when the last picture was drawn, and when the screen could last have shown one
  let density = 1;                  // how many of the screen's pixels there are to each of the page's, each way, as last drawn for
  let sharp = 2, late = 0;          // the most pixels of the screen drawn for each of the page's, each way; how many pictures in a row were late

  const motion = createMotion(still);
  const gestures = watchGestures(side, motion, { over, radius() { return renderer.radius(motion.pose.near); }, go });

  function ready() { return !!renderer && renderer.ready(); }

  // whether an event is on the picture itself (the hole and its disk) and not on the empty sky around it
  function over(e) {
    if (!ready()) return false;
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
    side.style.pointerEvents = 'auto';   // the style sheet lets clicks pass through; once the picture is drawn it takes them
    side.style.touchAction = 'pan-y';    // a finger still scrolls the page up and down
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (cw < 1 || ch < 1) return;
    density = window.devicePixelRatio || 1;
    let scale = Math.min(density, sharp);
    if (cw * ch * scale * scale > MOST) scale = Math.sqrt(MOST / (cw * ch));
    const w = Math.round(cw * scale), h = Math.round(ch * scale);
    back = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).slice(0, 3).map((n) => n / 255);
    if (!renderer.fits(w, h)) { renderer.resize(w, h, scale); renderer.bend(motion.pose); }
    renderer.paint(clock, back);
    if (first && !still.matches && side.animate) side.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'ease-out' });
    go();
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const gap = now - seen;
    seen = now;
    // (moving the window to another screen can change how sharp it is and nothing else, and no event tells of that everywhere)
    if ((window.devicePixelRatio || 1) !== density) { density = window.devicePixelRatio || 1; refit(); }
    // while the camera is moving, a picture is drawn every time the screen can show one
    const busy = gestures.dragging() || gestures.zooming() || motion.coasting() || motion.zooming();
    if (!busy && last && now - last + gap <= PLENTY) return;
    late = busy && last && now - last > SLOW ? late + 1 : 0;
    if (late >= TRIES && sharp > 1) { sharp = 1; late = 0; fit(); }   // too slow, time after time: draw it less sharp from now on
    const dt = last ? Math.min(now - last, 100) / 1000 : 0;
    last = now;
    if (!still.matches) clock += dt;
    const turning = gestures.dragging() || motion.coast(dt);
    const zooming = motion.zoom(dt, gestures.zooming()) || gestures.zooming();
    if (!renderer.shows(motion.pose)) renderer.bend(motion.pose);   // the camera has moved: the bending is worked out afresh, in full
    renderer.paint(clock, back);
    if (still.matches && !turning && !zooming) stop();   // a still picture: nothing more to draw
  }
  // whether there is anything to draw a new picture for (the gas is always moving, unless the reader wants less motion)
  function moving() { return !still.matches || gestures.dragging() || gestures.wheeling() || motion.zooming() || !renderer.shows(motion.pose); }
  function go() { if (!raf && shown && ready() && !document.hidden && moving()) { last = 0; raf = requestAnimationFrame(tick); } }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

  // draws it afresh for a new size or sharpness, once that has settled
  function refit() {
    clearTimeout(wait);
    if (!shown) return;
    if (ready()) wait = setTimeout(fit, 120); else fit();
  }
  // start when the space appears, stop when it goes, and follow its size
  new ResizeObserver((entries) => {
    const box = entries[0].contentRect;
    shown = box.width >= 1 && box.height >= 1;
    if (!shown) stop();
    refit();
  }).observe(side);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else go(); });
  still.addEventListener('change', go);   // (the loop stops itself when there is nothing left to move)
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); renderer = null; gestures.drop(); });
  // (if the size changed while it was lost, there was no way to draw the picture, and fit left the space empty)
  canvas.addEventListener('webglcontextrestored', () => { side.hidden = false; if (shown) fit(); });
}
