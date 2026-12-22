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
// and back up again, as many times as it is taken. Let go and it coasts to a stop and stays there. Pinching on it (or turning the scroll wheel with Ctrl or Cmd held)
// moves the camera closer to the hole, and back out as far as where it started. While it moves, every picture
// the screen can show is drawn in full, exactly as it is drawn when it is still.
//
// Nothing here runs unless the space is showing (wide screens only), the tab is in view, and the browser can do it.
(function () {
  var side = document.getElementById('side'), canvas = side && side.querySelector('canvas');
  if (!canvas || !window.ResizeObserver) return;

  var DEG = Math.PI / 180;
  // the camera, in units of the hole's mass (the hole's edge is at 2, and light can circle it at 3)
  var FAR = 50;                       // distance from the hole
  var NEAR = 22;                      // and the closest it can be brought by zooming in
  var LIFT = 9 * DEG;                 // how far above the plane of the disk it starts
  var ROLL = 8 * DEG;                 // tilt of the camera, so the disk's left end dips a little
  var SPIN = 1.6;                     // speed of the orbits (the inner edge goes round in about half a minute)
  // A graphics chip too slow for this would show it as a slide show. A picture that takes longer than SLOW (in
  // thousandths of a second) is late; after this many late ones in a row while the camera is being moved, the
  // picture is drawn at half the sharpness (a quarter of the work) for as long as the page stays open.
  var SLOW = 50, TRIES = 20;
  var MOST = 3.2e6;                   // never draw more pixels than this, however large the window
  var OUT = 14.5;                     // where the disk ends
  var THICK = 0.045;                  // how thick the disk is: its gas reaches about this far above and below the middle (in the same units as the radii)
  var LAYER = 0.1;                    // seen level, the streaks lie in layers one above the other: how much of the pattern goes by for each thickness of the disk in height (as a logarithm of the radius)
  // the picture: the hole's centre sits this far inside the right-hand edge (in widths of its shadow), half way down
  var INSIDE = 0.1;
  var ROOM = 0.2;                     // the share of the space kept clear between the text and the disk's left end, however it is turned
  var TALL = 0.245;                   // the shadow's radius as a share of the height: as large as lets the arcs over and under it fit at the start
  // dragging
  var TURN = 0.55, TIP = 0.65;        // how far the disk turns and the camera climbs when dragged across the width of the hole's shadow (the near side of the disk then keeps pace with the pointer)
  var GIVE = 0.14;                    // zooming: how far past either end it can be pulled before it will go no further, as a share of the whole range (it settles back when let go)
  var THIN = 0.7;                     // zoomed right in, the disk reaches past the space: the share of the width, from the text, over which it thins away to nothing
  var COAST = 0.3;                    // after letting go: seconds for the movement to die down to about a third
  var FASTEST = 6;                    // and the most it may be thrown at, in radians a second

  // the table of light paths (see tables, below)
  var CRIT = Math.sqrt(27);           // a ray aimed this wide of the hole circles it for ever: aimed nearer it falls in, wider it gets away
  var CLOSE = 1e-5;                   // how near to that aim the table goes, on either side
  var INNER = 512, OUTER = 1280;      // how many rays it holds that fall in, and how many that get away
  var ROWS = INNER + OUTER, COLS = 64;   // ...and how many places along each ray
  var WIDEST = 1.02 * FAR / Math.sqrt(1 - 2 / FAR) - CRIT;   // the widest aim it holds, counted from that of the circling ray
  // The disk's thickness only shows for a ray that passes through it at a shallow angle, or runs along inside it.
  // How shallow, as the sine of that angle: below the first of these the thickness is worked out, step by step;
  // above the second the disk is as good as a flat sheet; in between, the two answers are blended.
  // Such a ray is followed from shell to shell: rings round the hole at these distances from it, closer together
  // where the gas changes fast (its outer edge, the rim of its solid part near 9, its inner edge). The table
  // also holds the angle at which each of its rays crosses each shell.
  var SHELLS = [15.5, 14.5, 13.4, 12.2, 11.2, 10.5, 9.9, 9.4, 8.9, 7.6, 6.2, 4.9, 4.4, 3.9, 3.4, 2.8, 2.2];
  // Seen from this near level (the sine of the camera's height over the disk), so many rays skim the disk that a
  // small picture of them is walked first (see borrow, in the shader).
  // (all three go with the thickness: the thinner the disk, the nearer level a ray has to be for it to show)
  var LOW = 0.75 * THICK;
  var SHALLOW = 0.6 * THICK, STEEP = 0.82 * THICK;

  var DISK = [
    'const float PI = 3.14159265, TAU = 6.2831853;',
    'const float RIN = 4.0, ROUT = ' + OUT.toFixed(1) + ';   // where the disk starts and ends',
    'const float CONTRAST = 2.4, EXPOSURE = 1.0;',
    'uniform vec2 uCentre; uniform float uF; uniform vec3 uPos; uniform mat3 uCam;   // where the camera is and how it is turned',
    'uniform float uHigh;   // how far up over the disk the camera is: 0 when low, 1 from straight above',
    'uniform float uFlat;   // 1 when the camera is level with the disk, 0 from a few degrees above or below it',
    'uniform float uWay;    // 1 the right way up, -1 once the camera has gone over the top or under the bottom and sees the disk upside down',
    '// colour of the glow at radius r: peach near the hole, deeper orange at the edge',
    'vec3 tint(float r) { return mix(vec3(1.0, 0.34, 0.2), vec3(1.0, 0.21, 0.06), smoothstep(6.5, 10.8, r)); }',
    '// strength of the glow at radius r: far stronger near the hole, where the picture burns out to white as film',
    '// does, and fading to brown past the edge. Seen nearly edge on (small mu) the gas is brighter still, the',
    '// innermost most of all: white either way, but that extra light is what throws the bloom and the haze over',
    '// the hole. From high above the disk it is turned down, so that it does not all burn out to white.',
    '// (facing is 1 for the part of the disk in front of the hole, 0 round at its sides: in the film the bloom',
    '// comes off the band in front. It is left out when the camera is level, and comes in over the first few degrees)',
    'float power(float r, float mu, float facing) {',
    '  float edgeOn = 1.0 - smoothstep(0.12, 0.22, mu);',
    '  return max(8.5 * pow(6.0 / max(r, mix(6.5, 4.4, edgeOn)), 3.2), 2.8) * (1.0 - 0.7 * smoothstep(9.0, 13.0, r))',
    '    * (1.0 + edgeOn * (2.2 + 26.0 * (1.0 - uFlat) * facing * (1.0 - smoothstep(4.5, 7.5, r)))) * (1.0 - 0.5 * uHigh);',
    '}',
    '// One sheet of the disk, as the film shows it. g.x is the streak at this spot (above zero where the gas is',
    '// denser), g.y the widest streaks alone, mu is how squarely the ray meets the sheet (a grazing ray passes',
    '// through more gas), and where is the spot\'s angle round the disk from the side nearest the camera.',
    '// The gas is solid near the hole and thins out fast past about 9. Beyond that lies a thin field of grains;',
    '// in the film it shows to the front and left, so that is where it is put, whichever way the disk is turned.',
    '// second is 1 for the sheet seen the second time a ray meets the disk (the arc tucked under the hole): in the',
    '// film that arc is wider and reaches closer in than a thin sheet would show, so there the disk is taken as larger.',
    'vec3 layer(float r, float mu, float where, vec2 g, float second, inout float through) {',
    '  second *= 1.0 - uFlat;   // (seen level, the pictures of the far side above and below the hole are mirror images, so they are drawn alike)',
    '  float rr = r - 0.26 * second * max(1.0 - 3.0 * uHigh, 0.0) * max(r - 3.5, 0.0);   // (only for low views, as in the film)',
    '  float edge = smoothstep(3.9 - 1.7 * second, 4.9 + 0.6 * second, r);',
    '  float edgeOn = 1.0 - smoothstep(0.12, 0.22, mu);',
    '  float side = abs(where - TAU * round(where / TAU));   // how far round from the front, 0 to half a turn',
    '  float thin = smoothstep(9.0, 11.5, rr) * edgeOn;   // (the thin outer gas, where it is seen at a glancing angle)',
    '  float calm = max(0.5 * second, 0.6 * smoothstep(9.5, 11.0, rr) * (1.0 - edgeOn));   // (gentler under the hole, and where the thin gas is seen more squarely)',
    '  float dens = exp2(mix(CONTRAST, 4.5, thin) * g.x * (1.0 - calm));',
    '  float body = exp(-2.5 * max(rr - 0.6 * g.x - 8.9 - 0.2 * edgeOn, 0.0));',
    '  float turn = where - 0.5 * uWay - TAU * round((where - 0.5 * uWay) / TAU);   // (left on the screen is the other way round the disk when it is seen upside down)',
    '  float field = 0.014 * dens * smoothstep(9.5, 11.0, rr) * (1.0 - smoothstep(12.5, 13.8, rr)) * mix(exp(-turn * turn / 0.25), 0.25, uHigh);',
    '  float t = exp(-4.0 * edge * edge * (body + field) * (1.0 - smoothstep(13.0, ROUT, r)) * dens / (mu + 0.04));',
    '  float lane = smoothstep(0.02, -0.3, g.y) * smoothstep(5.5, 7.5, rr);   // darker, pinker lanes between the bright streaks',
    '  vec3 c = mix(tint(rr), vec3(1.0, 0.17, 0.05), 0.25 * lane) * power(rr, mu, 1.0 - smoothstep(0.6, 1.4, side)) * pow(dens, mix(1.1, 0.5, thin)) * (1.0 - 0.3 * lane) * (1.0 - t) * through;',
    '  through *= t;',
    '  return c;',
    '}',
    '// roughly how much gas the disk holds at radius r, without its streaks (used to tell how far into the disk a ray skimming along it can see)',
    'float column(float r) {',
    '  float e = smoothstep(3.9, 4.9, r);',
    '  return e * e * (exp(-2.5 * max(r - 8.9, 0.0)) + 0.007 * smoothstep(9.5, 11.0, r) * (1.0 - smoothstep(12.5, 13.8, r))) * (1.0 - smoothstep(13.0, ROUT, r));',
    '}',
    '// the angle round the disk of the side nearest the camera',
    'float front() { return atan(uPos.z, uPos.x); }'
  ].join('\n');

  var VERT = '#version 300 es\nvoid main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }';

  // works out, for one pixel, where its ray of light meets the disk
  var BEND = [
    '#version 300 es',
    'precision highp float;',
    'precision highp sampler2D;',
    '#define RINGOUT 0.17   // how much wider than the circling ray, and how much nearer, an aim can be and still go right round the hole',
    '#define RINGIN 0.045',
    '#define LEAST 1e-4   // (aims closer to the circling ray than this are left out: next to no light comes that way)',
    '#define TRIES 48',
    '#define SOFT 0.64      // how far the thin ring\'s light is spread to either side, in pixels (as wide, all told, as the two pixels it was spread over before)',
    '#define REACH 3.0     // further than this many pixels from the ring none of its light is drawn',
    '#define FLOOR 3.392e-04   // (what the spread has fallen to by there: taken off, so that it ends at nothing)',
    '#define SPREADS 1.27775   // (all of the spread added up)',
    '#define APART 0.8     // how far apart, in pixels, the rays added up for the thin ring land, at most',
    '#define CROWD 0.27    // and how fast they crowd together towards the ring\'s middle',
    '#define SHELLS 17',
    '#define HOP 0.6',
    '#define FULL 10.0',
    '#define SHALLOW ' + SHALLOW.toFixed(3),
    '#define STEEP ' + STEEP.toFixed(3),
    '#define TALL ' + THICK.toFixed(3),
    'uniform float uR;',
    'uniform float uLow;              // how far above level the camera is (below, if negative): 0 when level, 4 from one degree up',
    'uniform sampler2D uEnds, uPath, uShell;   // the table of light paths: for each ray, where along its path the camera is and where the path ends; the paths themselves; and where each path crosses each shell',
    'uniform sampler2D uWA, uWB; uniform float uCoarse;   // the small picture of what walking gives (see borrow), and whether there is one',
    'uniform float uReach;             // how wide of the hole a ray leaving the camera at a right angle to it would be aimed',
    'layout(location = 0) out vec4 oA;   // first and second meeting with the disk: radius and angle of each; or, for a ray that only gets away, where on the sky it points',
    'layout(location = 1) out vec4 oB;   // how squarely each was met (how little gas the ray went through), whether the ray got away, the thin ring',
    'layout(location = 2) out vec4 oC;   // for each of the two meetings, how high in the disk the ray ran (see note), or 0 if it went through',
    DISK,
    'const float CRIT = ' + CRIT.toFixed(9) + ', CLOSE = ' + CLOSE.toExponential(1) + ', INNER = ' + INNER.toFixed(1) + ', OUTER = ' + OUTER.toFixed(1) + ', COLS = ' + COLS.toFixed(1) + ', WIDEST = ' + WIDEST.toFixed(6) + ';',
    'const float GAPIN = ' + (Math.log(CRIT / CLOSE) / (INNER - 1)).toFixed(9) + ', GAPOUT = ' + (Math.log(WIDEST / CLOSE) / (OUTER - 1)).toFixed(9) + ';   // how far apart neighbouring rows of the table are aimed, as a ratio (its logarithm)',
    '// where on the sky a ray points once it has got away, having turned through phi about the hole: (east-west, 0, north-south)',
    'vec4 sky(float phi, vec3 er, vec3 et) {',
    '  vec3 way = cos(phi) * er + sin(phi) * et;',
    '  return vec4(0.0, atan(way.z, way.x), 0.0, asin(clamp(way.y, -1.0, 1.0)));',
    '}',
    '// Which two rows of the table a ray aimed b wide of the hole lies between: the first of them, and how far on',
    '// towards the second it is. The rows crowd together around the ray that would circle the hole for ever, where',
    '// a hair of difference in the aim changes where the ray goes.',
    'vec2 rows(float b) {',
    '  float off = b - CRIT, gap, row;',
    '  if (off < 0.0) { gap = -GAPIN; row = clamp(INNER - 1.0 - log(clamp(-off, CLOSE, CRIT) / CLOSE) / GAPIN, 0.0, INNER - 1.001); }',
    '  else { gap = GAPOUT; row = INNER + min(log(clamp(off, CLOSE, WIDEST) / CLOSE) / GAPOUT, OUTER - 1.001); }',
    '  float i = floor(row), t = row - i;',
    '  return vec2(i, t * (1.0 + 0.5 * gap * (t - 1.0)));   // (the rows are evenly spaced by ratio; this makes the share an even one by distance)',
    '}',
    '// A place in the table holds how near the hole the ray is there (as u = 1 / radius) and how fast that is',
    '// changing. The path of light obeys u\'\' = -u + 3 u^2 (the Schwarzschild metric, with the angle round the hole',
    '// as the clock), and from that both are known a little further along: by df, as a share of the whole path,',
    '// which turns through the angle E.',
    'vec2 along(vec2 p, float E, float df) {',
    '  float EE = E * E, a = -p.x + 3.0 * p.x * p.x, k = 6.0 * p.x - 1.0;',
    '  return vec2(p.x + df * (p.y + df * EE * (0.5 * a + df * k * p.y / 6.0)), p.y + df * EE * (a + df * (0.5 * k * p.y + df * (6.0 * p.y * p.y + k * EE * a) / 6.0)));',
    '}',
    '// u, and how fast it changes with the angle round the hole, for a ray lying between two rows of the table, at',
    '// a share f of the way along its path. (E: the angle the whole path turns through, for the ray itself and for each of the two rows)',
    'vec2 state(vec2 row, vec3 E, float f) {',
    '  float x = clamp(f, 0.0, 1.0) * (COLS - 1.0), j = floor(x + 0.5), df = (x - j) / (COLS - 1.0);',
    '  ivec2 at = ivec2(int(j), int(row.x));',
    '  vec2 s = mix(along(texelFetch(uPath, at, 0).rg, E.y, df), along(texelFetch(uPath, at + ivec2(0, 1), 0).rg, E.z, df), row.y);',
    '  return vec2(s.x, s.y / E.x);',
    '}',
    '',
    '// (a smooth stand-in for the error function, good to about one part in ten thousand)',
    'float bell(float x) { float q = x * x; return sign(x) * sqrt(1.0 - exp(-q * (1.2732395 + 0.147 * q) / (1.0 + 0.147 * q))); }',
    '// Of gas spread in a bell shape along the ray, with a cut-off z widths away from its middle: the share that',
    '// is left, and how far (in widths) the middle of what is left has moved away from the cut-off.',
    'vec2 cut(float z) { float kept = 0.5 + 0.5 * bell(0.70711 * z); return vec2(kept, 0.39894 * exp(-0.5 * z * z) / max(kept, 1e-3)); }',
    '// (the share of a bell-shaped spread that lies more than z widths out from its middle, good far out into its thin end)',
    'float thinEnd(float z) { float x = 0.70711 * z, t = 1.0 / (1.0 + 0.3275911 * x); return 0.5 * t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * exp(-x * x); }',
    '// how high over the middle of the disk the ray is at an angle round the hole, and how steeply it is rising there',
    '// (as a sine), given u and its rate of change',
    'vec2 height(float phi, float u, float v, vec3 er, vec3 et) {',
    '  float cs = cos(phi), sn = sin(phi), y = (cs * er.y + sn * et.y) / u;',
    '  return vec2(y, (cs * et.y - sn * er.y - v * y) / sqrt(1.0 + v * v / (u * u)));',
    '}',
    '// For a ray that travels nearly within the disk, the disk\'s thickness shows, and what the ray meets is added up',
    '// along its path, piece by piece. The pieces are not steps of the pixel\'s own: each runs from one shell to the',
    '// next (rings round the hole at fixed distances, closer together where the gas changes fast), so neighbouring',
    '// pixels cut the gas up in the same places and their answers differ only as smoothly as their rays do.',
    'const float SHELL[SHELLS] = float[SHELLS](15.50, 14.50, 13.40, 12.20, 11.20, 10.50, 9.90, 9.40, 8.90, 7.60, 6.20, 4.90, 4.40, 3.90, 3.40, 2.80, 2.20);',
    '// how the gas lies at a height y over the middle of the disk: the height itself, how dense the gas is there (1 in',
    '// the middle, falling off in a bell shape), and the share of all the gas that lies higher still',
    'vec3 level(float y) {',
    '  float z = abs(y) / TALL, g = exp(-0.5 * z * z), t = 1.0 / (1.0 + 0.2316419 * z);',
    '  float q = 0.5 * t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * g;',
    '  return vec3(y, g, y > 0.0 ? q : 1.0 - q);',
    '}',
    '// One of the first two meetings of the ray with the disk is over: note where it was and how much gas the ray',
    '// went through. deep is that amount as a multiple of what a ray going squarely through the disk would meet,',
    '// so 1 / deep plays the part mu plays for a flat sheet; for a ray that only brushes the top of the disk it',
    '// is below 1. For a ray that runs along inside the disk, how high it runs is noted too (rise): there the streaks',
    '// are drawn in layers, one above the other. The heights are counted from the face of the disk turned away from the',
    '// camera (or from the middle, when the camera is level), so that across the picture the layers follow one another',
    '// the same way as the radius does. (Counted the other way the two would cancel out along a line, and leave a row',
    '// of dashes there.)',
    '// (sp is where it was as seen in the plane the ray moves in; ex and ey turn that into a place on the disk)',
    'void note(int which, inout vec4 a, inout vec2 gas, inout vec2 rise, float deep, float share, float sr, vec2 sp, float sy, vec2 ex, vec2 ey) {',
    '  if (deep < 2e-4 || share <= 0.0) return;',
    '  float r = sr / share, y = sy / share;',
    '  sp = sp.x * ex + sp.y * ey;',
    '  deep *= smoothstep(RIN - 0.35, RIN + 0.35, r);   // (the disk has an inner edge)',
    '  if (deep < 2e-4) return;',
    '  if (which == 0) { a.xy = vec2(r, atan(sp.y, sp.x)); gas.x = deep; rise.x = y; }',
    '  else { a.zw = vec2(r, atan(sp.y, sp.x)); gas.y = deep; rise.y = y; }',
    '}',
    '// One piece of the path, taken as straight, from one place to the next (p: where each is, in the plane the ray',
    '// moves in; h: how the gas lies at its height). Adds what the piece goes through to the sums for the meeting',
    '// under way: deep, all the gas; share, sr and sp, where that gas is, as far as it can be seen; veil and clear,',
    '// how much has hidden what lies beyond, and what share of the light still gets through; sy, how high in the',
    '// disk the ray runs, as far as it runs along it (see note). (bow: see below; fast: so much is hidden already that only the amount of gas still matters)',
    'void piece(vec2 p0, vec3 h0, vec2 p1, vec3 h1, float bow, bool fast, inout float deep, inout float share, inout float sr, inout vec2 sp, inout float sy, inout float veil, inout float clear) {',
    '  if (min(abs(h0.x), abs(h1.x)) >= 5.5 * TALL && h0.x * h1.x > 0.0) return;   // (well clear of the gas all the way)',
    '  float len = distance(p0, p1), dy = h1.x - h0.x, w, t;',
    '  if (abs(dy) > 0.1 * TALL) {',
    '    float span = h0.z - h1.z;   // (the share of the gas lying between the two heights)',
    '    w = len * abs(span / dy);',
    '    t = abs(span) > 1e-12 ? clamp((0.39894 * TALL * (h0.y - h1.y) / span - h0.x) / dy, 0.0, 1.0) : 0.5;   // where along the piece the gas lay',
    '  } else {   // (nearly level: the same sums, worked out a way that stays exact when the two heights are almost one)',
    '    float ym = 0.5 * (h0.x + h1.x) / TALL, dz = dy / TALL;',
    '    w = len * sqrt(h0.y * h1.y) * (1.0 + 0.125 * dz * dz) * (1.0 + dz * dz * (ym * ym - 1.0) / 24.0) / (2.50663 * TALL);',
    '    t = clamp(0.5 - ym * dz / 12.0, 0.0, 1.0);',
    '  }',
    '  // (the hole bends the path, so between its two ends it bows outwards from the straight piece: at the middle, by',
    '  // 3/8 of the square of the angle it turns through round the hole)',
    '  vec2 pm = mix(p0, p1, t); pm *= 1.0 + bow * t * (1.0 - t) / max(length(pm), 1.0);',
    '  float rm = length(pm);   // (how far from the hole that gas was)',
    '  if (rm > ROUT || rm < 3.0) w *= smoothstep(2.2, 3.0, rm) * (1.0 - smoothstep(ROUT, ROUT + 1.0, rm));   // (no further in or out than gas could be)',
    '  deep += w;',
    '  if (fast) return;',
    '  // a ray skimming along the disk sees only as far in as the gas lets it, so for it the place noted is the first thick gas',
    '  float slope = abs(dy) / max(len, 1e-6), skim = 1.0 - smoothstep(0.21 * TALL, 0.64 * TALL, slope), thin = column(rm), hid = 4.0 * skim * w * thin, seen = 1.0, left = 1.0 - hid;',
    '  if (hid > 1e-3) { left = exp(-hid); seen = (1.0 - left) / hid; t = mix(t, 1.0 / hid - left / (1.0 - left), skim); pm = mix(p0, p1, t); pm *= 1.0 + bow * t * (1.0 - t) / max(length(pm), 1.0); rm = length(pm); }',
    '  float weight = w * mix(1.0, thin + 0.003, skim) * seen * clear;',
    '  veil += hid; clear *= left; share += weight; sr += weight * rm; sp += weight * pm; sy += weight * (1.0 + abs(mix(h0.x, h1.x, t) / TALL + uLow)) * (1.0 - smoothstep(0.27 * TALL, 0.78 * TALL, slope));',
    '}',
    '// Adds up the gas along the ray, one meeting with the disk at a time. A meeting is everything the ray passes',
    '// from half way before one crossing of the middle to half way before the next (edge is where the meeting under',
    '// way ends). A ray that travels almost within the disk has no clear crossings, so for it the meetings end at',
    '// fixed places instead: three quarters of the way round the hole, and every half turn after. Where a meeting',
    '// is noted to have been is the middle of the gas crossed, or for a skimming ray the first thick gas. All this',
    '// is for the first two meetings, the ones that are seen as pictures of the disk.',
    '// (row, E: the ray\'s place in the table; cam: the angle at which it passes the camera; closest: how near the hole',
    '// it comes, if it gets away; a: the radius and angle of each meeting; gas: how much gas each went through, 0 for',
    '// none; rise: how high in the disk the ray ran, see note)',
    'void walk(vec2 row, vec3 E, float cam, float closest, bool away, vec3 er, vec3 et, float edge, out vec4 a, out vec2 gas, out vec2 rise) {',
    '  a = vec4(0.0); gas = vec2(0.0); rise = vec2(0.0);',
    '  ivec2 at = ivec2(0, int(row.x));',
    '  float mid = 0.5 * E.x - cam;   // the angle round the hole, counted from the camera, at which the ray is nearest the hole',
    '  vec2 up = vec2(er.y, et.y);    // (turns a place in the plane the ray moves in into a height over the disk)',
    '  int j = 0, way = 1, which = 0;   // the shell that comes next, and whether the ray is on its way in (1) or out again (-1)',
    '  float phi0 = 0.0, r0 = 0.0; vec2 p0 = vec2(0.0); vec3 h0 = vec3(0.0);',
    '  bool fast = false, begun = false;',
    '  float deep = 0.0, share = 0.0, sr = 0.0, sy = 0.0, veil = 0.0, clear = 1.0; vec2 sp = vec2(0.0);',
    '  for (int n = 0; n < 2 * SHELLS + 24; n++) {',
    '    // the next place along the path: the next shell, or the ray\'s nearest point, where it turns back out',
    '    // (once the gas hides everything beyond, the shells in the body of the disk are passed over: the amount of gas is as good from longer pieces)',
    '    float phi1, r1; bool shell = true, back = false; int k = j;',
    '    if (fast) while (k > 0 && k < SHELLS && SHELL[k] < ROUT - 0.05 && SHELL[k] > 3.45 && (way < 0 || !away || SHELL[k] > closest)) k += way;',
    '    if (way > 0 && (k >= SHELLS || (away && SHELL[k] <= closest))) {',
    '      if (!away || k == 0) break;   // (fallen in past the last of the gas; or never within reach of it)',
    '      phi1 = mid; r1 = closest; back = true;',
    '    } else if (k < 0) break;        // (out past the gas again)',
    '    else {',
    '      float q = mix(texelFetch(uShell, at + ivec2(k, 0), 0).r, texelFetch(uShell, at + ivec2(k, 1), 0).r, row.y);',
    '      phi1 = away ? mid - float(way) * sqrt(max(q, 0.0)) : q - cam; r1 = SHELL[k];',
    '    }',
    '    // ...unless the meeting ends first, or that is too far round the hole for a straight piece: then a place on the way, from the table of paths',
    '    if (begun) {',
    '      float stop = min(edge, phi0 + clamp(0.08 * r0, 0.2, HOP));   // (near the hole, where the path curves most, the pieces are kept shorter)',
    '      if (phi1 > stop + 1e-5) { phi1 = stop; r1 = 1.0 / state(row, E, (cam + phi1) / E.x).x; shell = false; }',
    '    }',
    '    vec2 p1 = r1 * vec2(cos(phi1), sin(phi1));',
    '    vec3 h1 = level(dot(p1, up));',
    '    if (begun) piece(p0, h0, p1, h1, 1.5 * (phi1 - phi0) * (phi1 - phi0), fast, deep, share, sr, sp, sy, veil, clear);',
    '    begun = true; p0 = p1; h0 = h1; phi0 = phi1; r0 = r1;',
    '    if (veil > FULL) fast = true;',
    '    if (phi1 >= edge - 1e-5) {   // one meeting is over, the next begins',
    '      note(which, a, gas, rise, deep, share, sr, sp, sy, er.xz, et.xz);',
    '      if (++which == 2) return;',
    '      edge += PI; deep = 0.0; share = 0.0; sr = 0.0; sy = 0.0; veil = 0.0; clear = 1.0; sp = vec2(0.0);',
    '      if (fast && !shell) {   // (shells were being passed over: the next one is the first that still lies ahead)',
    '        if (way > 0) { while (j < SHELLS && SHELL[j] > r1 - 1e-4) j++; } else { while (j >= 0 && SHELL[j] < r1 + 1e-4) j--; }',
    '      }',
    '      fast = false;',
    '    }',
    '    if (shell) { if (back) { way = -1; j = k - 1; } else j = k + way; }',
    '  }',
    '  note(which, a, gas, rise, deep, share, sr, sp, sy, er.xz, et.xz);',
    '}',
    '// Walking is the costly part, and what it gives changes only gently from one pixel to the next. So when many',
    '// rays need it (seen from near level), every other ray each way is walked first, into a small picture. Where',
    '// the four of those round a pixel agree well enough, the pixel takes its answer from between them, and only',
    '// where they do not (at an edge of the gas, at the rim of the shadow) is its own ray walked.',
    '// (at: the pixel; away: whether its ray misses the hole. Gives false when the ray has to be walked after all.)',
    'bool borrow(vec2 at, bool away, out vec4 fat, out vec2 gas, out vec2 rise) {',
    '  fat = vec4(0.0); gas = vec2(0.0); rise = vec2(0.0);',
    '  vec2 c = 0.5 * (at - 1.0), base = floor(c), f = c - base;',
    '  ivec2 top = textureSize(uWB, 0) - 1;',
    '  vec4 A[4], B[4];',
    '  for (int i = 0; i < 4; i++) {',
    '    ivec2 q = clamp(ivec2(base) + ivec2(i & 1, i >> 1), ivec2(0), top);',
    '    A[i] = texelFetch(uWA, q, 0); B[i] = texelFetch(uWB, q, 0);',
    '    if (B[i].x < 0.0 || (B[i].z > 0.0) != away) return false;   // (not walked there; or on the other side of the shadow\'s rim)',
    '  }',
    '  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);',
    '  for (int m = 0; m < 2; m++) {',
    '    vec4 g = vec4(B[0][m], B[1][m], B[2][m], B[3][m]);',
    '    float least = min(min(g.x, g.y), min(g.z, g.w)), most = max(max(g.x, g.y), max(g.z, g.w));',
    '    if (most <= 0.0) continue;   // (no gas for any of the four)',
    '    if (least <= 0.0 || most > 1.50 * least) return false;',
    '    vec2 p0 = m == 0 ? A[0].xy : A[0].zw, p1 = m == 0 ? A[1].xy : A[1].zw, p2 = m == 0 ? A[2].xy : A[2].zw, p3 = m == 0 ? A[3].xy : A[3].zw;',
    '    vec2 span = max(max(p0, p1), max(p2, p3)) - min(min(p0, p1), min(p2, p3));',
    '    if (max(span.x, span.y) > 0.4) return false;',
    '    vec2 p = w.x * p0 + w.y * p1 + w.z * p2 + w.w * p3;',
    '    if (m == 0) { fat.xy = vec2(length(p), atan(p.y, p.x)); gas.x = dot(w, g); } else { fat.zw = vec2(length(p), atan(p.y, p.x)); gas.y = dot(w, g); }',
    '  }',
    '  rise = vec2(dot(w, abs(vec4(B[0].z, B[1].z, B[2].z, B[3].z)) - 8.0), dot(w, vec4(B[0].w, B[1].w, B[2].w, B[3].w)));',
    '  return true;',
    '}',
    '// Whether a ray has to be walked on account of where it comes within reach of the gas (hs: its height there and',
    '// how steeply it is rising): it does if it passes at a shallow angle and is in the gas there, or is heading',
    '// down into it. (1 if so, 0 if not. This is asked only of a ray that does not go on from there to cross the',
    '// middle of the disk at a place the table gives.)',
    'float brush(vec2 hs) {',
    '  float clear = hs.x * hs.y >= 0.0 ? abs(hs.x) : abs(hs.x) - 31.0 * abs(hs.y);   // (the gas reaches no further than 31 across)',
    '  return (1.0 - smoothstep(SHALLOW, STEEP, abs(hs.y))) * (1.0 - smoothstep(3.6 * TALL, 4.4 * TALL, clear));',
    '}',
    '// one meeting, from the two answers for it (the place and the amount of gas, first with the disk\'s thickness',
    '// worked out, then with the disk taken as a flat sheet) and how much the second is to count',
    'void join(vec2 fat, float gasFat, vec2 thin, float gasThin, float sheet, out vec2 place, out float m) {',
    '  float deep = mix(gasFat, gasThin, sheet);',
    '  place = vec2(0.0); m = 1.0;',
    '  if (deep <= 0.0) return;',
    '  if (gasFat > 0.0 && gasThin > 0.0) { float by = thin.y - fat.y; by -= TAU * round(by / TAU); place = vec2(mix(fat.x, thin.x, sheet), fat.y + sheet * by); }',
    '  else place = gasFat > 0.0 ? fat : thin;',
    '  m = 1.0 / deep;',
    '}',
    '',
    '// which of the aims added up for the thin ring is x steps away from the circling ray (see main)',
    'float number(float x) { x *= CROWD; return (x + log(1.0 - exp(-x))) / CROWD; }',
    '// Finds where the ray of one pixel goes. With lite set, only the light of the thin ring is wanted (the later meetings).',
    '// (rise: for each of the first two meetings, how high in the disk the ray ran, see note)',
    'void follow(vec2 at, bool lite, out vec4 a, out vec2 mu, out float esc, out float ring, out vec2 rise) {',
    '  a = vec4(0.0); mu = vec2(1.0); esc = 0.0; ring = 0.0; rise = vec2(0.0);',
    '#ifdef COARSE',
    '  mu = vec2(-1.0);   // (in the small picture: nothing walked here, unless it is set below)',
    '#endif',
    '  vec3 dir = normalize(uCam * vec3(at - uCentre, uF));',
    '  float d = length(uPos);',
    '  vec3 er = uPos / d;',
    '  float c = -dot(dir, er);',
    '  vec3 tv = dir + c * er;',
    '  float s = max(length(tv), 1e-5);',
    '  vec3 et = tv / s;',
    '  float b = uReach * s;   // how wide of the hole the ray is aimed',
    '  // from the table: the angle round the hole (counted from far away) at which the ray passes the camera, the angle',
    '  // at which its path ends, and the angle at which it comes within reach of the disk\'s gas',
    '  vec2 row = rows(b);',
    '  vec4 e0 = texelFetch(uEnds, ivec2(0, int(row.x)), 0), e1 = texelFetch(uEnds, ivec2(0, int(row.x) + 1), 0), e = mix(e0, e1, row.y);',
    '  vec3 E = vec3(max(e.y, 1e-7), e0.y, e1.y);',
    '  float last = E.x - e.x;   // the angle round the hole, counted from the camera, at which the ray is lost: away to the sky, or into the hole',
    '  if (b > ROUT + 1.5) {   // it passes too wide of the hole to meet the disk: all there is to know is where it ends up pointing',
    '    esc = 1.0;',
    '    if (!lite) a = sky(last, er, et);',
    '    return;',
    '  }',
    '  if (lite && last < TAU) return;   // (the thin ring is made by light that has been right round the hole)',
    '  float turn = mod(atan(-er.y, et.y), PI);   // angle around the hole at which the ray first crosses the middle of the disk',
    '  if (turn < 1e-3) turn += PI;',
    '  float lean = length(vec2(er.y, et.y));   // how much the plane the ray moves in is tilted against the disk',
    '  float edge = mix(turn + 0.5 * PI, 1.5 * PI, 1.0 - smoothstep(0.02, 0.055, lean));   // where the first meeting ends (see walk, above)',
    '  if (!lite) {',
    '    // The first two meetings are the ones seen as pictures of the disk. A ray that goes through the disk at a',
    '    // fair angle sees it as good as a flat sheet: where it crosses, and how squarely, come straight from the',
    '    // table. A ray that passes through at a shallow angle, or runs along in the gas, is walked (need: how much so).',
    '    float uin = 1.0 / (ROUT + 1.0), vin = sqrt(max(1.0 / (b * b) - uin * uin + 2.0 * uin * uin * uin, 0.0));   // (u and its rate of change where the ray comes within reach of the gas)',
    '    float reach = e.z - e.x, leave = E.x - e.z - e.x;   // the angles round the hole at which it comes within reach, and (if it gets away) goes out of reach again',
    '    vec2 hin = height(reach, uin, vin, er, et), hout = height(leave, uin, -vin, er, et);',
    '    hout.y = -hout.y;   // (the way out is looked at backwards, so that it reads as a way in)',
    '    // which crossing of the middle the ray is heading for as it comes within reach (and has just come from as it',
    '    // leaves); -1 if it is heading away from the middle there',
    '    float kin = hin.x * hin.y < 0.0 ? ceil((reach - turn) / PI) : -1.0, kout = hout.x * hout.y < 0.0 ? floor((leave - turn) / PI) : -1.0;',
    '    float need = 0.0;',
    '    vec4 thin = vec4(0.0), fat = vec4(0.0); vec2 gasThin = vec2(0.0), gasFat = vec2(0.0), riseFat = vec2(0.0);',
    '    for (int k = 0; k < 2; k++) {',
    '      float phi = turn + float(k) * PI;',
    '      if (phi >= last) break;',
    '      vec2 st = state(row, E, (e.x + phi) / E.x);',
    '      float r = 1.0 / st.x, about = 1.0 / (1.0 + st.y * st.y / (st.x * st.x));   // (about: how much of its way the ray is going round the hole there and not towards or away from it, as a square)',
    '      float slant = lean * sqrt(about);   // how squarely it goes through',
    '      if (r < ROUT + 2.0) {',
    '        need = max(need, 1.0 - smoothstep(SHALLOW, STEEP, slant));',
    '        if (float(k) == kin) kin = -2.0;     // (the gas it meets on its way in belongs to this crossing, which the table gives)',
    '        if (float(k) == kout) kout = -2.0;   // (and likewise on its way out)',
    '      }',
    '      // The gas is spread a little way along the ray to either side of the crossing, so the place to note is the',
    '      // middle of the gas the ray goes through, and that is not quite the crossing: the path is curved, and near',
    '      // the disk\'s inner and outer edges part of the spread is missing. (These are the answers walking the ray gives, worked out on paper.)',
    '      float spread = TALL * TALL / (lean * lean), wide = spread * st.y * st.y / (st.x * st.x);   // (wide: how far the gas is spread towards and away from the hole, as a square)',
    '      float mean = r + 0.5 * st.x * (1.0 - 9.0 * st.x + 6.0 * st.x * about) * spread;',
    '      float wi = inversesqrt(wide + 0.03), wo = inversesqrt(wide + 0.05);',
    '      vec2 inside = cut((mean - 2.55) * wi), outside = cut((ROUT + 0.5 - mean) * wo);   // (no gas lies nearer the hole than about 2.55, or further out than just past the disk\'s edge)',
    '      float pull = inside.y * wi - outside.y * wo;',
    '      // (a crossing out past the last of the gas only finds what the thin end of the spread reaches back to: hardly any, and soon none)',
    '      float past = (mean - ROUT - 1.0) * inversesqrt(wide + 1e-6);',
    '      if (past > 0.0) { float m = 1.0 / (past + 2.0 / (past + 1.6)), g = 6.0 * wide * m * m; outside.x = min(outside.x, thinEnd(past) * g / (1.0 + g)); }',
    '      mean += wide * pull;',
    '      // how much gas it goes through: more the less squarely it goes, and a little more again because its path curves; less by what the edges cut off',
    '      float deep = inside.x * outside.x * smoothstep(RIN - 0.35, RIN + 0.35, mean) * (1.0 + spread * st.x * st.x * st.x * (7.5 * (1.0 - about) + 4.5 * st.x * about * about)) / slant;   // (the disk has an inner edge)',
    '      if (deep >= 2e-4) {',
    '        float on = phi + spread * st.y * (3.0 * st.x * st.x * about - pull);   // (how far round the hole that middle is)',
    '        vec2 p = cos(on) * er.xz + sin(on) * et.xz;',
    '        if (k == 0) { thin.xy = vec2(mean, atan(p.y, p.x)); gasThin.x = deep; } else { thin.zw = vec2(mean, atan(p.y, p.x)); gasThin.y = deep; }',
    '      }',
    '    }',
    '    if (kin != -2.0) need = max(need, brush(hin));',
    '    if (kout != -2.0 && b > CRIT) need = max(need, brush(hout));',
    '#ifdef COARSE',
    '    // (the small picture: only what walking gives, kept as places on the disk so that it can be averaged)',
    '    if (need > 0.0) { walk(row, E, e.x, 1.0 / max(e.w, 1e-6), b > CRIT, er, et, edge, fat, gasFat, riseFat); mu = gasFat; }',
    '    a = vec4(fat.x * cos(fat.y), fat.x * sin(fat.y), fat.z * cos(fat.w), fat.z * sin(fat.w)); rise = riseFat; esc = b > CRIT ? 1.0 : 0.0;',
    '    return;',
    '#else',
    '    if (need > 0.0 && !(uCoarse > 0.5 && borrow(at, b > CRIT, fat, gasFat, riseFat))) walk(row, E, e.x, 1.0 / max(e.w, 1e-6), b > CRIT, er, et, edge, fat, gasFat, riseFat);',
    '#endif',
    '    rise = need * riseFat;   // (a flat sheet has no height)',
    '    join(fat.xy, gasFat.x, thin.xy, gasThin.x, 1.0 - need, a.xy, mu.x);',
    '    join(fat.zw, gasFat.y, thin.zw, gasThin.y, 1.0 - need, a.zw, mu.y);',
    '  }',
    '  if (b > CRIT && last < edge + 3.0 * PI) {   // it gets away (a ray that circles the hole more than twice first is left to the thin ring)',
    '    esc = 1.0;',
    '    if (!lite && a.x == 0.0 && a.z == 0.0) a = sky(last, er, et);',
    '  }',
    '  // the later meetings are squeezed into the thin ring. For them the disk is a flat sheet: where each crossing',
    '  // is comes straight from the table, and how squarely the sheet is met',
    '  for (int k = 2; k < 6; k++) {',
    '    float phi = turn + float(k) * PI, which = max(ceil((phi - edge) / PI), 0.0);   // (which: how many meetings were over before this crossing)',
    '    if (phi >= last || which > 3.5) break;',
    '    if (which < 1.5) continue;',
    '    vec2 st = state(row, E, (e.x + phi) / E.x);',
    '    float r = 1.0 / st.x;',
    '    if (r > RIN && r < ROUT) { float pass = 1.0; ring += 1.6 * layer(r, lean / sqrt(1.0 + st.y * st.y / (st.x * st.x)), 0.0, vec2(0.0), 1.0, pass).r; }',
    '  }',
    '}',
    '#ifdef COARSE',
    '// the small picture: one ray for every four pixels of the full one, the one through the corner they share',
    'void main() {',
    '  vec4 a; vec2 mu, rise; float esc, ring;',
    '  follow(2.0 * gl_FragCoord.xy, false, a, mu, esc, ring, rise);',
    '  oA = a; oB = vec4(mu, (rise.x + 8.0) * (esc > 0.5 ? 1.0 : -1.0), rise.y); oC = vec4(0.0);',
    '}',
    '#else',
    'void main() {',
    '  vec4 a; vec2 mu, rise, s2; float esc, ring;',
    '  follow(gl_FragCoord.xy, false, a, mu, esc, ring, rise);',
    '  // Light that circles the hole before leaving makes a ring far thinner than a pixel. What a pixel shows of it is',
    '  // that light spread a little to either side, the way a lens spreads a bright line: most of it within a pixel,',
    '  // dying away smoothly beyond. (That gives the ring the soft width it has on film, and gives a very bright',
    '  // stretch of it a soft edge where a sharp-sided spread would give a hard, stepped one.) The light depends on',
    '  // how wide of the hole a ray is aimed, and crowds in towards the aim of the ray that circles for ever, from',
    '  // both sides. So the rays added up are a fixed set of aims, ever closer together towards that one and never a',
    '  // pixel apart, taken along the line from the hole\'s centre through the pixel. Every pixel round the ring adds',
    '  // up the same rays, so the line comes out even, with nothing left to chance.',
    '  ring = 0.0;',
    '  vec2 from = gl_FragCoord.xy - uCentre;',
    '  float far = length(from), room = uReach * uReach - CRIT * CRIT, per = uF * uReach * uReach / (room * sqrt(room));   // (per: how many pixels further out a ray lands for being aimed one unit wider)',
    '  if (far + REACH > uR - RINGIN * per && far - REACH < uR + RINGOUT * per) {',
    '    vec2 n = from / max(far, 1e-3);',
    '    vec4 a2; vec2 m2; float e2, r2;',
    '    // The aims are numbered: number s is aimed h * log(1 + exp(CROWD * s)) / CROWD away from the circling ray.',
    '    // Far from it that puts them APART pixels apart; close to it, each a fixed share closer than the last.',
    '    float h = APART / per;',
    '    for (int side = 0; side < 2; side++) {',
    '      float dirn = side == 0 ? 1.0 : -1.0;   // (wider than the circling ray first, then nearer)',
    '      // only the aims whose light lands within reach of this pixel',
    '      float lo = max(max(dirn * (far - uR) - REACH, 0.0) / per, LEAST), hi = min((dirn * (far - uR) + REACH) / per, side == 0 ? RINGOUT : RINGIN);',
    '      if (hi <= lo) continue;',
    '      float s = floor(number(hi / h)), stop = number(lo / h);',
    '      for (int i = 0; i < TRIES && s >= stop; i++) {',
    '        float grow = exp(CROWD * s), b = CRIT + dirn * h * (grow < 1e-3 ? grow : log(1.0 + grow)) / CROWD;',
    '        float land = uF * b / sqrt(uReach * uReach - b * b), k = 1.0 / cosh((land - far) / SOFT);   // (land: how far from the hole\'s centre that ray is on the screen)',
    '        follow(uCentre + n * land, true, a2, m2, e2, r2, s2);',
    '        ring += r2 * max(k * k - FLOOR, 0.0) * h * grow / (1.0 + grow) * per;   // (its light, the share of it that reaches this pixel, and how much room there is between it and the next aim)',
    '        s -= 1.0;',
    '      }',
    '    }',
    '    ring /= SPREADS;',
    '  }',
    '  oA = a; oB = vec4(mu, esc, ring); oC = vec4(rise, 0.0, 1.0);',
    '}',
    '#endif'
  ].join('\n');

  // a small copy of the picture without its streaks: what the glow around it is made from
  var MEAN = [
    '#version 300 es',
    'precision highp float;',
    'uniform sampler2D uA, uB; uniform float uStep;',
    'out vec4 o;',
    DISK,
    'vec3 one(ivec2 at) {',
    '  vec4 a = texelFetch(uA, at, 0), b = texelFetch(uB, at, 0);',
    '  vec3 c = vec3(0.0); float through = 1.0;',
    '  if (a.x > 0.0) c += layer(a.x, b.x, a.y - front(), vec2(0.1, 0.0), 0.0, through);',
    '  if (a.z > 0.0) c += layer(a.z, b.y, a.w - front(), vec2(0.1, 0.0), 1.0, through);',
    '  return c + through * b.a * tint(5.0);',
    '}',
    'void main() {',
    '  vec3 c = vec3(0.0);',
    '  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) c += one(ivec2((floor(gl_FragCoord.xy) + (vec2(i, j) + (vec2(j, i) + 0.5) / 4.0) / 4.0) * uStep));',
    '  c /= 16.0;',
    '  float l = dot(c, vec3(0.3, 0.6, 0.1));',
    '  o = vec4(mix(c * 0.25, vec3(l), smoothstep(1.0, 8.0, l)), 1.0);   // light strong enough to burn out glows white',
    '}'
  ].join('\n');

  // a soft blur, used to shrink the glow picture step by step and then add the steps back together
  var BLUR = [
    '#version 300 es',
    'precision highp float;',
    'uniform sampler2D uT, uBase; uniform vec2 uSize, uTexel; uniform float uMix; uniform vec3 uGain;',
    'out vec4 o;',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uSize, s = uTexel;',
    '  vec4 c = texture(uT, uv) * 4.0;',
    '  c += (texture(uT, uv + vec2(s.x, 0.0)) + texture(uT, uv - vec2(s.x, 0.0)) + texture(uT, uv + vec2(0.0, s.y)) + texture(uT, uv - vec2(0.0, s.y))) * 2.0;',
    '  c += texture(uT, uv + s) + texture(uT, uv - s) + texture(uT, uv + vec2(s.x, -s.y)) + texture(uT, uv + vec2(-s.x, s.y));',
    '  o = uMix * c / 16.0 + vec4(uGain, 1.0) * texture(uBase, uv);',
    '}'
  ].join('\n');

  // what is drawn every frame
  var FRAME = [
    '#version 300 es',
    'precision highp float;',
    'uniform sampler2D uA, uB, uC, uNoise, uGlow;',
    'uniform vec2 uSize, uGlowSize, uThin; uniform float uTime, uSpin, uLayer, uFade, uStep, uStar, uSky; uniform vec3 uBack;',
    'out vec4 o;',
    DISK,
    'const float LAYER = ' + LAYER.toFixed(3) + ';',
    'float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
    '// the streaks: the disk is cut into thin rings, each turning at the speed of its own orbit, at four finenesses',
    'const float DENS[4] = float[4](6.0, 18.0, 54.0, 160.0);',
    'const float WRAP[4] = float[4](1.0, 1.0, 2.0, 4.0);',
    'const float GAIN[4] = float[4](0.4, 0.6, 0.6, 0.35);',
    'const float FINE[4] = float[4](0.3, 0.5, 1.6, 2.4);    // out where the gas is broken up, the wide streaks count for less',
    'const float BREAK[4] = float[4](0.0, 0.15, 0.5, 0.6);   // and how broken each fineness becomes there',
    'const float SLOW = 9.0;      // how many rings the slow unevenness has (for each step in the logarithm of the radius)',
    'const float WIDTHS = 0.05;   // how much it squeezes the outer filaments together here and spreads them there',
    'const float LIGHTS = 1.5;    // and how much it makes some stretches of them stand out and others fade',
    '// one ring of the streak image: x is its long smooth streak here, y its short broken one',
    'vec2 ring(float i, float d, float wrap, float th, float k) {',
    '  float w = uSpin * exp(-1.5 * (i + 0.5) / d);',
    '  return textureLod(uNoise, vec2((th + w * uTime) * wrap / TAU + fract(i * 0.6180339), (mod(i + k * 61.0, 256.0) + 0.5) / 256.0), 0.0).rg - 0.5;',
    '}',
    '// a slow, wide unevenness over the disk, turning with the gas (about -0.5 to 0.5)',
    'float uneven(float lr, float th, float k) {',
    '  float q = lr * SLOW, i = floor(q), f = q - i, s = f * f * (3.0 - 2.0 * f);',
    '  return (ring(i, SLOW, 1.0, th, k).x * (1.0 - s) + ring(i + 1.0, SLOW, 1.0, th, k).x * s) * inversesqrt((1.0 - s) * (1.0 - s) + s * s);',
    '}',
    '// x: the streak at this spot; y: the widest streaks alone (they make the dark lanes)',
    'vec2 streaks(float r, float mu, float lr, float th, float fl, float ft) {',
    '  float g = 0.0, lane = 0.0, wander = 0.0;',
    '  // long filaments with a little turbulence in the body of the disk; broken, grainy ones in the thin field beyond',
    '  // it, where it is seen at a glancing angle (from above it stays long filaments)',
    '  float rough = 0.15 + 0.85 * smoothstep(9.5, 11.5, r) * (1.0 - smoothstep(0.14, 0.24, mu));',
    '  float grains = rough * smoothstep(0.13, 0.18, mu);   // (at a shallower angle still the grains line up into filaments: broken, they would show as specks)',
    '  // towards the outside the filaments differ in width and brightness, so that they do not lie there like combed hair',
    '  float vary = smoothstep(6.0, 9.0, r) * (1.0 - smoothstep(0.3, 0.9, fl * SLOW)) * (1.0 - smoothstep(0.08, 0.3, ft)), light = 0.0;',
    '  if (vary > 0.0) { lr += WIDTHS * vary * uneven(lr, th, 4.0); light = vary * uneven(lr, th, 5.0); }',
    '  for (int k = 0; k < 4; k++) {',
    '    // a fineness too small to see at this spot is left out, so nothing shimmers',
    '    float lod = (1.0 - smoothstep(0.3, 0.9, fl * DENS[k])) * (1.0 - smoothstep(0.08, 0.3, ft * WRAP[k]));',
    '    if (lod <= 0.0) continue;',
    '    float q = (lr + wander) * DENS[k], i = floor(q), f = q - i, s = f * f * (3.0 - 2.0 * f);',
    '    vec2 n = (ring(i, DENS[k], WRAP[k], th, float(k)) * (1.0 - s) + ring(i + 1.0, DENS[k], WRAP[k], th, float(k)) * s) * inversesqrt((1.0 - s) * (1.0 - s) + s * s);',
    '    float broken = 1.3 * n.y * (1.0 - smoothstep(0.004, 0.012, ft * WRAP[k]));',
    '    g += GAIN[k] * mix(1.0, FINE[k], rough) * lod * mix(n.x, broken, grains * BREAK[k]);',
    '    if (k == 0) wander = 0.07 * lod * n.x;   // the widest streaks bend the finer ones, so the filaments wander',
    '    if (k < 2) lane += (k == 0 ? 0.5 : 0.7) * lod * n.x;',
    '  }',
    '  return vec2(g * max(1.0 + LIGHTS * light, 0.5) + 0.2 * light, lane);',
    '}',
    '// a slow drift from 0 to 1 over the sky, which gathers the stars loosely together here and thins them out there',
    'float drift(vec3 p) {',
    '  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);',
    '  vec4 z = vec4(i.z, i.z, i.z + 1.0, i.z + 1.0) * 57.0 + vec4(0.0, 1.0, 0.0, 1.0) + i.x;   // (the corners of the box round this spot)',
    '  vec4 low = vec4(hash(vec2(z.x, i.y)), hash(vec2(z.y, i.y)), hash(vec2(z.z, i.y)), hash(vec2(z.w, i.y)));',
    '  vec4 top = vec4(hash(vec2(z.x, i.y + 1.0)), hash(vec2(z.y, i.y + 1.0)), hash(vec2(z.z, i.y + 1.0)), hash(vec2(z.w, i.y + 1.0)));',
    '  vec4 m = mix(low, top, f.y);',
    '  return mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.z);',
    '}',
    '// The stars, fixed on the sky. The sky is cut into small squares (cells of them each way on the six faces of a box',
    '// around the camera) and a share of them hold a star. d is where on the sky this pixel\'s ray ends up pointing; dx',
    '// and dy are how that changes from this pixel to the next across and up. A star is a point of light, so however',
    '// much the hole bends and stretches the sky, it is drawn as a small round dot at the place it is bent to.',
    '// As in the real sky most are faint and few are bright: least is the light of the faintest, most of the brightest.',
    '// glow is how much of a star\'s light is spread softly around it, as a lens does (it only shows round bright ones).',
    'vec3 stars(vec3 d, vec3 dx, vec3 dy, float cells, float share, float least, float most, float glow) {',
    '  vec3 m = abs(d); vec2 uv; float face;',
    '  if (m.x >= m.y && m.x >= m.z) { uv = d.yz / m.x; face = d.x > 0.0 ? 0.0 : 1.0; }',
    '  else if (m.y >= m.z) { uv = d.xz / m.y; face = d.y > 0.0 ? 2.0 : 3.0; }',
    '  else { uv = d.xy / m.z; face = d.z > 0.0 ? 4.0 : 5.0; }',
    '  vec2 cell = floor((uv * 0.5 + 0.5) * cells), id = cell + face * 211.0 + cells;',
    '  float roll = hash(id) / share;',
    '  if (roll > 1.0) return vec3(0.0);',
    '  vec2 p = (cell + 0.25 + 0.5 * vec2(hash(id + 7.1), hash(id + 3.7))) * 2.0 / cells - 1.0;',
    '  float side = mod(face, 2.0) < 0.5 ? 1.0 : -1.0, near = 1.0 / (1.0 + dot(p, p));',
    '  vec3 at = (face < 2.0 ? vec3(side, p) : face < 4.0 ? vec3(p.x, side, p.y) : vec3(p, side)) * sqrt(near);',
    '  // (squares towards the corners of a face cover less of the sky, so fewer of them get a star; and so do those where the stars are thin)',
    '  if (roll > near * sqrt(near) * mix(0.4, 1.0, smoothstep(0.3, 0.7, drift(3.5 * at + 40.0)))) return vec3(0.0);',
    '  // how many pixels away the star is: the change of direction from pixel to pixel, turned round',
    '  vec3 off = at - d;',
    '  float aa = dot(dx, dx), ab = dot(dx, dy), bb = dot(dy, dy), det = aa * bb - ab * ab;',
    '  if (det <= 0.0) return vec3(0.0);',
    '  vec2 to = vec2(bb * dot(dx, off) - ab * dot(dy, off), aa * dot(dy, off) - ab * dot(dx, off)) / det;',
    '  float away = length(to), wide = cells * sqrt(aa + bb), light = min(least * pow(hash(id + 1.3), -0.75), most);   // (wide: how much of a square one pixel takes in)',
    '  // the bending also gathers or thins the light of a star: brighter where the sky is stretched out, fainter where it is',
    '  // squeezed together (and left out right beside the hole, where a pixel takes in so much sky they would only flicker)',
    '  light *= min(uSky / sqrt(det), 2.5) * (1.0 - smoothstep(0.15, 0.4, wide));',
    '  float point = max(0.36 * uStar, 0.55), warm = 2.0 * hash(id + 5.9);',
    '  vec3 hue = mix(mix(vec3(0.5, 0.7, 1.0), vec3(1.0, 0.97, 0.93), min(warm, 1.0)), vec3(1.0, 0.66, 0.38), max(warm - 1.0, 0.0));   // (from blue-white through white to amber)',
    '  return light * hue * (exp(-0.5 * away * away / (point * point)) + glow * exp(-away / (1.2 * uStar)) * (1.0 - smoothstep(0.02, 0.05, wide)));',
    '}',
    'void main() {',
    '  ivec2 at = ivec2(gl_FragCoord.xy);',
    '  vec4 a = texelFetch(uA, at, 0), b = texelFetch(uB, at, 0);',
    '  vec2 rise = texelFetch(uC, at, 0).rg;',
    '  float l1 = a.x > 0.0 ? log(a.x) - LAYER * rise.x : 0.0, l2 = a.z > 0.0 ? log(a.z) - LAYER * rise.y : 0.0;',
    '  float f1 = max(fwidth(l1), uLayer * min(rise.x, 1.0)), f2 = max(fwidth(l2), uLayer * min(rise.y, 1.0));   // (how much of that one pixel takes in; never less than it does of the layers)',
    '  vec2 t1 = vec2(dFdx(a.y), dFdy(a.y)), t2 = vec2(dFdx(a.w), dFdy(a.w));',
    '  t1 -= TAU * round(t1 / TAU); t2 -= TAU * round(t2 / TAU);',
    '  vec3 point = vec3(cos(a.w) * cos(a.y), sin(a.w), cos(a.w) * sin(a.y));   // (for a ray that got away: where on the sky it points)',
    '  vec3 px = dFdx(point), py = dFdy(point);',
    '  vec3 c = vec3(0.0); float through = 1.0;',
    '  if (a.x > 0.0) c += layer(a.x, b.x, a.y - front(), streaks(a.x, b.x, l1, a.y, f1, abs(t1.x) + abs(t1.y)), 0.0, through);',
    '  if (a.z > 0.0) c += layer(a.z, b.y, a.w - front(), streaks(a.z, b.y, l2, a.w, f2, abs(t2.x) + abs(t2.y)), 1.0, through);',
    '  c += through * b.a * tint(5.0);',
    '  // Beside the page nothing may show where the picture ends: its sky has to be the page\'s own colour there, with',
    '  // no edge on the way. So everything that lifts the sky (the haze, the grain on it, the stars) dies away in',
    '  // rings round the hole, as the glow of a light does, and is gone before the side by the text.',
    '  // (out: how far this spot is from the hole, as a share of the way from the hole to that side)',
    '  float out_ = uFade > 0.0 ? length(gl_FragCoord.xy - uCentre) / uFade : 0.0;',
    '  float sky = 1.0 - smoothstep(0.5, 0.97, out_); sky *= sky * sky;',
    '  if (a.x == 0.0 && a.z == 0.0 && b.z > 0.5 && out_ < 0.97) {   // (a great many faint ones, and a few bright ones)',
    '    vec3 far = stars(point, px, py, 130.0, 0.36, 0.09, 1.6, 0.0) + stars(point, px, py, 24.0, 0.6, 1.6, 12.0, 0.045);',
    '    c += far * (1.0 - smoothstep(0.6, 0.97, out_));',
    '  }',
    '  vec3 haze = texture(uGlow, gl_FragCoord.xy / (uGlowSize * uStep)).rgb;',
    '  c += sky * haze / (1.0 + 0.25 * dot(haze, vec3(0.3, 0.6, 0.1)));   // (eased off a little where it is strongest)',
    '  // zoomed in, the disk reaches towards the text: its light is thinned away well before it gets there, in rings',
    '  // round the hole as well (the faint parts go first and the bright core last, the way gas thins out, so that',
    '  // no edge shows)',
    '  if (uThin.x > 0.0) { float thin = clamp((uThin.x - out_) / (uThin.x - uThin.y), 0.0, 1.0); c *= thin * thin * thin; }',
    '  c = pow(1.0 - exp(-c * EXPOSURE), vec3(1.0 / 2.2));   // the exposure: bright light rolls off towards white, as on film',
    '  float grain = hash(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0) - 0.5;',
    '  // (film grain: strongest in the middle greys, and next to none in the black sky or where the picture burns out',
    '  // to white. As much as the film still has; what is left everywhere is half a level, which only hides banding.)',
    '  float grey = dot(c, vec3(0.3, 0.6, 0.1));',
    '  c += grain * 0.0204 * pow(max(4.0 * grey * (1.0 - grey), 0.0), 0.8);',
    '  o = vec4(uBack + (1.0 - uBack) * clamp(c, 0.0, 1.0) + grain / 255.0, 1.0);',
    '}'
  ].join('\n');

  // how much of each width of blur goes into the glow, tightest first, and in what colour:
  // warm white close to the light, a dim grey-blue further from it (the haze over the hole)
  var NONE = [0, 0, 0];
  var GLOW = [[0.012, 0.0108, 0.009], [0.016, 0.0144, 0.0118], [0.02, 0.018, 0.015], [0.05, 0.0475, 0.044], [0.022, 0.0245, 0.0295], [0.009, 0.0102, 0.0125]];
  var WIDER = 2;   // zoomed in, the hole is larger and so is its glow: this many more widths are kept ready for that

  var still = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)');
  var gl = null, exact, progs, noise;
  var table = null, ends, paths, rings, aimed = 0;   // the table of light paths: its numbers, the three images that hold them for the graphics card, and the camera distance it is set up for
  var full = null, small = null, chain = null;  // for every pixel, where its ray met the disk; the small picture of what walking gives; and the glow
  var size = { w: 0, h: 0, scale: 1 }, view = null, back = [0, 0, 0], fade = 0;
  var pose = { turn: 0, lift: LIFT, near: 0 };  // where the camera is: how far round the hole, how high over the disk, and how far zoomed in (0 at the start, 1 closest)
  var speed = { turn: 0, lift: 0 };             // how fast it is moving, in radians a second
  var drawn = { turn: 0, lift: LIFT, near: 0 }; // where it was when the bending was last worked out
  var held = null;                              // the pointer that is dragging, if any
  var want = 0;                                 // how far zoomed in the gestures have asked for (the camera follows it smoothly)
  var pinch = null, wheeling = false, grip = null, idle = 0, hover = false;   // zoom gestures under way: a second finger, the wheel, a trackpad pinch
  var shown = false, raf = 0, last = 0, clock = 0, wait = 0, sharp = 2, late = 0;   // (sharp: the most pixels of the screen drawn for each of the page's, each way)

  function program(frag) {
    var p = gl.createProgram(), found = {};
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]].forEach(function (s) {
      var sh = gl.createShader(s[0]);
      gl.shaderSource(sh, s[1]); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return { id: p, at: function (name) { return name in found ? found[name] : (found[name] = gl.getUniformLocation(p, name)); } };
  }
  function texture(w, h, inner, format, type, filter, wrap, data) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, format, type, data || null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }
  function sheet(w, h, filter) { return texture(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, filter, gl.CLAMP_TO_EDGE); }
  function plain(w, h, filter) { return texture(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, filter, gl.CLAMP_TO_EDGE); }
  // a place to draw into: one or more images of the same size
  function target(images) {
    var f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    images.forEach(function (t, i) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); });
    gl.drawBuffers(images.map(function (t, i) { return gl.COLOR_ATTACHMENT0 + i; }));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return f;
  }
  // draws with one program into a target (or onto the canvas when there is none)
  function pass(p, into, w, h, textures, set) {
    var i = 0, name;
    gl.bindFramebuffer(gl.FRAMEBUFFER, into);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.id);
    for (name in textures) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, textures[name]); gl.uniform1i(p.at(name), i++); }
    set(p);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // the streak image: every row is one ring of the disk and joins up with itself where it wraps around.
  // Each row holds two patterns: long smooth streaks (red) and short broken ones (green).
  function streaks() {
    var W = 1024, H = 256, data = new Uint8Array(W * H * 2), wave = new Float32Array(W), row = new Float32Array(W), seed = 7, x, y, f, n, amp, shift;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    function store(kind) {   // evens the row out and writes it into its colour
      var sum = 0, mean = 0;
      for (x = 0; x < W; x++) mean += row[x] / W;
      for (x = 0; x < W; x++) sum += (row[x] - mean) * (row[x] - mean);
      var k = 46 / Math.sqrt(sum / W);
      for (x = 0; x < W; x++) data[(y * W + x) * 2 + kind] = Math.max(0, Math.min(255, 127.5 + (row[x] - mean) * k));
    }
    for (x = 0; x < W; x++) wave[x] = Math.sin(x / W * 2 * Math.PI);
    for (y = 0; y < H; y++) {
      // long streaks: a few slow waves added together
      row.fill(0);
      for (f = 1; f <= 32; f++) {
        amp = (0.5 + rnd()) / Math.pow(f, 1.05); shift = Math.floor(rnd() * W);
        for (x = 0; x < W; x++) row[x] += amp * wave[(x * f + shift) & 1023];
      }
      store(0);
      // broken streaks: many quick waves of unevenly spaced lengths added together (so that no pattern repeats)
      row.fill(0);
      for (n = 0; n < 56; n++) {
        f = 20 + Math.floor(rnd() * 160); amp = (0.5 + rnd()) / Math.pow(f, 0.2); shift = Math.floor(rnd() * W);
        for (x = 0; x < W; x++) row[x] += amp * wave[(x * f + shift) & 1023];
      }
      store(1);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    return texture(W, H, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, gl.LINEAR, gl.REPEAT, data);
  }

  function begin() {
    try {
      gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false });
      exact = gl && gl.getExtension('EXT_color_buffer_float');
      if (!gl || !(exact || gl.getExtension('EXT_color_buffer_half_float'))) throw new Error('no WebGL 2');
      progs = { bend: program(BEND), walk: program(BEND.replace('#version 300 es', '#version 300 es\n#define COARSE 1')), mean: program(MEAN), blur: program(BLUR), frame: program(FRAME) };
      noise = streaks();
      table = table || tables();
      ends = texture(1, ROWS, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST, gl.CLAMP_TO_EDGE, table.ends);
      paths = texture(COLS, ROWS, gl.RG32F, gl.RG, gl.FLOAT, gl.NEAREST, gl.CLAMP_TO_EDGE, table.paths);
      rings = texture(SHELLS.length, ROWS, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST, gl.CLAMP_TO_EDGE, table.rings);
      aimed = 0;
      return true;
    } catch (e) { gl = null; return false; }
  }

  // The table of light paths. A ray of light passing the hole is described by u = 1 / radius as it goes round:
  // u'' = -u + 3 u^2, with the angle round the hole as the clock. Far away u is 0, and how fast it grows there is
  // set by how wide of the hole the ray is aimed (b). So each row of the table is one ray, followed in small
  // steps from far away until it has fallen into the hole (u = 1/2) or come to its nearest point; a ray that
  // misses goes out again the way it came in, mirrored. The row keeps u, and how fast u is changing, at evenly
  // spaced shares of the way along the path. Beside it are kept the angle the whole path turns through, and the
  // angle at which the ray comes within reach of the disk's gas.
  // one step of that equation (s holds u and its rate of change; h is how far round the hole to go)
  function march(s, h) {
    var u = s[0], v = s[1], au = v, av = -u + 3 * u * u;
    var u2 = u + 0.5 * h * au, v2 = v + 0.5 * h * av, bu = v2, bv = -u2 + 3 * u2 * u2;
    var u3 = u + 0.5 * h * bu, v3 = v + 0.5 * h * bv, cu = v3, cv = -u3 + 3 * u3 * u3;
    var u4 = u + h * cu, v4 = v + h * cv, du = v4, dv = -u4 + 3 * u4 * u4;
    s[0] = u + h * (au + 2 * bu + 2 * cu + du) / 6; s[1] = v + h * (av + 2 * bv + 2 * cv + dv) / 6;
  }
  function tables() {
    var ends = new Float32Array(ROWS * 4), paths = new Float32Array(ROWS * COLS * 2), aims = new Float64Array(ROWS), rings = new Float32Array(ROWS * SHELLS.length);
    var most, to, a, gap;
    var us = new Float64Array(4096), vs = new Float64Array(4096), s = [0, 0];
    var row, b, h, n, j, k, by, turns, whole, at, back, i;
    for (row = 0; row < ROWS; row++) {
      // the rows are aimed ever closer to the ray that circles for ever, from both sides (the shader finds a ray's row the same way)
      b = row < INNER ? CRIT - CLOSE * Math.exp((INNER - 1 - row) * Math.log(CRIT / CLOSE) / (INNER - 1)) : CRIT + CLOSE * Math.exp((row - INNER) * Math.log(WIDEST / CLOSE) / (OUTER - 1));
      if (row === 0) {   // aimed straight at the hole: it falls in without turning at all
        for (j = 0; j < COLS; j++) { paths[2 * j] = 0.5 * j / (COLS - 1); paths[2 * j + 1] = 0.5; }
        continue;
      }
      aims[row] = b;
      h = Math.min(0.03, b / 32);
      s[0] = us[0] = 0; s[1] = vs[0] = 1 / b;
      for (n = 0; n < 4094 && s[0] < 0.5 && s[1] > 0;) { march(s, h); n++; us[n] = s[0]; vs[n] = s[1]; }
      // exactly how far into the last step the ray fell in, or was at its nearest
      by = h;
      for (i = 0; i < 6; i++) {
        s[0] = us[n - 1]; s[1] = vs[n - 1]; march(s, by);
        by = Math.max(0, Math.min(h, by + (b < CRIT ? (0.5 - s[0]) / s[1] : s[1] / Math.max(s[0] - 3 * s[0] * s[0], 1e-9))));
      }
      turns = (n - 1) * h + by;                 // the angle to there
      whole = b < CRIT ? turns : 2 * turns;     // and of the whole path
      ends[4 * row + 1] = whole;
      // where it comes within reach of the gas: as far from the hole as the gas goes
      for (k = 0; k < n - 1 && us[k + 1] < 1 / (OUT + 1); k++);
      by = (1 / (OUT + 1) - us[k]) / vs[k];
      for (i = 0; i < 4; i++) { s[0] = us[k]; s[1] = vs[k]; march(s, by); by += (1 / (OUT + 1) - s[0]) / s[1]; }
      ends[4 * row + 2] = Math.min(k * h + by, turns);
      if (b > OUT + 2.3) continue;   // (aimed too wide ever to meet the disk: only where it ends up is needed)
      // The angle at which it crosses each shell on its way in. For a ray that falls in, that angle itself is
      // kept. For one that gets away, what is kept is the square of how far round from its nearest point the
      // crossing is: that changes evenly from one ray to the next even where a ray only just reaches a shell,
      // and goes on evenly below zero for the rays that do not reach it.
      s[0] = us[n - 1]; s[1] = vs[n - 1]; to = turns - (n - 1) * h; march(s, to);
      most = b < CRIT ? 0.5 : s[0];   // (u where it is nearest the hole)
      ends[4 * row + 3] = most;
      for (j = 0, k = 0; j < SHELLS.length; j++) {
        gap = 1 / SHELLS[j];
        if (gap > most) { rings[row * SHELLS.length + j] = 2 * (most - gap) / (most - 3 * most * most); continue; }
        while (k < n - 1 && us[k + 1] < gap) k++;
        by = 0;
        for (i = 0; i < 6; i++) {   // (finds where in the step u reaches the shell, allowing for the way u curves)
          s[0] = us[k]; s[1] = vs[k]; march(s, by);
          a = -s[0] + 3 * s[0] * s[0];
          by += Math.abs(a) < 1e-9 ? (gap - s[0]) / s[1] : (Math.sqrt(Math.max(s[1] * s[1] + 2 * a * (gap - s[0]), 0)) - s[1]) / a;
          by = Math.max(0, Math.min(k === n - 1 ? to : h, by));
        }
        at = k * h + by;
        rings[row * SHELLS.length + j] = b < CRIT ? at : (turns - at) * (turns - at);
      }
      for (j = 0; j < COLS; j++) {
        at = whole * j / (COLS - 1); back = at > turns;
        if (back) at = whole - at;   // (on its way out again: the mirror image of its way in)
        k = Math.min(n - 1, Math.floor(at / h));
        s[0] = us[k]; s[1] = vs[k]; march(s, at - k * h);
        paths[2 * (row * COLS + j)] = s[0]; paths[2 * (row * COLS + j) + 1] = (back ? -s[1] : s[1]) * whole;
      }
    }
    return { ends: ends, paths: paths, aims: aims, rings: rings };
  }
  // Where along its path each ray of the table passes the camera, when the camera is so far from the hole: the
  // angle the ray has turned through on its way in from far away, which is the sum of 1 / (how fast u is
  // changing) from u = 0 to u = 1 / far. (Added up at eight well-chosen places, after a change of variable that
  // keeps what is added up smooth.) Only this changes when the camera is moved closer.
  var GAUSS = [[0.1834346424956498, 0.3626837833783620], [0.5255324099163290, 0.3137066458778873], [0.7966664774136267, 0.2223810344533745], [0.9602898564975363, 0.1012285362903763]];
  function aim(far) {
    var row, b, top, sum, i, side, x, sn, cs;
    for (row = 1; row < ROWS; row++) {
      b = table.aims[row]; top = Math.asin(Math.min(b / far, 0.9999)); sum = 0;
      for (i = 0; i < 4; i++) for (side = -1; side <= 1; side += 2) {
        x = 0.5 * top * (1 + side * GAUSS[i][0]); sn = Math.sin(x); cs = Math.cos(x);
        sum += GAUSS[i][1] * cs / Math.sqrt(cs * cs + 2 * sn * sn * sn / b);
      }
      table.ends[4 * row] = 0.5 * top * sum;
    }
    gl.bindTexture(gl.TEXTURE_2D, ends);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, ROWS, gl.RGBA, gl.FLOAT, table.ends);
    aimed = far;
  }

  // how far from the hole the camera is when zoomed in by so much (each equal step of zoom brings it closer by the same share)
  function range(near) { return FAR * Math.pow(NEAR / FAR, near); }
  // how large the hole's shadow looks from a distance, as an angle
  function seen(far) { return Math.asin(Math.sqrt(27) * Math.sqrt(1 - 2 / far) / far); }
  // the radius of the shadow on the picture when zoomed in by so much, in the picture's pixels
  function shadow(near) { return view.F * Math.tan(seen(range(near))); }
  // the camera, looking at the hole from so far round it (turn), so high over the disk (lift) and so far zoomed in (near)
  function camera(turn, lift, near) {
    var far = range(near);
    var s = Math.sin(lift), c = Math.cos(lift), st = Math.sin(turn), ct = Math.cos(turn), sr = Math.sin(ROLL), cr = Math.cos(ROLL);
    var across = [ct, 0, -st], above = [-st * s, c, -ct * s];   // its right and its up before it is rolled
    return {
      pos: [far * st * c, far * s, far * ct * c],
      right: [cr * across[0] - sr * above[0], cr * across[1] - sr * above[1], cr * across[2] - sr * above[2]],
      up: [sr * across[0] + cr * above[0], sr * across[1] + cr * above[1], sr * across[2] + cr * above[2]],
      ahead: [-st * c, -s, -ct * c]
    };
  }

  // where the hole sits and how large it is before any zooming. This never depends on how the picture has been
  // turned, and zooming only moves the camera: the hole's centre and the lens (F) stay as they are.
  function frame() {
    var w = size.w, h = size.h;
    // how far the disk reaches from the hole, in widths of the hole's shadow, at its widest (seen from straight
    // above). The gas has faded to nothing a little inside its outer edge, which allows for light's bending
    // making it look about one unit larger than it is.
    var reach = OUT / FAR / Math.tan(seen(FAR));
    // as large as the height allows, but never so large that the disk's left end comes near the text
    var R = Math.min(TALL * h, (1 - ROOM) * w / (reach + INSIDE));
    view = { R: R, F: R / Math.tan(seen(FAR)), cx: w - INSIDE * R, cy: 0.5 * h };
  }

  // a lookup: for every pixel, where its ray met the disk
  function lookup(w, h) {
    var a = exact ? texture(w, h, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST, gl.CLAMP_TO_EDGE) : sheet(w, h, gl.NEAREST), b = sheet(w, h, gl.NEAREST);
    var c = texture(w, h, gl.RG16F, gl.RG, gl.HALF_FLOAT, gl.NEAREST, gl.CLAMP_TO_EDGE);
    return { w: w, h: h, a: a, b: b, c: c, f: target([a, b, c]) };
  }
  // a small picture of what walking gives: half the size each way (and one more, so that its rays reach round every pixel)
  function half(w, h) {
    var a = texture(w, h, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST, gl.CLAMP_TO_EDGE), b = sheet(w, h, gl.NEAREST);
    return { w: w, h: h, a: a, b: b, c: null, f: target([a, b]) };
  }
  function scrap(l) { if (l) { gl.deleteTexture(l.a); gl.deleteTexture(l.b); gl.deleteTexture(l.c); gl.deleteFramebuffer(l.f); } }
  // the images whose size follows the picture's: the full lookup, and the small ones the glow is built from
  function make() {
    scrap(full); scrap(small);
    if (chain) chain.down.concat(chain.up).forEach(function (s) { gl.deleteTexture(s.t); gl.deleteFramebuffer(s.f); });
    full = lookup(size.w, size.h);
    small = exact ? half((size.w >> 1) + 1, (size.h >> 1) + 1) : null;
    var step = Math.max(2, view.R / 64), w = Math.max(1, Math.floor(size.w / step)), h = Math.max(1, Math.floor(size.h / step)), t;
    chain = { step: step, down: [], up: [] };
    for (;;) {
      t = sheet(w, h, gl.LINEAR); chain.down.push({ w: w, h: h, t: t, f: target([t]) });
      t = sheet(w, h, gl.LINEAR); chain.up.push({ w: w, h: h, t: t, f: target([t]) });
      if (chain.down.length >= GLOW.length + WIDER || Math.min(w, h) <= 3) break;
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
    }
  }
  // works out the bending of light for where the camera is now, and from it the glow
  function bend() {
    var far = range(pose.near), cam = camera(pose.turn, pose.lift, pose.near);
    if (far !== aimed) aim(far);
    var low = !!small && Math.abs(Math.sin(pose.lift)) < LOW;
    function set(p) { place(p, cam); gl.uniform1f(p.at('uR'), shadow(pose.near)); gl.uniform1f(p.at('uReach'), far / Math.sqrt(1 - 2 / far)); tilt(p, pose.lift); gl.uniform1f(p.at('uCoarse'), low ? 1 : 0); gl.uniform1f(p.at('uLow'), Math.max(-4, Math.min(4, Math.sin(pose.lift) / Math.sin(DEG) * 4))); }
    if (low) pass(progs.walk, small.f, small.w, small.h, { uEnds: ends, uPath: paths, uShell: rings }, set);
    pass(progs.bend, full.f, full.w, full.h, { uEnds: ends, uPath: paths, uShell: rings, uWA: low ? small.a : ends, uWB: low ? small.b : ends }, set);
    // the glow: a small copy of the picture, blurred wider and wider, then all the widths added together
    var d = chain.down, u = chain.up, n = d.length, i;
    pass(progs.mean, d[0].f, d[0].w, d[0].h, { uA: full.a, uB: full.b }, function (p) { place(p, cam); gl.uniform1f(p.at('uStep'), chain.step); tilt(p, pose.lift); });
    var wider = Math.max(0, Math.log(shadow(pose.near) / view.R) / Math.LN2);   // how many doublings larger the hole is than at the start
    n = Math.min(n, Math.ceil(GLOW.length + wider));   // (the widest blurs are only made when zoomed in far enough to use them)
    for (i = 1; i < n; i++) blur(d[i - 1], d[i], d[i - 1].t, 1, NONE);
    for (i = n - 1; i >= 0; i--) blur(i === n - 1 ? d[i] : u[i + 1], u[i], d[i].t, i === n - 1 ? 0 : 1, glow(i - wider));
    drawn.turn = pose.turn; drawn.lift = pose.lift; drawn.near = pose.near;
  }
  // how much of one width of blur goes into the glow (the widths in between two of the list take some of each)
  function glow(i) {
    var j = Math.floor(i), f = i - j, a = GLOW[j] || NONE, b = GLOW[j + 1] || NONE;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  // how far up over the disk the camera is, as the light is turned down: nothing below about 17 degrees, fully from about 65
  function high(lift) { var t = Math.max(0, Math.min(1, (Math.abs(Math.sin(lift)) - 0.3) / 0.6)); return t * t * (3 - 2 * t); }
  // ...and how nearly level with the disk: 1 when level, 0 from five degrees above or below
  function flat(lift) { var t = Math.min(1, Math.abs(raised(lift)) / (5 * DEG)); return 1 - t * t * (3 - 2 * t); }
  // how far above the disk the camera is (below, if negative), however many times it has been taken over the top
  function raised(lift) { return Math.asin(Math.sin(lift)); }
  // whether the camera sees the disk the right way up (1) or, having gone over the top or under the bottom, upside down (-1)
  function way(lift) { return Math.cos(lift) < 0 ? -1 : 1; }
  function tilt(p, lift) { gl.uniform1f(p.at('uHigh'), high(lift)); gl.uniform1f(p.at('uFlat'), flat(lift)); gl.uniform1f(p.at('uWay'), way(lift)); }
  // tells a program where the camera is
  function place(p, cam) {
    gl.uniform2f(p.at('uCentre'), view.cx, size.h - view.cy); gl.uniform1f(p.at('uF'), view.F);
    gl.uniform3f(p.at('uPos'), cam.pos[0], cam.pos[1], cam.pos[2]);
    gl.uniformMatrix3fv(p.at('uCam'), false, cam.right.concat(cam.up, cam.ahead));
  }
  function blur(from, to, base, mix, gain) {
    pass(progs.blur, to.f, to.w, to.h, { uT: from.t, uBase: base }, function (p) {
      gl.uniform2f(p.at('uSize'), to.w, to.h); gl.uniform2f(p.at('uTexel'), 1 / from.w, 1 / from.h);
      gl.uniform1f(p.at('uMix'), mix); gl.uniform3f(p.at('uGain'), gain[0], gain[1], gain[2]);
    });
  }

  // draws the picture onto the canvas
  function paint() {
    pass(progs.frame, null, size.w, size.h, { uA: full.a, uB: full.b, uC: full.c, uNoise: noise, uGlow: chain.up[0].t }, function (p) {
      gl.uniform1f(p.at('uStar'), size.scale);   // how large a star is drawn: about one pixel of the page
      gl.uniform1f(p.at('uLayer'), LAYER * 0.8 * range(drawn.near) / (view.F * THICK));   // how much of the layers one pixel takes in, about where the disk is nearest
      // how much sky one pixel would take in if light did not bend (or 0, for no stars, where the graphics card cannot keep
      // the places on the sky exactly enough: they would come out as specks)
      gl.uniform1f(p.at('uSky'), exact ? 1 / (view.F * view.F) : 0);
      gl.uniform2f(p.at('uSize'), size.w, size.h); gl.uniform2f(p.at('uGlowSize'), chain.up[0].w, chain.up[0].h); gl.uniform1f(p.at('uStep'), chain.step);
      place(p, camera(drawn.turn, drawn.lift, drawn.near));
      gl.uniform1f(p.at('uTime'), clock); gl.uniform1f(p.at('uSpin'), SPIN); tilt(p, drawn.lift);
      gl.uniform1f(p.at('uFade'), fade * view.cx);   // how far the hole is from the side by the text (nothing, when the picture has a frame of its own)
      // zoomed in, the disk thins away towards the text over a share of that distance that grows with the zoom (none at the start)
      var z = Math.max(0, Math.min(1, drawn.near / 0.7)), thin = fade * THIN * z * z * (3 - 2 * z);
      gl.uniform2f(p.at('uThin'), thin ? 1 - 0.05 * thin : 0, 1 - thin);
      gl.uniform3f(p.at('uBack'), back[0], back[1], back[2]);
    });
  }

  // the colour the picture's black has to match: the page, or the frame when the space has one of its own
  function look() {
    var own = getComputedStyle(side).backgroundColor, framed = !/transparent|, 0\)$/.test(own);
    back = (framed ? own : getComputedStyle(document.body).backgroundColor).match(/[\d.]+/g).slice(0, 3).map(function (n) { return n / 255; });
    fade = framed ? 0 : 1;
  }

  function fit() {
    var first = !full;
    if (!gl && !begin()) { side.hidden = true; return; }   // no way to draw it: leave the space empty
    side.classList.add('on');
    side.style.pointerEvents = 'auto';   // the style sheet lets clicks pass through; once the picture is drawn it takes them
    side.style.touchAction = 'pan-y';    // a finger still scrolls the page up and down
    var cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (cw < 1 || ch < 1) return;
    var scale = Math.min(window.devicePixelRatio || 1, sharp);
    if (cw * ch * scale * scale > MOST) scale = Math.sqrt(MOST / (cw * ch));
    var w = Math.round(cw * scale), h = Math.round(ch * scale);
    look();
    if (first || w !== size.w || h !== size.h) {
      canvas.width = w; canvas.height = h;
      size = { w: w, h: h, scale: scale };
      frame(); make(); bend();
    }
    paint();
    if (first && !still.matches && side.animate) side.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'ease-out' });
    go();
  }
  // Moves the camera up or down by so much. Nothing stops it: it goes over the top of the disk and down the far
  // side (seeing everything upside down there), under the disk and back up to where it began.
  function climb(by) {
    pose.lift += by;
    if (Math.abs(pose.lift) > Math.PI) pose.lift -= 2 * Math.PI * (pose.lift > 0 ? 1 : -1);   // (once all the way round is the same as not at all)
  }
  // (a full turn round the hole is no turn)
  function wrap() { if (Math.abs(pose.turn) > Math.PI) pose.turn -= 2 * Math.PI * (pose.turn > 0 ? 1 : -1); }
  // after it is let go the camera coasts, slowing all the while; true while it is held or still moving
  function coast(dt) {
    if (held) return true;
    if (!speed.turn && !speed.lift) return false;
    pose.turn += speed.turn * dt; climb(speed.lift * dt); wrap();
    speed.turn *= Math.exp(-dt / COAST); speed.lift *= Math.exp(-dt / COAST);
    if (Math.abs(speed.turn) + Math.abs(speed.lift) < 0.04) speed.turn = speed.lift = 0;   // too slow to see: stop
    return true;
  }

  // Zooming. The gestures say how far in they want the camera; past either end that is taken less and less
  // literally (it gives a little, like the end of a scrolling page), and once the gesture is over it settles back.
  function goal() {
    if (still.matches) return Math.max(0, Math.min(1, want));   // (under "reduce motion" it simply stops at the ends)
    var past = want > 1 ? want - 1 : want < 0 ? -want : 0, soft = GIVE * (1 - 1 / (0.55 * past / GIVE + 1));
    return want > 1 ? 1 + soft : want < 0 ? -soft : want;
  }
  // a gesture has asked for the picture to be so many times larger (as a logarithm, so equal pinches zoom equally)
  function pull(by) {
    want = Math.max(-1, Math.min(2, want + by / Math.log(FAR / NEAR)));
    go();
  }
  // the gesture is over: back inside the ends if it was pulled past one
  function settle() { wheeling = false; grip = null; if (!pinch) want = Math.max(0, Math.min(1, want)); go(); }
  // the camera follows what was asked for, closely while a gesture is under way and more gently as it settles;
  // true while it is still moving or a zoom gesture is under way
  function zoom(dt) {
    var to = goal(), busy = wheeling || !!pinch || grip !== null;
    if (still.matches) pose.near = to;
    else {
      pose.near += (to - pose.near) * (1 - Math.exp(-dt / (busy ? 0.045 : 0.13)));
      if (Math.abs(to - pose.near) < 0.001) pose.near = to;
    }
    return busy || pose.near !== to;
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    // while the camera is moving, a picture is drawn every time the screen can show one; otherwise sixty a second is plenty
    var busy = held || speed.turn || speed.lift || wheeling || pinch || grip !== null || pose.near !== goal();
    if (!busy && last && now - last < 15) return;
    late = busy && last && now - last > SLOW ? late + 1 : 0;
    if (late >= TRIES && sharp > 1) { sharp = 1; late = 0; fit(); }   // too slow, time after time: draw it less sharp from now on
    var dt = last ? Math.min(now - last, 100) / 1000 : 0;
    last = now;
    if (!still.matches) clock += dt;
    var moving = coast(dt);
    moving = zoom(dt) || moving;
    if (moved()) bend();   // the camera has moved: the bending is worked out afresh, in full
    paint();
    if (still.matches && !moving) stop();   // a still picture: nothing more to draw
  }
  // whether the camera is somewhere other than where the bending was last worked out for
  function moved() { return pose.turn !== drawn.turn || pose.lift !== drawn.lift || pose.near !== drawn.near; }
  function go() { if (!raf && shown && full && !document.hidden && (!still.matches || held || wheeling || pose.near !== goal() || moved())) { last = 0; raf = requestAnimationFrame(tick); } }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

  // dragging
  // whether the pointer is on the picture itself (the hole and its disk) and not on the empty sky around it
  function over(e) {
    if (!full) return false;
    if (!fade) return true;   // in its frame, the whole frame counts
    // (the disk reaches so many widths of the hole's shadow from the hole, however far the camera has been zoomed in)
    var box = canvas.getBoundingClientRect(), far = (OUT / range(pose.near) / Math.tan(seen(range(pose.near))) + 0.1) * shadow(pose.near) / size.scale;
    var x = e.clientX - box.left - view.cx / size.scale, y = e.clientY - box.top - view.cy / size.scale;
    return x * x + y * y < far * far;
  }
  side.addEventListener('pointerdown', function (e) {
    if (held && !pinch && e.pointerType === 'touch' && e.pointerId !== held.id) {
      // a second finger while one is dragging: the two now pinch, and the turning waits
      e.preventDefault();
      pinch = { id: e.pointerId, x: e.clientX, y: e.clientY, span: Math.max(24, Math.hypot(e.clientX - held.x, e.clientY - held.y)), from: want };
      speed.turn = speed.lift = 0;
      try { side.setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }
    if (held || !e.isPrimary || e.button !== 0 || !over(e)) return;
    e.preventDefault();
    // (seen upside down, the disk has to turn the other way to follow the pointer; which way is settled as the drag begins)
    held = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, way: way(pose.lift) };
    speed.turn = speed.lift = 0;   // catching it while it coasts simply stops it where it is
    try { side.setPointerCapture(e.pointerId); } catch (err) {}
    side.style.cursor = 'grabbing';
    go();
  });
  side.addEventListener('pointermove', function (e) {
    if (!held) { hover = over(e); side.style.cursor = hover ? 'grab' : ''; return; }
    if (pinch) {
      // the picture grows and shrinks with the distance between the two fingers
      if (e.pointerId === pinch.id) { pinch.x = e.clientX; pinch.y = e.clientY; }
      else if (e.pointerId === held.id) { held.x = e.clientX; held.y = e.clientY; held.at = e.timeStamp; }
      else return;
      want = pinch.from; pull(Math.log(Math.max(24, Math.hypot(pinch.x - held.x, pinch.y - held.y)) / pinch.span));
      return;
    }
    if (e.pointerId !== held.id) return;
    var R = shadow(pose.near) / size.scale, dt = Math.max((e.timeStamp - held.at) / 1000, 0.004);
    var turn = -held.way * (e.clientX - held.x) * TURN / R, lift = (e.clientY - held.y) * TIP / R;
    pose.turn += turn; climb(lift); wrap();
    // its speed is remembered for the moment of letting go, evened out so that one twitch does not send it flying
    var keep = Math.exp(-dt / 0.05);
    speed.turn = keep * speed.turn + (1 - keep) * turn / dt; speed.lift = keep * speed.lift + (1 - keep) * lift / dt;
    held.x = e.clientX; held.y = e.clientY; held.at = e.timeStamp;
  });
  function release(e) {
    if (pinch && held && (e.pointerId === pinch.id || e.pointerId === held.id)) {
      // one of two fingers has lifted: the pinch is over, and the finger still down carries on dragging
      if (e.pointerId === held.id) held = { id: pinch.id, x: pinch.x, y: pinch.y, at: e.timeStamp, way: held.way };
      pinch = null; speed.turn = speed.lift = 0;
      settle();
      return;
    }
    if (!held || e.pointerId !== held.id) return;
    if (still.matches || e.timeStamp - held.at > 80) speed.turn = speed.lift = 0;   // no coasting under "reduce motion", or if it was held still first
    speed.turn = Math.max(-FASTEST, Math.min(FASTEST, speed.turn)); speed.lift = Math.max(-FASTEST, Math.min(FASTEST, speed.lift));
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
  side.addEventListener('wheel', function (e) {
    if (!(e.ctrlKey || e.metaKey) || !over(e)) return;
    e.preventDefault();
    var by = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
    wheeling = true;
    pull(-Math.max(-30, Math.min(30, by)) / 100);   // (one notch of a wheel is a big step: it is taken as a moderate one)
    clearTimeout(idle); idle = setTimeout(settle, 160);
  }, { passive: false });
  // (Safari reports a trackpad pinch in its own way: how many times larger, since the pinch began)
  side.addEventListener('gesturestart', function (e) {
    if (pinch || !(typeof e.clientX === 'number' ? over(e) : hover)) return;
    e.preventDefault(); grip = want;
  });
  side.addEventListener('gesturechange', function (e) {
    if (grip === null || pinch) return;
    e.preventDefault(); want = grip; pull(Math.log(Math.max(0.05, e.scale || 1)));
  });
  side.addEventListener('gestureend', function (e) { if (grip !== null) { e.preventDefault(); settle(); } });

  // start when the space appears, stop when it goes, and follow its size (waiting until a resize settles)
  new ResizeObserver(function (entries) {
    var box = entries[0].contentRect;
    clearTimeout(wait);
    shown = box.width >= 1 && box.height >= 1;
    if (!shown) { stop(); return; }
    if (full) wait = setTimeout(fit, 120); else fit();
  }).observe(side);
  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else go(); });
  still.addEventListener('change', go);   // (the loop stops itself when there is nothing left to move)
  dark.addEventListener('change', function () { if (shown && full) fit(); });   // new colours, and perhaps a new shape
  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); stop(); gl = null; full = small = chain = null; held = pinch = grip = null; wheeling = false; });
  canvas.addEventListener('webglcontextrestored', function () { if (shown) fit(); });
})();
