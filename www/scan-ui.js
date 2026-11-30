// The scanner, built into the bottom pill: tap Scan, the phone's own camera takes the photo, Reader straightens and cleans it.
import { findPage } from "./dq.js";
import { warp, enhance, toJpeg, makePdf, trimQuad } from "./scan.js";

const LONG = 450; // ms held still on a thumbnail to adjust its corners

const $ = (id) => document.getElementById(id);
const MAX_PAGES = 30;
const SAVE_PX = 1800;
const SRC_PX = 3200; // the photo is kept at most this big
const TRIM = 0.012; // the auto-crop is pulled in this far (a share of the page's size) from the detected page edge, evenly on every side
const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));

export function createScanner({ openBlob, toast, buzz, store, setMode, defaultMode, say }) {
  const input = $("scanCapture");
  const strip = $("scanThumbs");
  let pages = []; // { canvas, url }
  let active = false;
  let busy = false;
  let queue = Promise.resolve(); // photos are looked at one after another, in the background
  let bakeQ = Promise.resolve(); // then each page is finished at full size while the person adds the next photo
  let intake = Promise.resolve(); // new photos are opened one at a time
  let urgent = 0; // photos still being opened: the background work waits for them, so the screen answers first
  const pause = async () => {
    while (urgent) await new Promise((r) => setTimeout(r, 40));
  };

  const look = () => store("reader.scanLook") || "doc";

  function paint() {
    strip.replaceChildren();
    for (const p of pages) {
      const t = document.createElement("div");
      t.className = p.unsure ? "t warn" : p.url ? "t" : "t load";
      const img = document.createElement("img");
      if (p.url) img.src = p.url;
      p.img = img;
      img.alt = `Page ${pages.indexOf(p) + 1}`;
      img.draggable = false;
      const x = document.createElement("button");
      x.type = "button";
      x.setAttribute("aria-label", "Remove page");
      x.innerHTML = '<svg class="ic" viewBox="0 0 24 24"><use href="#i-x"/></svg>';
      x.addEventListener("click", () => {
        p.gone = true;
        URL.revokeObjectURL(p.url);
        pages.splice(pages.indexOf(p), 1);
        buzz("warn");
        draft();
        if (pages.length) paint();
        else end();
      });
      x.addEventListener("pointerdown", (e) => e.stopPropagation());
      grab(t, p);
      t.append(img, x);
      strip.append(t);
    }
    if (pages.length < MAX_PAGES) {
      const plus = document.createElement("button");
      plus.type = "button";
      plus.className = "plus";
      plus.setAttribute("aria-label", "Scan another page");
      plus.innerHTML = '<svg class="ic" viewBox="0 0 24 24"><use href="#i-plus"/></svg>';
      plus.addEventListener("click", shoot);
      strip.append(plus);
    }
    strip.scrollLeft = strip.scrollWidth;
    active = true;
    setMode("scan");
  }

  // hold a thumbnail still to adjust it; drag it sideways to move it in the order
  function grab(t, p) {
    let down = null, timer = 0, dragging = false;
    t.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY, id: e.pointerId };
      dragging = false;
      timer = setTimeout(() => {
        if (down && !dragging) {
          const was = down;
          down = null;
          openEdit(p);
          t.releasePointerCapture && was && t.hasPointerCapture(was.id) && t.releasePointerCapture(was.id);
        }
      }, LONG);
    });
    t.addEventListener("pointermove", (e) => {
      if (!down || e.pointerId !== down.id) return;
      if (!dragging && Math.abs(e.clientX - down.x) > 8) {
        dragging = true;
        clearTimeout(timer);
        t.setPointerCapture(e.pointerId);
        t.classList.add("lift");
        buzz("select");
      }
      if (!dragging) return;
      const mid = e.clientX;
      for (const o of [...strip.querySelectorAll(".t")]) {
        if (o === t) continue;
        const r = o.getBoundingClientRect();
        if (mid > r.left && mid < r.right) {
          const before = o.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING; // t is after o
          strip.insertBefore(t, before ? o : o.nextSibling);
          buzz("tick");
          break;
        }
      }
    });
    const up = () => {
      clearTimeout(timer);
      if (dragging) {
        const order = [...strip.querySelectorAll(".t")].map((n) => n.__p);
        pages = order.filter(Boolean);
        draft();
        t.classList.remove("lift");
        paint();
      }
      down = null;
      dragging = false;
    };
    t.__p = p;
    t.addEventListener("pointerup", up);
    t.addEventListener("pointercancel", up);
  }

  function end() {
    editing = null;
    E.root.hidden = true;
    for (const p of pages) URL.revokeObjectURL(p.url);
    pages = [];
    active = false;
    busy = false;
    strip.replaceChildren();
    draft();
    setMode(defaultMode());
  }

  const blobOf = (canvas, q = 0.9) => new Promise((r) => canvas.toBlob(r, "image/jpeg", q));
  // a small picture of the page for the strip; the full-size work waits until Save
  async function render(p, known) {
    const src = known || (await decode(p.src));
    let th;
    if (p.corners) th = enhance(warp(src, p.corners, 360), look());
    else {
      th = document.createElement("canvas");
      const k = 160 / Math.max(src.width, src.height);
      th.width = Math.round(src.width * k);
      th.height = Math.round(src.height * k);
      th.getContext("2d").drawImage(src, 0, 0, th.width, th.height);
    }
    if (p.url) URL.revokeObjectURL(p.url);
    p.url = URL.createObjectURL(await blobOf(th, 0.8));
  }
  // progress is a lighter fill that grows across the pill itself
  const dock = $("dock");
  function ring(f) {
    if (f == null) {
      dock.classList.remove("busy");
      dock.style.removeProperty("--p");
      return;
    }
    dock.classList.add("busy");
    dock.style.setProperty("--p", String(Math.round(Math.max(0.02, Math.min(1, f)) * 1000) / 10));
  }
  async function decode(blob) {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext("2d").drawImage(bmp, 0, 0);
    bmp.close && bmp.close();
    return c;
  }

  // the full-size page, ready before Save is pressed: Save then only has to put the pages in a file
  function bake(p) {
    const stamp = (p.stamp = (p.stamp || 0) + 1);
    p.baked = null;
    bakeQ = bakeQ.then(async () => {
      await p.ready;
      if (!pages.includes(p) || p.stamp !== stamp || !p.corners) return;
      await frame();
      await pause();
      try {
        const lk = look();
        const cv = enhance(warp(await decode(p.src), p.corners, SAVE_PX), lk);
        const b = { jpeg: await toJpeg(cv, 0.85), w: cv.width, h: cv.height, lk };
        if (p.stamp === stamp) p.baked = b;
      } catch {
        /* Save will do this page itself */
      }
    });
  }

  // put the picture of a page into its tile without rebuilding the strip under a finger
  function swap(p) {
    if (!pages.includes(p) || !p.img) return;
    p.img.src = p.url;
    p.img.parentNode.classList.remove("load");
    p.img.parentNode.classList.toggle("warn", !!p.unsure);
  }

  // find the page edges in the background, one photo at a time, then swap the small picture in place
  function locate(p, src) {
    p.ready = queue = queue.then(async () => {
      let sure = true;
      await frame();
      await pause();
      try {
        const img = src || (await decode(p.src));
        const c = await findPage(img, null, pause);
        sure = c.sure;
        p.corners = trimQuad(img, c, TRIM);
      } catch {
        p.corners = [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]];
        sure = false;
      }
      p.unsure = !sure;
      await render(p);
      if (pages.includes(p)) {
        swap(p);
        if (!sure && !editing && !busy) toast("Hold the page to check its corners");
      }
      draft();
      bake(p);
    });
  }

  // the photo's size from its first bytes (no decoding), so a big photo can be opened already shrunk
  async function jpegSize(file) {
    const b = new Uint8Array(await file.slice(0, 262144).arrayBuffer());
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return null;
  }
  async function openPhoto(file) {
    try {
      const d = await jpegSize(file);
      const big = d && Math.max(d.w, d.h) > SRC_PX;
      if (big) return await createImageBitmap(file, { resizeWidth: Math.max(1, Math.round((d.w * SRC_PX) / Math.max(d.w, d.h))), resizeQuality: "medium" });
    } catch {
      /* open it the ordinary way */
    }
    return createImageBitmap(file);
  }

  // a new photo gets its tile the moment it arrives (an empty, soft one); the picture fills it in as soon as it is opened,
  // and finding the page and everything else happens after, out of the way
  function take(photo) {
    const p = { src: null, corners: null, url: "", ready: null, loading: true };
    let done;
    p.loaded = new Promise((r) => (done = r));
    if (pages.length >= MAX_PAGES) return;
    urgent++;
    Promise.resolve(photo).catch(() => {});
    pages.push(p);
    paint();
    buzz("ok");
    intake = intake.then(async () => {
      try {
        const file = await photo;
        const bmp = await openPhoto(file);
        const k = 200 / Math.max(bmp.width, bmp.height);
        const th = document.createElement("canvas");
        th.width = Math.max(1, Math.round(bmp.width * k));
        th.height = Math.max(1, Math.round(bmp.height * k));
        th.getContext("2d").drawImage(bmp, 0, 0, th.width, th.height);
        p.url = URL.createObjectURL(await blobOf(th, 0.8));
        swap(p);
        await frame();
        const sk = Math.min(1, SRC_PX / Math.max(bmp.width, bmp.height));
        const src = document.createElement("canvas");
        src.width = Math.round(bmp.width * sk);
        src.height = Math.round(bmp.height * sk);
        src.getContext("2d").drawImage(bmp, 0, 0, src.width, src.height);
        bmp.close && bmp.close();
        p.src = await blobOf(src); // the photo is kept as a small JPEG so a page can be adjusted later
        p.loading = false;
        if (pages.includes(p)) {
          locate(p, src);
          draft();
        }
      } catch {
        p.gone = true;
        const i = pages.indexOf(p);
        if (i >= 0) pages.splice(i, 1);
        toast("That photo couldn't be read");
        if (pages.length) paint();
        else end();
      }
      p.loading = false;
      done();
      urgent--;
    });
  }

  /* ----- adjusting one page: its corners, and a turn ----- */
  const E = { root: $("scanEdit"), stage: $("seStage"), canvas: $("seCanvas"), poly: $("sePoly"), quad: $("seQuad"), handles: $("seHandles") };
  let editing = null; // { p, src, corners }
  const shown = () => {
    const r = E.stage.getBoundingClientRect();
    const { width: w, height: h } = editing.src;
    const k = Math.min(r.width / w, r.height / h);
    return { x: (r.width - w * k) / 2, y: (r.height - h * k) / 2, w: w * k, h: h * k, W: r.width, H: r.height };
  };
  function drawEdit() {
    const s = shown();
    E.quad.setAttribute("viewBox", `0 0 ${s.W} ${s.H}`);
    E.poly.setAttribute("points", editing.corners.map((c) => `${s.x + c[0] * s.w},${s.y + c[1] * s.h}`).join(" "));
    [...E.handles.children].forEach((h, i) => {
      h.style.left = `${s.x + editing.corners[i][0] * s.w}px`;
      h.style.top = `${s.y + editing.corners[i][1] * s.h}px`;
    });
  }
  async function openEdit(p) {
    if (busy || editing || p.loading) return;
    await p.ready;
    buzz("medium");
    const src = await decode(p.src);
    editing = { p, src, corners: p.corners.map((c) => [...c]) };
    E.canvas.width = src.width;
    E.canvas.height = src.height;
    E.canvas.getContext("2d").drawImage(src, 0, 0);
    E.root.hidden = false;
    E.handles.replaceChildren();
    for (let i = 0; i < 4; i++) {
      const h = document.createElement("div");
      h.className = "se-handle";
      h.addEventListener("pointerdown", (e) => {
        h.setPointerCapture(e.pointerId);
        buzz("tap");
      });
      h.addEventListener("pointermove", (e) => {
        if (!h.hasPointerCapture(e.pointerId)) return;
        const r = E.stage.getBoundingClientRect();
        const s = shown();
        editing.corners[i] = [Math.min(1, Math.max(0, (e.clientX - r.left - s.x) / s.w)), Math.min(1, Math.max(0, (e.clientY - r.top - s.y) / s.h))];
        drawEdit();
      });
      E.handles.append(h);
    }
    setMode("scanedit");
    drawEdit();
  }
  function closeEdit() {
    editing = null;
    E.root.hidden = true;
    setMode("scan");
  }
  function turn() {
    const { src, corners } = editing;
    const c = document.createElement("canvas");
    c.width = src.height;
    c.height = src.width;
    const x = c.getContext("2d");
    x.translate(c.width, 0);
    x.rotate(Math.PI / 2);
    x.drawImage(src, 0, 0);
    editing.src = c;
    editing.corners = corners.map(([u, v]) => [1 - v, u]); // a quarter turn clockwise
    E.canvas.width = c.width;
    E.canvas.height = c.height;
    E.canvas.getContext("2d").drawImage(c, 0, 0);
    buzz("select");
    drawEdit();
  }
  async function applyEdit() {
    const { p, src, corners } = editing;
    busy = true;
    editing = null;
    E.root.hidden = true;
    say("Processing…");
    await frame();
    p.src = await blobOf(src);
    p.corners = corners;
    p.unsure = false;
    await render(p);
    draft();
    bake(p);
    busy = false;
    buzz("ok");
    paint();
  }
  $("eCancel").addEventListener("click", closeEdit);
  $("eRot").addEventListener("click", turn);
  $("eApply").addEventListener("click", applyEdit);
  window.addEventListener("resize", () => editing && drawEdit());

  async function save() {
    if (!pages.length || busy) return;
    busy = true;
    buzz("ok");
    say("Processing…");
    await Promise.all(pages.map((x) => x.loaded));
    if (!pages.length) {
      busy = false;
      return;
    }
    const n = pages.length;
    // the fill follows the page count, not the work inside a page: it starts a quarter full, then each finished page adds an equal step
    const at = (done) => 0.25 + 0.75 * (done / n);
    ring(at(0));
    await frame();
    const d = new Date();
    const pad = (x) => String(x).padStart(2, "0");
    const name = `Scan ${d.getDate()} ${d.toLocaleString("en", { month: "short" })} ${pad(d.getHours())}${pad(d.getMinutes())}`;
    try {
      const imgs = [];
      for (let i = 0; i < n; i++) {
        const p = pages[i];
        await p.ready;
        const lk = look();
        await bakeQ; // pages are normally finished already; this only waits for the last one
        if (p.baked && p.baked.lk === lk) {
          imgs.push({ jpeg: p.baked.jpeg, w: p.baked.w, h: p.baked.h });
          ring(at(i + 1));
          continue;
        }
        const src = await decode(p.src);
        say(`Page ${i + 1} of ${n}…`);
        ring(at(i));
        await frame();
        const cv = enhance(warp(src, p.corners, SAVE_PX), lk);
        imgs.push({ jpeg: await toJpeg(cv, 0.85), w: cv.width, h: cv.height });
        ring(at(i + 1));
      }
      say("Saving…");
      await frame();
      const blob = makePdf(imgs, name);
      ring(null);
      end();
      await openBlob(blob, `${name}.pdf`, `scan|${Date.now()}`);
    } catch {
      busy = false;
      ring(null);
      toast("Couldn't save the scan");
      paint();
    }
  }

  // the phone's own camera app, opened directly (no file chooser); the file input is only the fallback
  async function shoot() {
    const cap = window.Capacitor;
    let cam = cap && cap.Plugins && cap.Plugins.Camera;
    if (!cam && cap && cap.registerPlugin && cap.isNativePlatform && cap.isNativePlatform()) cam = cap.registerPlugin("Camera");
    if (!cam) return input.click();
    try {
      const r = await cam.getPhoto({ source: "CAMERA", resultType: "uri", quality: 95, correctOrientation: true, saveToGallery: false });
      take(fetch(r.webPath).then((x) => x.blob()));
    } catch (e) {
      const m = String((e && e.message) || e);
      if (/cancel/i.test(m)) return; // closing the camera without a photo is not an error
      toast(`Camera: ${m.slice(0, 60)}`);
      setTimeout(() => input.click(), 1200);
    }
  }

  input.addEventListener("change", () => {
    const f = [...input.files].find((x) => x.type.startsWith("image/"));
    input.value = "";
    if (f) take(f);
  });
  $("sOk").addEventListener("click", () => save());
  $("sX").addEventListener("click", () => {
    buzz("warn");
    end();
  });

  /* ----- keep the work safe: if the phone closes the app while the camera is open, the pages come back ----- */
  const DB = () =>
    new Promise((res, rej) => {
      const q = indexedDB.open("reader-scan", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("d");
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
  let saving = Promise.resolve();
  function draft() {
    saving = saving.then(async () => {
      try {
        const db = await DB();
        const tx = db.transaction("d", "readwrite");
        const st = tx.objectStore("d");
        if (pages.some((p) => p.src)) st.put({ pages: pages.filter((p) => p.src).map((p) => ({ src: p.src, corners: p.corners ? p.corners.map((c) => [...c]) : null, unsure: !!p.unsure })) }, "draft");
        else st.delete("draft");
        await new Promise((r) => (tx.oncomplete = tx.onerror = tx.onabort = r));
        db.close();
      } catch {
        /* storage unavailable: the scan simply isn't kept across a restart */
      }
    });
  }
  async function restore() {
    try {
      const db = await DB();
      const d = await new Promise((r) => {
        const q = db.transaction("d").objectStore("d").get("draft");
        q.onsuccess = () => r(q.result);
        q.onerror = () => r(null);
      });
      db.close();
      if (!d || !d.pages || !d.pages.length || pages.length || busy) return;
      for (const x of d.pages) {
        const p = { src: x.src, corners: x.corners, url: "", ready: Promise.resolve(), loaded: Promise.resolve(), unsure: x.unsure };
        await render(p);
        pages.push(p);
        if (!p.corners) locate(p, null);
        else bake(p);
      }
      paint();
      toast("Your scan was restored");
    } catch {
      /* nothing to restore */
    }
  }
  restore();
  const capApp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (capApp && capApp.addListener)
    capApp.addListener("appRestoredResult", async (r) => {
      try {
        if (r && r.pluginId === "Camera" && r.success && r.data && r.data.webPath) take(fetch(r.data.webPath).then((x) => x.blob()));
      } catch {
        /* the photo is gone: nothing to add */
      }
    });

  return {
    open: () => (pages.length ? paint() : shoot()),
    isOpen: () => active || busy,
    back: () => (busy ? null : editing ? closeEdit() : end()),
  };
}
