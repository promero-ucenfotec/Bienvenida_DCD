// Presentaciones HTML: se cargan en un marco aislado (sin acceso a los datos de TeachDeck)
// y se les inyecta un puente para avanzar, retroceder y saber en qué diapositiva van.

// Corre dentro de la presentación. Entiende decks con un objeto global `deck` (como los de
// diapositivas con pasos), Reveal.js y, en último caso, cualquier deck que avance con las flechas.
const BRIDGE = `<script>(function(){
if (window.__td) return; window.__td = 1;
var passing = false, wl = false, sx = 0;
var NEXT = ['ArrowRight','ArrowDown',' ','PageDown','Enter'], PREV = ['ArrowLeft','ArrowUp','PageUp','Backspace'];
function send(m){ m.td = 1; parent.postMessage(m, '*'); }
function api(){ try { if (typeof deck !== 'undefined' && deck && deck.slides && typeof deck.show === 'function') return deck; } catch(e){} return null; }
function rv(){ return window.Reveal && window.Reveal.getIndices ? window.Reveal : null; }
function info(){
  var d = api();
  if (d) return { i: d.current || 0, n: d.slides.length, step: d.step || 0, first: !(d.step > 0), last: !((d.step || 0) < (d.maxStep || 0)), known: 1 };
  var r = rv();
  if (r) { var f = r.availableFragments ? r.availableFragments() : {}, x = r.getIndices(); return { i: x.h, n: r.getHorizontalSlides ? r.getHorizontalSlides().length : 1, step: x.f == null ? 0 : x.f + 1, first: !f.prev, last: !f.next, known: 1 }; }
  var s = document.querySelectorAll('.slide'), i = 0;
  for (var k = 0; k < s.length; k++) { var c = s[k].classList; if (c.contains('active') || c.contains('present') || c.contains('current')) { i = k; break; } }
  return { i: i, n: Math.max(1, s.length), step: 0, first: true, last: true, known: 0 };
}
function key(k){ passing = true; try { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true })); } finally { passing = false; } }
function frame(){ return new Promise(function(r){ requestAnimationFrame(function(){ r(); }); }); }
async function until(fn, ms){ var t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await frame(); } return false; }
async function move(dir){
  var b = JSON.stringify(info()), d = api(), r = rv();
  if (d) dir > 0 ? d.next() : d.prev(); else if (r) dir > 0 ? r.next() : r.prev(); else key(dir > 0 ? 'ArrowRight' : 'ArrowLeft');
  await until(function(){ return JSON.stringify(info()) !== b; }, 700);
}
async function go(i, step){
  var n = info().n; i = Math.max(0, Math.min(+i || 0, n - 1));
  var d = api(), r = rv();
  if (d) {
    d.show(i); await until(function(){ return d.current === i; }, 1500);
    var st = step === 'end' ? (d.maxStep || 0) : Math.min(+step || 0, d.maxStep || 0);
    if ((d.step || 0) !== st) { d.step = st; d.paint(); }
    return;
  }
  if (r) { r.slide(i, 0, step === 'end' ? 999 : (+step || 0) - 1); return; }
  var g = 0;
  while (info().i < i && g++ < 400) { key('ArrowRight'); await frame(); await frame(); }
  g = 0;
  while (info().i > i && g++ < 400) { key('ArrowLeft'); await frame(); await frame(); }
}
// La navegación propia del deck se desvía a TeachDeck, que decide cuándo pasar a una actividad.
window.addEventListener('keydown', function(e){
  if (passing || (e.target && e.target.isContentEditable)) return;
  var k = e.key, f = NEXT.indexOf(k) >= 0, b = PREV.indexOf(k) >= 0;
  if (f || b || k === 'Home' || k === 'End') { e.preventDefault(); e.stopImmediatePropagation(); if (f || b) send({ type: 'nav', dir: f ? 1 : -1 }); }
  else if (k === 'f' || k === 'F') send({ type: 'key', key: 'f' });
}, true);
window.addEventListener('wheel', function(e){
  e.stopImmediatePropagation();
  if (wl || Math.abs(e.deltaY) < 30) return;
  wl = true; setTimeout(function(){ wl = false; }, 700);
  send({ type: 'nav', dir: e.deltaY > 0 ? 1 : -1 });
}, { capture: true, passive: true });
window.addEventListener('touchstart', function(e){ e.stopImmediatePropagation(); sx = e.touches[0].clientX; }, { capture: true, passive: true });
window.addEventListener('touchend', function(e){ e.stopImmediatePropagation(); var dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) send({ type: 'nav', dir: dx < 0 ? 1 : -1 }); }, true);
window.addEventListener('message', async function(e){
  var m = e.data; if (!m || !m.td || !m.cmd) return;
  try { if (m.cmd === 'next') await move(1); else if (m.cmd === 'prev') await move(-1); else if (m.cmd === 'go') await go(m.i, m.step); else if (m.cmd === 'resize') fit(); } catch(x){}
  send({ type: 'reply', id: m.id, info: info() });
});
// Avanzar muy rápido interrumpe las transiciones animadas del deck; ese aviso no afecta la presentación.
window.addEventListener('unhandledrejection', function(e){ var r = e.reason; if (r && /transition/i.test(r.message || String(r))) e.preventDefault(); });
// Si el marco se cargó oculto o sin tamaño, el deck calcula su escala en cero: se le avisa cada vez que cambia.
function fit(){ window.dispatchEvent(new Event('resize')); }
try { new ResizeObserver(function(){ fit(); }).observe(document.documentElement); } catch(x){}
function ready(){ fit(); setTimeout(function(){ fit(); send({ type: 'ready', info: info() }); }, 60); }
if (document.readyState === 'complete') ready(); else window.addEventListener('load', ready);
})();<\/script>`;

const urls = new Map();
// Descarga el HTML una vez por archivo y lo deja listo como documento local con el puente.
export function deckUrl(src) {
  if (!urls.has(src)) {
    const p = (async () => {
      const res = await fetch(src);
      if (!res.ok) throw new Error('No se pudo descargar la presentación.');
      let html = await res.text();
      const at = html.toLowerCase().lastIndexOf('</body>');
      html = at >= 0 ? html.slice(0, at) + BRIDGE + html.slice(at) : html + BRIDGE;
      return URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    })();
    p.catch(() => urls.delete(src));
    urls.set(src, p);
  }
  return urls.get(src);
}

const frames = new Set();
window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || !m.td) return;
  for (const f of frames) if (f.el.contentWindow === e.source) f.receive(m);
});

// Un marco por archivo. Mover un iframe en la página lo recarga, así que se crea una vez y solo se muestra u oculta.
export class DeckFrame {
  constructor(src, { onNav, onKey, onInfo } = {}) {
    this.src = src; this.info = null; this.ready = false; this.waits = new Map(); this.seq = 0; this.target = '';
    this.onNav = onNav; this.onKey = onKey; this.onInfo = onInfo;
    this.el = document.createElement('iframe');
    this.el.className = 'deck-frame';
    this.el.title = 'Presentación HTML';
    this.el.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
    this.el.setAttribute('allow', 'autoplay; fullscreen');
    frames.add(this);
    this.loaded = deckUrl(src).then((u) => { this.el.src = u; });
    this.loaded.catch(() => { this.failed = true; this.onInfo?.(null); });
  }
  receive(m) {
    if (m.info) this.info = m.info;
    if (m.type === 'ready') { this.ready = true; this.target = ''; this.onInfo?.(m.info); }
    else if (m.type === 'reply') { const w = this.waits.get(m.id); if (w) { this.waits.delete(m.id); w(m.info); } this.onInfo?.(m.info); }
    else if (m.type === 'nav') this.onNav?.(m.dir);
    else if (m.type === 'key') this.onKey?.(m.key);
  }
  cmd(cmd, args = {}) {
    if (!this.ready) return Promise.resolve(this.info);
    const id = ++this.seq;
    return new Promise((res) => {
      this.waits.set(id, res);
      setTimeout(() => { if (this.waits.delete(id)) res(this.info); }, 2500);
      this.el.contentWindow?.postMessage({ td: 1, id, cmd, ...args }, '*');
    });
  }
  // Avisa al deck que vuelva a medir su espacio (al mostrarse después de estar oculto).
  show(on) { const was = this.el.classList.contains('on'); this.el.classList.toggle('on', on); if (on && !was) { this.cmd('resize'); setTimeout(() => this.cmd('resize'), 300); } }
  // Lleva el deck a una diapositiva sin repetir la orden si ya se pidió.
  goto(i, step = 0) {
    const k = JSON.stringify([i, step]);
    if (!this.ready || k === this.target) return;
    this.target = k;
    return this.cmd('go', { i, step });
  }
  destroy() { frames.delete(this); this.el.remove(); }
}

// Rango de diapositivas (base 0) que cubre un elemento de la presentación.
export function rangeOf(item, n) {
  const d = item.data || {}, total = n || d.n || 9999;
  const from = Math.max(0, Math.min((d.from || 1) - 1, total - 1));
  const to = Math.max(from, Math.min((d.to || total) - 1, total - 1));
  return { from, to };
}

// Versión imprimible de una presentación HTML: todas las diapositivas en su estado final, una por página.
const PRINT = `<style>
@page { size: 1920px 1080px; margin: 0; }
html.td-print, html.td-print body { overflow: visible !important; height: auto !important; width: auto !important; }
html.td-print .deck-viewport { position: static !important; overflow: visible !important; inset: auto !important; }
html.td-print .deck-stage { position: static !important; transform: none !important; width: 1920px !important; height: auto !important; overflow: visible !important; }
html.td-print .slide { position: relative !important; inset: auto !important; visibility: visible !important; opacity: 1 !important; pointer-events: none !important; width: 1920px !important; height: 1080px !important; overflow: hidden !important; break-after: page; page-break-after: always; }
html.td-print .progress, html.td-print #progress, html.td-print .edit-hotzone, html.td-print .edit-toggle, html.td-print .deck-controls { display: none !important; }
#td-bar { position: fixed; z-index: 99999; left: 0; right: 0; top: 0; display: flex; gap: 12px; align-items: center; justify-content: center; flex-wrap: wrap; padding: 12px 16px; background: #17143a; color: #fff; font: 600 15px/1.35 system-ui, sans-serif; text-align: center; }
#td-bar button { font: 700 15px system-ui, sans-serif; border: 0; border-radius: 10px; padding: 10px 16px; background: #fff; color: #17143a; }
@media screen { html.td-print body { zoom: var(--td-zoom, .2); padding-top: calc(90px / var(--td-zoom, .2)); background: #e9e6f6 !important; } html.td-print .slide { margin: 0 auto 40px; box-shadow: 0 10px 40px rgb(0 0 0 / .25); } }
@media print { #td-bar { display: none !important; } }
</style>
<script>
window.addEventListener('load', function () {
  setTimeout(function () {
    try { if (typeof deck !== 'undefined' && deck && deck.slides) { Array.prototype.forEach.call(deck.slides, function (s, i) { var m = 0; s.querySelectorAll('[data-step]').forEach(function (e) { m = Math.max(m, +e.dataset.step || 0); }); deck.current = i; deck.step = m; deck.maxStep = m; try { deck.paint(); } catch (e) {} }); } } catch (e) {}
    document.querySelectorAll('[data-step]').forEach(function (e) { e.classList.add('on'); });
    document.querySelectorAll('.slide').forEach(function (s) { s.classList.add('active', 'visible', 'present'); });
    // Muchas presentaciones traen reglas de impresión que cambian el acomodo; se fija el que cada diapositiva tiene en pantalla.
    document.querySelectorAll('.slide').forEach(function (s) { s.style.setProperty('display', getComputedStyle(s).display, 'important'); });
    document.documentElement.classList.add('td-print');
    var fit = function () { document.documentElement.style.setProperty('--td-zoom', Math.min(1, (innerWidth - 24) / 1920)); }; fit(); addEventListener('resize', fit);
    var bar = document.createElement('div'); bar.id = 'td-bar';
    bar.innerHTML = '<span>Para guardar el archivo, elegí «Guardar como PDF» en la ventana de impresión.</span><button type="button">Guardar en PDF</button>';
    bar.querySelector('button').onclick = function () { window.print(); };
    document.body.appendChild(bar);
    setTimeout(function () { window.print(); }, 2600);
  }, 300);
});
<\/script>`;
// Abre la versión imprimible en una pestaña nueva; la pestaña se abre en el mismo clic para que el navegador no la bloquee.
export async function printDeck(src, title) {
  const w = window.open('', '_blank');
  try {
    const res = await fetch(src); if (!res.ok) throw new Error('descarga');
    let html = await res.text();
    const at = html.toLowerCase().lastIndexOf('</body>');
    html = at >= 0 ? html.slice(0, at) + PRINT + html.slice(at) : html + PRINT;
    if (title) html = html.replace(/<title>[^<]*<\/title>/i, '<title>' + title.replace(/[<&]/g, '') + '</title>');
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    if (w) w.location.href = url; else location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) { w?.close(); throw e; }
}

/* ---- Conversión a PDF: se hace una vez en el editor y el archivo queda guardado para los participantes */
const loadScript = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.append(s); });
const EXPORT = `<style>*, *::before, *::after { transition: none !important; animation-duration: 0s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; }</style>
<script>
window.addEventListener('load', function () {
  setTimeout(async function () {
    var say = function (m) { m.tdx = 1; parent.postMessage(m, '*'); };
    try {
      try { if (typeof deck !== 'undefined' && deck && deck.slides) { Array.prototype.forEach.call(deck.slides, function (s, i) { var m = 0; s.querySelectorAll('[data-step]').forEach(function (e) { m = Math.max(m, +e.dataset.step || 0); }); deck.current = i; deck.step = m; deck.maxStep = m; try { deck.paint(); } catch (e) {} }); } } catch (e) {}
      document.querySelectorAll('[data-step]').forEach(function (e) { e.classList.add('on'); });
      var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
      if (!slides.length) return say({ type: 'error', msg: 'La presentación no tiene diapositivas con la clase slide.' });
      slides.forEach(function (s) { s.classList.add('active', 'visible', 'present'); });
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await new Promise(function (r) { setTimeout(r, 400); });
      var fonts = await htmlToImage.getFontEmbedCSS(slides[0]);
      say({ type: 'start', n: slides.length });
      for (var i = 0; i < slides.length; i++) {
        var s = slides[i], bg = getComputedStyle(s).backgroundColor;
        var url = await htmlToImage.toJpeg(s, { quality: 0.86, width: 1920, height: 1080, canvasWidth: 1920, canvasHeight: 1080, pixelRatio: 1, fontEmbedCSS: fonts, backgroundColor: bg === 'rgba(0, 0, 0, 0)' ? '#ffffff' : bg, style: { position: 'relative', inset: 'auto', left: '0', top: '0', transform: 'none', margin: '0' } });
        say({ type: 'page', i: i, url: url });
      }
      say({ type: 'done' });
    } catch (e) { say({ type: 'error', msg: String((e && e.message) || e) }); }
  }, 300);
});
<\/script>`;
export async function exportDeckPdf(src, onProgress) {
  const pages = await exportDeckImages(src, onProgress);
  const doc = new window.jspdf.jsPDF({ unit: 'pt', format: [1440, 810], orientation: 'l', compress: true });
  pages.forEach((url, i) => { if (i) doc.addPage([1440, 810], 'l'); doc.addImage(url, 'JPEG', 0, 0, 1440, 810); });
  return doc.output('blob');
}
// Devuelve cada diapositiva de la presentación HTML como imagen JPEG (1920 × 1080), en su estado final.
export async function exportDeckImages(src, onProgress) {
  const [lib, html] = await Promise.all([
    fetch(new URL('../vendor/html-to-image.js', import.meta.url)).then((r) => r.text()),
    fetch(src).then((r) => { if (!r.ok) throw new Error('No se pudo descargar la presentación.'); return r.text(); }),
    window.jspdf ? null : loadScript(new URL('../vendor/jspdf.umd.min.js', import.meta.url).href),
  ]);
  const inject = '<script>' + lib.replace(/<\/script/gi, '<\\/script') + '<\/script>' + EXPORT;
  const at = html.toLowerCase().lastIndexOf('</body>');
  const url = URL.createObjectURL(new Blob([at >= 0 ? html.slice(0, at) + inject + html.slice(at) : html + inject], { type: 'text/html' }));
  // El marco se mantiene dentro de la ventana (casi transparente) para que el navegador no lo pause.
  const fr = document.createElement('iframe');
  fr.setAttribute('sandbox', 'allow-scripts');
  fr.setAttribute('aria-hidden', 'true');
  Object.assign(fr.style, { position: 'fixed', left: '0', bottom: '0', width: '1920px', height: '1080px', border: '0', transform: 'scale(.05)', transformOrigin: '0 100%', opacity: '0.01', pointerEvents: 'none', zIndex: '9999' });
  fr.src = url; document.body.append(fr);
  try {
    return await new Promise((resolve, reject) => {
      const pages = []; let n = 0, timer;
      const arm = () => { clearTimeout(timer); timer = setTimeout(() => { cleanup(); reject(new Error('La conversión tardó demasiado.')); }, 60000); };
      const cleanup = () => { clearTimeout(timer); removeEventListener('message', on); };
      const on = (e) => {
        if (e.source !== fr.contentWindow || !e.data?.tdx) return;
        const m = e.data; arm();
        if (m.type === 'start') { n = m.n; onProgress?.(0, n); }
        else if (m.type === 'page') {
          pages.push(m.url); onProgress?.(pages.length, n);
        } else if (m.type === 'done') { cleanup(); pages.length ? resolve(pages) : reject(new Error('Sin diapositivas.')); }
        else if (m.type === 'error') { cleanup(); reject(new Error(m.msg)); }
      };
      addEventListener('message', on); arm();
    });
  } finally { fr.remove(); URL.revokeObjectURL(url); }
}

// Descarga un archivo con el nombre indicado, también en celulares.
export async function saveFile(src, filename, type) {
  const blob = await fetch(src).then((r) => { if (!r.ok) throw new Error('descarga'); return r.blob(); });
  saveBlob(type ? new Blob([blob], { type }) : blob, filename);
}
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
