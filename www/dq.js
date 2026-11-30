// Page finder: a small neural network (DocQuadNet, Apache-2.0) that points at the four corners of a page.
// It runs offline in the WebView. If it can't load, the plain image methods in scan.js carry on alone.
import { detectCorners, refineQuad } from "./scan.js";
import { pickPage } from "./spread.js";
import { pageAspect } from "./geom.js";

const S = 256; // the network looks at a 256 x 256 picture
let loading = null;

function load() {
  loading ||= (async () => {
    const base = new URL("./lib/dq/", import.meta.url);
    const ort = await import(new URL("ort.js", base).href);
    ort.env.wasm.numThreads = 1; // WebViews are not cross-origin isolated, so one thread
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = { mjs: new URL("glue.js", base).href, wasm: new URL("ort.wasm", base).href };
    ort.env.wasm.wasmBinary = await (await fetch(new URL("ort.wasm", base))).arrayBuffer();
    const model = new Uint8Array(await (await fetch(new URL("docquad.ort", base))).arrayBuffer());
    return { ort, session: await ort.InferenceSession.create(model, { executionProviders: ["wasm"] }) };
  })();
  loading.catch(() => (loading = null));
  return loading;
}

// order four points: top-left first, then clockwise
function order(p) {
  const cx = p.reduce((s, q) => s + q[0], 0) / 4, cy = p.reduce((s, q) => s + q[1], 0) / 4;
  const q = [...p].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let k = 0;
  for (let i = 1; i < 4; i++) if (q[i][0] + q[i][1] < q[k][0] + q[k][1]) k = i;
  return [0, 1, 2, 3].map((i) => q[(k + i) % 4]);
}

// a page photographed from above has corners that are roughly square: reject shapes that are far from that
function plausible(q) {
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
    const deg = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
    if (deg < 55 || deg > 125) return false;
  }
  return true;
}
const area = (q) => Math.abs(q.reduce((s, p, i) => s + p[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * p[1], 0)) / 2;
function convex(q) {
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) return false;
  }
  return true;
}

// one pass: the photo turned by `deg` (so tilted pages look upright to the network), corners mapped back to 0..1
async function pass({ ort, session }, src, deg) {
  const w = src.width, h = src.height;
  const k = Math.min(S / w, S / h) * (deg ? 0.78 : 1);
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.fillStyle = "#000";
  x.fillRect(0, 0, S, S);
  x.imageSmoothingQuality = "high";
  x.translate(S / 2, S / 2);
  x.rotate((deg * Math.PI) / 180);
  x.drawImage(src, (-w * k) / 2, (-h * k) / 2, w * k, h * k);
  const d = x.getImageData(0, 0, S, S).data, n = S * S, f = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    f[i] = d[i * 4] / 255;
    f[n + i] = d[i * 4 + 1] / 255;
    f[2 * n + i] = d[i * 4 + 2] / 255;
  }
  const out = await session.run({ input: new ort.Tensor("float32", f, [1, 3, S, S]) });
  const hm = out.corner_heatmaps.data, cell = 64 * 64;
  const rad = (-deg * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  const pts = [];
  let conf = 1;
  for (let ch = 0; ch < 4; ch++) {
    let best = -1e9, bi = 0;
    for (let i = 0; i < cell; i++) if (hm[ch * cell + i] > best) { best = hm[ch * cell + i]; bi = i; }
    conf = Math.min(conf, 1 / (1 + Math.exp(-best)));
    const px = ((bi % 64) + 0.5) * 4 - S / 2, py = (Math.floor(bi / 64) + 0.5) * 4 - S / 2;
    const rx = px * cs - py * sn, ry = px * sn + py * cs; // undo the turn
    pts.push([(rx / k + w / 2) / w, (ry / k + h / 2) / h]);
  }
  return { quad: order(pts), conf };
}

const okShape = (q) => {
  const a = area(q);
  return a > 0.12 && a < 1.02 && convex(q) && plausible(q);
};
// a candidate outline counts as sure when all four sides sit on a strong, mostly unbroken edge
const isSure = (r) => r.support >= 0.75 && r.weakest >= 0.8;

// -> four corners (0..1, top-left first); `.sure` is false when the person should confirm them.
// Plan: the quick image method first; its outline is snapped onto the real page edges and checked by how strong those
// edges are. Only when that is not convincing does the network (a few tilted tries at most) give other outlines to
// snap and compare. `dbg`, when given, collects what was tried.
export async function findPage(src, dbg, pause) {
  const cands = [];
  const t0 = performance.now();
  const add = (quad, tag, conf = 0) => {
    let r = null;
    try {
      r = refineQuad(src, quad);
    } catch {
      r = null;
    }
    let c = null;
    if (r && okShape(r.quad)) {
      c = { quad: r.quad, score: r.support * (0.5 + 0.5 * r.weakest), sure: isSure(r), tag, conf, support: r.support, weakest: r.weakest };
      // the network was confident about this outline, so a weaker edge check still counts
      if (conf >= 0.6 && r.support >= 0.45) c.sure = true;
      c.score += conf >= 0.6 ? 0.25 : 0.5 * conf; // what the network itself believed breaks ties where the edges are faint
    } else if (conf >= 0.6 && okShape(quad)) {
      c = { quad, score: conf * 0.5, sure: true, tag, conf, support: 0, weakest: 0 };
    }
    if (c) cands.push(c);
    if (dbg) (dbg.steps ||= []).push({ tag, conf, ms: Math.round(performance.now() - t0), support: r && +r.support.toFixed(2), weakest: r && +r.weakest.toFixed(2), sure: !!(c && c.sure) });
    return c;
  };
  // An open book: the outline often takes in both pages. Find the fold and keep the one page that is whole.
  const spread = (quad) => {
    try {
      const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
      const asp = pageAspect(quad.map(([x, y]) => [x * sw, y * sh]), sw, sh);
      if (!asp || asp < 0.55 || asp > 2.4) return null;
      // wide outline: the fold stands upright. tall outline: the book was shot sideways, so look for it across.
      if (asp >= 1.05) return pickPage(src, quad);
      if (asp > 0.95) return null;
      const r = pickPage(src, [quad[1], quad[2], quad[3], quad[0]]);
      return r && { ...r, quad: [r.quad[3], r.quad[0], r.quad[1], r.quad[2]] };
    } catch {
      return null;
    }
  };
  const done = () => {
    const best = cands.reduce((a, c) => (!a || c.score > a.score ? c : a), null);
    let out = best ? best.quad : [[0.05, 0.05], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]];
    let sure = !!best && best.sure;
    if (best) {
      const pg = spread(out);
      if (pg) {
        const r = refineQuad(src, pg.quad);
        if (r && okShape(r.quad)) out = r.quad;
        else out = pg.quad;
        sure = pg.strong || (r ? isSure(r) : false) || sure;
        if (dbg) dbg.spread = true;
      }
    }
    out.sure = sure;
    if (dbg) dbg.ms = Math.round(performance.now() - t0);
    return out;
  };

  const plain = detectCorners(src);
  const p = add(plain, "plain");
  if (p && p.sure && plain.sure) return done();
  if (!p) cands.push({ quad: plain, score: 0, sure: false, tag: "plain-raw" });

  let m = null;
  try {
    m = await load();
  } catch {
    return done(); // model not available: image methods only
  }
  for (const deg of [0, 25, -25, 45, -45]) {
    if (deg) await new Promise((r) => setTimeout(r, 16)); // let the screen breathe between tries
    if (pause) await pause(); // and let a photo that has just arrived be shown first
    let r;
    try {
      r = await pass(m, src, deg);
    } catch {
      break;
    }
    const c = add(r.quad, "nn" + deg, r.conf);
    if (c && c.sure) break;
    // nothing promising after three tries: stop wasting time, the person will place the corners
    if (deg === -25 && !cands.some((q) => q.score > 0.5)) break;
  }
  return done();
}
