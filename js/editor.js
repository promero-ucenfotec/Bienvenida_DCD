// Editor de presentaciones. Cada cambio se guarda solo y se refleja en los demás administradores.
import { store, uuid } from './store.js';
import { h, put, icon, toast, sortable, confirmBox, stable } from './ui.js';
import { TYPES, ACTIVITY_TYPES, editorForm, stage, player, problem, titleOf, isContent } from './activities.js';
import { DeckFrame, rangeOf, exportDeckPdf } from './web.js';

const isHtml = (f) => /\.html?$/i.test(f.name) || f.type === 'text/html';

const canvasBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
async function exportCanvas(src, w, hh) {
  const big = document.createElement('canvas'); big.width = w; big.height = hh;
  big.getContext('2d').drawImage(src, 0, 0, w, hh);
  let blob = await canvasBlob(big, 'image/webp', 0.82);
  if (!blob || blob.type !== 'image/webp') blob = await canvasBlob(big, 'image/jpeg', 0.84);
  const th = document.createElement('canvas'); th.width = 320; th.height = Math.round(320 * hh / w);
  th.getContext('2d').drawImage(src, 0, 0, th.width, th.height);
  return { blob, thumb: th.toDataURL('image/jpeg', 0.6), w, h: hh };
}
const fit = (w, hh, max = 1600) => { const k = Math.min(1, max / w); return [Math.round(w * k), Math.round(hh * k)]; };

async function* pagesOf(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdfjs = await import('../vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, 1600 / base.width) });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      yield { total: doc.numPages, n, out: await exportCanvas(c, c.width, c.height) };
    }
  } else {
    const img = await createImageBitmap(file), [w, hh] = fit(img.width, img.height);
    yield { total: 1, n: 1, out: await exportCanvas(img, w, hh) };
  }
}

export async function editor(root, pid) {
  let pres = await store.getPresentation(pid).catch(() => null);
  if (!pres) { root.append(h('main.center-page', h('div.card.narrow', h('h2', 'No encontramos esta presentación'), h('a.btn.primary.block', { href: '#/admin' }, 'Volver a mis presentaciones')))); return; }
  let items = await store.getItems(pid), selId = items[0]?.id || null, view = 'screen';
  const pending = new Map(), decks = new Map();

  const status = h('span.save-state', 'Guardado');
  const setStatus = () => { status.textContent = pending.size ? 'Guardando…' : 'Guardado'; status.classList.toggle('busy', !!pending.size); };
  const flush = async (id) => {
    const it = items.find((i) => i.id === id); pending.delete(id);
    try { if (it) await store.saveItem(it); } catch { toast('No se pudo guardar. Revisá la conexión.', 'err'); }
    setStatus();
  };
  const touch = (it, now) => { clearTimeout(pending.get(it.id)); pending.set(it.id, setTimeout(() => flush(it.id), now ? 0 : 400)); setStatus(); };
  const sel = () => items.find((i) => i.id === selId);
  const sort = () => items.sort((a, b) => a.pos - b.pos);
  const posAfter = (id, n = 1) => {
    sort(); const i = items.findIndex((x) => x.id === id);
    const a = i < 0 ? (items.at(-1)?.pos || 0) : items[i].pos, b = i < 0 || i === items.length - 1 ? a + n + 1 : items[i + 1].pos;
    return [...Array(n)].map((_, k) => a + ((b - a) * (k + 1)) / (n + 1));
  };

  /* ---- estructura */
  const titleIn = h('input.title-in', { value: pres.title, 'aria-label': 'Título de la presentación', placeholder: 'Presentación sin título' });
  let tt; titleIn.addEventListener('input', () => { clearTimeout(tt); tt = setTimeout(() => store.updatePresentation(pid, { title: titleIn.value.trim() || 'Presentación sin título' }).catch(() => {}), 500); });
  const fileIn = h('input', { type: 'file', accept: '.pdf,application/pdf,.html,.htm,text/html,image/*', multiple: true, hidden: true, onchange: (e) => { importFiles([...e.target.files]); e.target.value = ''; } });
  const film = h('div.film-list'), canvas = h('section.ed-canvas'), side = h('aside.ed-side');
  const menu = h('div.add-menu', { hidden: true }, ACTIVITY_TYPES.map((t) => h('button', { type: 'button', onclick: () => { menu.hidden = true; addActivity(t); } },
    h('span.add-ic', { class: 't-' + t }, icon(TYPES[t].icon, 20)), h('span', h('b', TYPES[t].label), h('small', TYPES[t].hint)))));
  // El menú flota junto al botón que lo abrió: el inferior o el «+» entre dos elementos.
  const openMenu = (anchor, beside) => {
    if (!menu.hidden && menu.dataset.from === (beside ? 'in' : 'end')) { menu.hidden = true; return; }
    menu.hidden = false; menu.dataset.from = beside ? 'in' : 'end';
    const r = anchor.getBoundingClientRect(), mh = menu.offsetHeight, mw = menu.offsetWidth;
    const top = beside ? r.top - 40 : r.top - mh - 6, left = beside ? r.right + 10 : r.left;
    menu.style.top = Math.max(8, Math.min(top, innerHeight - mh - 8)) + 'px'; menu.style.left = Math.max(8, Math.min(left, innerWidth - mw - 8)) + 'px';
  };
  const addBtn = h('button.btn.soft.block', { type: 'button', 'aria-haspopup': 'true', onclick: (e) => { e.stopPropagation(); openMenu(e.currentTarget, false); } }, icon('plus', 18), 'Agregar actividad');
  const shell = h('div.editor',
    h('header.ed-top',
      h('a.icon-btn', { href: '#/admin', title: 'Mis presentaciones' }, icon('back')),
      titleIn, status,
      h('button.btn.ghost', { type: 'button', onclick: () => fileIn.click() }, icon('upload', 18), 'Subir PDF o HTML'),
      h('button.btn.primary', { type: 'button', onclick: present }, icon('play', 16), 'Presentar')),
    h('nav.ed-film', film, h('div.film-add', addBtn)), menu,
    canvas, side, fileIn);
  root.append(shell);
  const closeMenu = () => { menu.hidden = true; };
  document.addEventListener('click', closeMenu);

  sortable(film, { onDrop: (keys) => {
    const moved = keys.find((k, i) => items[i]?.id !== k) && keys;
    if (!moved) return;
    keys.forEach((k, i) => { const it = items.find((x) => x.id === k); if (it && it.pos !== i + 1) { it.pos = i + 1; touch(it, true); } });
    sort(); drawFilm();
  } });

  // Cada miniatura se reutiliza mientras no cambie; así escribir en una actividad no redibuja toda la columna.
  const filmCache = new Map();
  function drawFilm() {
    const seen = new Set();
    put(film, ...items.map((it, i) => {
      const bad = problem(it), key = stable([i, it.id === selId, it.type, it.thumb ? it.thumb.length + it.thumb.slice(-24) : '', it.type === 'web' ? [rangeLabel(it), titleOf(it)] : [it.data.q, it.data.src], bad]);
      seen.add(it.id);
      const hit = filmCache.get(it.id);
      if (hit && hit.key === key) return it.id === selId ? [hit.el, hit.plus] : hit.el;
      const el = h('div.film-item', { 'data-key': it.id, class: `${it.id === selId ? 'on' : ''} ${it.type === 'slide' ? '' : 'is-act'}`, tabindex: '0', role: 'button', 'aria-label': `${i + 1}. ${titleOf(it)}`,
        onclick: () => select(it.id), onkeydown: (e) => { if (e.key === 'Enter') select(it.id); if (e.key === 'Delete') remove(it); } },
        h('span.film-n', String(i + 1)),
        it.type === 'slide' ? h('span.film-thumb', it.thumb ? h('img', { src: it.thumb, alt: '', draggable: false }) : icon('image'))
          : it.type === 'web' ? h('span.film-thumb.act.t-web', icon('web', 20), h('small', rangeLabel(it)), h('em', titleOf(it)))
          : h('span.film-thumb.act', { class: 't-' + it.type }, icon(TYPES[it.type].icon, 20), h('small', TYPES[it.type].label), h('em', it.data.q || '')),
        bad && h('span.film-warn', { title: bad }, '!'));
      const plus = h('button.film-plus', { type: 'button', title: 'Agregar una actividad después de este elemento', onclick: (e) => { e.stopPropagation(); openMenu(e.currentTarget, true); } }, icon('plus', 14), 'Agregar aquí');
      filmCache.set(it.id, { key, el, plus });
      return it.id === selId ? [el, plus] : el;
    }));
    for (const id of filmCache.keys()) if (!seen.has(id)) filmCache.delete(id);
    film.addEventListener('scroll', closeMenu, { once: true });
  }

  function drawCanvas() {
    const it = sel();
    if (!it) {
      put(canvas, h('div.drop-hero', { onclick: () => fileIn.click(), role: 'button', tabindex: '0' },
        h('div.drop-art', h('span.c0'), h('span.c1'), h('span.c2')),
        h('h2', 'Arrastrá aquí tu presentación en PDF o HTML'),
        h('p', 'Desde PowerPoint: Archivo → Guardar como → PDF, y cada página se convierte en una diapositiva. Una presentación HTML conserva sus animaciones.'),
        h('span.btn.primary', icon('upload', 18), 'Elegir archivo')));
      return;
    }
    const bad = problem(it);
    const tools = h('div.canvas-tools',
      h('span.canvas-kind', icon(TYPES[it.type].icon, 18), TYPES[it.type].label),
      !isContent(it) && h('div.seg', { role: 'tablist' }, [['screen', 'Pantalla'], ['phone', 'Celular']].map(([v, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(view === v), onclick: () => { view = v; drawCanvas(); } }, l))),
      h('span.grow'),
      h('button.icon-btn', { title: 'Duplicar', onclick: () => duplicate(it) }, icon('copy', 18)),
      h('button.icon-btn', { title: 'Eliminar', onclick: () => remove(it) }, icon('trash', 18)));
    if (it.type === 'web') return drawWeb(it, tools);
    let frame;
    if (it.type === 'slide') frame = h('div.frame.slide', h('img', { src: it.data.src, alt: 'Diapositiva' }));
    else if (view === 'phone') frame = h('div.phone', h('div.play.mini', h('header.p-top', h('span.p-name', 'Participante'), h('span.p-score', h('b', '0'), ' pts')), h('div.p-body', h('h2.p-q', it.data.q), bad ? h('p.p-hint', bad) : player(it, { uid: 'vista', submit() {} }).el)));
    else frame = h('div.frame.dark', stage(it, { preview: true }));
    put(canvas, tools, h('div.canvas-area', frame), bad && h('p.canvas-warn', icon('x', 14), `${bad} para que esta actividad aparezca al presentar.`));
  }

  function drawSide() {
    const it = sel();
    // Si el formulario se reconstruye mientras alguien escribe, el cursor vuelve al mismo campo.
    const fields = () => [...side.querySelectorAll('input,textarea,select')];
    const at = fields().indexOf(document.activeElement), caret = at >= 0 ? document.activeElement.selectionStart : null;
    if (at >= 0) queueMicrotask(() => { const f = fields()[at]; if (!f) return; f.focus(); try { if (caret != null) f.setSelectionRange(caret, caret); } catch { /* */ } });
    if (!it) return put(side, h('div.side-empty', h('h3', 'Empezá por el contenido'), h('p', 'Subí un PDF o agregá una actividad. Después podés ordenar todo arrastrando en la columna izquierda.')));
    if (it.type === 'web') return drawWebSide(it);
    if (it.type === 'slide') {
      const pick = h('input', { type: 'file', accept: '.pdf,application/pdf,image/*', hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) replaceSlide(it, f); } });
      return put(side, h('h3', 'Diapositiva'), h('p.muted', 'Las personas la ven en su dispositivo mientras está en pantalla. Arrastrala en la columna izquierda para cambiarla de lugar.'),
        h('button.btn.soft', { type: 'button', onclick: () => pick.click() }, icon('swap', 18), 'Reemplazar diapositiva'), pick,
        h('span.hint', 'Elegí una imagen o un PDF; de un PDF se toma la primera página. La diapositiva conserva su lugar.'));
    }
    put(side, h('h3', TYPES[it.type].label), editorForm(it, (structural) => { touch(it); drawCanvas(); drawFilm(); if (structural) drawSide(); }));
  }
  const drawAll = () => { drawFilm(); drawCanvas(); drawSide(); };
  function select(id) { selId = id; drawAll(); }

  /* ---- acciones */
  function addActivity(type) {
    const it = { id: uuid(), presentation_id: pid, pos: posAfter(selId)[0], type, data: TYPES[type].make(), thumb: null };
    items.push(it); sort(); touch(it, true); view = 'screen'; select(it.id);
    side.querySelector('textarea,input')?.focus();
  }
  function duplicate(src) {
    const it = { ...JSON.parse(JSON.stringify(src)), id: uuid(), pos: posAfter(src.id)[0] };
    items.push(it); sort(); touch(it, true); select(it.id);
  }
  async function remove(it) {
    if (!(await confirmBox('¿Eliminar este elemento?', it.type === 'slide' ? 'La diapositiva se quita de la presentación.' : it.type === 'web' ? 'Este bloque de la presentación HTML se quita; los demás bloques del mismo archivo se conservan.' : 'La actividad y su configuración se pierden.'))) return;
    const i = items.indexOf(it); items.splice(i, 1); clearTimeout(pending.get(it.id)); pending.delete(it.id);
    store.deleteItem(it.id).catch(() => toast('No se pudo eliminar.', 'err'));
    select(items[Math.min(i, items.length - 1)]?.id || null);
  }
  async function replaceSlide(it, file) {
    const note = toast('Reemplazando diapositiva…'); note.classList.add('sticky');
    try {
      const { value } = await pagesOf(file).next();
      const src = await store.uploadImage(pid, value.out.blob);
      it.data = { ...it.data, src, w: value.out.w, h: value.out.h }; it.thumb = value.out.thumb;
      await store.saveItem(it); drawFilm(); drawCanvas(); toast('Diapositiva reemplazada', 'ok');
    } catch (e) { console.error(e); toast('No se pudo leer el archivo. Probá con una imagen o un PDF.', 'err'); }
    note.remove();
  }
  async function importFiles(files) {
    const ppt = files.find((f) => /\.pptx?$/i.test(f.name));
    if (ppt) toast('Guardá el PowerPoint como PDF (Archivo → Guardar como) y subí ese archivo.', 'err');
    for (const f of files.filter(isHtml)) await importHtml(f);
    files = files.filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name) || f.type.startsWith('image/'));
    if (!files.length) return;
    const note = toast('Preparando diapositivas…'); note.classList.add('sticky');
    let after = selId, added = 0;
    try {
      for (const f of files) for await (const { total, n, out } of pagesOf(f)) {
        note.textContent = `Subiendo diapositiva ${n} de ${total}…`;
        const src = await store.uploadImage(pid, out.blob);
        const it = { id: uuid(), presentation_id: pid, pos: posAfter(after)[0], type: 'slide', data: { src, w: out.w, h: out.h }, thumb: out.thumb };
        items.push(it); sort(); await store.saveItem(it); after = it.id; added++;
        if (!selId) selId = it.id;
        drawFilm(); if (added === 1) { drawCanvas(); drawSide(); }
      }
      toast(added === 1 ? 'Se agregó 1 diapositiva' : `Se agregaron ${added} diapositivas`, 'ok');
    } catch (e) { console.error(e); toast('No se pudo leer el archivo. Probá exportarlo de nuevo como PDF.', 'err'); }
    note.remove();
  }
  /* ---- presentaciones HTML */
  const rangeLabel = (it) => {
    const n = decks.get(it.data.src)?.info?.n || it.data.n, { from, to } = rangeOf(it, n);
    return !n && !it.data.to ? (from ? `Desde la diapositiva ${from + 1}` : 'Presentación HTML') : from === to ? `Diapositiva ${from + 1}` : `Diapositivas ${from + 1} a ${to + 1}`;
  };
  async function importHtml(f) {
    if (f.size > 45e6) return toast(`«${f.name}» pesa más de 45 MB. Reducí las imágenes incrustadas y volvé a subirlo.`, 'err');
    if (f.size > 10e6) toast(`«${f.name}» pesa ${Math.round(f.size / 1e6)} MB y cada celular lo descarga completo. Si podés, reducí las imágenes incrustadas.`);
    const note = toast('Subiendo la presentación HTML…'); note.classList.add('sticky');
    try {
      const head = await f.slice(0, 200000).text();
      const name = (head.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || f.name.replace(/\.html?$/i, '')).trim();
      const src = await store.uploadImage(pid, new Blob([f], { type: 'text/html' }));
      const it = { id: uuid(), presentation_id: pid, pos: posAfter(selId)[0], type: 'web', data: { src, name, n: null, from: 1, to: null }, thumb: null };
      items.push(it); sort(); await store.saveItem(it); select(it.id);
      toast('Se agregó la presentación HTML', 'ok');
      makePdf(src);
    } catch (e) { console.error(e); toast('No se pudo subir la presentación HTML.', 'err'); }
    note.remove();
  }
  // Un marco por archivo; se reutiliza al cambiar entre bloques del mismo archivo para no recargarlo.
  function deckOf(it) {
    const src = it.data.src;
    if (!decks.has(src)) decks.set(src, new DeckFrame(src, {
      onNav: (dir) => { const s = sel(); if (s?.data?.src === src) previewStep(s, dir); },
      onInfo: (info) => {
        const s = sel(), f = decks.get(src);
        if (!info) return toast('No se pudo cargar la presentación HTML.', 'err');
        items.filter((x) => x.data?.src === src && x.data.n !== info.n).forEach((x) => { x.data.n = info.n; touch(x); });
        if (s?.data?.src === src) { if (!f.target) f.goto(rangeOf(s, info.n).from, 0); updateWebPos(s); }
        drawFilm();
      },
    }));
    return decks.get(src);
  }
  function updateWebPos(it) {
    const el = canvas.querySelector('.web-pos'), f = decks.get(it.data.src);
    if (!el || !f) return;
    const { from, to } = rangeOf(it, f.info?.n);
    el.textContent = !f.ready ? 'Cargando la presentación…' : `Diapositiva ${f.info.i + 1} de ${f.info.n} · este bloque va de la ${from + 1} a la ${to + 1}`;
  }
  async function previewStep(it, dir) {
    const f = deckOf(it); if (!f.ready) return;
    const { from, to } = rangeOf(it, f.info.n), b = f.info;
    if (dir > 0 ? b.i >= to && b.last : b.i <= from && b.first) return;
    const r = await f.cmd(dir > 0 ? 'next' : 'prev');
    if (r && (r.i > to || r.i < from)) { f.target = ''; await f.goto(dir > 0 ? to : from, dir > 0 ? 'end' : 0); }
    f.target = JSON.stringify([f.info.i, f.info.step]); updateWebPos(it);
  }
  // Mover un iframe en la página lo recarga: el área de vista previa se conserva y solo se cambia lo de alrededor.
  function drawWeb(it, tools) {
    const f = deckOf(it);
    let area = canvas.querySelector(':scope > .canvas-area.web');
    if (!area || area.dataset.src !== it.data.src) { f.ready = false; f.target = ''; area = h('div.canvas-area.web', { 'data-src': it.data.src }, h('div.frame.web', f.el)); }
    const nav = h('div.web-nav',
      h('button.icon-btn', { type: 'button', title: 'Anterior', onclick: () => previewStep(it, -1) }, icon('left')),
      h('span.web-pos'),
      h('button.icon-btn', { type: 'button', title: 'Siguiente', onclick: () => previewStep(it, 1) }, icon('right')));
    [...canvas.children].forEach((c) => { if (c !== area) c.remove(); });
    if (!area.isConnected) canvas.append(area);
    canvas.insertBefore(tools, area); area.after(nav);
    if (f.ready) { const { from } = rangeOf(it, f.info?.n); const k = f.info && f.info.i >= from && f.info.i <= rangeOf(it, f.info.n).to; if (!k) f.goto(from, 0); }
    updateWebPos(it);
  }
  function drawWebSide(it) {
    const f = deckOf(it), n = f.info?.n || it.data.n, { from, to } = rangeOf(it, n);
    const num = (key, value, label) => h('label.field', h('span.lbl', label), h('input.inp', { type: 'number', min: 1, max: n || null, value, onchange: (e) => {
      const v = Math.max(1, Math.min(+e.target.value || 1, n || 9999));
      it.data[key] = v; if (key === 'from' && (it.data.to || 1e9) < v) it.data.to = v; if (key === 'to' && it.data.from > v) it.data.from = v;
      touch(it, true); f.target = ''; f.goto(rangeOf(it, n).from, 0); drawFilm(); drawSide(); updateWebPos(it);
    } }));
    const pick = h('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true, onchange: (e) => { const x = e.target.files[0]; e.target.value = ''; if (x) replaceHtml(it, x); } });
    return put(side, h('h3', 'Presentación HTML'), h('p.web-name', titleOf(it)),
      h('div.form',
        h('div.pair-row', num('from', from + 1, 'Desde la diapositiva'), num('to', to + 1, 'Hasta la diapositiva')),
        h('div.field', h('span.lbl', 'Intercalar actividades'),
          h('p.hint', 'Navegá la vista previa hasta la diapositiva donde querés hacer una pausa y dividí ahí el bloque. Después agregá la actividad entre los dos bloques.'),
          h('button.btn.soft', { type: 'button', onclick: () => split(it) }, icon('cut', 18), 'Dividir después de esta diapositiva')),
        h('div.field', h('span.lbl', 'PDF para los participantes'),
          converting.has(it.data.src) ? h('p.hint', 'Convirtiendo la presentación a PDF…')
            : it.data.pdf ? h('div.row', h('a.btn.soft.small', { href: it.data.pdf, target: '_blank', rel: 'noopener' }, icon('down', 16), 'Ver PDF'), h('button.btn.ghost.small', { type: 'button', onclick: () => makePdf(it.data.src) }, 'Volver a generar'))
              : h('button.btn.soft', { type: 'button', onclick: () => makePdf(it.data.src) }, icon('down', 18), 'Generar PDF'),
          h('p.hint', 'Cada diapositiva queda en su estado final. Al terminar la sesión, cada participante puede descargar este PDF y también la versión animada en HTML.')),
        h('div.field', h('span.lbl', 'Archivo'),
          h('button.btn.ghost', { type: 'button', onclick: () => pick.click() }, icon('swap', 18), 'Reemplazar archivo HTML'), pick,
          h('p.hint', 'Se ve a la vez en la pantalla principal y en los celulares, sincronizada paso a paso. Cada celular descarga el archivo, así que conviene que pese pocos megas.'))));
  }
  function split(it) {
    const f = deckOf(it);
    if (!f.ready) return toast('Esperá a que cargue la vista previa de la presentación.', 'err');
    const { from, to } = rangeOf(it, f.info?.n), k = f.info?.i ?? from;
    if (k >= to) return toast('Navegá a una diapositiva anterior a la última del bloque para dividirlo.', 'err');
    const rest = { id: uuid(), presentation_id: pid, pos: posAfter(it.id)[0], type: 'web', data: { ...it.data, from: k + 2, to: it.data.to }, thumb: null };
    it.data.from = from + 1; it.data.to = k + 1;
    items.push(rest); sort(); touch(it, true); touch(rest, true); drawFilm(); drawSide(); updateWebPos(it);
    toast(`Bloque dividido después de la diapositiva ${k + 1}. Usá «Agregar aquí» para intercalar una actividad.`, 'ok');
  }
  // Convierte la presentación HTML en PDF una sola vez y lo guarda para todos los bloques del mismo archivo.
  const converting = new Set();
  // Las presentaciones HTML subidas antes de esta función reciben su PDF apenas se abre el editor.
  setTimeout(() => { [...new Set(items.filter((x) => x.type === 'web' && x.data?.src && !x.data.pdf).map((x) => x.data.src))].reduce((p, src) => p.then(() => makePdf(src)), Promise.resolve()); }, 1200);
  async function makePdf(src) {
    if (converting.has(src)) return;
    converting.add(src); if (sel()?.data?.src === src) drawSide();
    const note = toast('Preparando el PDF para los participantes…'); note.classList.add('sticky');
    try {
      const blob = await exportDeckPdf(src, (i, n) => { note.textContent = `Convirtiendo a PDF: diapositiva ${i} de ${n}…`; });
      note.textContent = 'Guardando el PDF…';
      const url = await store.uploadImage(pid, blob);
      items.filter((x) => x.data?.src === src).forEach((x) => { x.data.pdf = url; touch(x, true); });
      toast('El PDF quedó listo para los participantes', 'ok');
    } catch (e) { console.error(e); toast('No se pudo convertir la presentación a PDF. Probá «Volver a generar».', 'err'); }
    note.remove(); converting.delete(src); if (sel()?.data?.src === src) drawSide();
  }
  async function replaceHtml(it, file) {
    const note = toast('Reemplazando la presentación HTML…'); note.classList.add('sticky');
    try {
      const old = it.data.src, src = await store.uploadImage(pid, new Blob([file], { type: 'text/html' }));
      const name = ((await file.slice(0, 200000).text()).match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || file.name.replace(/\.html?$/i, '')).trim();
      items.filter((x) => x.data?.src === old).forEach((x) => { x.data = { ...x.data, src, name, n: null, pdf: null }; touch(x, true); });
      decks.get(old)?.destroy(); decks.delete(old); drawAll(); toast('Presentación reemplazada', 'ok');
      makePdf(src);
    } catch (e) { console.error(e); toast('No se pudo subir el archivo.', 'err'); }
    note.remove();
  }

  async function present() {
    const ready = items.filter((i) => !problem(i));
    if (!ready.length) return toast('Agregá al menos una diapositiva o una actividad completa.', 'err');
    await Promise.all([...pending.keys()].map((id) => { clearTimeout(pending.get(id)); return flush(id); }));
    try { const code = await store.createSession(pid, titleIn.value.trim() || pres.title, { phase: 'lobby', itemId: null, rev: 0 }); location.hash = '#/host/' + code; }
    catch { toast('No se pudo abrir la sala.', 'err'); }
  }

  /* ---- arrastrar archivos */
  const over = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); shell.classList.add('dropping'); } };
  const leave = (e) => { if (!e.relatedTarget) shell.classList.remove('dropping'); };
  const drop = (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); shell.classList.remove('dropping'); importFiles([...e.dataTransfer.files]); };
  shell.addEventListener('dragover', over); shell.addEventListener('dragleave', leave); shell.addEventListener('drop', drop);

  /* ---- cambios de otros administradores */
  // Se conserva la identidad de cada objeto local para que el formulario abierto siga enlazado a él.
  function merge(remote) {
    let changed = false, selChanged = false;
    const next = remote.map((r) => {
      const mine = items.find((i) => i.id === r.id);
      if (!mine) { changed = true; return r; }
      if (pending.has(r.id) || stable(mine) === stable(r)) return mine;
      Object.assign(mine, r); changed = true; if (r.id === selId) selChanged = true;
      return mine;
    }).concat(items.filter((i) => pending.has(i.id) && !remote.some((r) => r.id === i.id)));
    if (next.length !== items.length) changed = true;
    items = next; sort();
    if (!changed) return;
    if (selId && !sel()) { selId = items[0]?.id || null; selChanged = true; }
    drawFilm(); drawCanvas(); if (selChanged) drawSide();
  }
  const unI = store.watchItems(pid, merge);
  const unP = store.watchPresentation(pid, (p) => { if (p && document.activeElement !== titleIn) { pres = p; titleIn.value = p.title; } });

  drawAll();
  return () => { unI(); unP(); decks.forEach((f) => f.destroy()); document.removeEventListener('click', closeMenu); pending.forEach((t, id) => { clearTimeout(t); flush(id); }); };
}
