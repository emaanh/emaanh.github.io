// Reads the pointer, the wheel and the trackpad, and moves the camera by them.
import { clamp, way } from './camera.js';

// how far the disk turns and the camera climbs when dragged across the width of the hole's shadow (the near side of the disk then keeps pace with the pointer)
const TURN = 0.55, TIP = 0.65;

// how far apart two fingers are (never taken as less than a finger's own width)
function gap(a, b) { return Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)); }

// over tells whether an event is on the picture, radius gives the size of the hole's shadow on the page, and go is
// called when there is something new to draw
export function watchGestures(side, motion, { over, radius, go }) {
  let held = null;        // the pointer that is dragging, if any
  let pinch = null;       // zoom gestures under way: a second finger,
  let wheeling = false;   // the wheel,
  let grip = null;        // a trackpad pinch in Safari (how far zoomed in it began)
  let idle = 0, hover = false;

  function capture(e) { try { side.setPointerCapture(e.pointerId); } catch (err) {} }
  function pull(by, from) { motion.pull(by, from); go(); }
  // the zoom gesture is over
  function settle() { wheeling = false; grip = null; if (!pinch) motion.settle(); go(); }

  side.addEventListener('pointerdown', (e) => {
    if (held && !pinch && e.pointerType === 'touch' && e.pointerId !== held.id) {
      // a second finger while one is dragging: the two now pinch, and the turning waits
      e.preventDefault();
      pinch = { id: e.pointerId, x: e.clientX, y: e.clientY, from: motion.wanted() };
      pinch.span = gap(pinch, held);
      motion.halt();
      capture(e);
      return;
    }
    if (held || !e.isPrimary || e.button !== 0 || !over(e)) return;
    e.preventDefault();
    // (seen upside down, the disk has to turn the other way to follow the pointer; which way is settled as the drag begins)
    held = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, way: way(motion.pose.lift) };
    motion.halt();   // catching it while it coasts simply stops it where it is
    capture(e);
    side.style.cursor = 'grabbing';
    go();
  });

  side.addEventListener('pointermove', (e) => {
    if (held && e.pointerId === held.id && e.pointerType === 'mouse' && !e.buttons) {
      // the button came up without the page being told (a menu was open over it, say): let go now
      release(e);
      try { side.releasePointerCapture(e.pointerId); } catch (err) {}
    }
    if (!held) { hover = over(e); side.style.cursor = hover ? 'grab' : ''; return; }
    if (pinch) {
      // the picture grows and shrinks with the distance between the two fingers
      if (e.pointerId === pinch.id) { pinch.x = e.clientX; pinch.y = e.clientY; }
      else if (e.pointerId === held.id) { held.x = e.clientX; held.y = e.clientY; held.at = e.timeStamp; }
      else return;
      pull(Math.log(gap(pinch, held) / pinch.span), pinch.from);
      return;
    }
    if (e.pointerId !== held.id) return;
    const R = radius(), dt = Math.max((e.timeStamp - held.at) / 1000, 0.004);
    motion.drag(-held.way * (e.clientX - held.x) * TURN / R, (e.clientY - held.y) * TIP / R, dt);
    held.x = e.clientX; held.y = e.clientY; held.at = e.timeStamp;
  });

  function release(e) {
    if (pinch && held && (e.pointerId === pinch.id || e.pointerId === held.id)) {
      // one of two fingers has lifted: the pinch is over, and the finger still down carries on dragging
      if (e.pointerId === held.id) held = { id: pinch.id, x: pinch.x, y: pinch.y, at: e.timeStamp, way: held.way };
      pinch = null;
      motion.halt();
      settle();
      return;
    }
    if (!held || e.pointerId !== held.id) return;
    motion.release(e.timeStamp - held.at > 80);
    held = null;
    side.style.cursor = e.type === 'pointerup' && over(e) ? 'grab' : '';
    go();
  }
  side.addEventListener('pointerup', release);
  side.addEventListener('pointercancel', release);
  side.addEventListener('lostpointercapture', release);

  // zooming: a pinch on a trackpad reaches the page as the wheel with Ctrl held (in most browsers), and Ctrl or Cmd
  // with a real wheel counts too. Over the picture those zoom it, and the browser is kept from zooming the whole
  // page; anywhere else, and for the wheel alone, nothing is touched, so the page scrolls as always.
  side.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !over(e)) return;
    e.preventDefault();
    const by = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
    wheeling = true;
    pull(-clamp(by, -30, 30) / 100, motion.wanted());   // (one notch of a wheel is a big step: it is taken as a moderate one)
    clearTimeout(idle); idle = setTimeout(settle, 160);
  }, { passive: false });
  // (Safari reports a trackpad pinch in its own way: how many times larger, since the pinch began)
  side.addEventListener('gesturestart', (e) => {
    if (pinch || !(typeof e.clientX === 'number' ? over(e) : hover)) return;
    e.preventDefault(); grip = motion.wanted();
  });
  side.addEventListener('gesturechange', (e) => {
    if (grip === null || pinch) return;
    e.preventDefault(); pull(Math.log(Math.max(0.05, e.scale || 1)), grip);
  });
  side.addEventListener('gestureend', (e) => { if (grip !== null) { e.preventDefault(); settle(); } });

  return {
    dragging() { return !!held; },
    wheeling() { return wheeling; },
    zooming() { return wheeling || !!pinch || grip !== null; },
    // lets go of everything
    drop() { held = pinch = grip = null; wheeling = false; }
  };
}
