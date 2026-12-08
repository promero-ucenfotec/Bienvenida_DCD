// Vista del participante: sigue lo que marca quien presenta y puede repasar lo ya visto.
import { store, myUid, box } from './store.js';
import { h, put, icon, toast, fmt } from './ui.js';
import { TYPES, INTRO, player, solution, problem, isContent, introSecs } from './activities.js';
import { DeckFrame, rangeOf, printDeck, saveFile } from './web.js';

export async function play(root, code) {
  const name = box.getItem('pulso.name'), email = box.getItem('pulso.email');
  const session = await store.getSession(code).catch(() => null);
  if (!session) { root.append(h('main.center-page', h('div.card.narrow', h('h2', 'Esta sala no existe'), h('p.muted', 'Revisá el código con quien presenta.'), h('a.btn.primary.block', { href: '#/' }, 'Ingresar otro código')))); return; }
  if (!name || !email || box.getItem('pulso.in') !== code) { location.hash = '#/' + code; return; }

  const uid = myUid();
  let items = [], state = session.state, mine = {}, shown = '', current = null, tick, iv = state.iv, browse = null, seenT;
  const starts = {}, seenKey = 'pulso.seen.' + code;
  const seen = new Set(JSON.parse(box.getItem(seenKey) || '[]'));
  const loadItems = async () => { items = (await store.getItems(session.presentation_id, true)).filter((i) => !problem(i)); };
  await Promise.all([loadItems(), store.myAnswers(code).then((m) => { mine = m; }).catch(() => {}), store.join(code, name, email).catch(() => {})]);

  const scoreEl = h('b', '0'), body = h('div.p-body'), nav = h('nav.p-nav', { hidden: true, 'aria-label': 'Recorrido de la presentación' });
  // Las presentaciones HTML se muestran en un marco que nunca se mueve de lugar: moverlo lo recargaría.
  const deckBox = h('div.p-deck'), decks = new Map();
  // Pantalla completa: en Android permite fijar el celular en horizontal mientras se ven diapositivas.
  // En iPhone el navegador no la ofrece y todo se mantiene en vertical.
  // Donde el navegador no la ofrece (iPhone y navegadores dentro de otras aplicaciones), se usa un modo ampliado:
  // la diapositiva ocupa toda la pantalla y, con el celular en vertical, se gira para leerse de lado.
  const de = document.documentElement;
  const realFull = !!(de.requestFullscreen || de.webkitRequestFullscreen);
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  let zoom = false;
  const isFull = () => zoom || !!fsEl();
  const ios = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;
  async function toggleFull() {
    if (zoom) { zoom = false; return onFull(); }
    if (fsEl()) { try { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* */ } return; }
    if (realFull) {
      try { await (de.requestFullscreen ? de.requestFullscreen({ navigationUI: 'hide' }) : de.webkitRequestFullscreen()); return; } catch { /* se usa el modo ampliado */ }
    }
    zoom = true; onFull();
    if (ios && !standalone && !sessionStorage.getItem('td-ios-tip')) { sessionStorage.setItem('td-ios-tip', '1'); toast('Para ocultar también la barra del navegador: Compartir → «Agregar a inicio» y abrí TeachDeck desde ese ícono.'); }
  }
  const fullBtn = h('button.p-full', { type: 'button', title: 'Pantalla completa', onclick: toggleFull }, icon('expand', 18));
  const zoomX = h('button.p-zoom-x', { type: 'button', title: 'Salir de pantalla completa', onclick: toggleFull }, icon('collapse', 20));
  const shell = h('div.play', h('header.p-top', h('span.p-name', name), h('span.p-top-r', fullBtn, h('span.p-score', scoreEl, ' pts'))), deckBox, body, nav, zoomX);
  root.append(shell);
  const deckOf = (it) => {
    const src = it.data.src;
    if (!decks.has(src)) { const f = new DeckFrame(src, { onInfo: () => syncDeck() }); deckBox.append(f.el); decks.set(src, f); }
    return decks.get(src);
  };
  // Lleva el deck del celular a la misma diapositiva y paso que la pantalla principal.
  function syncDeck() {
    const it = items.find((i) => i.id === state.itemId);
    const live = !browse && it?.type === 'web' && state.phase === 'slide';
    const content = !browse && !!it && (it.type === 'web' || it.type === 'slide') && state.phase === 'slide';
    shell.classList.toggle('deck-mode', live);
    shell.classList.toggle('slide-mode', content && it.type === 'slide');
    // En pantalla completa, las diapositivas se ven en horizontal y las actividades vuelven a la orientación libre.
    if (fsEl() && screen.orientation?.lock) { if (content) screen.orientation.lock('landscape').catch(() => {}); else try { screen.orientation.unlock(); } catch { /* */ } }
    for (const f of decks.values()) f.show(live && f.src === it.data.src);
    if (!live) return;
    const f = deckOf(it), { from, to } = rangeOf(it, f.info?.n || it.data.n), s = state.sub || { i: from, step: 0 };
    f.goto(Math.max(from, Math.min(s.i, to)), s.step);
  }
  const total = () => Object.values(mine).reduce((s, r) => s + (r.pts || 0), 0);
  const liveIdx = () => items.findIndex((i) => i.id === state.itemId);

  // Avance: cada elemento visto se registra, con un retraso al azar para no saturar cuando todo el grupo cambia a la vez.
  function markSeen(id) {
    if (seen.has(id)) return; seen.add(id); box.setItem(seenKey, JSON.stringify([...seen]));
    clearTimeout(seenT); seenT = setTimeout(() => store.markSeen(code, [...seen]).catch(() => {}), 800 + Math.random() * 3200);
  }
  function elapsed(item) { return (Date.now() - (starts[item.id + ':' + state.startedAt] ?? Date.now())) / 1000; }
  function submit(item, value, frac) {
    const t = item.data.time || 0, speed = t ? 1 - 0.5 * Math.min(1, elapsed(item) / t) : 1;
    const prev = mine[item.id];
    let pts = frac == null ? 0 : Math.round(1000 * frac * speed);
    // En las actividades continuas el puntaje nunca baja; el avance sí se registra aunque no sume.
    if (prev && TYPES[item.type].continuous && frac != null) {
      if (frac < (prev.frac || 0)) return;
      if (frac === prev.frac) { if (JSON.stringify(value) === JSON.stringify(prev.value)) return; pts = prev.pts; }
    }
    const rec = { name, value, frac, pts, ms: Math.round(elapsed(item) * 1000) };
    mine[item.id] = rec; scoreEl.textContent = fmt(total());
    store.answer(code, item.id, rec).catch(() => toast('No se pudo enviar. Revisá tu conexión.', 'err'));
    if (!TYPES[item.type].continuous) draw();
  }

  // Arma el PDF en el dispositivo con las diapositivas tal como quedaron en la presentación.
  async function downloadPdf(btn) {
    const slides = items.filter((i) => i.type === 'slide'), label = btn.lastChild, original = label.textContent;
    btn.disabled = true;
    try {
      if (!window.jspdf) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/jspdf.umd.min.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
      let doc;
      for (const [n, sl] of slides.entries()) {
        label.textContent = `Preparando ${n + 1} de ${slides.length}…`;
        const bmp = await createImageBitmap(await (await fetch(sl.data.src)).blob());
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0);
        const size = [c.width * 0.75, c.height * 0.75], dir = c.width >= c.height ? 'l' : 'p';
        if (!doc) doc = new window.jspdf.jsPDF({ unit: 'pt', format: size, orientation: dir, compress: true }); else doc.addPage(size, dir);
        doc.addImage(c.toDataURL('image/jpeg', 0.86), 'JPEG', 0, 0, size[0], size[1]);
      }
      doc.save(`${(session.title || 'Presentación').replace(/[\\/:*?"<>|]/g, '').slice(0, 80)}.pdf`);
      toast('Se descargó la presentación', 'ok');
    } catch (e) { console.error(e); toast('No se pudo generar el PDF. Revisá tu conexión.', 'err'); }
    label.textContent = original; btn.disabled = false;
  }

  // Las presentaciones HTML no se descargan en los celulares: se indica qué muestra la pantalla principal.
  const fullTip = () => (isFull() ? null : h('div.p-rotate', h('span.p-rotate-ic', { 'aria-hidden': 'true' }),
    h('span', h('b', 'Ver en pantalla completa'), ' para que las diapositivas ocupen todo el celular, en horizontal.'),
    h('button.btn.primary.small', { type: 'button', onclick: toggleFull }, 'Activar')));
  function webCard(it, sub) {
    const n = it.data.n, { from, to } = rangeOf(it, n), i = sub ? Math.max(from, Math.min(sub.i, to)) : null;
    return h('div.p-wait.p-web', h('div.p-badge', icon('web', 34)), h('h2', 'Mirá la pantalla principal'), h('p', it.data.name || 'Presentación'),
      n ? h('p.p-web-pos', i != null ? `Diapositiva ${i + 1} de ${n}` : `Diapositivas ${from + 1} a ${to + 1}`) : null);
  }

  // Al final: un botón por cada parte descargable. Las diapositivas en PDF se arman aquí; las HTML se abren listas para guardar.
  function pdfButtons() {
    const decksToPrint = [...new Map(items.filter((i) => i.type === 'web').map((i) => [i.data.src, i])).values()];
    const hasSlides = items.some((i) => i.type === 'slide');
    const one = decksToPrint.length + (hasSlides ? 1 : 0) === 1;
    return h('div.pdf-list',
      hasSlides && h('button.btn.primary.big.pdf-btn', { onclick: (e) => downloadPdf(e.currentTarget) }, icon('down', 18), h('span', one ? 'Descargar la presentación en PDF' : 'Descargar las diapositivas en PDF')),
      decksToPrint.map((d) => {
        const nm = d.data.name || 'Presentación', file = nm.replace(/[\\/:*?"<>|#&']+/g, ' ').replace(/\s+/g, ' ').trim() || 'Presentación';
        const busy = async (btn, fn) => { const lbl = btn.querySelector('span'), was = lbl.textContent; btn.disabled = true; lbl.textContent = 'Descargando…'; try { await fn(); } catch { toast('No se pudo descargar. Revisá tu conexión.', 'err'); } lbl.textContent = was; btn.disabled = false; };
        return [
          h('button.btn.primary.big.pdf-btn', { onclick: (e) => busy(e.currentTarget, () => (d.data.pdf ? saveFile(d.data.pdf, file + '.pdf', 'application/pdf') : printDeck(d.data.src, nm))) },
            icon('down', 18), h('span', one ? 'Descargar la presentación en PDF' : `Descargar «${nm}» en PDF`)),
          h('button.btn.soft.big.pdf-btn', { onclick: (e) => busy(e.currentTarget, () => saveFile(d.data.src, file + '.html', 'text/html')) },
            icon('web', 18), h('span', 'Descargar la versión animada (HTML)'))];
      }));
  }

  const wait = (title, text, ic) => h('div.p-wait', ic && h('div.p-badge', icon(ic, 34)), h('h2', title), text && h('p', text));
  function verdict(item, rec) {
    if (!TYPES[item.type].scored) return rec ? wait('¡Gracias por participar!', 'Los resultados están en la pantalla principal.', 'chart') : h('div.verdict.miss', h('h2', 'Sin respuesta'), h('p', 'No participaste en esta actividad.'));
    if (!rec) return h('div.verdict.miss', h('h2', 'Sin respuesta'), h('p', 'Esta vez no llegó tu respuesta.'));
    if (rec.frac >= 1) return h('div.verdict.good', h('div.p-badge', icon('check', 34)), h('h2', '¡Correcto!'), h('p.pts', `+${fmt(rec.pts)} puntos`));
    if (rec.frac > 0) return h('div.verdict.part', h('h2', `${Math.round(rec.frac * 100)} % de aciertos`), h('p.pts', `+${fmt(rec.pts)} puntos`));
    return h('div.verdict.bad', h('div.p-badge', icon('x', 34)), h('h2', 'Esta vez no'), h('p', 'La próxima es tuya.'));
  }
  const rankLine = () => { const r = state.board?.ranks?.[uid]; return r && h('div.p-rank', h('b', `${r[0]}.º`), h('span', `lugar entre ${Object.keys(state.board.ranks).length} · ${fmt(r[1])} puntos`)); };

  function drawNav() {
    const li = liveIdx(), running = ['slide', 'intro', 'active', 'reveal', 'board'].includes(state.phase) && li >= 0;
    nav.hidden = !running || (li === 0 && !browse);
    if (nav.hidden) return;
    const bi = browse ? items.findIndex((i) => i.id === browse) : li;
    put(nav,
      h('button.icon-btn', { title: 'Anterior', disabled: bi <= 0, onclick: () => { browse = items[bi - 1].id; draw(); } }, icon('left')),
      h('span.p-nav-pos', `${bi + 1} de ${items.length}`),
      browse ? h('button.p-live', { onclick: () => { browse = null; draw(); } }, icon('live', 18), 'Volver al en vivo')
        : h('span.p-past', { style: { background: '#dff7ee', color: '#05573f' } }, 'En vivo'),
      h('button.icon-btn', { title: 'Siguiente', disabled: bi >= li, onclick: () => { browse = bi + 1 >= li ? null : items[bi + 1].id; draw(); } }, icon('right')));
  }

  function draw() {
    if (browse && (items.findIndex((i) => i.id === browse) < 0 || items.findIndex((i) => i.id === browse) >= liveIdx() || state.phase === 'end')) browse = null;
    const item = items.find((i) => i.id === state.itemId), rec = item && mine[item.id];
    const key = [browse, state.phase, state.itemId, state.startedAt, state.introEnds, item?.type === 'web' ? state.sub?.i : '', !!rec && !TYPES[item?.type]?.continuous, ['board', 'end', 'reveal'].includes(state.phase) ? state.rev : ''].join('|');
    drawNav(); syncDeck();
    if (key === shown) return;
    // Si llega el cierre con una respuesta a medio hacer, se envía tal como está.
    if (current?.draft && current.item && !mine[current.item.id]) { const dr = current.draft(); if (dr) { const it = current.item; current = null; submit(it, dr.value, dr.frac); } }
    shown = key; current = null; clearInterval(tick);
    scoreEl.textContent = fmt(total());
    const set = (...kids) => { put(body, ...kids); body.scrollTop = 0; };

    if (browse) {
      const it = items.find((i) => i.id === browse);
      if (it.type === 'slide') return set(h('span.p-past', 'Repaso'), h('div.p-slide', h('img', { src: it.data.src, alt: 'Diapositiva' })));
      if (it.type === 'web') return set(h('span.p-past', 'Repaso'), webCard(it, null));
      const sol = TYPES[it.type].scored && solution(it);
      return set(h('span.p-past', 'Repaso'), h('h2.p-q', it.data.q), verdict(it, mine[it.id]), sol && h('div.p-sol', h('p.eyebrow', 'Respuesta correcta'), sol));
    }
    if (state.phase === 'lobby') return set(wait(`¡Ya estás dentro, ${name.split(' ')[0]}!`, 'La presentación empieza en un momento.', 'check'), fullTip());
    if (state.phase === 'board' || state.phase === 'end') {
      const r = state.board?.ranks?.[uid], end = state.phase === 'end';
      return set(h('div.p-wait.rank', !r && h('p.eyebrow', end ? 'Resultado final' : 'Clasificación'),
        r ? [h('p', end ? 'Terminaste en el lugar' : 'Vas en el lugar'), h('div.rank-n', String(r[0])), h('p', `con ${fmt(r[1])} puntos`)] : h('p', 'Todavía no tenés puntos en la tabla.'),
        end && h('p.muted', '¡Gracias por participar!'),
        end && pdfButtons()));
    }
    if (!item) return set(wait('Un momento', 'Quien presenta está preparando lo siguiente.', 'clock'));
    markSeen(item.id);
    if (item.type === 'slide') return set(h('div.p-slide', h('img', { src: item.data.src, alt: 'Diapositiva actual' })), fullTip());
    if (item.type === 'web') return set(h('p.p-deck-cap', item.data.name || 'Presentación'), fullTip());
    if (state.phase === 'intro') {
      // La cuenta usa el reloj del celular desde que llega el aviso, por si la hora no coincide con la de quien presenta.
      const total = state.introSecs || introSecs(item), end = Date.now() + Math.min(total, Math.max(1, ((state.introEnds || 0) - Date.now()) / 1000)) * 1000;
      const acts = items.filter((x) => !isContent(x)), num = h('b', String(total));
      set(h('div.p-intro', { class: 't-' + item.type },
        h('span.p-intro-tile', icon(TYPES[item.type].icon, 40)),
        h('p.p-intro-kicker', `Actividad ${acts.indexOf(item) + 1} de ${acts.length}`),
        h('h2', TYPES[item.type].label),
        h('p.p-intro-desc', INTRO[item.type]),
        h('div.p-intro-count', h('span', 'Empieza en'), num)));
      const step = () => { const s = Math.ceil((end - Date.now()) / 1000); num.textContent = s > 0 ? String(s) : '¡Ya!'; };
      step(); tick = setInterval(step, 250);
      return;
    }

    const T = TYPES[item.type], head = h('h2.p-q', item.data.q);
    if (state.phase === 'reveal') {
      const sol = T.scored && solution(item);
      return set(head, verdict(item, rec), T.scored && rankLine(), sol && h('div.p-sol', h('p.eyebrow', 'Respuesta correcta'), sol));
    }
    // fase activa
    const k = item.id + ':' + state.startedAt;
    starts[k] ??= Math.min(Date.now(), Math.max(state.startedAt || 0, Date.now() - 4000));
    if (rec && !T.continuous) return set(head, wait('Respuesta enviada', 'Esperá a que quien presenta muestre los resultados.', 'check'));
    const t = item.data.time || 0, bar = t ? h('div.p-timer', h('i')) : null;
    const ui = player(item, { uid, rec, submit: (v, f) => submit(item, v, f) });
    current = { item, draft: ui.draft };
    set(bar, head, ui.el);
    if (t) {
      const step = () => {
        const left = Math.max(0, 1 - elapsed(item) / t);
        bar.firstChild.style.transform = `scaleX(${left})`; bar.classList.toggle('low', left < 0.25);
        if (left <= 0) {
          clearInterval(tick);
          const dr = current?.draft?.(); current = null;
          if (dr && !mine[item.id]) submit(item, dr.value, dr.frac);
          else if (!mine[item.id] || T.continuous) set(head, wait('Se acabó el tiempo', 'Mirá los resultados en la pantalla principal.', 'clock'));
        }
      };
      step(); tick = setInterval(step, 200);
    }
  }

  items.forEach((it) => { if (it.type === 'web') deckOf(it); });
  function onFull() { shell.classList.toggle('zoom', zoom); put(fullBtn, icon(isFull() ? 'collapse' : 'expand', 18)); shown = ''; draw(); }
  document.addEventListener('fullscreenchange', onFull);
  document.addEventListener('webkitfullscreenchange', onFull);
  const un = store.watchSession(code, async (s) => {
    const prev = state; state = s;
    if (s.iv !== iv || (s.itemId && !items.some((i) => i.id === s.itemId))) { iv = s.iv; const snap = () => JSON.stringify(items.find((i) => i.id === s.itemId)); const was = snap(); await loadItems().catch(() => {}); if (snap() !== was) shown = ''; }
    // Una actividad nueva trae de vuelta al en vivo a quien estaba repasando.
    const nowItem = items.find((i) => i.id === s.itemId);
    if (browse && s.itemId !== prev.itemId && nowItem && !isContent(nowItem)) { browse = null; toast('Empezó una actividad nueva'); }
    draw();
  });
  draw();
  return () => { un(); clearInterval(tick); decks.forEach((f) => f.destroy()); document.removeEventListener('fullscreenchange', onFull); document.removeEventListener('webkitfullscreenchange', onFull); if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {}); };
}
