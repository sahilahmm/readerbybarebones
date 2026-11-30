// Page geometry, no screen needed: snap a rough outline onto the real page edges, shrink it evenly,
// and work out how wide a page really is from how it looks in perspective.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// a line through two points, as {x, y, dx, dy}; intersection of two such lines or null when parallel
const meet = (p, q) => {
  const det = p.dx * q.dy - p.dy * q.dx;
  if (Math.abs(det) < 1e-6) return null;
  const t = ((q.x - p.x) * q.dy - (q.y - p.y) * q.dx) / det;
  return [p.x + p.dx * t, p.y + p.dy * t];
};
const lineOf = (a, b) => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: a[0], y: a[1], dx: (b[0] - a[0]) / l, dy: (b[1] - a[1]) / l };
};
const cornersOf = (L) => [meet(L[3], L[0]), meet(L[0], L[1]), meet(L[1], L[2]), meet(L[2], L[3])];
const areaOf = (q) => Math.abs(q.reduce((s, p, i) => s + p[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * p[1], 0)) / 2;
function convexQuad(q) {
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) return false;
  }
  return true;
}

// Slide each side of the outline along its own normal to where the picture has the strongest light-to-dark
// step (page inside, table outside). Both ends of a side move on their own, so a side can turn as well as shift,
// which is how a wrongly tilted corner gets pulled back onto the real edge. Pixel coordinates in, pixel out.
// Returns { quad, hits, support, weakest }: hits is how many sides sit on a clear edge, support the average strength of those
// edges and weakest the least continuous side; null if nothing sensible came out.
export function snapQuad(gray, w, h, quad) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  const mags = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = (gray[i + 1] - gray[i - 1]) * 2 + gray[i - w + 1] - gray[i - w - 1] + gray[i + w + 1] - gray[i + w - 1];
      const b = (gray[i + w] - gray[i - w]) * 2 + gray[i + w - 1] - gray[i - w - 1] + gray[i + w + 1] - gray[i - w + 1];
      gx[i] = a / 8;
      gy[i] = b / 8;
      if (!((x + y) & 3)) mags.push(Math.hypot(gx[i], gy[i]));
    }
  }
  mags.sort((p, q) => p - q);
  const cap = Math.max(mags[Math.floor(mags.length * 0.96)] || 0, 4);
  // value of the step along direction (nx, ny) at a point; the picture outside the frame counts as nothing
  const at = (x, y, nx, ny) => {
    if (x < 1 || y < 1 || x > w - 2 || y > h - 2) return null;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
    const g = (m) => m[i] * (1 - fx) * (1 - fy) + m[i + 1] * fx * (1 - fy) + m[i + w] * (1 - fx) * fy + m[i + w + 1] * fx * fy;
    return -(g(gx) * nx + g(gy) * ny); // positive when the inside is the brighter side
  };

  const cx = quad.reduce((s, p) => s + p[0], 0) / 4, cy = quad.reduce((s, p) => s + p[1], 0) / 4;
  const K = 40;
  const sides = [];
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len; // outward normal
    if (nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
    sides.push({ a, b, len, nx, ny });
  }
  // which of light-on-dark / dark-on-light the page is: the sign of the step near the rough outline, summed over all sides
  let sum = 0;
  for (const s of sides) {
    for (let k = 0; k < K; k++) {
      const t = 0.05 + (0.9 * k) / (K - 1);
      let best = 0;
      for (let o = -6; o <= 6; o += 2) {
        const v = at(s.a[0] + (s.b[0] - s.a[0]) * t + s.nx * o, s.a[1] + (s.b[1] - s.a[1]) * t + s.ny * o, s.nx, s.ny);
        if (v !== null && Math.abs(v) > Math.abs(best)) best = v;
      }
      sum += clamp(best, -cap, cap);
    }
  }
  const pol = sum >= 0 ? 1 : -1;

  const score = (s, o1, o2) => {
    let tot = 0, hit = 0, n = 0;
    for (let k = 0; k < K; k++) {
      const t = 0.04 + (0.92 * k) / (K - 1);
      const o = o1 + (o2 - o1) * t;
      const v = at(s.a[0] + (s.b[0] - s.a[0]) * t + s.nx * o, s.a[1] + (s.b[1] - s.a[1]) * t + s.ny * o, s.nx, s.ny);
      if (v === null) continue;
      n++;
      const u = clamp(v * pol, 0, cap);
      tot += u;
      if (u > cap * 0.22) hit++;
    }
    return n < K * 0.6 ? { s: 0, c: 0 } : { s: tot / n / cap, c: hit / n };
  };

  const moved = [];
  let hits = 0, support = 0, weakest = 1;
  for (const s of sides) {
    const lo = -0.07 * s.len, hi = 0.22 * s.len, step = Math.max(1, s.len * 0.012);
    const keep = score(s, 0, 0);
    // every placement of the side's two ends is scored; the strongest wins, but when a line further out is nearly
    // as strong it is preferred: text inside the page is a better-looking edge than a faint page border, and
    // cutting into the writing is worse than keeping a sliver of table
    const n = Math.floor((hi - lo) / step) + 1, grid = new Array(n * n);
    let best = { s: -1, o1: 0, o2: 0, c: 0 };
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const r = score(s, lo + i * step, lo + j * step);
        grid[i * n + j] = r;
        if (r.s > best.s) best = { s: r.s, o1: lo + i * step, o2: lo + j * step, c: r.c };
      }
    }
    const top = best.s;
    let out = best.o1 + best.o2;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const r = grid[i * n + j], o1 = lo + i * step, o2 = lo + j * step;
        if (r.s >= top * 0.72 && r.c >= 0.55 && o1 + o2 > out) {
          out = o1 + o2;
          best = { s: r.s, o1, o2, c: r.c };
        }
      }
    }
    const fine = best;
    for (let d1 = -step; d1 <= step; d1 += step / 3) {
      for (let d2 = -step; d2 <= step; d2 += step / 3) {
        const r = score(s, fine.o1 + d1, fine.o2 + d2);
        if (r.s > best.s) best = { s: r.s, o1: fine.o1 + d1, o2: fine.o2 + d2, c: r.c };
      }
    }
    // only trust a move that finds a clearly stronger, mostly continuous edge than where the outline already was
    const ok = best.c >= 0.55 && best.s > keep.s * 1.15 + 0.02;
    if (keep.c >= 0.55 || ok) hits++;
    const fin = ok ? best : keep;
    support += fin.s / 4;
    weakest = Math.min(weakest, fin.c);
    const o1 = ok ? best.o1 : 0, o2 = ok ? best.o2 : 0;
    moved.push(lineOf([s.a[0] + s.nx * o1, s.a[1] + s.ny * o1], [s.b[0] + s.nx * o2, s.b[1] + s.ny * o2]));
  }
  const out = cornersOf(moved);
  if (out.some((p) => !p)) return null;
  const diag = Math.hypot(w, h);
  // a corner that jumped far is not believed: that one keeps its place
  for (let i = 0; i < 4; i++) {
    if (Math.hypot(out[i][0] - quad[i][0], out[i][1] - quad[i][1]) > 0.3 * diag) out[i] = quad[i];
    out[i] = [clamp(out[i][0], 0, w - 1), clamp(out[i][1], 0, h - 1)];
  }
  const r = areaOf(out) / (areaOf(quad) || 1);
  if (!convexQuad(out) || r < 0.6 || r > 1.9) return null;
  return { quad: out, hits, support, weakest };
}

// Pull every side of the outline in by `d` (pixels), each along its own normal: an even trim, unlike scaling
// towards the middle, which cuts perspective pages unevenly.
export function insetQuad(quad, d) {
  const cx = quad.reduce((s, p) => s + p[0], 0) / 4, cy = quad.reduce((s, p) => s + p[1], 0) / 4;
  const L = [];
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len;
    if (nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) > 0) { nx = -nx; ny = -ny; } // inward
    L.push(lineOf([a[0] + nx * d, a[1] + ny * d], [b[0] + nx * d, b[1] + ny * d]));
  }
  const out = cornersOf(L);
  return out.some((p) => !p) || !convexQuad(out) ? quad : out;
}

// The true width / height of a page seen in perspective (pinhole camera, picture centre as the middle of the view).
// P = four corners in pixels, top-left first, clockwise. Returns null when the view is too square-on to tell.
export function pageAspect(P, w, h) {
  const m1 = [P[0][0], P[0][1], 1], m2 = [P[1][0], P[1][1], 1], m3 = [P[3][0], P[3][1], 1], m4 = [P[2][0], P[2][1], 1];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const c14 = cross(m1, m4);
  const k2 = dot(c14, m3) / dot(cross(m2, m4), m3), k3 = dot(c14, m2) / dot(cross(m3, m4), m2);
  if (!isFinite(k2) || !isFinite(k3)) return null;
  const n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]];
  const n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]];
  const u0 = w / 2, v0 = h / 2;
  // focal length from the page being a right-angled rectangle; when the view is too square-on to give it, assume a phone lens
  let f = 0.9 * Math.max(w, h);
  if (Math.abs(n2[2] * n3[2]) > 1e-3) {
    const f2 = -((n2[0] * n3[0] - (n2[0] * n3[2] + n2[2] * n3[0]) * u0 + n2[2] * n3[2] * u0 * u0) +
      (n2[1] * n3[1] - (n2[1] * n3[2] + n2[2] * n3[1]) * v0 + n2[2] * n3[2] * v0 * v0)) / (n2[2] * n3[2]);
    const g = Math.sqrt(f2);
    if (f2 > 0 && g > 0.4 * Math.max(w, h) && g < 3 * Math.max(w, h)) f = g;
  }
  const back = (n) => [(n[0] - u0 * n[2]) / f, (n[1] - v0 * n[2]) / f, n[2]];
  const a = back(n2), b = back(n3);
  const r = Math.hypot(...a) / Math.hypot(...b);
  return isFinite(r) && r > 0 ? r : null;
}

// Where a point of a flat page lands in the photo: (u, v) in 0..1 across and down the page -> the photo's x, y.
// P = the page's four corners in the photo, top-left first, clockwise. Perspective is included.
export function pageMap(P) {
  const [x0, y0] = P[0], [x1, y1] = P[1], [x2, y2] = P[2], [x3, y3] = P[3];
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let a, b, c, d, e, f, g = 0, h = 0;
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) {
    a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0;
  } else {
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
    a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0;
    d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
  }
  return (u, v) => {
    const w = g * u + h * v + 1;
    return [(a * u + b * v + c) / w, (d * u + e * v + f) / w];
  };
}
