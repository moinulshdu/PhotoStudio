// Reset scopes. The tools form a tree: group › panel › sub-part › slider.
// Every Reset restores exactly its own node and everything inside it — never anything above or beside it.
// All changes of one Reset are recorded as ONE undo step.
import { A, emit, replaceSettings } from './core.js';
import { defaultSettings, defaultMaskAdj, SLIDERS, getPath, setPath } from './settings.js';
import { el, icon, toast, confirmBox } from './ui.js';
import { favorites } from './panels.js';
import { defaultParticles, particlesState } from './particles.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const CH = { m: 'RGB', r: 'Red', g: 'Green', b: 'Blue', master: 'RGB' };
const findMask = (ns, id) => ns.masks.find((m) => m.id === id);
const findLayer = (ns, id) => ns.layers.find((l) => l.id === id);
const findMark = (ns, id) => ns.markup.find((m) => m.id === id);

// ---- sub-resets shared by several scopes
function baseStar(m) { return m.base?.star ?? (/Stars only/.test(m.name) ? 1 : /Background only/.test(m.name) ? 2 : 0); }
function resetMaskParts(m) {
  const b = m.comps[0];
  m.comps = b ? [b] : [];
  if (!b) return;
  b.mode = 'add'; b.invert = false;
  if (b.type === 'luminance') Object.assign(b, { lo: 60, hi: 100, feather: 12 });
  if (b.type === 'color') b.tol = 30;
  if (b.type === 'radial') b.feather = 50;
}
function resetMaskOptions(m) { m.invert = false; m.star = baseStar(m); m.showOverlay = false; }
function resetMaskAdjust(m) { m.adj = defaultMaskAdj(); }
function clearMaskBrush(id) {
  const b = A.bits?.[id]; if (!b) return;
  const e = A.engine;
  for (const k of ['add', 'sub']) {
    if (!b[k] || !b[k].some((v) => v)) continue;
    A.pendingBits.push({ id, layer: k, rect: { x: 0, y: 0, w: e.MRw, h: e.MRh }, before: b[k].slice(), after: new Uint8Array(b[k].length) });
    b[k].fill(0);
  }
  A._bitsTouched = true;
}
const LAYER_DEF = { opacity: 100, rot: 0, flipH: false, shape: 'none', inset: { l: 0, r: 0, t: 0, b: 0 }, path: null, border: 0, borderColor: '#ffffff' };
function resetLayerShape(L) { L.shape = 'none'; L.inset = { l: 0, r: 0, t: 0, b: 0 }; L.path = null; L.border = 0; L.borderColor = '#ffffff'; }
function resetLayerArrange(L) { L.opacity = 100; L.rot = 0; L.flipH = false; }
function resetLayerAdjust(L) { for (const k of Object.keys(L.adj || {})) L.adj[k] = 0; }
const MARK_STYLE = { color: '#ff3b30', width: 0.006, opacity: 100, fill: false, size: 0.05, font: 'sans', bold: true, bg: false, tint: null };
function resetMarkStyle(it) { for (const [k, v] of Object.entries(MARK_STYLE)) if (k in it) it[k] = v; }
function pDefaults() { return defaultParticles(); }
function pPart(ns, keys, showKeys = []) {
  const d = pDefaults();
  if (!ns.particles) return;
  for (const k of keys) ns.particles[k] = clone(d[k]);
  for (const k of showKeys) ns.particles.show[k] = d.show[k];
}

// ---- the tree
// Each scope: { label, run(ns, d), ui?(), destructive? }
export function scopeDef(id, arg) {
  switch (id) {
    // ---------- groups
    case 'favorites': return { label: 'Favorites sliders', run: (ns) => { for (const f of favorites()) if (SLIDERS[f]) setPath(ns, f, SLIDERS[f].def ?? 0); } };
    case 'auto': return { label: 'Auto & Filters', run: (ns, d) => { ns.auto = d.auto; ns.filter = d.filter; } };
    case 'light': return { label: 'Light', run: (ns, d) => { ns.light = d.light; } };
    case 'color': return { label: 'Color', run: (ns, d) => { ns.color = d.color; ns.hsl = d.hsl; ns.grade = d.grade; } };
    case 'effects': return { label: 'Effects', run: (ns, d) => { ns.effects = d.effects; } };
    case 'curves': return { label: 'Curves & Levels', run: (ns, d) => { ns.curves = d.curves; ns.levels = d.levels; } };
    case 'astro': return { label: 'Astro', run: (ns, d) => { ns.astro = d.astro; ns.levels = d.levels; ns.encoding = null; }, ui: () => { A.stretchTarget = 20; A.stretchLinked = true; A.stageView = 0; } };
    case 'masks': return { label: 'Masks', destructive: 'all masks', run: (ns) => { ns.masks = []; }, ui: () => { A.selMask = null; if (['brush', 'linear', 'radial', 'pickColor'].includes(A.tool)) A.tool = null; } };
    case 'heal': return { label: 'Heal', destructive: 'all heal and clone spots', run: (ns) => { ns.heal = []; }, ui: () => { A.selSpot = null; } };
    case 'crop': return { label: 'Crop & rotate', run: (ns, d) => { ns.geometry = d.geometry; } };
    case 'detail': return { label: 'Detail', run: (ns, d) => { ns.detail = d.detail; } };
    case 'lens': return { label: 'Lens', run: (ns, d) => { ns.lens = d.lens; } };
    case 'markup': return { label: 'Markup', destructive: 'all markup (text, lines, shapes, signatures on this photo)', run: (ns) => { ns.markup = []; }, ui: () => { A.selMark = null; } };
    case 'layers': return { label: 'Layers', destructive: 'all image layers', run: (ns) => { ns.layers = []; }, ui: () => { A.selLayer = null; emit('layer-deselect'); } };
    case 'science': return { label: 'Science', run: (ns, d) => { ns.science = d.science; }, ui: () => { A.channel = 0; A.grid = 'none'; A.measure = null; A.measureText = null; if (['inspect', 'measure', 'calibrate'].includes(A.tool)) A.tool = null; } };
    case 'particles': return { label: 'Particles', destructive: 'the whole particle analysis of this image (settings, scale and hand corrections)', run: (ns) => { ns.particles = null; }, ui: () => { const PS = particlesState(); PS.fft = null; PS.profile = null; PS.profLine = null; PS.sel = -1; PS.viewStep = null; if (A.tool?.startsWith?.('p-')) A.tool = null; }, after: () => emit('particles-reset') };

    // ---------- Auto & Filters panels
    case 'auto.auto': return { label: 'Auto', run: (ns, d) => { ns.auto = d.auto; } };
    case 'auto.filter': return { label: 'Filters', run: (ns, d) => { ns.filter = d.filter; } };
    // ---------- Color panels
    case 'color.basic': return { label: 'White balance & saturation', run: (ns, d) => { ns.color = d.color; } };
    case 'color.mixer': return { label: 'Color Mixer', run: (ns, d) => { ns.hsl = d.hsl; } };
    case 'color.mixband': return { label: `Color Mixer – ${arg[1]}`, run: (ns) => { for (const k of ['h', 's', 'l']) ns.hsl[k][arg[0]] = 0; } };
    case 'color.grading': return { label: 'Color Grading', run: (ns, d) => { ns.grade = d.grade; } };
    case 'color.gradezone': return { label: `Color Grading – ${{ sh: 'Shadows', mid: 'Midtones', hi: 'Highlights' }[arg]}`, run: (ns, d) => { ns.grade[arg] = d.grade[arg]; } };
    // ---------- Curves & Levels panels (Levels is shared by Curves and Astro)
    case 'curves.curves': return { label: 'Curves (all channels)', run: (ns, d) => { ns.curves = d.curves; } };
    case 'curves.channel': return { label: `${CH[arg]} curve`, run: (ns, d) => { ns.curves[arg] = d.curves[arg]; } };
    case 'levels': return { label: 'Levels (all channels)', run: (ns, d) => { ns.levels = d.levels; } };
    case 'levels.channel': return { label: `${CH[arg]} levels`, run: (ns, d) => { ns.levels[arg] = d.levels[arg]; } };
    // ---------- Astro panels
    case 'astro.source': return { label: 'Source data', run: (ns) => { ns.encoding = null; } };
    case 'astro.clean': return { label: 'Clean up (hot pixels)', run: (ns, d) => { ns.astro.hot = d.astro.hot; } };
    case 'astro.gradient': return { label: 'Gradient removal', run: (ns, d) => { ns.astro.grad = d.astro.grad; }, ui: () => { A.stageView = 0; } };
    case 'astro.neutral': return { label: 'Background neutralization', run: (ns, d) => { ns.astro.neutral = d.astro.neutral; } };
    case 'astro.stretch': return { label: 'Stretch', run: (ns, d) => { ns.astro.stretch = d.astro.stretch; }, ui: () => { A.stretchTarget = 20; A.stretchLinked = true; } };
    case 'astro.colorstars': return { label: 'Color & stars (SCNR, star reduction)', run: (ns, d) => { ns.astro.scnr = d.astro.scnr; ns.astro.star = d.astro.star; } };
    // ---------- Masks
    case 'mask': return { label: 'this mask (parts, brush, options, adjustments)', run: (ns) => { const m = findMask(ns, arg); if (!m) return; resetMaskParts(m); resetMaskOptions(m); resetMaskAdjust(m); clearMaskBrush(m.id); }, ui: () => { A.selComp = 0; } };
    case 'mask.parts': return { label: 'Mask parts', run: (ns) => { const m = findMask(ns, arg); if (m) resetMaskParts(m); }, ui: () => { A.selComp = 0; } };
    case 'mask.brush': return { label: 'Mask brush strokes', run: (ns) => { clearMaskBrush(arg); } };
    case 'mask.options': return { label: 'Mask options', run: (ns) => { const m = findMask(ns, arg); if (m) resetMaskOptions(m); } };
    case 'mask.adjust': return { label: 'Mask adjustments', run: (ns) => { const m = findMask(ns, arg); if (m) resetMaskAdjust(m); } };
    // ---------- Crop panels
    case 'crop.aspect': return { label: 'Aspect ratio & crop box', run: (ns, d) => { ns.geometry.aspect = d.geometry.aspect; ns.geometry.crop = d.geometry.crop; } };
    case 'crop.rotate': return { label: 'Rotate & flip', run: (ns, d) => { ns.geometry.rot90 = 0; ns.geometry.flipH = false; ns.geometry.flipV = false; ns.geometry.crop = d.geometry.crop; } };
    case 'crop.straighten': return { label: 'Straighten & perspective', run: (ns) => { ns.geometry.angle = 0; ns.geometry.vPersp = 0; ns.geometry.hPersp = 0; } };
    // ---------- Markup
    case 'markup.style': return { label: 'style for new items', run: () => {}, ui: () => { const t = A.mk?.tool || 'select'; A.mk = { tool: t, color: '#ff3b30', width: 0.006, opacity: 100, fill: false, size: 0.05, font: 'sans', bold: true, bg: false }; } };
    case 'markup.item': return { label: 'style of the selected item', run: (ns) => { const it = findMark(ns, arg); if (it) resetMarkStyle(it); } };
    // ---------- Layers
    case 'layer': return { label: 'this layer (shape, arrange, adjustments)', run: (ns) => { const L = findLayer(ns, arg); if (L) { resetLayerShape(L); resetLayerArrange(L); resetLayerAdjust(L); } }, ui: () => { A.layerDrawing = false; } };
    case 'layer.shape': return { label: 'Layer shape & crop', run: (ns) => { const L = findLayer(ns, arg); if (L) resetLayerShape(L); }, ui: () => { A.layerDrawing = false; } };
    case 'layer.arrange': return { label: 'Layer opacity, rotation & flip', run: (ns) => { const L = findLayer(ns, arg); if (L) resetLayerArrange(L); } };
    case 'layer.adjust': return { label: 'Layer adjustments', run: (ns) => { const L = findLayer(ns, arg); if (L) resetLayerAdjust(L); } };
    // ---------- Science panels
    case 'sci.inspect': return { label: 'Pixel inspector', run: () => {}, ui: () => { if (A.tool === 'inspect') A.tool = null; A.inspectText = null; } };
    case 'sci.channel': return { label: 'Channel view', run: () => {}, ui: () => { A.channel = 0; } };
    case 'sci.cmap': return { label: 'False color', run: (ns) => { ns.science.cmap = 'none'; } };
    case 'sci.scale': return { label: 'Scale bar & measure', run: (ns) => { ns.science.scale = null; }, ui: () => { A.measure = null; A.measureText = null; if (A.tool === 'measure' || A.tool === 'calibrate') A.tool = null; } };
    case 'sci.grid': return { label: 'Grid', run: () => {}, ui: () => { A.grid = 'none'; } };
    // ---------- Particles panels
    case 'p.scale': return { label: 'Particle scale', run: (ns) => pPart(ns, ['scale', 'unit']) };
    case 'p.prep': return { label: 'Particle preparation (region, polarity and steps)', run: (ns) => pPart(ns, ['polarity', 'steps', 'roi'], ['processed']), ui: () => { particlesState().viewStep = null; if (A.tool === 'p-roi') A.tool = null; } };
    case 'p.thr': return { label: 'Particle threshold', run: (ns) => pPart(ns, ['thr'], ['mask']) };
    case 'p.clean': return { label: 'Particle clean-up & separation', run: (ns) => pPart(ns, ['ops', 'minPx', 'excludeEdges']) };
    case 'p.shape': return { label: 'Particle shape, size and area limits', run: (ns) => pPart(ns, ['shape', 'lim', 'sizeMeasure', 'size', 'areaLim'], ['excluded']) };
    case 'p.fix': return { label: 'Hand corrections', destructive: 'all hand corrections on this image', run: (ns) => pPart(ns, ['edits']) };
    case 'p.view': return { label: 'Particle display', run: (ns) => pPart(ns, ['show']) };
    case 'p.fft': return { label: 'FFT', run: () => {}, ui: () => { const PS = particlesState(); PS.fft = null; PS.fftSel = null; } };
    case 'p.profile': return { label: 'Line profile', run: (ns) => pPart(ns, ['profWidth']), ui: () => { const PS = particlesState(); PS.profile = null; PS.profLine = null; PS.profCur = []; } };
  }
  return null;
}

export async function resetScope(id, arg) {
  if (!A.img && id !== 'favorites') return;
  const sc = scopeDef(id, arg); if (!sc) return;
  if (sc.destructive && !await confirmBox('Reset ' + sc.label, `This removes ${sc.destructive}. You can undo it with ↶.`, 'Reset')) return;
  const ns = clone(A.S), d = defaultSettings(), hi0 = A.hi;
  sc.run(ns, d);
  sc.ui?.();
  replaceSettings(ns, true);
  sc.after?.();
  emit('refresh'); emit('overlay');
  // display-only settings (channel view, grid…) are not part of the edit, so there is nothing to undo
  const recorded = A.hi !== hi0;
  toast(`${cap(sc.label)} set back to default.` + (recorded ? ' Undo ↶ restores it.' : ''), 3200);
  return recorded;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// small "↺ Reset" button for a section header
export function resetBtn(id, arg, text = 'Reset') {
  const sc = scopeDef(id, arg);
  return el('button', { class: 'sreset', title: sc ? 'Reset ' + sc.label : 'Reset', 'aria-label': sc ? 'Reset ' + sc.label : 'Reset', onclick: (e) => { e.stopPropagation(); resetScope(id, arg); } }, icon('reset', 13), el('span', {}, text));
}
// section with a title and a Reset button for its scope
export function rsection(title, id, arg, ...kids) {
  return el('div', { class: 'sect' }, el('div', { class: 'sect-t sect-tr' }, el('span', {}, title), resetBtn(id, arg)), ...kids);
}
void getPath;
