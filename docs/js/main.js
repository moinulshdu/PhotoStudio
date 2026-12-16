// Photo Studio — wiring: top bar, menus, tabs, keyboard, files, install.
import { A, on, emit, initEngine, openImage, requestRender, undo, redo, canUndo, canRedo, setZoom, saveSoon, commit, sharpPixels } from './core.js';
import { initInteraction } from './interact.js';
import { TABS, buildTab, toggleAuto, resetGroup, resetLabel } from './panels.js';
import { el, icon, toast, modal } from './ui.js';
import * as D from './dialogs.js';
import { APP_VERSION } from './settings.js';
import { initDock, render as renderDock, isPhone, openDockTab } from './dock.js';

const $ = (id) => document.getElementById(id);

function start() {
  try { initEngine($('gl')); }
  catch (e) { $('welcome').innerHTML = `<div class="err"><h2>Photo Studio can't start</h2><p>${e.message}</p></div>`; console.error(e); return; }
  initInteraction($('overlay'));
  buildTopbar();
  buildTabs();
  initDock();
  buildMenus();
  bindFiles();
  bindKeys();
  on('refresh', refreshPanel);
  on('settings', () => { refreshPanel(); updateButtons(); });
  on('history', () => { updateButtons(); clearTimeout(lvT); lvT = setTimeout(() => A._lvReload?.(), 350); });
  on('tab', (t) => { if (isPhone()) openDockTab(t === 'light' && A.tab === 'crop' ? 'crop' : t, t === 'masks' ? A.selMask : null); else selectTab(t); });
  on('dialog', (d) => { if (d === 'presets') D.presetsDialog(); if (d === 'report') D.saveBlob(new Blob([D.editReport()], { type: 'text/plain' }), (A.img?.name || 'photo').replace(/\.[^.]+$/, '') + '-edit-report.txt'); });
  on('image', () => {
    $('welcome').classList.add('hidden');
    $('fileTitle').textContent = A.img.name;
    document.title = A.img.name + ' — Photo Studio';
    refreshPanel(); updateButtons();
  });
  on('histogram', drawHist);
  applyLayout(true);
  window.matchMedia(DESKTOP_MQ).addEventListener('change', () => applyLayout(false));
  updateButtons();
  detectDesktop();
  registerSW();
  document.addEventListener('visibilitychange', () => { if (document.hidden && A.img) saveSoon(); });
  window.addEventListener('resize', () => { placeHist(); requestRender(); });
  placeHist();
}
let lvT = 0;
const DESKTOP_MQ = '(min-width: 900px) and (min-aspect-ratio: 1/1)';
// Phones get the iPhone-Photos-style bottom bar; computers keep the side panel.
function applyLayout(first) {
  const phone = !window.matchMedia(DESKTOP_MQ).matches;
  const was = document.body.classList.contains('phone');
  if (!first && phone === was) return;
  document.body.classList.toggle('phone', phone);
  if (phone) { A.tab = 'none'; A.tool = null; renderDock(); requestRender(); }
  else selectTab(localStorage.getItem('ps.tab') || 'light');
}

// ---------------------------------------------------------------- top bar
function buildTopbar() {
  $('menuBtn').append(icon('menu', 22));
  $('undoBtn').append(icon('undo', 20)); $('redoBtn').append(icon('redo', 20)); $('compareBtn').append(icon('compare', 20));
  $('menuBtn').onclick = () => phoneMenu();
  $('undoBtn').onclick = () => undo();
  $('redoBtn').onclick = () => redo();
  $('exportBtn').onclick = () => D.exportDialog();
  const cmp = $('compareBtn');
  const set = (v) => { if (!A.img) return; A.compare = v; cmp.classList.toggle('on', v); requestRender(); };
  cmp.addEventListener('pointerdown', (e) => { e.preventDefault(); set(true); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) cmp.addEventListener(ev, () => set(false));
  cmp.addEventListener('contextmenu', (e) => e.preventDefault());
  $('openBig').onclick = () => $('fileInput').click();
  $('quickBtn').onclick = () => D.helpDialog('quick');
}
function updateButtons() {
  $('undoBtn').disabled = !canUndo(); $('redoBtn').disabled = !canRedo();
  $('exportBtn').disabled = !A.img; $('compareBtn').disabled = !A.img;
}

// ---------------------------------------------------------------- tabs
function buildTabs() {
  const bar = $('tabs');
  for (const [id, ic, label] of TABS) {
    const b = el('button', { class: 'tab', 'data-tab': id, onclick: () => selectTab(id), title: label }, icon(ic, 22), el('span', {}, label));
    bar.append(b);
  }
}
function selectTab(id) {
  const prev = A.tab;
  A.tab = id;
  localStorage.setItem('ps.tab', id);
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.tab === id);
  if (id !== 'masks' && A.tool !== 'inspect' && A.tool !== 'measure') A.tool = null;
  if (id !== 'science' && (A.tool === 'inspect' || A.tool === 'measure' || A.tool === 'calibrate')) A.tool = null;
  if (id !== 'particles' && A.tool?.startsWith?.('p-')) A.tool = null;
  if (id === 'masks' && A.selMask) {
    const m = A.S.masks.find((q) => q.id === A.selMask); const c = m?.comps[A.selComp];
    if (c?.type === 'linear' || c?.type === 'radial') A.tool = c.type;
  }
  if (prev !== id && [prev, id].some((t) => t === 'crop' || t === 'particles')) A.view.scale = null;
  refreshPanel();
  document.querySelector(`.tab[data-tab="${id}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  requestRender();
}
function refreshPanel() {
  if (isPhone()) { renderDock(); return; }
  const body = $('tabBody');
  const st = body.scrollTop;
  body.innerHTML = '';
  const title = TABS.find((t) => t[0] === A.tab)?.[2];
  const rl = A.img ? resetLabel(A.tab) : null;
  body.append(el('div', { class: 'tabtitle' }, el('span', {}, title === 'Auto' ? 'Auto & Filters' : title === 'Heal' ? 'Heal / Clean Up' : title === 'Curves' ? 'Curves & Levels' : title === 'Particles' ? 'Particles (TEM/SEM analysis)' : title),
    rl ? el('button', { class: 'treset', title: rl, onclick: () => resetGroup(A.tab) }, icon('reset', 14), el('span', {}, 'Reset')) : null));
  try { body.append(buildTab(A.tab)); } catch (e) { console.error(e); body.append(el('div', { class: 'hint' }, 'Error: ' + e.message)); }
  body.scrollTop = st;
}

// ---------------------------------------------------------------- menus
function menus() {
  return [
    ['File', [['Open photo…', () => $('fileInput').click(), 'Ctrl+O'], ['Open edit file…', () => $('editInput').click()], ['Save edit file…', D.saveEditFile], '-',
      ['Export…', D.exportDialog, 'Ctrl+E'], ['Batch export…', D.batchDialog], '-', ['Photo info', D.photoInfo]]],
    ['Edit', [['Undo', undo, 'Ctrl+Z'], ['Redo', redo, 'Ctrl+Shift+Z'], '-', ['Copy edits…', D.copyDialog, 'Ctrl+Shift+C'], ['Paste edits', () => D.pasteEdits(), 'Ctrl+Shift+V'], '-',
      ['Snapshots…', D.snapshotsDialog], ['Presets…', D.presetsDialog], '-', ['Reset all edits…', D.resetAll]]],
    ['View', [['Fit to screen', () => setZoom('fit'), '0'], ['Actual size (100%)', () => setZoom('100'), '1'], '-',
      ['Histogram', toggleHist, 'H', () => A.showHist], ['Move & resize histogram', histEdit], ['Reset histogram position', histResetPos], '-', ['Clipping warnings', toggleClip, 'J', () => A.clip], ['Sharp pixels when zoomed in', toggleSharp, null, () => sharpPixels()], ['Night mode (red screen)', toggleNight, 'N', () => A.night], '-', ['Full screen', fullscreen]]],
    ['Tools', [['Create Desktop Shortcut', D.desktopShortcut], ['Install on phone…', D.installDialog], '-', ['Clear saved edits…', D.clearStorage]]],
    ['Help', [['User Manual', () => D.helpDialog('manual')], ['Quick Start', () => D.helpDialog('quick')], ['How It Was Built', () => D.helpDialog('built')], ['Keyboard Shortcuts', () => D.helpDialog('shortcuts')],
      ['Troubleshooting', () => D.helpDialog('trouble')], ['Limitations', () => D.helpDialog('limits')], ['Privacy & Safety', () => D.helpDialog('privacy')], ['Python Packages Check', D.packagesDialog], '-', ['About Photo Studio', () => D.helpDialog('about')]]],
  ];
}
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const keyLabel = (k) => isMac ? k.replace('Ctrl+', '⌘').replace('Shift+', '⇧') : k;
function buildMenus() {
  const bar = $('menubar');
  let open = null;
  const close = () => { open?.remove(); open = null; for (const b of bar.children) b.classList.remove('on'); };
  for (const [name, items] of menus()) {
    const b = el('button', { class: 'mbtn' }, name);
    b.onclick = (e) => {
      e.stopPropagation();
      const was = b.classList.contains('on'); close(); if (was) return;
      b.classList.add('on');
      const dd = el('div', { class: 'dropdown' });
      for (const it of menus().find((m) => m[0] === name)[1]) {
        if (it === '-') { dd.append(el('div', { class: 'sep' })); continue; }
        const [label, fn, key, check] = it;
        dd.append(el('button', { class: 'mitem', onclick: () => { close(); fn(); } }, el('span', { class: 'mchk' }, check && check() ? '✓' : ''), el('span', { class: 'mlabel' }, label), key ? el('span', { class: 'key' }, keyLabel(key)) : null));
      }
      const r = b.getBoundingClientRect();
      dd.style.left = r.left + 'px'; dd.style.top = r.bottom + 2 + 'px';
      document.body.append(dd); open = dd;
    };
    b.onmouseenter = () => { if (open && !b.classList.contains('on')) b.click(); };
    bar.append(b);
  }
  document.addEventListener('click', close);
}
function phoneMenu() {
  const wrap = el('div', { class: 'pmenu' });
  const m = modal('Photo Studio', wrap);
  for (const [name, items] of menus()) {
    wrap.append(el('div', { class: 'msec' }, name));
    const g = el('div', { class: 'mgroup' });
    for (const it of items) {
      if (it === '-') continue;
      const [label, fn, , check] = it;
      g.append(el('button', { class: 'mitem', onclick: () => { m.close(); fn(); } }, el('span', { class: 'mlabel' }, label), check ? el('span', { class: 'mchk' }, check() ? '✓' : '') : null));
    }
    wrap.append(g);
  }
  wrap.append(el('div', { class: 'small muted center' }, 'Version ' + APP_VERSION));
}
function toggleHist() { A.showHist = !A.showHist; localStorage.setItem('ps.hist', A.showHist ? '1' : '0'); $('hist').classList.toggle('hidden', !A.showHist); requestRender(); }
function toggleSharp() { const on = !sharpPixels(); localStorage.setItem('ps.sharpPixels', on ? 'on' : 'off'); requestRender(); toast(on ? 'Zoomed in, each pixel shows as a sharp square (like ImageJ)' : 'Zoomed in, pixels are smoothed (like a photo editor)'); }
function toggleClip() { A.clip = !A.clip; requestRender(); toast(A.clip ? 'Clipping warnings on: red = pure white, blue = pure black' : 'Clipping warnings off'); }
function toggleNight() { A.night = !A.night; document.body.classList.toggle('night', A.night); requestRender(); }
function fullscreen() { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); }

// ---------------------------------------------------------------- histogram widget
// Stays in its default corner unless moved with View › Move & resize histogram.
// Panning/zooming the photo never moves it.
function histBox() { try { return JSON.parse(localStorage.getItem('ps.histbox')) || null; } catch { return null; } }
function placeHist() {
  const hb = $('hist'), b = histBox(), vp = $('viewport');
  if (!b) { hb.style.left = hb.style.top = hb.style.width = hb.style.height = ''; return; }
  const W = vp.clientWidth, H = vp.clientHeight;
  const w = Math.min(Math.max(110, b.w), W - 8), h = Math.min(Math.max(44, b.h), H - 8);
  hb.style.width = w + 'px'; hb.style.height = h + 'px';
  hb.style.left = Math.min(Math.max(4, b.x * W), W - w - 4) + 'px';
  hb.style.top = Math.min(Math.max(4, b.y * H), H - h - 4) + 'px';
}
function saveHistBox() {
  const hb = $('hist'), vp = $('viewport');
  localStorage.setItem('ps.histbox', JSON.stringify({ x: hb.offsetLeft / vp.clientWidth, y: hb.offsetTop / vp.clientHeight, w: hb.offsetWidth, h: hb.offsetHeight }));
}
function histResetPos() { localStorage.removeItem('ps.histbox'); placeHist(); if (A.histData) drawHist(A.histData); toast('Histogram back in its default place'); }
function histEdit() {
  const hb = $('hist');
  if (!A.showHist) toggleHist();
  if (hb.classList.contains('editing')) return;
  hb.classList.add('editing');
  const grip = el('i', { class: 'hgrip', title: 'Drag to resize' });
  const done = el('button', { class: 'hdone' }, 'Done');
  hb.append(grip, done);
  toast('Drag the histogram to move it, drag the corner to resize. Tap Done when finished.', 4000);
  let mode = null, x0 = 0, y0 = 0, l0 = 0, t0 = 0, w0 = 0, h0 = 0;
  const down = (e) => {
    if (e.target === done) return;
    e.preventDefault(); e.stopPropagation();
    mode = e.target === grip ? 'size' : 'move';
    x0 = e.clientX; y0 = e.clientY; l0 = hb.offsetLeft; t0 = hb.offsetTop; w0 = hb.offsetWidth; h0 = hb.offsetHeight;
    hb.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (!mode) return;
    const vp = $('viewport'), W = vp.clientWidth, H = vp.clientHeight, dx = e.clientX - x0, dy = e.clientY - y0;
    if (mode === 'move') {
      hb.style.left = Math.min(Math.max(4, l0 + dx), W - w0 - 4) + 'px';
      hb.style.top = Math.min(Math.max(4, t0 + dy), H - h0 - 4) + 'px';
    } else {
      hb.style.width = Math.min(Math.max(110, w0 + dx), W - l0 - 4) + 'px';
      hb.style.height = Math.min(Math.max(44, h0 + dy), H - t0 - 4) + 'px';
      if (A.histData) drawHist(A.histData);
    }
  };
  const up = () => { if (mode) { mode = null; saveHistBox(); } };
  hb.addEventListener('pointerdown', down); hb.addEventListener('pointermove', move);
  hb.addEventListener('pointerup', up); hb.addEventListener('pointercancel', up);
  done.onclick = (e) => {
    e.stopPropagation();
    saveHistBox(); hb.classList.remove('editing'); grip.remove(); done.remove();
    hb.removeEventListener('pointerdown', down); hb.removeEventListener('pointermove', move);
    hb.removeEventListener('pointerup', up); hb.removeEventListener('pointercancel', up);
  };
}
function drawHist(h) {
  const c = $('histcv'); if (!A.showHist) return;
  const hb = $('hist');
  const w = hb.clientWidth || 180, hh = hb.clientHeight || 72, k = devicePixelRatio;
  c.style.width = w + 'px'; c.style.height = hh + 'px';
  c.width = w * k; c.height = hh * k;
  const g = c.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, w, hh);
  let mx = 0; for (const a of [h.R, h.G, h.B]) for (let i = 2; i < 254; i++) mx = Math.max(mx, a[i]);
  g.globalCompositeOperation = 'lighter';
  for (const [a, col] of [[h.R, 'rgba(255,60,60,0.75)'], [h.G, 'rgba(60,220,60,0.75)'], [h.B, 'rgba(60,120,255,0.75)']]) {
    g.fillStyle = col; g.beginPath(); g.moveTo(0, hh);
    for (let i = 0; i < 256; i++) g.lineTo(i / 255 * w, hh - Math.min(1, a[i] / (mx || 1)) * (hh - 2));
    g.lineTo(w, hh); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  const hiClip = h.L[255] / h.n > 0.002, loClip = h.L[0] / h.n > 0.002;
  $('clipLo').classList.toggle('on', loClip); $('clipHi').classList.toggle('on', hiClip);
}

// ---------------------------------------------------------------- files
function bindFiles() {
  const fi = $('fileInput');
  fi.onchange = () => { const f = fi.files[0]; fi.value = ''; if (f) { if (/\.json$/i.test(f.name)) D.loadEditFile(f); else openImage(f); } };
  const ei = $('editInput');
  ei.onchange = () => { const f = ei.files[0]; ei.value = ''; if (f) D.loadEditFile(f); };
  const vp = $('viewport');
  ['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); vp.classList.add('drop'); }));
  ['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' || e.target === document.documentElement) vp.classList.remove('drop'); }));
  document.addEventListener('drop', (e) => {
    vp.classList.remove('drop');
    const f = e.dataTransfer?.files?.[0]; if (!f) return;
    if (/\.json$/i.test(f.name)) D.loadEditFile(f); else openImage(f);
  });
  if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { if (p.files?.length) openImage(await p.files[0].getFile()); });
}

// ---------------------------------------------------------------- keyboard
function bindKeys() {
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 'o') { e.preventDefault(); $('fileInput').click(); }
    else if (mod && k === 'e') { e.preventDefault(); D.exportDialog(); }
    else if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (mod && e.shiftKey && k === 'c') { e.preventDefault(); D.copyDialog(); }
    else if (mod && e.shiftKey && k === 'v') { e.preventDefault(); D.pasteEdits(); }
    else if (mod) return;
    else if (k === '\\' && !e.repeat) { A.compare = true; requestRender(); }
    else if (k === '0') setZoom('fit');
    else if (k === '1') setZoom('100');
    else if (k === '=' || k === '+') setZoom(1.25);
    else if (k === '-') setZoom(0.8);
    else if (k === 'h') toggleHist();
    else if (k === 'j') toggleClip();
    else if (k === 'n') toggleNight();
    else if (k === 'a' && A.img) toggleAuto();
    else if (k === '[' || k === ']') {
      const f = k === '[' ? 0.85 : 1.18;
      if (A.tab === 'heal') { A.heal.size = Math.max(4, Math.min(300, Math.round(A.heal.size * f))); toast('Heal size ' + A.heal.size); }
      else { A.brush.size = Math.max(4, Math.min(400, Math.round(A.brush.size * f))); emit('overlay'); }
      emit('refresh');
    } else if (k === 'delete' || k === 'backspace') {
      if (A.tab === 'heal' && A.selSpot != null) { import('./panels.js').then((p) => { const old = A.S.heal.splice(A.selSpot, 1); A.selSpot = null; p.syncHeal(old); emit('refresh'); }); }
      else if (A.tab === 'masks' && A.selMask) import('./panels.js').then((p) => p.deleteMask(A.selMask));
    } else if (k === 'escape') { const mc = document.querySelector('#modal.show .m-head .iconbtn'); if (mc) { mc.click(); return; } A.tool = null; emit('refresh'); requestRender(); }
  });
  document.addEventListener('keyup', (e) => { if (e.key === '\\') { A.compare = false; requestRender(); } });
}

// ---------------------------------------------------------------- desktop & install
async function detectDesktop() {
  if (!/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return;
  try {
    const r = await fetch('api/env', { cache: 'no-store' });
    if (r.ok) {
      A.isDesktopApp = true;
      setInterval(() => fetch('api/ping', { method: 'POST', cache: 'no-store' }).catch(() => {}), 5000);
      window.addEventListener('pagehide', () => navigator.sendBeacon?.('api/bye'));
    }
  } catch {}
}
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname) && !/[?&]sw\b/.test(location.search)) return; // desktop launcher serves the files directly
  const hadController = !!navigator.serviceWorker.controller;
  // A new version took over: reload right away if no photo is open, otherwise offer it.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    if (!A.img) { location.reload(); return; }
    toast('Photo Studio was updated. It will use the new version the next time you open it (your edits are saved).', 7000);
  });
  // updateViaCache 'none': always fetch sw.js itself fresh, never from the browser's cache
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    reg.update().catch(() => {});
    // check again whenever the app comes back to the foreground (phones keep web apps open for days)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    return navigator.serviceWorker.ready;
  }).then(() => {
    // RAW decoding needs cross-origin isolation, which the service worker provides after one reload
    if (!self.crossOriginIsolated && !sessionStorage.getItem('ps.coi')) { sessionStorage.setItem('ps.coi', '1'); if (!A.img) location.reload(); }
  }).catch((e) => console.warn('SW failed', e));
}

void commit;
start();
