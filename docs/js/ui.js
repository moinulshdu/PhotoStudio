// Small DOM helpers shared by all panels.
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}

export const ICONS = {
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  auto: '<path d="M5 19L15 9M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1zM19 11l.7 1.3L21 13l-1.3.7L19 15l-.7-1.3L17 13l1.3-.7z"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  color: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
  effects: '<path d="M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"/>',
  curves: '<path d="M3 21C9 21 9 3 21 3"/><path d="M3 3v18h18" opacity=".4"/>',
  astro: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="5" cy="5" r="1"/><circle cx="19" cy="18" r="1"/>',
  masks: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5" stroke-dasharray="2 2"/>',
  heal: '<rect x="3" y="9" width="18" height="6" rx="3" transform="rotate(-45 12 12)"/><path d="M11 11h2M11 13h2"/>',
  crop: '<path d="M6 2v16h16M2 6h16v16"/>',
  detail: '<path d="M3 20l9-16 9 16z"/><path d="M12 10v5"/>',
  lens: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 3v4M21 12h-4"/>',
  science: '<path d="M9 3h6M10 3v6L4 20h16l-6-11V3"/><path d="M7 15h10"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  compare: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/><path d="M12 4h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7z" fill="currentColor" opacity=".35"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a9 9 0 0 0 4.4-1.1"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  open: '<path d="M3 7h6l2 2h10v10H3z"/>',
  up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>',
  brush: '<path d="M14 4l6 6-9 9H5v-6z"/><path d="M12 6l6 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  rotl: '<path d="M4 10a8 8 0 1 1 2 6"/><path d="M4 4v6h6"/>', rotr: '<path d="M20 10a8 8 0 1 0-2 6"/><path d="M20 4v6h-6"/>',
  fliph: '<path d="M12 3v18M8 7L3 12l5 5zM16 7l5 5-5 5z"/>', flipv: '<path d="M3 12h18M7 8l5-5 5 5zM7 16l5 5 5-5z"/>',
  markup: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/><path d="M4 20h7"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  select: '<path d="M5 3l14 8-6 2-3 6z"/>',
  pen: '<path d="M4 20c4-1 7-4 10-8l3-3a2 2 0 0 0-3-3l-3 3c-4 3-7 6-8 10z"/>',
  hl: '<path d="M8 14l6-10 4 2-6 10z"/><path d="M8 14l-2 4 4 0 2-2"/><path d="M4 21h16" opacity=".5"/>',
  line: '<path d="M5 19L19 5"/>',
  arrow: '<path d="M5 19L19 5"/><path d="M10 5h9v9"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
  bubble: '<path d="M4 5h16v10H10l-4 4v-4H4z"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  sign: '<path d="M3 17c3-6 5-9 6-8s-3 9-1 9 4-7 6-6-1 5 1 5 3-2 5-3"/><path d="M3 21h18" opacity=".5"/>',
  style: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1.3"/><circle cx="12" cy="7.5" r="1.3"/><circle cx="16" cy="10" r="1.3"/><path d="M12 21a3 3 0 0 1 0-6h2"/>',
  filter: '<circle cx="9" cy="10" r="5"/><circle cx="15" cy="10" r="5"/><circle cx="12" cy="15" r="5"/>',
  preset: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  levels: '<path d="M3 20h18"/><path d="M5 20l3-9 3 5 3-11 3 9 2-3"/>',
  gradient: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M4 14h16" opacity=".6"/>',
  source: '<path d="M4 7h16M4 12h10M4 17h6"/>',
  neutral: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16"/>',
  shape: '<path d="M12 3l3 6 6 1-4.5 4 1 6-5.5-3-5.5 3 1-6L3 10l6-1z"/>',
  arrange: '<rect x="3" y="8" width="11" height="11" rx="1"/><rect x="10" y="4" width="11" height="11" rx="1"/>',
  options: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  reset: '<path d="M4 12a8 8 0 1 0 3-6.3"/><path d="M4 4v5h5"/>',
  mixer: '<path d="M6 4v16M12 4v16M18 4v16"/><circle cx="6" cy="14" r="2"/><circle cx="12" cy="8" r="2"/><circle cx="18" cy="16" r="2"/>',
  grade: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="7.5" r="2"/><circle cx="8" cy="15" r="2"/><circle cx="16" cy="15" r="2"/>',
  clone: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  pick: '<path d="M14 4l6 6-2 2-6-6zM12 8l-8 8v4h4l8-8"/>',
  particles: '<circle cx="7" cy="8" r="3"/><circle cx="16" cy="7" r="2.2"/><circle cx="15" cy="16" r="3.5"/><circle cx="6.5" cy="17" r="1.8"/>',
  ruler: '<rect x="2" y="8" width="20" height="8" rx="1.5"/><path d="M6 8v3M10 8v4M14 8v3M18 8v4"/>',
  prep: '<path d="M4 20l7-7M13 4l1.2 2.8L17 8l-2.8 1.2L13 12l-1.2-2.8L9 8l2.8-1.2zM19 13l.7 1.6 1.6.7-1.6.7L19 18l-.7-1.6-1.6-.7 1.6-.7z"/>',
  threshold: '<path d="M3 20h18"/><path d="M4 20c2-12 4-14 6-6s3 6 4 2 2-9 3-9 2 9 3 13"/><path d="M13 3v17" stroke-dasharray="2 2"/>',
  cleanup: '<circle cx="9" cy="12" r="5"/><circle cx="16" cy="12" r="4"/><path d="M12.5 5v14" stroke-dasharray="2 2"/>',
  cut: '<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.5 8.5L20 18M8.5 15.5L20 6"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 4v16"/>',
  dataset: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  fft: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="7.5" cy="9" r="1"/><circle cx="16.5" cy="15" r="1"/><circle cx="15" cy="7.5" r="1"/><circle cx="9" cy="16.5" r="1"/>',
  profile: '<path d="M3 20h18"/><path d="M3 14c2-6 3-6 4.5 0s3 6 4.5 0 3-6 4.5 0 3 6 4.5 0"/>',
};
export function icon(name, size = 20) {
  return el('span', { class: 'ic', html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>` });
}

// Slider row. def: {label,min,max,step,def,fmt}. get/set callbacks.
export function sliderRow(def, get, set, opts = {}) {
  const val = el('span', { class: 'sval' });
  const input = el('input', { type: 'range', min: def.min, max: def.max, step: def.step || 1 });
  const fmt = def.fmt || ((v) => (def.min < 0 && v > 0 ? '+' : '') + (Math.abs(v) < 10 && def.step < 1 ? v.toFixed(2) : Math.round(v)));
  const sync = () => { const v = get(); input.value = v; val.textContent = fmt(+v); paint(); };
  const paint = () => {
    const v = +input.value, a = (def.min < 0 ? 0 : def.min);
    const p = (x) => (x - def.min) / (def.max - def.min) * 100;
    const lo = Math.min(p(a), p(v)), hi = Math.max(p(a), p(v));
    input.style.setProperty('--lo', lo + '%'); input.style.setProperty('--hi', hi + '%');
  };
  input.addEventListener('input', () => { set(+input.value, false); val.textContent = fmt(+input.value); paint(); });
  input.addEventListener('change', () => set(+input.value, true));
  const label = el('span', { class: 'slabel', title: 'Double-tap to reset' }, def.label);
  let lastTap = 0;
  const reset = () => { set(def.def, true); sync(); };
  label.addEventListener('dblclick', reset);
  label.addEventListener('touchend', (e) => { const t = Date.now(); if (t - lastTap < 350) { e.preventDefault(); reset(); } lastTap = t; });
  val.addEventListener('dblclick', reset);
  const head = el('div', { class: 'shead' }, label, opts.extra || null, val);
  const row = el('div', { class: 'srow' + (opts.cls ? ' ' + opts.cls : '') }, head, input);
  if (opts.track) input.style.setProperty('--track', opts.track);
  row.sync = sync;
  sync();
  return row;
}

export function segmented(options, get, set, cls = '') {
  const wrap = el('div', { class: 'seg ' + cls });
  const btns = options.map(([v, label]) => {
    const b = el('button', { class: 'segb', onclick: () => { set(v); upd(); } }, label);
    b.dataset.v = v; return b;
  });
  const upd = () => { const cur = get(); for (const b of btns) b.classList.toggle('on', String(b.dataset.v) === String(cur)); };
  wrap.append(...btns); wrap.sync = upd; upd();
  return wrap;
}

export function toggle(label, get, set) {
  const input = el('input', { type: 'checkbox' });
  input.checked = !!get();
  input.addEventListener('change', () => set(input.checked));
  const row = el('label', { class: 'toggle' }, el('span', {}, label), input, el('span', { class: 'knob' }));
  row.sync = () => { input.checked = !!get(); };
  return row;
}

export function section(title, ...kids) {
  return el('div', { class: 'sect' }, title ? el('div', { class: 'sect-t' }, title) : null, ...kids);
}
export function button(label, onclick, cls = '') { return el('button', { class: 'btn ' + cls, onclick }, label); }
export function hint(text) { return el('div', { class: 'hint' }, text); }

let toastTimer = null;
export function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
export function busy(msg, progress) {
  const b = document.getElementById('busy');
  if (msg === false) { b.classList.remove('show'); return; }
  b.classList.add('show');
  b.querySelector('.busy-msg').textContent = msg || 'Working…';
  const bar = b.querySelector('.busy-bar i');
  bar.style.width = progress == null ? '0' : Math.round(progress * 100) + '%';
  b.querySelector('.busy-bar').style.display = progress == null ? 'none' : 'block';
}

// Modal dialog. Returns {close, body}
export function modal(title, content, { wide = false, onClose } = {}) {
  const root = document.getElementById('modal');
  const close = () => { root.classList.remove('show'); root.innerHTML = ''; onClose?.(); };
  const body = el('div', { class: 'm-body' }, content);
  const box = el('div', { class: 'm-box' + (wide ? ' wide' : '') },
    el('div', { class: 'm-head' }, el('div', { class: 'm-title' }, title), el('button', { class: 'iconbtn', onclick: close, 'aria-label': 'Close' }, icon('close'))), body);
  root.innerHTML = ''; root.append(el('div', { class: 'm-back', onclick: close }), box);
  root.classList.add('show');
  return { close, body, box };
}
export function ask(title, fields, okLabel = 'OK') {
  return new Promise((resolve) => {
    const inputs = fields.map((f) => {
      const i = f.options ? el('select', {}, ...f.options.map((o) => el('option', { value: o }, o))) : el('input', { type: f.type || 'text', value: f.value ?? '', step: 'any' });
      if (f.options && f.value) i.value = f.value;
      return [f, i];
    });
    let done = false;
    const m = modal(title, el('div', { class: 'form' },
      ...inputs.map(([f, i]) => el('label', { class: 'field' }, el('span', {}, f.label), i)),
      el('div', { class: 'row-end' }, button('Cancel', () => m.close()), button(okLabel, () => { done = true; const r = inputs.map(([, i]) => i.value); m.close(); resolve(r); }, 'primary'))),
    { onClose: () => { if (!done) resolve(null); } });
    setTimeout(() => inputs[0]?.[1].focus(), 50);
  });
}
export function confirmBox(title, text, okLabel = 'OK') {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(title, el('div', { class: 'form' }, el('p', {}, text),
      el('div', { class: 'row-end' }, button('Cancel', () => m.close()), button(okLabel, () => { done = true; m.close(); resolve(true); }, 'primary'))),
    { onClose: () => { if (!done) resolve(false); } });
  });
}
