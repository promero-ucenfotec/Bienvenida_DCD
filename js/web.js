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
