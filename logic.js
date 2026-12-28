// Pure rules: wear counts and outfit suggestions. No screen code here.
export const OCCASIONS = ['Work or study', 'Going out', 'Every day', 'Home', 'Sport', 'Formal', 'Mosque or Eid'];
export const NO_COAT = ['Home', 'Sport'];
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00Z') - Date.parse(a + 'T00:00Z')) / 864e5);
export const keyOf = ids => [...ids].sort((a, b) => a - b).join('+');

export function wearDays(state, id) {
  return [...new Set(state.log.filter(e => e.ids.includes(id)).map(e => e.d))].sort();
}

// A pair of shoes for each outfit: only pairs for this place, the longest rested first.
export function shoesFor(state, { occasion, weather, today = dayKey() }) {
  const rest = p => { const d = wearDays(state, p.id).filter(x => x <= today).pop(); return d ? Math.min(30, daysBetween(d, today)) : 30; };
  return state.pieces.filter(p => p.type === 'shoes' && p.suggest && p.when.includes(occasion) && (p.weather === 'both' || p.weather === weather))
    .map(p => [rest(p) + jitter(today + p.id), p.id]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
}

// How the first pictures (on grey) start: only those are swapped for stickers, never a photo the user made.
const GREY = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUEBAQEAwUEBAQGBQUGCA0ICAcHCBALDAkNExAUExIQEhIUFx0ZFBYcFhISGiMaHB4fISEhFBkkJyQgJh0gISD/2wBDAQUGBggHCA8ICA8gFRIVICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICD/w';

// Put a file into the closet that is already there: new pieces and days are added, nothing here is replaced or lost.
export function merge(state, images, file) {
  const s = structuredClone(state), ims = {}, to = new Map(), today = new Set(s.log.map(e => e.d + keyOf(e.ids))); let added = 0, days = 0, photos = 0;
  let next = Math.max(0, ...s.pieces.map(p => p.id), ...file.state.pieces.map(p => p.id), ...s.log.flatMap(e => e.ids)) + 1;
  for (const p of file.state.pieces) {
    const byKey = p.key && s.pieces.find(q => q.key === p.key), there = s.pieces.find(q => q.id === p.id);
    // older pieces have no key: then the same number with the same name or photo is the same piece
    const same = byKey || (there && !(there.key && p.key) && (there.name === p.name || images[there.id] === file.images[p.id]) ? there : null);
    if (same) { to.set(p.id, same.id); if (p.key && !same.key) same.key = p.key;
      const now = images[same.id], neu = file.images[p.id]; if (now?.startsWith(GREY) && !same.own && neu?.startsWith('data:image/webp')) { ims[same.id] = neu; photos++; } continue; }
    const id = there ? next++ : p.id; to.set(p.id, id); s.pieces.push({ ...p, id }); ims[id] = file.images[p.id]; added++;
  }
  const ids = a => a.map(i => to.get(i) ?? i), covers = r => o => r.every(i => o.includes(i));
  for (const e of file.state.log) { const x = { ...e, ids: ids(e.ids) }, k = x.d + keyOf(x.ids); if (today.has(k)) continue; today.add(k); s.log.push(x); days++; }
  for (const o of file.state.liked) {
    const pieces = ids(o.pieces), known = s.liked.find(q => keyOf(q.pieces) === keyOf(pieces)); if (s.rejected.some(r => covers(r)(pieces))) continue;
    if (known) known.when = [...new Set([...known.when, ...o.when])]; else s.liked.push({ ...o, pieces });
  }
  for (const r of file.state.rejected) { const x = ids(r); if (!s.rejected.some(q => keyOf(q) === keyOf(x)) && !s.liked.some(o => covers(x)(o.pieces) && state.liked.some(q => keyOf(q.pieces) === keyOf(o.pieces)))) s.rejected.push(x); }
  return { state: s, images: ims, added, days, photos };
}

const superset = (ids, part) => part.every(i => ids.includes(i));
const jitter = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 1000) / 1000; };

// Is this saved outfit for hot or cold weather? A coat makes a t-shirt outfit a cold one.
function outfitFits(ps, weather) {
  const cold = ps.some(p => p.type === 'outer' || p.weather === 'cold');
  return weather === 'cold' ? cold || ps.every(p => p.weather === 'both') : !cold;
}

export function suggest(state, { occasion, weather, today = dayKey() }) {
  const by = new Map(state.pieces.map(p => [p.id, p]));
  const free = p => p && p.suggest;
  const found = new Map();
  const add = (ids, liked) => {
    const k = keyOf(ids);
    if (found.has(k) || state.rejected.some(r => superset(ids, r))) return;
    found.set(k, { ids, liked });
  };
  const likedHere = state.liked.filter(o => o.when.includes(occasion));
  for (const o of likedHere) {
    const ps = o.pieces.map(i => by.get(i));
    if (ps.every(free) && outfitFits(ps, weather)) add(o.pieces, true);
  }
  // A piece suits an occasion if the user said so, or if a liked outfit for it uses the piece.
  const suits = p => free(p) && (p.when.includes(occasion) || likedHere.some(o => o.pieces.includes(p.id)));
  const pool = state.pieces.filter(suits);
  const bottoms = pool.filter(p => p.type === 'bottom');
  const coats = weather === 'cold' && !NO_COAT.includes(occasion) ? pool.filter(p => p.type === 'outer') : [];
  for (const p of pool) {
    const right = p.weather === 'both' || p.weather === weather;
    if (p.type === 'full' && right) add([p.id], false);
    if (p.type !== 'top') continue;
    for (const b of bottoms) {
      if (b.weather !== 'both' && b.weather !== weather) continue;
      if (right && !coats.length) add([p.id, b.id], false);
      for (const c of coats) add([p.id, b.id, c.id], false);
    }
  }
  const rest = id => { const d = wearDays(state, id).filter(x => x <= today).pop(); return d ? Math.min(30, daysBetween(d, today)) : 30; };
  const scored = [...found.values()].map(o => {
    const main = o.ids.map(i => by.get(i)).filter(p => p.type === 'top' || p.type === 'full');
    const r = Math.min(...main.map(p => rest(p.id)));
    const score = (r / 30) * 3 + (r < 3 ? -4 : 0) + (o.liked ? 1.2 : 0) + jitter(today + keyOf(o.ids)) * .8;
    return { ...o, main: keyOf(main.map(p => p.id)), score };
  }).sort((a, b) => b.score - a.score);
  // Different tops first, and one new idea among the first three.
  const out = [], later = [], seen = new Set();
  for (const o of scored) (seen.has(o.main) ? later : (seen.add(o.main), out)).push(o);
  const list = [...out, ...later];
  if (list.length > 3 && list.slice(0, 3).every(o => o.liked)) {
    const i = list.findIndex(o => !o.liked);
    if (i > 2) list.splice(2, 0, ...list.splice(i, 1));
  }
  return list;
}
