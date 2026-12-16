// Edit settings: defaults, slider definitions, filters and built-in presets.
export const APP_VERSION = '1.2.0';

const lv = () => ({ lo: 0, hi: 1, gamma: 1, olo: 0, ohi: 1 });
const curve = () => [[0, 0], [1, 1]];

export function defaultSettings() {
  return {
    v: 1,
    auto: { on: false, strength: 100, values: null },
    filter: { type: 0, strength: 100 },
    light: { exposure: 0, brilliance: 0, highlights: 0, shadows: 0, contrast: 0, brightness: 0, whites: 0, blacks: 0, blackPoint: 0 },
    color: { temp: 0, tint: 0, vibrance: 0, saturation: 0 },
    effects: { clarity: 0, definition: 0, texture: 0, dehaze: 0, vignette: 0, vigMid: 50, grain: 0, grainSize: 25 },
    detail: { sharpness: 0, noise: 0, colorNoise: 0 },
    hsl: { h: [0, 0, 0, 0, 0, 0, 0, 0], s: [0, 0, 0, 0, 0, 0, 0, 0], l: [0, 0, 0, 0, 0, 0, 0, 0] },
    grade: { sh: { h: 220, s: 0, l: 0 }, mid: { h: 35, s: 0, l: 0 }, hi: { h: 45, s: 0, l: 0 }, blending: 50, balance: 0 },
    curves: { master: curve(), r: curve(), g: curve(), b: curve() },
    levels: { m: lv(), r: lv(), g: lv(), b: lv() },
    astro: {
      hot: 0, scnr: 0, star: 0,
      grad: { on: false, degree: 2, strength: 100, coef: null, ped: [0, 0, 0] },
      neutral: { on: false, strength: 100, off: [0, 0, 0] },
      stretch: { mode: 'none', preserve: true, beta: 30, black: 0, D: 4, b: 2, SP: 0.05, gBlack: 0 },
    },
    lens: { caR: 0, caB: 0, defringe: 0, distortion: 0, vigCorr: 0 },
    geometry: { rot90: 0, angle: 0, flipH: false, flipV: false, vPersp: 0, hPersp: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, aspect: 'free' },
    masks: [],
    heal: [],
    science: { cmap: 'none', scale: null },
    markup: [],
    layers: [],
    particles: null,
    encoding: null,
  };
}

export const MASK_ADJ = [
  ['exposure', 'Exposure', -4, 4, 0.01],
  ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'],
  ['whites', 'Whites'], ['blacks', 'Blacks'],
  ['temp', 'Warmth'], ['tint', 'Tint'], ['saturation', 'Saturation'],
  ['clarity', 'Clarity'], ['dehaze', 'Dehaze'], ['texture', 'Texture'],
  ['sharpness', 'Sharpness'], ['noise', 'Noise reduction', 0, 100],
];
export function defaultMaskAdj() { const o = {}; for (const [k] of MASK_ADJ) o[k] = 0; return o; }

// Slider catalog. id = settings path. Used by every tab and by Favorites.
export const SLIDERS = {
  'auto.strength': { label: 'Auto strength', min: 0, max: 100, def: 100 },
  'filter.strength': { label: 'Filter strength', min: 0, max: 100, def: 100 },
  'light.exposure': { label: 'Exposure', min: -5, max: 5, step: 0.01, def: 0, fmt: (v) => (v > 0 ? '+' : '') + v.toFixed(2) + ' EV' },
  'light.brilliance': { label: 'Brilliance' },
  'light.highlights': { label: 'Highlights' },
  'light.shadows': { label: 'Shadows' },
  'light.contrast': { label: 'Contrast' },
  'light.brightness': { label: 'Brightness' },
  'light.whites': { label: 'Whites' },
  'light.blacks': { label: 'Blacks' },
  'light.blackPoint': { label: 'Black Point' },
  'color.temp': { label: 'Warmth (Temperature)' },
  'color.tint': { label: 'Tint' },
  'color.vibrance': { label: 'Vibrance' },
  'color.saturation': { label: 'Saturation' },
  'effects.clarity': { label: 'Clarity' },
  'effects.definition': { label: 'Definition' },
  'effects.texture': { label: 'Texture' },
  'effects.dehaze': { label: 'Dehaze' },
  'effects.vignette': { label: 'Vignette' },
  'effects.vigMid': { label: 'Vignette size', min: 0, max: 100, def: 50 },
  'effects.grain': { label: 'Grain', min: 0, max: 100 },
  'effects.grainSize': { label: 'Grain size', min: 10, max: 100, def: 25 },
  'detail.sharpness': { label: 'Sharpness', min: 0, max: 100 },
  'detail.noise': { label: 'Noise Reduction', min: 0, max: 100 },
  'detail.colorNoise': { label: 'Color Noise Reduction', min: 0, max: 100 },
  'lens.caR': { label: 'Red/cyan fringe fix' },
  'lens.caB': { label: 'Blue/yellow fringe fix' },
  'lens.defringe': { label: 'Defringe (purple/green)', min: 0, max: 100 },
  'lens.distortion': { label: 'Distortion (+ fixes barrel)' },
  'lens.vigCorr': { label: 'Lens vignette fix' },
  'geometry.angle': { label: 'Straighten', min: -45, max: 45, step: 0.1, def: 0, fmt: (v) => v.toFixed(1) + '°' },
  'geometry.vPersp': { label: 'Vertical perspective' },
  'geometry.hPersp': { label: 'Horizontal perspective' },
  'astro.hot': { label: 'Hot pixel removal', min: 0, max: 100 },
  'astro.scnr': { label: 'Green noise removal (SCNR)', min: 0, max: 100 },
  'astro.star': { label: 'Star reduction', min: 0, max: 100 },
  'astro.grad.strength': { label: 'Gradient removal strength', min: 0, max: 100, def: 100 },
  'astro.neutral.strength': { label: 'Neutralize strength', min: 0, max: 100, def: 100 },
  'astro.stretch.beta': { label: 'Arcsinh stretch', min: 0, max: 3000, step: 1, def: 30 },
  'astro.stretch.black': { label: 'Black point (stretch)', min: 0, max: 0.5, step: 0.001, def: 0, fmt: (v) => v.toFixed(3) },
  'astro.stretch.D': { label: 'Stretch amount (D)', min: 0, max: 12, step: 0.01, def: 4, fmt: (v) => v.toFixed(2) },
  'astro.stretch.b': { label: 'Local intensity (b)', min: -1, max: 15, step: 0.01, def: 2, fmt: (v) => v.toFixed(2) },
  'astro.stretch.SP': { label: 'Symmetry point (SP)', min: 0, max: 1, step: 0.001, def: 0.05, fmt: (v) => v.toFixed(3) },
  'astro.stretch.gBlack': { label: 'Black point (hyperbolic)', min: 0, max: 0.5, step: 0.001, def: 0, fmt: (v) => v.toFixed(3) },
  'grade.blending': { label: 'Blending', min: 0, max: 100, def: 50 },
  'grade.balance': { label: 'Balance' },
};
for (const s of Object.values(SLIDERS)) {
  if (s.min === undefined) s.min = -100;
  if (s.max === undefined) s.max = 100;
  if (s.step === undefined) s.step = 1;
  if (s.def === undefined) s.def = 0;
}

export const FILTERS = ['Original', 'Vivid', 'Vivid Warm', 'Vivid Cool', 'Dramatic', 'Dramatic Warm', 'Dramatic Cool', 'Mono', 'Silvertone', 'Noir'];
export const HSL_BANDS = [['Red', '#e5484d'], ['Orange', '#f08c2e'], ['Yellow', '#f2d03b'], ['Green', '#46a758'], ['Aqua', '#2fb8b8'], ['Blue', '#3e78e6'], ['Purple', '#8e4ec6'], ['Magenta', '#d6409f']];

export function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
export function setPath(obj, path, val) {
  const ks = path.split('.'); let o = obj;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
  o[ks[ks.length - 1]] = val;
}
export const clone = (o) => JSON.parse(JSON.stringify(o));

// Groups used by Copy/Paste edits and presets
export const GROUPS = {
  light: 'Light', color: 'Color', effects: 'Effects', detail: 'Detail', hsl: 'Color mixer', grade: 'Color grading',
  curves: 'Curves', levels: 'Levels', astro: 'Astro', lens: 'Lens', filter: 'Filter', auto: 'Auto', geometry: 'Crop & rotate', masks: 'Masks', markup: 'Markup',
};

// Built-in presets (values are slider units)
export const BUILTIN_PRESETS = [
  { name: 'Landscape Pop', groups: { light: { highlights: -35, shadows: 30, contrast: 12, whites: 10, blacks: -8 }, color: { vibrance: 28, saturation: 4 }, effects: { clarity: 18, dehaze: 12, definition: 10 } } },
  { name: 'Golden Hour', groups: { light: { highlights: -25, shadows: 20, contrast: 8 }, color: { temp: 18, vibrance: 22 }, grade: { sh: { h: 220, s: 8, l: 0 }, mid: { h: 35, s: 10, l: 0 }, hi: { h: 45, s: 14, l: 0 }, blending: 60, balance: 10 } } },
  { name: 'Kids – Soft & Bright', groups: { light: { exposure: 0.2, highlights: -20, shadows: 25, contrast: -6, brightness: 8 }, color: { temp: 6, vibrance: 14 }, effects: { clarity: -8, texture: -12 }, detail: { noise: 15 } } },
  { name: 'Portrait Natural', groups: { light: { highlights: -15, shadows: 15 }, color: { temp: 4, vibrance: 8, saturation: -4 }, effects: { texture: -18, clarity: -6 }, detail: { sharpness: 15 } } },
  { name: 'Milky Way', groups: { light: { highlights: -30, shadows: 35, contrast: 20, blacks: -15, whites: 15 }, color: { temp: -10, vibrance: 30 }, effects: { clarity: 30, dehaze: 25, texture: 15 }, detail: { noise: 30, colorNoise: 40 } } },
  { name: 'Deep Sky – start', groups: { astro: { hot: 50, scnr: 60, star: 0 }, detail: { noise: 25, colorNoise: 50 }, color: { vibrance: 25 } } },
  { name: 'Scientific – neutral', groups: { light: {}, color: {}, effects: {}, detail: {} }, reset: true },
  { name: 'Black & White Classic', groups: { filter: { type: 7, strength: 100 }, light: { contrast: 25, highlights: -20, shadows: 15 }, effects: { clarity: 20 } } },
];
