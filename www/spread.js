// An open book is two pages and a fold. When the page finder outlines both, find the fold and keep the one page the
// person is reading: the one that is whole in the picture (the other is usually cut off by the edge of the photo).
import { warp } from "./scan.js";
import { pageMap } from "./geom.js";

const BANDS = 8;

// Looks for the fold inside an outline: a dark band that runs the full height at about the same place in most strips.
// -> { u0, u1, strength } (position across the page, 0..1, at the top and at the bottom of the page) or null.
export function findGutter(src, quad, dbg) {
  const c = warp(src, quad, 420);
  const w = c.width, h = c.height;
  const px = c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
  const lo = Math.round(w * 0.22), hi = Math.round(w * 0.93);
  const r = Math.max(1, Math.round(w * 0.004)), near = Math.max(3, Math.round(w * 0.012));
  const hits = [];
  for (let b = 0; b < BANDS; b++) {
    const y0 = Math.floor((h * b) / BANDS), y1 = Math.floor((h * (b + 1)) / BANDS);
    // a dark line that keeps going: in every row, how much darker a column is than the paper a few pixels either side;
    // the middle value over the rows of the strip is high only where the line runs through most of them (print does not)
    const col = new Float32Array(w), vals = new Float32Array(y1 - y0);
    for (let x = Math.max(0, lo - r); x <= Math.min(w - 1, hi + r); x++) {
      for (let y = y0; y < y1; y++) {
        const row = y * w, v = lum[row + x];
        vals[y - y0] = Math.min(lum[row + Math.max(0, x - near)], lum[row + Math.min(w - 1, x + near)]) - v;
      }
      vals.sort();
      col[x] = vals[Math.floor(vals.length * 0.4)];
    }
    let xm = lo, best = -1e9;
    for (let x = lo; x <= hi; x++) {
      let s = 0, n = 0;
      for (let k = -r; k <= r; k++) {
        const j = x + k;
        if (j >= 0 && j < w) { s += col[j]; n++; }
      }
      s /= n;
      if (s > best) { best = s; xm = x; }
    }
    dbg && dbg.push({ b, x: +(xm / w).toFixed(3), v: +best.toFixed(1) });
    if (best >= 7) hits.push({ y: (y0 + y1) / 2, x: xm, dip: best / 120 });
  }
  if (hits.length < 6) return null;
  const xs = hits.map((q) => q.x).sort((p, q) => p - q), med = xs[xs.length >> 1];
  const ok = hits.filter((q) => Math.abs(q.x - med) <= w * 0.07);
  if (ok.length < 6) return null;
  // a straight line through the strips: the fold leans a little when the book is seen at an angle
  const n = ok.length, my = ok.reduce((s, q) => s + q.y, 0) / n, mx = ok.reduce((s, q) => s + q.x, 0) / n;
  let sxy = 0, syy = 0;
  for (const q of ok) { sxy += (q.y - my) * (q.x - mx); syy += (q.y - my) ** 2; }
  const slope = syy ? sxy / syy : 0;
  if (Math.abs(slope * h) > w * 0.12) return null;
  const at = (y) => (mx + slope * (y - my)) / w;
  const dips = ok.map((q) => q.dip).sort((p, q) => p - q);
  return { u0: at(0), u1: at(h), strength: dips[dips.length >> 1] };
}

const areaOf = (q) => Math.abs(q.reduce((s, p, i) => s + p[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * p[1], 0)) / 2;
const edge = (q) => q.filter(([x, y]) => x < 0.015 || x > 0.985 || y < 0.015 || y > 0.985).length;

// quad: four corners as fractions of the photo. -> { quad, strong } for the one page to keep, or null if there is no fold.
export function pickPage(src, quad) {
  const g = findGutter(src, quad);
  if (!g) return null;
  const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
  const P = quad.map(([x, y]) => [x * sw, y * sh]);
  const map = pageMap(P);
  const top = map(g.u0, 0), bot = map(g.u1, 1);
  const toF = (p) => [p[0] / sw, p[1] / sh];
  const gt = toF(top), gb = toF(bot);
  const left = [quad[0], gt, gb, quad[3]], right = [gt, quad[1], quad[2], gb];
  // the page that touches the edge of the photo is the one that is cut off
  const cl = edge([quad[0], quad[3]]), cr = edge([quad[1], quad[2]]);
  let keep;
  if (cl !== cr) keep = cl < cr ? left : right;
  else keep = areaOf(left.map(([x, y]) => [x * sw, y * sh])) >= areaOf(right.map(([x, y]) => [x * sw, y * sh])) ? left : right;
  return { quad: keep, strong: g.strength >= 0.14, left: keep === left };
}

