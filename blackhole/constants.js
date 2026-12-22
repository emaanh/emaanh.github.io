// The measurements that more than one part of the picture needs. Those that only one part uses are kept with it.

export const DEG = Math.PI / 180;

// the camera, in units of the hole's mass (the hole's edge is at 2, and light can circle it at 3)
export const FAR = 50;               // distance from the hole
export const NEAR = 22;              // and the closest it can be brought by zooming in
export const LIFT = 9 * DEG;         // how far above the plane of the disk it starts

// the disk
export const OUT = 14.5;             // where the disk ends
export const THICK = 0.045;          // how thick the disk is: its gas reaches about this far above and below the middle (in the same units as the radii)
export const LAYER = 0.1;            // seen level, the streaks lie in layers one above the other: how much of the pattern goes by for each thickness of the disk in height (as a logarithm of the radius)

// the table of light paths (see paths.js)
export const CRIT = Math.sqrt(27);   // a ray aimed this wide of the hole circles it for ever: aimed nearer it falls in, wider it gets away
export const CLOSE = 1e-5;           // how near to that aim the table goes, on either side
export const INNER = 512, OUTER = 1280;            // how many rays it holds that fall in, and how many that get away
export const ROWS = INNER + OUTER, COLS = 64;      // ...and how many places along each ray
export const WIDEST = 1.02 * FAR / Math.sqrt(1 - 2 / FAR) - CRIT;   // the widest aim it holds, counted from that of the circling ray

// The disk's thickness only shows for a ray that passes through it at a shallow angle, or runs along inside it.
// How shallow, as the sine of that angle: below the first of these the thickness is worked out, step by step;
// above the second the disk is as good as a flat sheet; in between, the two answers are blended.
// (both go with the thickness, as LOW in renderer.js does: the thinner the disk, the nearer level a ray has to be for it to show)
export const SHALLOW = 0.6 * THICK, STEEP = 0.82 * THICK;
// Such a ray is followed from shell to shell: rings round the hole at these distances from it, closer together
// where the gas changes fast (its outer edge, the rim of its solid part near 9, its inner edge). The table
// also holds the angle at which each of its rays crosses each shell.
export const SHELLS = [15.5, 14.5, 13.4, 12.2, 11.2, 10.5, 9.9, 9.4, 8.9, 7.6, 6.2, 4.9, 4.4, 3.9, 3.4, 2.8, 2.2];
