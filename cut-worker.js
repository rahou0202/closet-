import { cutout } from './cutout.js';
onmessage = e => { const { id, rgba, w, h, hint } = e.data; try { const mask = cutout(rgba, w, h, hint); postMessage({ id, mask }, [mask.buffer]); } catch (x) { postMessage({ id, error: String(x) }); } };
