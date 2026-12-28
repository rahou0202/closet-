// A photo being prepared: cut the clothes out, let the user fix the cut, make a sticker of them.
const SMALL = 400, BIG = 1100;
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const draw = c => c.getContext('2d', { willReadFrequently: true });

let worker, jobs = new Map(), next = 1;
function cut(rgba, w, h, hint) { // in the background, so the screen does not freeze
  if (!worker) {
    worker = new Worker(new URL('cut-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => { const j = jobs.get(e.data.id); jobs.delete(e.data.id); if (j) e.data.error ? j.no(new Error(e.data.error)) : j.ok(e.data.mask); };
    worker.onerror = () => { for (const j of jobs.values()) j.no(new Error('worker')); jobs.clear(); worker = null; };
  }
  return new Promise((ok, no) => { const id = next++; jobs.set(id, { ok, no }); worker.postMessage({ id, rgba, w, h, hint }); });
}

function blur(a, w, h, r) { // two box blurs each way: close enough to a soft blur
  const t = new Float32Array(a.length), pass = (s, d, n, m, st, ln) => { for (let l = 0; l < m; l++) { let sum = 0; const o = l * ln; for (let i = -r; i <= r; i++) sum += s[o + Math.max(0, Math.min(n - 1, i)) * st]; for (let i = 0; i < n; i++) { d[o + i * st] = sum / (2 * r + 1); sum += s[o + Math.min(n - 1, i + r + 1) * st] - s[o + Math.max(0, i - r) * st]; } } };
  for (let k = 0; k < 2; k++) { pass(a, t, w, h, 1, w); pass(t, a, h, w, w, 1); } return a;
}

export async function openPhoto(file) {
  const url = URL.createObjectURL(file); let big;
  try { const im = new Image(); im.src = url; await im.decode(); const k = Math.min(1, BIG / Math.max(im.naturalWidth, im.naturalHeight)); big = canvas(Math.max(1, Math.round(im.naturalWidth * k)), Math.max(1, Math.round(im.naturalHeight * k))); draw(big).drawImage(im, 0, 0, big.width, big.height); } finally { URL.revokeObjectURL(url); }
  return new Photo(big);
}

export class Photo {
  constructor(big) { this.set(big); }
  set(big) {
    this.big = big; const k = Math.min(1, SMALL / Math.max(big.width, big.height)); this.small = canvas(Math.max(1, Math.round(big.width * k)), Math.max(1, Math.round(big.height * k)));
    draw(this.small).drawImage(big, 0, 0, this.small.width, this.small.height); this.hint = new Uint8Array(this.small.width * this.small.height); this.mask = null; this.again = true;
    // already cut out (for example with the iPhone Photos app)? then keep that cut
    const d = draw(this.small).getImageData(0, 0, this.small.width, this.small.height).data; let clear = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 20) clear++; this.ready = clear > d.length / 4 * .03;
  }
  async find() { // true when a believable piece was found
    if (this.ready) return true;
    if (this.busy) { this.again = true; return this.busy; } // strokes drawn meanwhile are done together in one more round
    this.busy = (async () => {
      let good; do { this.again = false; const { width: w, height: h } = this.small, m = await cut(draw(this.small).getImageData(0, 0, w, h).data, w, h, this.hint.slice()); if (w !== this.small.width || h !== this.small.height) { this.again = true; continue; } this.mask = m; let n = 0; for (const v of m) n += v; good = n > w * h * .03 && n < w * h * .95; } while (this.again);
      return good;
    })();
    try { return await this.busy; } finally { this.busy = null; }
  }
  mark(x0, y0, x1, y1, keep) { // finger stroke, 0..1 coordinates
    const { width: w, height: h } = this.small, r = 6, n = Math.max(1, Math.ceil(Math.hypot((x1 - x0) * w, (y1 - y0) * h) / 2));
    for (let i = 0; i <= n; i++) { const cx = Math.round((x0 + (x1 - x0) * i / n) * w), cy = Math.round((y0 + (y1 - y0) * i / n) * h); for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.hint[y * w + x] = keep ? 1 : 2; }
  }
  turn() { const b = canvas(this.big.height, this.big.width), g = draw(b); g.translate(b.width, 0); g.rotate(Math.PI / 2); g.drawImage(this.big, 0, 0); this.set(b); }
  view(c) { // for fixing: the removed floor is pink, strokes are green or yellow
    const { width: w, height: h } = this.small; c.width = w; c.height = h; const g = draw(c), d = draw(this.small).getImageData(0, 0, w, h), p = d.data;
    for (let i = 0; i < w * h; i++) { const q = this.hint[i]; if (this.mask && !this.mask[i]) for (let k = 0; k < 3; k++) p[i * 4 + k] = p[i * 4 + k] * .4 + [235, 70, 160][k] * .6; if (q) { const t = q === 1 ? [70, 190, 110] : [255, 200, 40]; for (let k = 0; k < 3; k++) p[i * 4 + k] = p[i * 4 + k] * .3 + t[k] * .7; } }
    g.putImageData(d, 0, 0);
  }
  original() { const { width: W, height: H } = this.big, c = canvas(W, H), g = draw(c), r = Math.min(W, H) * .05; g.beginPath(); g.moveTo(r, 0); g.arcTo(W, 0, W, H, r); g.arcTo(W, H, 0, H, r); g.arcTo(0, H, 0, 0, r); g.arcTo(0, 0, W, 0, r); g.clip(); g.drawImage(this.big, 0, 0); return sticker(c, 0, 0, W, H); }
  clean() {
    const { width: W, height: H } = this.big, out = canvas(W, H), g = draw(out); g.drawImage(this.big, 0, 0); const d = g.getImageData(0, 0, W, H), p = d.data; let a;
    if (this.ready) { a = new Float32Array(W * H); for (let i = 0; i < W * H; i++) a[i] = p[i * 4 + 3] / 255; }
    else {
      const { width: w, height: h } = this.small; a = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = this.mask[Math.min(h - 1, Math.floor(y * h / H)) * w + Math.min(w - 1, Math.floor(x * w / W))];
      blur(a, W, H, Math.max(1, Math.round(W / w * 1.2))); for (let i = 0; i < a.length; i++) a[i] = Math.max(0, Math.min(1, (a[i] - .52) * 3.2)); // smooth edge, a little inside the outline so no floor shows
    }
    let x0 = W, y0 = H, x1 = -1, y1 = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = a[y * W + x]; p[y * W * 4 + x * 4 + 3] = v * 255; if (v > .5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (x1 < 0) return this.original(); g.putImageData(d, 0, 0);
    return sticker(out, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }
}

function sticker(im, x, y, w, h) { // white edge and a soft shadow; the rest is see-through
  const E = 8, P = 20, k = Math.min(1.5, (620 - 2 * P) / w, (760 - 2 * P) / h), W = Math.round(w * k), H = Math.round(h * k), shape = canvas(W + 2 * P, H + 2 * P), a = draw(shape), c = canvas(shape.width, shape.height), g = draw(c);
  a.imageSmoothingQuality = g.imageSmoothingQuality = 'high';
  for (let i = 0; i < 32; i++) a.drawImage(im, x, y, w, h, P + E * Math.cos(i * Math.PI / 16), P + E * Math.sin(i * Math.PI / 16), W, H);
  a.globalCompositeOperation = 'source-in'; a.fillStyle = '#fff'; a.fillRect(0, 0, shape.width, shape.height);
  g.shadowColor = 'rgba(35,50,80,.3)'; g.shadowBlur = 8; g.shadowOffsetY = 5; g.drawImage(shape, 0, 0); g.shadowColor = 'transparent'; g.drawImage(im, x, y, w, h, P, P, W, H);
  return c.toDataURL('image/webp', .86); // iPhone gives a PNG here, which is fine too
}
