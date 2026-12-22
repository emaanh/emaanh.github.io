// How the camera moves: turned by a drag, coasting after it is let go, and following the zoom gestures.
// (gestures.js reads the pointer; this only knows what was asked for. still says whether the reader wants less motion.)
import { clamp } from './camera.js';
import { FAR, LIFT, NEAR } from './constants.js';

const GIVE = 0.14;          // zooming: how far past either end it can be pulled before it will go no further, as a share of the whole range (it settles back when let go)
const COAST = 0.3;          // after letting go: seconds for the movement to die down to about a third
const FASTEST = 6;          // and the most it may be thrown at, in radians a second

// once all the way round is the same as not at all
function wrap(angle) { return Math.abs(angle) > Math.PI ? angle - 2 * Math.PI * (angle > 0 ? 1 : -1) : angle; }

export function createMotion(still) {
  const pose = { turn: 0, lift: LIFT, near: 0 };   // where the camera is (see camera.js)
  const speed = { turn: 0, lift: 0 };              // how fast it is moving, in radians a second
  let want = 0;                                    // how far zoomed in the gestures have asked for (the camera follows it smoothly)

  // Moves the camera round the hole and up or down by so much. Nothing stops it: it goes over the top of the disk
  // and down the far side (seeing everything upside down there), under the disk and back up to where it began.
  function move(turn, lift) { pose.turn = wrap(pose.turn + turn); pose.lift = wrap(pose.lift + lift); }
  function halt() { speed.turn = speed.lift = 0; }

  // Zooming. The gestures say how far in they want the camera; past either end that is taken less and less
  // literally (it gives a little, like the end of a scrolling page), and once the gesture is over it settles back.
  function goal() {
    if (still.matches) return clamp(want, 0, 1);   // (under "reduce motion" it simply stops at the ends)
    const past = want > 1 ? want - 1 : want < 0 ? -want : 0, soft = GIVE * (1 - 1 / (0.55 * past / GIVE + 1));
    return want > 1 ? 1 + soft : want < 0 ? -soft : want;
  }

  return {
    pose, halt,
    // moves with a drag that took so long. Its speed is remembered for the moment of letting go, evened out so that
    // one twitch does not send it flying
    drag(turn, lift, dt) {
      const keep = Math.exp(-dt / 0.05);
      move(turn, lift);
      speed.turn = keep * speed.turn + (1 - keep) * turn / dt; speed.lift = keep * speed.lift + (1 - keep) * lift / dt;
    },
    // the drag is over (rested: it was held still first)
    release(rested) {
      if (still.matches || rested) halt();   // no coasting under "reduce motion"
      speed.turn = clamp(speed.turn, -FASTEST, FASTEST); speed.lift = clamp(speed.lift, -FASTEST, FASTEST);
    },
    coasting() { return speed.turn !== 0 || speed.lift !== 0; },
    // after it is let go the camera coasts, slowing all the while; true while it is still moving
    coast(dt) {
      if (!speed.turn && !speed.lift) return false;
      move(speed.turn * dt, speed.lift * dt);
      speed.turn *= Math.exp(-dt / COAST); speed.lift *= Math.exp(-dt / COAST);
      if (Math.abs(speed.turn) + Math.abs(speed.lift) < 0.04) halt();   // too slow to see: stop
      return true;
    },

    // how far in the gestures have asked for
    wanted() { return want; },
    // a gesture has asked for the picture to be so many times larger than it was when asked for that much
    // (as a logarithm, so equal pinches zoom equally)
    pull(by, from) { want = clamp(from + by / Math.log(FAR / NEAR), -1, 2); },
    // back inside the ends if it was pulled past one
    settle() { want = clamp(want, 0, 1); },
    zooming() { return pose.near !== goal(); },
    // the camera follows what was asked for, closely while a gesture is under way and more gently as it settles;
    // true while it is still moving
    zoom(dt, gesturing) {
      const to = goal();
      if (still.matches) pose.near = to;
      else {
        pose.near += (to - pose.near) * (1 - Math.exp(-dt / (gesturing ? 0.045 : 0.13)));
        if (Math.abs(to - pose.near) < 0.001) pose.near = to;
      }
      return pose.near !== to;
    }
  };
}
