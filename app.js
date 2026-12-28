import { OCCASIONS, dayKey, daysBetween, keyOf, wearDays, suggest, shoesFor, merge } from './logic.js';
import { openPhoto } from './photo.js';
const $ = id => document.getElementById(id), main = $('main'), dlg = $('dlg');
const TYPES = { top: 'Tops', bottom: 'Trousers', outer: 'Coats', full: 'One piece', shoes: 'Shoes', inner: 'Inner clothes' };
const ORDER = { full: 0, top: 1, outer: 2, bottom: 3, shoes: 4, inner: 5 };
const TITLES = { today: 'Hello!', closet: 'My closet', history: 'My days' };
const TABS = { today: 'Today', closet: 'Closet', history: 'History' };

// ---------- storage (only on this phone) ----------
const db = new Promise((ok, no) => { const r = indexedDB.open('closet', 1); r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('img'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (stores, mode, f) => { const d = await db; return new Promise((ok, no) => { const t = d.transaction(stores, mode); const r = f(t); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
let state = null, images = {}, tab = 'today', shown = 3, filter = 'all', sort = 'rest';
const swaps = new Map(); // outfit -> how many times the user asked for other shoes
let ui = { occasion: 'Every day', weather: [4, 5, 6, 7, 8, 9].includes(new Date().getMonth()) ? 'hot' : 'cold' };
try { ui = { ...ui, ...JSON.parse(localStorage.getItem('closet-ui') || '{}') }; } catch { /* first visit */ }
const saveUi = () => { try { localStorage.setItem('closet-ui', JSON.stringify(ui)); } catch { /* not important */ } };
let queue = Promise.resolve();
const store = () => { const copy = structuredClone(state); queue = queue.then(() => tx(['kv'], 'readwrite', t => t.objectStore('kv').put(copy, 'state'))).catch(() => toast('Could not save. Is the phone storage full?')); return queue; };
// Every change goes through here, so every change can be undone.
function change(f, msg) { const before = structuredClone(state); f(state); store(); draw(); if (msg) toast(msg, () => { state = before; store(); draw(); }); }

// ---------- small helpers ----------
const el = (tag, props = {}, ...kids) => { const { aria = {}, ...p } = props, e = Object.assign(document.createElement(tag), p); for (const k in aria) e.setAttribute(k === 'role' ? k : 'aria-' + k, aria[k]); e.append(...kids.flat().filter(k => k != null && k !== false)); return e; };
const btn = (text, on, cls = '') => el('button', { type: 'button', textContent: text, className: cls, onclick: on });
const chip = (text, on, f) => { const b = btn(text, f); b.setAttribute('aria-pressed', on); return b; };
const piece = id => state.pieces.find(p => p.id === id);
const pic = (id, alt = '') => el('img', { src: images[id] || 'icon-180.png', alt, loading: 'lazy', decoding: 'async' });
const sorted = ids => ids.filter(piece).sort((a, b) => ORDER[piece(a).type] - ORDER[piece(b).type]);
const noShoes = ids => ids.filter(i => piece(i)?.type !== 'shoes'); // ideas are about the clothes, shoes are added after
const names = ids => sorted(ids).map(i => piece(i).name).join(' + ');
const ago = d => { const n = daysBetween(d, dayKey()); return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 0 ? nice(d) : `${n} days ago`; };
const nice = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const times = n => n === 1 ? '1 time' : `${n} times`;
const empty = (title, text, ...b) => el('div', {}, el('h2', { textContent: title }), el('p', { className: 'soft', textContent: text }), ...b);
let timer;
function toast(text, undo) { const t = $('toast'); (dlg.open ? dlg : document.body).append(t); t.replaceChildren(el('span', { textContent: text })); if (undo) t.append(btn('Undo', () => { t.hidden = true; if (dlg.open) dlg.close(); undo(); })); else t.append(el('span')); t.hidden = false; clearTimeout(timer); timer = setTimeout(() => { t.hidden = true; }, 7000); }
function open(...kids) { dlg.querySelector('.in')?.remove(); dlg.prepend(el('div', { className: 'in' }, ...kids)); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
const head = t => el('div', { className: 'headrow' }, el('h2', { textContent: t }), btn('Close', () => dlg.close(), 'plain'));
dlg.addEventListener('close', () => document.body.append($('toast'))); // an open sheet covers the page, so the message moves with it
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

// ---------- actions ----------
function wear(ids, d = dayKey(), when = null) {
  if (state.log.some(e => e.d === d && keyOf(e.ids) === keyOf(ids))) return toast('This outfit is already saved for that day.');
  change(s => {
    s.log.push({ d, ids: [...ids], when, t: d === dayKey() ? Date.now() : Date.parse(d + 'T12:00') });
    const clothes = noShoes(ids), known = s.liked.find(o => keyOf(o.pieces) === keyOf(clothes));
    if (when) { if (!known) s.liked.push({ pieces: clothes, when: [when] }); else if (!known.when.includes(when)) known.when.push(when); }
  }, d === dayKey() ? 'Saved for today.' : `Saved for ${nice(d)}.`);
}
const never = ids => change(s => { s.rejected.push([...ids]); s.liked = s.liked.filter(o => keyOf(o.pieces) !== keyOf(ids)); }, 'It will not be suggested again.');

// ---------- screens ----------
function today() {
  const list = suggest(state, ui), pairs = shoesFor(state, ui), now = state.log.filter(e => e.d === dayKey());
  const set = n => { Object.assign(ui, n); shown = 3; swaps.clear(); saveUi(); draw(); };
  const out = [];
  if (now.length) out.push(el('section', {}, el('h2', { textContent: 'You wore today' }), now.map(dayRow)));
  out.push(el('h2', { textContent: 'Where are you going?' }), el('div', { className: 'chips' }, OCCASIONS.map(o => chip(o, ui.occasion === o, () => set({ occasion: o })))),
    el('div', { className: 'wrap', role: 'group' }, chip('Hot', ui.weather === 'hot', () => set({ weather: 'hot' })), chip('Cold', ui.weather === 'cold', () => set({ weather: 'cold' })), btn('Choose myself', () => picker(dayKey()), 'plain')));
  if (!list.length) {
    out.push(empty('No outfit for this', 'None of your clothes match this place and weather. Try the other weather, or choose the pieces yourself.'));
  }
  for (const [n, o] of list.slice(0, shown).entries()) {
    const k = keyOf(o.ids), pair = pairs.length ? [pairs[(n + (swaps.get(k) || 0)) % pairs.length]] : [];
    const ids = sorted([...o.ids, ...pair]), last = state.log.filter(e => keyOf(noShoes(e.ids)) === k).map(e => e.d).sort().pop();
    out.push(el('article', { className: 'outfit' }, el('div', { className: 'lay' + (ids.some(i => piece(i).type === 'outer') ? ' coat' : '') }, ids.map(i => el('button', { type: 'button', className: piece(i).type, onclick: () => card(i), aria: { label: piece(i).name } }, pic(i)))),
      el('h3', { textContent: names(ids) }), el('p', { className: 'soft' }, o.liked ? null : el('span', { className: 'new', textContent: 'New idea. ' }), last ? `Last worn ${ago(last)}` : 'Not worn yet'),
      el('div', { className: 'row' }, btn('Wear this today', () => wear(ids, dayKey(), ui.occasion), 'go'), pairs.length > 1 ? btn('Other shoes', () => { swaps.set(k, (swaps.get(k) || 0) + 1); draw(); }) : null, btn('Never suggest', () => never(o.ids), 'plain'))));
  }
  if (list.length > shown) out.push(el('p', {}, btn(`Show more (${list.length - shown})`, () => { shown += 5; draw(); })));
  return out;
}
const lastWorn = p => wearDays(state, p.id).pop();
function tile(p, onclick, pressed) {
  const l = lastWorn(p), n = wearDays(state, p.id).length;
  const b = el('button', { type: 'button', className: 'item', onclick }, el('span', { className: 'ph' }, pic(p.id)), p.name, el('span', { className: 'soft', textContent: l ? `${times(n)}, ${ago(l)}` : 'Not worn yet' }));
  if (pressed != null) b.setAttribute('aria-pressed', pressed); return b;
}
function closet() {
  const rest = p => lastWorn(p) || '', n = p => wearDays(state, p.id).length;
  const list = state.pieces.filter(p => filter === 'all' || p.type === filter).sort(sort === 'most' ? (a, b) => n(b) - n(a) : sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => rest(a).localeCompare(rest(b)));
  return [el('div', { className: 'chips' }, chip('All', filter === 'all', () => { filter = 'all'; draw(); }), Object.entries(TYPES).map(([k, t]) => chip(t, filter === k, () => { filter = k; draw(); }))),
    el('div', { className: 'row' }, el('select', { ariaLabel: 'Sort', style: 'flex:1;width:auto', onchange: e => { sort = e.target.value; draw(); } }, [['rest', 'Not worn lately'], ['most', 'Most worn'], ['name', 'By name']].map(([v, t]) => el('option', { value: v, textContent: t, selected: v === sort }))), btn('Add a piece', () => form())),
    el('div', { className: 'grid' }, list.map(p => tile(p, () => card(p.id))))];
}
function dayRow(e) {
  return el('div', { className: 'day' }, el('div', { className: 'ps' }, sorted(e.ids).map(i => pic(i, piece(i).name))), el('small', { className: 'soft', textContent: e.when || '' }), btn('Remove', () => change(s => { s.log = s.log.filter(x => !(x.d === e.d && x.t === e.t && keyOf(x.ids) === keyOf(e.ids))); }, 'Removed.'), 'plain'));
}
function history() {
  const days = [...new Set(state.log.map(e => e.d))].sort().reverse();
  return [el('p', {}, btn('Add what I wore', () => picker(dayKey()))), days.length ? days.map(d => el('section', {}, el('h2', { textContent: nice(d) }), state.log.filter(e => e.d === d).map(dayRow))) : empty('Nothing here yet', 'When you tap "Wear this today", the day is saved here.')];
}

// ---------- sheets ----------
function card(id) {
  const p = piece(id), d = wearDays(state, id);
  open(head(p.name), el('div', { className: 'big' }, pic(id, p.name)),
    el('dl', { className: 'facts' }, [['Worn', times(d.length)], ['Last worn', d.length ? ago(d.at(-1)) : 'never']].map(([a, b]) => el('div', {}, el('dt', { textContent: a }), el('dd', { textContent: b })))),
    el('p', { className: 'soft', textContent: `${p.when.length ? p.when.join(', ') : 'No place chosen'}. ${{ hot: 'Hot weather', cold: 'Cold weather', both: 'Hot and cold weather' }[p.weather]}. ${p.suggest ? '' : 'Not used in suggestions.'}` }),
    el('div', { className: 'row' }, btn('Change details', () => form(p))),
    d.length ? [el('h2', { textContent: 'Days worn' }), el('p', { className: 'soft', textContent: d.slice(-12).reverse().map(nice).join(', ') })] : null);
}
function picker(day) {
  const pick = new Set(); let d = day;
  const go2 = btn('Save', () => { if (!pick.size) return; if (d > dayKey()) return toast('Choose today or a day before.'); dlg.close(); wear([...pick], d, null); }, 'go');
  const grid = el('div', { className: 'grid' }, [...state.pieces].filter(p => p.type !== 'inner').sort((a, b) => ORDER[a.type] - ORDER[b.type]).map(p => { const b = tile(p, () => { pick.has(p.id) ? pick.delete(p.id) : pick.add(p.id); b.setAttribute('aria-pressed', pick.has(p.id)); go2.textContent = `Save (${pick.size})`; }, false); return b; }));
  open(head('What did you wear?'), el('label', { textContent: 'Day', htmlFor: 'day' }), el('input', { type: 'date', id: 'day', value: d, max: dayKey(), onchange: e => { d = e.target.value || dayKey(); } }), el('p', { className: 'soft', textContent: 'Tap each piece, then save.' }), grid, el('p', { style: 'position:sticky;bottom:10px' }, go2));
}
function form(p) {
  const v = p ? structuredClone(p) : { name: '', type: 'top', when: [], weather: 'both', suggest: true }; let img = p && images[p.id];
  const ph = el('div', { className: 'big' }), show = () => ph.replaceChildren(img ? el('img', { src: img, alt: '' }) : el('p', { className: 'soft', textContent: 'No photo yet' })); show();
  // new photo: clean it, let the user compare, fix and turn it
  let photo = null, clean = true, busy = false; const tools = el('div', {}), say = t => ph.replaceChildren(el('p', { className: 'soft', role: 'status', textContent: t }));
  const useIt = () => { img = clean ? photo.clean() : photo.original(); show(); bar(); };
  const bar = () => tools.replaceChildren(...(!photo || busy ? [] : [el('div', { className: 'wrap' }, chip('Sticker', clean, () => { clean = true; photo.mask || photo.ready ? useIt() : find(); }), chip('Original', !clean, () => { clean = false; useIt(); })), el('div', { className: 'wrap' }, photo.ready ? null : btn('Fix the edges', fix), btn('Turn', () => { photo.turn(); clean ? find() : useIt(); }))]));
  async function find() {
    busy = true; bar(); say('Making your sticker...'); let ok = false; const mine = photo;
    try { ok = await photo.find(); } catch (e) { console.error(e); }
    if (mine !== photo) return; busy = false; clean = ok; useIt(); if (!ok) toast('The piece was not found. Tap Fix the edges to show it.');
  }
  function fix() {
    let keep = !photo.mask, last = null, turn = 0; const c = el('canvas', { className: 'fix', ariaLabel: 'Photo. Draw on it with your finger.' }), note = el('p', { className: 'soft', role: 'status' }), kinds = el('div', { className: 'wrap' });
    const help = () => { note.textContent = keep ? 'Draw on the clothes that turned pink by mistake.' : 'Draw on the floor that is not pink yet.'; kinds.replaceChildren(chip('Keep', keep, () => { keep = true; help(); }), chip('Remove', !keep, () => { keep = false; help(); }), btn('Start again', () => { photo.hint.fill(0); again(); }, 'plain')); };
    const at = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    const again = async () => { const t = ++turn; note.textContent = 'Working...'; try { await photo.find(); } catch (e) { console.error(e); } if (t !== turn) return; photo.view(c); help(); };
    c.onpointerdown = e => { e.preventDefault(); c.setPointerCapture(e.pointerId); last = at(e); photo.mark(...last, ...last, keep); photo.view(c); };
    c.onpointermove = e => { if (!last) return; const n = at(e); photo.mark(...last, ...n, keep); last = n; photo.view(c); };
    c.onpointerup = c.onpointercancel = () => { if (last) { last = null; again(); } };
    ph.hidden = add.hidden = true; photo.view(c); help();
    tools.replaceChildren(note, kinds, c, el('p', {}, btn('Done', () => { turn++; ph.hidden = add.hidden = false; clean = !!photo.mask; useIt(); }, 'go')));
  }
  const add = btn(img ? 'Replace photo' : 'Add photo', () => file.click());
  const name = el('input', { type: 'text', id: 'nm', value: v.name, maxLength: 60, autocomplete: 'off' }), file = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { const f = file.files[0]; file.value = ''; if (!f) return; say('Opening the photo...'); try { photo = await openPhoto(f); } catch { show(); return toast('This photo could not be opened.'); } add.textContent = 'Replace photo'; find(); } });
  const when = el('div', { className: 'wrap' }), we = el('div', { className: 'wrap' }), su = el('div', { className: 'wrap' });
  const r = () => { when.replaceChildren(...OCCASIONS.map(o => chip(o, v.when.includes(o), () => { v.when = v.when.includes(o) ? v.when.filter(x => x !== o) : [...v.when, o]; r(); }))); we.replaceChildren(...[['hot', 'Hot'], ['cold', 'Cold'], ['both', 'Both']].map(([k, t]) => chip(t, v.weather === k, () => { v.weather = k; r(); }))); su.replaceChildren(...[[true, 'Yes'], [false, 'No']].map(([k, t]) => chip(t, v.suggest === k, () => { v.suggest = k; r(); }))); }; r();
  open(head(p ? 'Change details' : 'Add a piece'), ph, tools, add, file, el('label', { textContent: 'Name', htmlFor: 'nm' }), name,
    el('label', { textContent: 'Kind', htmlFor: 'kd' }), el('select', { id: 'kd', onchange: e => { v.type = e.target.value; } }, Object.entries(TYPES).map(([k, t]) => el('option', { value: k, textContent: t, selected: k === v.type }))),
    el('label', { textContent: 'When do you wear it?' }), when, el('label', { textContent: 'Weather' }), we, el('label', { textContent: 'Use it in suggestions?' }), su,
    btn('Save', async () => {
      v.name = name.value.trim(); if (busy) return toast('Wait a moment, the photo is not ready.'); if (!v.name) { toast('Give it a name first.'); return name.focus(); } if (!img) return toast('Add a photo first.');
      const newPhoto = p && images[p.id] !== img, id = p ? p.id : Math.max(0, ...state.pieces.map(x => x.id), ...state.log.flatMap(e => e.ids)) + 1;
      if (images[id] !== img) { try { await tx(['img'], 'readwrite', t => t.objectStore('img').put(img, id)); images[id] = img; } catch { return toast('Could not save the photo. Is the phone storage full?'); } }
      change(s => { const i = s.pieces.findIndex(x => x.id === id), { name: n, type, when: w, weather, suggest: g } = v; if (i < 0) s.pieces.push({ id, key: `own-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name: n, type, when: w, weather, suggest: g }); else Object.assign(s.pieces[i], { name: n, type, when: w, weather, suggest: g }); if (newPhoto) s.pieces.find(x => x.id === id).own = true; }, newPhoto ? null : 'Saved.'); if (newPhoto) toast('Saved.'); card(id); // a replaced photo cannot be undone
    }, 'go'));
}

// ---------- backup ----------
const valid = d => d?.app === 'closet' && d.v === 1 && Array.isArray(d.state?.pieces) && ['liked', 'rejected', 'log'].every(k => Array.isArray(d.state[k])) && d.images && Object.values(d.images).every(x => typeof x === 'string' && x.startsWith('data:image/')) && d.state.pieces.every(p => Number.isInteger(p.id) && typeof p.name === 'string' && p.type in TYPES && Array.isArray(p.when)) && d.state.log.every(e => /^\d{4}-\d\d-\d\d$/.test(e.d) && Array.isArray(e.ids));
async function load(d) {
  if (!valid(d)) throw new Error('not a closet file');
  await queue; await tx(['kv', 'img'], 'readwrite', t => { const im = t.objectStore('img'); im.clear(); for (const [k, x] of Object.entries(d.images)) im.put(x, +k); t.objectStore('kv').put(d.state, 'state'); });
  state = d.state; images = d.images; navigator.storage?.persist?.().catch(() => {});
}
async function addFile(d) { // new things come in, what is on the phone stays
  const m = merge(state, images, d); await queue; await tx(['img'], 'readwrite', t => { for (const [k, x] of Object.entries(m.images)) if (x) t.objectStore('img').put(x, +k); });
  Object.assign(images, m.images); const n = [m.added && (m.added === 1 ? '1 new piece' : `${m.added} new pieces`), m.days && (m.days === 1 ? '1 day' : `${m.days} days`)].filter(Boolean).join(' and ');
  if (dlg.open) dlg.close(); if (!n) { state = m.state; store(); draw(); return toast(m.photos ? 'Your clothes are stickers now.' : 'Nothing new in this file.'); } change(s => { Object.assign(s, m.state); }, `${n} added. Your history is still here.`);
}
const chooser = () => { const f = el('input', { type: 'file', accept: '.json,application/json', hidden: true, id: 'packfile', onchange: async () => { const x = f.files[0]; f.value = ''; if (!x) return; try { const d = JSON.parse(await x.text()); if (!valid(d)) throw 0; if (state) return await addFile(d); await load(d); if (dlg.open) dlg.close(); draw(); toast(`${d.state.pieces.length} pieces loaded.`); } catch { toast('This is not a My Closet file.'); } } }); return f; };
async function backup() {
  await queue; const s = structuredClone(state); s.backup = dayKey();
  const f = new File([JSON.stringify({ app: 'closet', v: 1, state: s, images })], `my-closet-${dayKey()}.json`, { type: 'application/json' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; return toast('The backup was not saved. Try again.'); } }
  else { const a = el('a', { href: URL.createObjectURL(f), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }
  state.backup = dayKey(); store(); settings();
}
function settings() {
  const f = chooser();
  open(head('Backup'), el('p', { textContent: 'Your clothes and history are only on this phone. Save a backup file sometimes, for example in Files or iCloud Drive. Loading a file adds what is new and keeps your history.' }), el('p', { className: 'soft', textContent: state.backup ? `Last backup: ${ago(state.backup)}.` : 'No backup yet.' }), el('div', { className: 'row' }, btn('Save a backup', backup, 'go'), btn('Load a file', () => f.click())), f);
}
function welcome() { const f = chooser(); $('nav').hidden = $('more').hidden = true; $('title').textContent = 'My Closet'; main.replaceChildren(empty('Load your clothes', 'Choose the file my-clothes.json. Your photos stay on this phone.', btn('Choose the file', () => f.click(), 'go')), f); }

// ---------- start ----------
function go(t) { tab = t; shown = 3; draw(); scrollTo(0, 0); }
function draw() {
  if (!state) return welcome();
  $('nav').hidden = $('more').hidden = false; $('title').textContent = TITLES[tab];
  $('nav').replaceChildren(...Object.entries(TABS).map(([k, t]) => { const b = btn(t, () => go(k)); if (k === tab) b.setAttribute('aria-current', 'page'); return b; }));
  const x = main.querySelector('.chips')?.scrollLeft || 0; main.replaceChildren(...{ today, closet, history }[tab]().flat(3).filter(Boolean)); const c = main.querySelector('.chips'); if (c) c.scrollLeft = x;
}
$('more').onclick = settings;
let drawn = dayKey(); document.addEventListener('visibilitychange', () => { if (!document.hidden && state && drawn !== dayKey()) { drawn = dayKey(); draw(); } });
try {
  state = await tx(['kv'], 'readonly', t => t.objectStore('kv').get('state')) || null;
  if (state) { const d = await db; await new Promise((ok, no) => { const r = d.transaction('img').objectStore('img').openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return ok(); images[c.key] = c.value; c.continue(); }; r.onerror = () => no(r.error); }); }
  else if (['localhost', '127.0.0.1'].includes(location.hostname)) { const r = await fetch('../my-clothes.json').catch(() => null); if (r?.ok) await load(await r.json()); } // trying it on the computer
  draw();
} catch (e) { console.error(e); main.replaceChildren(empty('The app could not open its storage', 'Turn off private browsing, then open it again.')); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline mode is off', e));
