// Finds the piece of clothing in a photo (GrabCut: colour models + graph cut). Runs on the phone, no internet.
const K = 5, INF = 1e9;

function toLab(rgba, n) {
  const out = new Float32Array(n * 3), lin = new Float32Array(256), f = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  for (let i = 0; i < 256; i++) { const c = i / 255; lin[i] = c > .04045 ? ((c + .055) / 1.055) ** 2.4 : c / 12.92; }
  for (let i = 0; i < n; i++) {
    const r = lin[rgba[i * 4]], g = lin[rgba[i * 4 + 1]], b = lin[rgba[i * 4 + 2]];
    const x = f((.4124 * r + .3576 * g + .1805 * b) / .9505), y = f(.2126 * r + .7152 * g + .0722 * b), z = f((.0193 * r + .1192 * g + .9505 * b) / 1.089);
    out[i * 3] = 116 * y - 16; out[i * 3 + 1] = 500 * (x - y); out[i * 3 + 2] = 200 * (y - z);
  }
  return out;
}

// ---- colour model: K Gaussians ----
function fit(lab, idx) {
  const n = idx.length, lbl = new Uint8Array(n), c = [];
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const d2 = (i, m) => (lab[i * 3] - m[0]) ** 2 + (lab[i * 3 + 1] - m[1]) ** 2 + (lab[i * 3 + 2] - m[2]) ** 2;
  const at = i => [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]];
  c.push(at(idx[Math.floor(rnd() * n)]));
  while (c.length < K) { let best = idx[0], bv = -1; for (let t = 0; t < 60; t++) { const i = idx[Math.floor(rnd() * n) % n], v = Math.min(...c.map(m => d2(i, m))) * rnd(); if (v > bv) { bv = v; best = i; } } c.push(at(best)); }
  for (let it = 0; it < 8; it++) {
    const s = c.map(() => [0, 0, 0, 0]);
    for (let j = 0; j < n; j++) { let b = 0, bv = Infinity; for (let k = 0; k < K; k++) { const v = d2(idx[j], c[k]); if (v < bv) { bv = v; b = k; } } lbl[j] = b; const q = s[b], i = idx[j] * 3; q[0] += lab[i]; q[1] += lab[i + 1]; q[2] += lab[i + 2]; q[3]++; }
    s.forEach((q, k) => { if (q[3]) c[k] = [q[0] / q[3], q[1] / q[3], q[2] / q[3]]; });
  }
  const g = [];
  for (let k = 0; k < K; k++) {
    let m = 0, a = 0, b = 0, d = 0, e = 0, h = 0, p = 0; const [u, v, w] = c[k];
    for (let j = 0; j < n; j++) if (lbl[j] === k) { const i = idx[j] * 3, x = lab[i] - u, y = lab[i + 1] - v, z = lab[i + 2] - w; m++; a += x * x; b += x * y; d += x * z; e += y * y; h += y * z; p += z * z; }
    if (m < 8) continue;
    a = a / m + 4; e = e / m + 2; p = p / m + 2; b /= m; d /= m; h /= m;
    const A = e * p - h * h, B = d * h - b * p, C = b * h - d * e, det = a * A + b * B + d * C;
    g.push([u, v, w, A / det, B / det, C / det, (a * p - d * d) / det, (b * d - a * h) / det, (a * e - b * b) / det, Math.log(m / n) - .5 * Math.log(det)]);
  }
  return g;
}
function cost(g, lab, i) { // minus log likelihood
  const L = lab[i * 3], A = lab[i * 3 + 1], B = lab[i * 3 + 2]; let best = -Infinity, sum = 0;
  const v = g.map(q => { const x = L - q[0], y = A - q[1], z = B - q[2], r = q[9] - .5 * (x * x * q[3] + 2 * x * y * q[4] + 2 * x * z * q[5] + y * y * q[6] + 2 * y * z * q[7] + z * z * q[8]); if (r > best) best = r; return r; });
  for (const r of v) sum += Math.exp(r - best);
  return -(best + Math.log(sum));
}

// ---- smallest cut on the pixel grid (Dinic) ----
function minCut(w, h, src, snk, cap) { // cap[d][i]: link from pixel i to its neighbour in direction d
  const n = w * h, dx = [1, 0, 1, -1, -1, 0, -1, 1], dy = [0, 1, 1, 1, 0, -1, -1, -1], off = dx.map((x, d) => x + dy[d] * w);
  const res = new Float32Array(n * 8); // directions d and d+4 are opposite
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let d = 0; d < 4; d++) { const X = x + dx[d], Y = y + dy[d]; if (X >= 0 && X < w && Y < h) { const i = y * w + x; res[i * 8 + d] = res[(i + off[d]) * 8 + d + 4] = cap[d][i]; } }
  const ex = new Float32Array(n), tk = new Float32Array(n); for (let i = 0; i < n; i++) { const m = Math.min(src[i], snk[i]); ex[i] = src[i] - m; tk[i] = snk[i] - m; }
  const lvl = new Int32Array(n), it = new Uint8Array(n), q = new Int32Array(n), path = new Int32Array(n), dir = new Uint8Array(n), E = 1e-3;
  for (let round = 0; round < 400; round++) {
    lvl.fill(-1); let a = 0, b = 0, reach = false;
    for (let i = 0; i < n; i++) if (ex[i] > E) { lvl[i] = 0; q[b++] = i; }
    let stop = Infinity;
    while (a < b) { const i = q[a++]; if (lvl[i] >= stop) break; if (tk[i] > E) { reach = true; stop = lvl[i]; continue; } for (let d = 0; d < 8; d++) if (res[i * 8 + d] > E) { const j = i + off[d]; if (lvl[j] < 0) { lvl[j] = lvl[i] + 1; q[b++] = j; } } }
    if (!reach) break;
    it.fill(0);
    for (let s = 0; s < n; s++) while (ex[s] > E && lvl[s] === 0) {
      let len = 0, i = s, found = false;
      for (;;) {
        if (tk[i] > E) { found = true; break; }
        let moved = false;
        while (it[i] < 8) { const d = it[i], j = i + off[d]; if (res[i * 8 + d] > E && lvl[j] === lvl[i] + 1) { path[len] = i; dir[len++] = d; i = j; moved = true; break; } it[i]++; }
        if (moved) continue;
        if (!len) break;
        lvl[i] = -2; i = path[--len]; it[i]++;
      }
      if (!found) break;
      let f = Math.min(ex[s], tk[i]); for (let k = 0; k < len; k++) f = Math.min(f, res[path[k] * 8 + dir[k]]);
      ex[s] -= f; tk[i] -= f; for (let k = 0; k < len; k++) { const p = path[k], d = dir[k]; res[p * 8 + d] -= f; res[(p + off[d]) * 8 + ((d + 4) & 7)] += f; }
    }
  }
  const side = new Uint8Array(n); let a = 0, b = 0; for (let i = 0; i < n; i++) if (ex[i] > E) { side[i] = 1; q[b++] = i; }
  while (a < b) { const i = q[a++]; for (let d = 0; d < 8; d++) if (res[i * 8 + d] > E) { const j = i + off[d]; if (!side[j]) { side[j] = 1; q[b++] = j; } } }
  return side;
}

function parts(m, w, h, val) { // connected areas of value val
  const n = w * h, id = new Int32Array(n).fill(-1), list = [], q = new Int32Array(n);
  for (let s = 0; s < n; s++) if (m[s] === val && id[s] < 0) {
    let a = 0, b = 0, edge = false, mid = 0; q[b++] = s; id[s] = list.length;
    while (a < b) { const i = q[a++], x = i % w, y = (i - x) / w; if (!x || !y || x === w - 1 || y === h - 1) edge = true; mid += Math.exp(-(((x / w - .5) / .3) ** 2) - ((y / h - .5) / .3) ** 2);
      if (x && m[i - 1] === val && id[i - 1] < 0) { id[i - 1] = id[s]; q[b++] = i - 1; } if (x < w - 1 && m[i + 1] === val && id[i + 1] < 0) { id[i + 1] = id[s]; q[b++] = i + 1; }
      if (y && m[i - w] === val && id[i - w] < 0) { id[i - w] = id[s]; q[b++] = i - w; } if (y < h - 1 && m[i + w] === val && id[i + w] < 0) { id[i + w] = id[s]; q[b++] = i + w; } }
    list.push({ size: b, edge, mid });
  }
  return { id, list };
}

const LINKS = [[1, 0, 1], [0, 1, 1], [1, 1, Math.SQRT1_2], [-1, 1, Math.SQRT1_2]];
function links(lab, w, h) { // strong links inside even areas, weak links across edges
  const n = w * h, cap = LINKS.map(() => new Float32Array(n)); let sum = 0, cnt = 0;
  const each = f => LINKS.forEach(([dx, dy, k], d) => { for (let y = 0; y < h - dy; y++) for (let x = Math.max(0, -dx); x < w - Math.max(0, dx); x++) f(y * w + x, dx + dy * w, d, k); });
  each((i, o, d) => { const j = i + o, v = (lab[i * 3] - lab[j * 3]) ** 2 + (lab[i * 3 + 1] - lab[j * 3 + 1]) ** 2 + (lab[i * 3 + 2] - lab[j * 3 + 2]) ** 2; cap[d][i] = v; sum += v; cnt++; });
  const beta = 1 / (2 * sum / cnt + 1e-6); each((i, o, d, k) => { cap[d][i] = 18 * k * Math.exp(-beta * cap[d][i]) + 1; });
  return cap;
}

function search(lab, w, h, cap, hint, fg, bg) {
  const n = w * h, mask = new Uint8Array(n), src = new Float32Array(n), snk = new Float32Array(n);
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < n; i++) {
      const u = hint ? hint[i] : 0; if (u) { src[i] = u === 1 ? INF : 0; snk[i] = u === 2 ? INF : 0; continue; }
      const x = (i % w) / w - .5, y = Math.floor(i / w) / h - .5, prior = 1.6 - 10 * Math.max(x * x, y * y); // clothes are usually in the middle
      const v = Math.max(-12, Math.min(12, cost(bg, lab, i) - cost(fg, lab, i))) + prior; src[i] = Math.max(0, v); snk[i] = Math.max(0, -v);
    }
    mask.set(minCut(w, h, src, snk, cap));
    const F = [], B = []; for (let i = 0; i < n; i++) (mask[i] ? F : B).push(i);
    if (F.length < n * .02 || B.length < n * .02) break;
    if (round < 3) { fg = fit(lab, F); bg = fit(lab, B); }
  }
  return { mask, fg, bg };
}

function tidy(mask, w, h, hint) { // keep the main piece (a pair of shoes can be two), fill small holes
  const n = w * h; let p = parts(mask, w, h, 1); const top = Math.max(0, ...p.list.map(q => q.mid)), marked = new Set(); if (hint) for (let i = 0; i < n; i++) if (hint[i] === 1) marked.add(p.id[i]);
  for (let i = 0; i < n; i++) if (mask[i]) { const q = p.list[p.id[i]]; if (q.mid < top * .3 && !marked.has(p.id[i])) mask[i] = 0; }
  p = parts(mask, w, h, 0); for (let i = 0; i < n; i++) if (!mask[i] && !(hint && hint[i] === 2)) { const q = p.list[p.id[i]]; if (!q.edge && q.size < n * .004) mask[i] = 1; }
  return mask;
}

// How much of the outline has no real edge under it? A wrong cut runs across plain floor or plain cloth.
export function weakEdge(mask, lab, w, h) {
  let weak = 0, all = 0; const D = [[1, 0], [0, 1]];
  for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) for (const [dx, dy] of D) {
    const i = y * w + x, o = dx + dy * w; if (mask[i] === mask[i + o]) continue; all++;
    const a = (i - 2 * o) * 3, b = (i + 3 * o) * 3; if (Math.hypot((lab[a] - lab[b]) * .7, lab[a + 1] - lab[b + 1], lab[a + 2] - lab[b + 2]) < 9) weak++;
  }
  return all ? weak / all : 1;
}

function shrink(rgba, w, h, W, H, hint) {
  const out = new Float32Array(W * H * 4), c = new Float32Array(W * H), hs = hint && new Uint8Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, j = Math.min(H - 1, Math.floor(y * H / h)) * W + Math.min(W - 1, Math.floor(x * W / w)); for (let k = 0; k < 3; k++) out[j * 4 + k] += rgba[i * 4 + k]; c[j]++; if (hint && hint[i]) hs[j] = hint[i]; }
  const u = new Uint8ClampedArray(W * H * 4); for (let j = 0; j < W * H; j++) for (let k = 0; k < 3; k++) u[j * 4 + k] = out[j * 4 + k] / c[j];
  return { rgba: u, hint: hs };
}

// rgba: a picture of about 400 pixels. hint: 0 = unknown, 1 = marked as clothes, 2 = marked as floor. Gives 1 for clothes, 0 for floor.
export function cutout(rgba, w, h, hint = null, info = {}) {
  const k = Math.min(1, 150 / Math.max(w, h)), W = Math.max(24, Math.round(w * k)), H = Math.max(24, Math.round(h * k)), s = shrink(rgba, w, h, W, H, hint);
  const lab = toLab(s.rgba, W * H), cap = links(lab, W, H), rim = Math.max(3, Math.round(Math.min(W, H) * .05)), border = [], inner = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x < rim || y < rim || x >= W - rim || y >= H - rim) border.push(i); if (Math.abs(x / W - .5) < .22 && Math.abs(y / H - .5) < .22) inner.push(i); }
  const rimBg = fit(lab, border), tries = [];
  // the floor can also be in the middle (between trouser legs), so also start from the half that looks least like floor
  const far = inner.map(i => [cost(rimBg, lab, i), i]).sort((p, q) => q[0] - p[0]).slice(0, inner.length >> 1).map(q => q[1]);
  for (const start of [inner, far]) {
    const fg = fit(lab, start), clean = border.filter(i => cost(rimBg, lab, i) < cost(fg, lab, i) + 1);
    const r = search(lab, W, H, cap, s.hint, fg, clean.length > border.length * .3 ? fit(lab, clean) : rimBg); tidy(r.mask, W, H, s.hint); r.weak = weakEdge(r.mask, lab, W, H); tries.push(r);
  }
  // they disagree about some part: is it floor (same colours as the rim) or another colour of the clothes?
  const usual = border.map(i => cost(rimBg, lab, i)).sort((p, q) => p - q)[Math.floor(border.length * .9)]; let floor = 0, extra = 0;
  for (let i = 0; i < W * H; i++) if (tries[0].mask[i] && !tries[1].mask[i]) { extra++; if (cost(rimBg, lab, i) < usual) floor++; }
  const best = (extra && floor > extra * .5) || tries[1].weak < tries[0].weak - .04 ? tries[1] : tries[0]; info.floor = extra ? floor / extra : 0; info.extra = extra / (W * H); info.tries = tries; info.W = W; info.H = H; info.weak = best.weak;
  // sharpen: only a narrow band around the outline is decided again on the bigger picture
  const n = w * h, L = toLab(rgba, n), src = new Float32Array(n), snk = new Float32Array(n), R = 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, X = Math.min(W - 1, Math.floor(x * W / w)), Y = Math.min(H - 1, Math.floor(y * H / h)), m = best.mask[Y * W + X]; let near = false;
    for (let a = Math.max(0, Y - R); a <= Math.min(H - 1, Y + R) && !near; a++) for (let b = Math.max(0, X - R); b <= Math.min(W - 1, X + R); b++) if (best.mask[a * W + b] !== m) { near = true; break; }
    const u = hint ? hint[i] : 0; if (u) { src[i] = u === 1 ? 60 : 0; snk[i] = u === 2 ? 60 : 0; } else if (!near) { src[i] = m ? 60 : 0; snk[i] = m ? 0 : 60; } else { const v = Math.max(-12, Math.min(12, cost(best.bg, L, i) - cost(best.fg, L, i))); src[i] = Math.max(0, v); snk[i] = Math.max(0, -v); }
  }
  return tidy(minCut(w, h, src, snk, links(L, w, h)), w, h, hint);
}
