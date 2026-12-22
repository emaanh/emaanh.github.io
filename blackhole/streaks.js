// The streak image: every row is one ring of the disk and joins up with itself where it wraps around.
// Each row holds two patterns: long smooth streaks (red) and short broken ones (green).
const W = 1024, H = 256;

export function streaks() {
  const data = new Uint8Array(W * H * 2), wave = new Float32Array(W), row = new Float32Array(W);
  let seed = 7;
  // chance, but the same every time
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  // adds one wave to the row: how many times it goes up and down on the way round, and how quickly such waves weaken
  function add(f, fall) {
    const amp = (0.5 + rnd()) / Math.pow(f, fall), shift = Math.floor(rnd() * W);
    for (let x = 0; x < W; x++) row[x] += amp * wave[(x * f + shift) & (W - 1)];
  }
  // evens the row out and writes it into its colour
  function store(y, colour) {
    let sum = 0, mean = 0;
    for (let x = 0; x < W; x++) mean += row[x] / W;
    for (let x = 0; x < W; x++) sum += (row[x] - mean) * (row[x] - mean);
    const k = 46 / Math.sqrt(sum / W);
    for (let x = 0; x < W; x++) data[(y * W + x) * 2 + colour] = Math.max(0, Math.min(255, 127.5 + (row[x] - mean) * k));
  }

  for (let x = 0; x < W; x++) wave[x] = Math.sin(x / W * 2 * Math.PI);
  for (let y = 0; y < H; y++) {
    // long streaks: a few slow waves added together
    row.fill(0);
    for (let f = 1; f <= 32; f++) add(f, 1.05);
    store(y, 0);
    // broken streaks: many quick waves of unevenly spaced lengths added together (so that no pattern repeats)
    row.fill(0);
    for (let n = 0; n < 56; n++) add(20 + Math.floor(rnd() * 160), 0.2);
    store(y, 1);
  }
  return { w: W, h: H, data };
}
