// Pure rules: wear counts and outfit suggestions. No screen code here.
export const OCCASIONS = ['Work or study', 'Going out', 'Every day', 'Home', 'Sport', 'Formal', 'Mosque or Eid'];
export const NO_COAT = ['Home', 'Sport'];
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00Z') - Date.parse(a + 'T00:00Z')) / 864e5);
export const keyOf = ids => [...ids].sort((a, b) => a - b).join('+');

export function wearDays(state, id) {
  return [...new Set(state.log.filter(e => e.ids.includes(id)).map(e => e.d))].sort();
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
