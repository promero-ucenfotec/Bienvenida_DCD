// Vista de quien presenta. Varios administradores pueden abrir la misma sala y controlarla a la vez.
import { store } from './store.js';
import { h, put, icon, toast, fmt, confirmBox, stable } from './ui.js';
import { TYPES, INTRO, stage, problem, titleOf, isContent, introSecs, progressOf, doneOf } from './activities.js';
import { DeckFrame, rangeOf } from './web.js';
import { downloadResults } from './report.js';

const joinUrl = (code) => location.origin + location.pathname + '#/' + code;
const prettyCode = (c) => c.slice(0, 3) + ' ' + c.slice(3);
const RING = 2 * Math.PI * 54;
function qr(text) {
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  return h('div.qr', { html: q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }) });
}
const ring = (cls) => h('span', { class: cls, html: `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54" class="ring-bg"/><circle cx="60" cy="60" r="54" class="ring-fg" stroke-dasharray="${RING}"/></svg>` });
const secs = (ms) => (ms == null ? '' : ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);

export async function host(root, code) {
  const session = await store.getSession(code).catch(() => null);
  if (!session) { root.append(h('main.center-page', h('div.card.narrow', h('h2', 'Esta sala ya no existe'), h('a.btn.primary.block', { href: '#/admin' }, 'Volver a mis presentaciones')))); return; }
  const pid = session.presentation_id;
  let items = (await store.getItems(pid)).filter((i) => !problem(i));
  let state = session.state, players = [], answers = [], sig = '', barSig = '', ansEl, timerEl, drawer = false, busy = false, webBusy = false, live = null;
  const decks = new Map(), greeted = new Set();

  const stageEl = h('main.h-stage'), webLayer = h('div.h-web'), bar = h('footer.h-bar'), strip = h('aside.h-strip');
  const count = h('b', '0');
  const shell = h('div.host',
    h('header.h-top',
      h('a.brand.light', { href: '#/admin', title: 'Volver a mis presentaciones' }, h('span.brand-mark'), 'TeachDeck'),
      h('div.h-join', 'Entrá en ', h('b', (location.host + location.pathname).replace(/\/(index\.html)?$/, '')), ' con el código ', h('b.h-code', prettyCode(code))),
      h('div.h-people', icon('users', 18), count)),
    stageEl, webLayer, strip, bar);
  root.append(shell);

  const idx = () => items.findIndex((i) => i.id === state.itemId);
  const cur = () => items[idx()];
  const go = (patch) => { state = { ...state, ...patch, rev: (state.rev || 0) + 1 }; sig = ''; draw(); store.setState(code, state).catch(() => toast('No se pudo sincronizar. Revisá la conexión.', 'err')); };

  /* ---- presentaciones HTML: un marco por archivo, cargado desde el inicio para que no haya espera */
  function deckOf(it) {
    const src = it.data.src;
    if (!decks.has(src)) {
      const f = new DeckFrame(src, {
        onNav: (dir) => { if (cur()?.data?.src === src && state.phase === 'slide') (dir > 0 ? act.next() : act.prev()); },
        onKey: (k) => { if (k === 'f') fullscreen(); },
        onInfo: (info) => { if (!info) toast('No se pudo cargar la presentación HTML.', 'err'); syncWeb(); },
      });
      webLayer.append(f.el); decks.set(src, f);
    }
    return decks.get(src);
  }
  const preload = () => items.forEach((it) => { if (it.type === 'web') deckOf(it); });
  function syncWeb() {
    const it = cur(), web = it?.type === 'web' && state.phase === 'slide';
    shell.toggleAttribute('data-web', !!web);
    for (const f of decks.values()) f.show(!!web && f.src === it.data.src);
    if (!web) return;
    const f = deckOf(it), { from, to } = rangeOf(it, f.info?.n), s = state.sub || { i: from, step: 0 };
    const p = f.goto(Math.max(from, Math.min(s.i, to)), s.step);
    if (p) f.pending = p;
  }
  // Avanza dentro del bloque de la presentación HTML; al llegar al borde pasa al elemento vecino.
  async function webStep(dir) {
    if (webBusy) return;
    const it = cur(), f = deckOf(it);
    if (!f.ready) return dir > 0 ? forward() : back();
    webBusy = true;
    try {
      await f.pending;
      const { from, to } = rangeOf(it, f.info?.n), b = f.info || { i: from, first: true, last: true };
      if (dir > 0 ? b.i >= to && b.last : b.i <= from && b.first) return dir > 0 ? forward() : back();
      const r = await f.cmd(dir > 0 ? 'next' : 'prev');
      const out = r && (r.i > to || r.i < from);
      if (!r || out || JSON.stringify(r) === JSON.stringify(b)) {
        if (out) { f.target = ''; f.goto(dir > 0 ? to : from, dir > 0 ? 'end' : 0); }
        return dir > 0 ? forward() : back();
      }
      f.target = JSON.stringify([r.i, r.step]);
      go({ sub: { i: r.i, step: r.step } });
    } finally { webBusy = false; }
  }

  const show = (i, backwards = false) => {
    const it = items[i]; if (!it) return; answers = [];
    const base = { itemId: it.id, sub: null, board: null, introEnds: null };
    if (it.type === 'web') { const { from, to } = rangeOf(it, deckOf(it).info?.n); return go({ ...base, phase: 'slide', startedAt: Date.now(), sub: backwards ? { i: to, step: 'end' } : { i: from, step: 0 } }); }
    if (isContent(it)) return go({ ...base, phase: 'slide', startedAt: Date.now() });
    const s = backwards ? 0 : introSecs(it);
    if (s > 0) return go({ ...base, phase: 'intro', introEnds: Date.now() + s * 1000, introSecs: s, startedAt: null });
    go({ ...base, phase: 'active', startedAt: Date.now() });
  };
  const forward = () => (idx() < items.length - 1 ? show(idx() + 1) : act.end());
  const back = () => { if (idx() > 0) show(idx() - 1, true); };
  const begin = () => go({ phase: 'active', startedAt: Date.now(), introEnds: null });

  async function board() {
    const all = await store.getAnswers(code).catch(() => []);
    const tot = new Map(players.map((p) => [p.uid, { name: p.name, pts: 0 }]));
    all.forEach((a) => { const e = tot.get(a.uid) || { name: a.name, pts: 0 }; e.pts += a.pts || 0; tot.set(a.uid, e); });
    const list = [...tot.entries()].sort((a, b) => b[1].pts - a[1].pts);
    const ranks = {}; list.forEach(([uid, e], i) => { ranks[uid] = [i + 1, e.pts]; });
    return { top: list.slice(0, 8).map(([, e]) => e), ranks };
  }
  const act = {
    next() {
      const it = cur();
      if (state.phase === 'lobby') return show(0);
      if (state.phase === 'board') return act.toggleBoard();
      if (state.phase === 'intro') return begin();
      if (it?.type === 'web' && state.phase === 'slide') return webStep(1);
      if (state.phase === 'active' && TYPES[it?.type]?.scored) return act.reveal();
      return forward();
    },
    prev() {
      if (state.phase === 'board') return act.toggleBoard();
      if (cur()?.type === 'web' && state.phase === 'slide') return webStep(-1);
      back();
    },
    // Al mostrar resultados se recalcula la tabla, así cada participante ve su lugar de inmediato.
    async reveal() { const id = state.itemId; const b = await board(); if (state.itemId === id && state.phase === 'active') go({ phase: 'reveal', board: b }); },
    async toggleBoard() {
      if (state.phase === 'board') return go({ phase: state.back || 'slide', board: null });
      const b = await board();
      go({ phase: 'board', board: b, back: state.phase === 'active' || state.phase === 'intro' ? 'reveal' : state.phase });
    },
    async end() {
      if (state.phase === 'end') return;
      if (!(await confirmBox('¿Terminar la sesión?', 'Se muestra la clasificación final y la sala se cierra para todo el grupo.', 'Terminar'))) return;
      const b = await board(); go({ phase: 'end', board: b }); store.endSession(code).catch(() => {});
    },
  };

  function primaryLabel() {
    const it = cur();
    if (state.phase === 'lobby') return 'Empezar';
    if (state.phase === 'board') return 'Continuar';
    if (state.phase === 'intro') return 'Empezar ya';
    if (state.phase === 'active' && TYPES[it?.type]?.scored) return 'Mostrar resultados';
    return idx() < items.length - 1 || it?.type === 'web' ? 'Siguiente' : 'Terminar';
  }

  function drawBoard(end) {
    const top = state.board?.top || [], max = Math.max(1, top[0]?.pts || 0);
    if (!top.length) return h('div.act', h('h2.act-q', end ? 'Fin de la sesión' : 'Clasificación'), h('p.empty-live', 'Todavía no hay puntos registrados.'));
    return h('div.board', h('h2.act-q', end ? 'Clasificación final' : 'Clasificación'),
      h('ol.board-list', top.map((p, i) => h('li', { class: i < 3 ? 'top' + (i + 1) : '', style: { '--w': p.pts / max, '--d': `${(top.length - i) * 90}ms` } },
        h('span.b-rank', String(i + 1)), h('span.b-name', p.name), h('span.b-bar', h('i')), h('span.b-pts', fmt(p.pts))))));
  }

  /* ---- presentación previa de cada actividad, con cuenta regresiva */
  function drawIntro(it) {
    const acts = items.filter((x) => !isContent(x)), n = acts.indexOf(it) + 1, total = state.introSecs || introSecs(it);
    const gone = Math.max(0, total - (state.introEnds - Date.now()) / 1000);
    return h('div.intro', { class: 't-' + it.type, style: { '--dur': `${total}s`, '--gone': `-${gone}s` } },
      h('div.intro-tile', icon(TYPES[it.type].icon, 72)),
      h('p.intro-kicker', `Actividad ${n} de ${acts.length}`),
      h('h2.intro-name', TYPES[it.type].label),
      h('p.intro-desc', INTRO[it.type]),
      h('div.intro-foot', h('span.intro-count', ring('intro-ring'), h('b.intro-n', String(Math.ceil(total - gone)))), h('span.intro-hint', 'Tené tu celular a mano')));
  }

  /* ---- panel de avance: lo que ve el grupo mientras responde, sin revelar respuestas */
  function buildLive(it) {
    const el = {};
    el.num = h('b', '0'); el.of = h('span', 'de 0 terminaron'); el.ring = ring('lp-ring');
    el.bar = h('i'); el.pct = h('b', '0 %'); el.list = h('ol.lp-list'); el.empty = h('p.lp-empty', 'Aquí aparecen las primeras personas en terminar.');
    el.root = h('div.lp', { class: 't-' + it.type },
      h('div.lp-head', h('span.lp-kind', icon(TYPES[it.type].icon, 18), TYPES[it.type].label), h('h2.act-q', it.data.q?.trim() || TYPES[it.type].label)),
      h('div.lp-body',
        h('div.lp-left', h('div.lp-meter', el.ring, h('div.lp-num', el.num, el.of)),
          h('div.lp-prog', h('span', 'Avance del grupo'), h('span.lp-bar', el.bar), el.pct)),
        h('div.lp-right', h('h3', 'Primeros en terminar'), el.list, el.empty)));
    return { id: it.id, kind: 'full', el, shown: new Set() };
  }
  function buildRow(it) {
    const el = { num: h('b', '0'), of: h('span', ''), bar: h('i'), list: h('span.lp-chips') };
    el.root = h('div.lp-row', h('span.lp-count', el.num, el.of), h('span.lp-bar', el.bar), el.list);
    return { id: it.id, kind: 'row', el, shown: new Set() };
  }
  function updateLive(it) {
    const e = live.el, total = Math.max(players.length, answers.length);
    const done = answers.filter((a) => doneOf(it, a)).sort((a, b) => (a.ms ?? 1e12) - (b.ms ?? 1e12));
    const avg = total ? answers.reduce((s, a) => s + progressOf(it, a), 0) / total : 0;
    e.num.textContent = String(done.length);
    e.bar.style.width = `${Math.round(avg * 100)}%`;
    if (live.kind === 'row') {
      e.of.textContent = ` de ${total} ${total === 1 ? 'respondió' : 'respondieron'}`;
      put(e.list, done.slice(0, 3).map((a, k) => h('span.lp-chip', { class: live.shown.has(a.uid) ? '' : 'new' }, `${k + 1}. ${a.name}`)));
      done.slice(0, 3).forEach((a) => live.shown.add(a.uid));
      return;
    }
    e.of.textContent = `de ${total} ${total === 1 ? 'terminó' : 'terminaron'}`;
    e.pct.textContent = `${Math.round(avg * 100)} %`;
    e.ring.querySelector('.ring-fg').style.strokeDashoffset = String(RING * (1 - (total ? done.length / total : 0)));
    const top = done.slice(0, 6);
    e.empty.hidden = !!top.length;
    put(e.list, top.map((a, k) => h('li', { class: live.shown.has(a.uid) ? '' : 'new' }, h('span.l-rank', String(k + 1)), h('span.l-name', a.name), h('span.l-time', secs(a.ms)))));
    top.forEach((a) => live.shown.add(a.uid));
  }

  function draw() {
    const it = cur(), i = idx(), ended = state.phase === 'end';
    const scoredLive = state.phase === 'active' && TYPES[it?.type]?.scored;
    count.textContent = String(players.length);
    const s = JSON.stringify([state.phase, state.itemId, state.rev, items.length, it && it.data, state.phase === 'lobby' ? players.map((p) => p.uid) : 0, scoredLive ? 0 : answers.map((a) => [a.uid, a.pts, a.value])]);
    if (s !== sig) {
      sig = s; live = null;
      shell.dataset.phase = state.phase;
      if (state.phase === 'lobby') {
        put(stageEl, h('div.lobby',
          h('div.lobby-join', h('div', h('p.lobby-lead', 'Unite desde tu celular'), h('p.lobby-url', (location.host + location.pathname).replace(/\/(index\.html)?$/, '')), h('p.lobby-code', prettyCode(code))), qr(joinUrl(code))),
          h('div.lobby-people', players.length ? players.map((p) => { const fresh = !greeted.has(p.uid); greeted.add(p.uid); return h('span.person', { class: fresh ? 'new' : '' }, p.name); }) : h('p.empty-live', 'Esperando a que entren las primeras personas.'))));
      } else if (state.phase === 'board' || ended) put(stageEl, drawBoard(ended));
      else if (!it) put(stageEl, h('p.empty-live', 'Esta presentación no tiene contenido listo para mostrar.'));
      else if (it.type === 'slide') put(stageEl, h('img.h-slide', { src: it.data.src, alt: `Diapositiva ${i + 1}` }));
      else if (it.type === 'web') put(stageEl);
      else if (state.phase === 'intro') put(stageEl, drawIntro(it));
      else if (scoredLive && it.type === 'quiz') { const v = stage(it, { phase: 'active' }); live = buildRow(it); v.append(live.el.root); put(stageEl, v); }
      else if (scoredLive) { live = buildLive(it); put(stageEl, live.el.root); }
      else put(stageEl, stage(it, { phase: state.phase, answers }));

      strip.hidden = !drawer;
      put(strip, ...items.map((x, k) => h('button.strip-item', { class: x.id === state.itemId ? 'on' : '', onclick: () => { drawer = false; show(k); } },
        h('span.strip-n', String(k + 1)), x.thumb ? h('img', { src: x.thumb, alt: '' }) : h('span.strip-act', icon(TYPES[x.type].icon, 18), titleOf(x)))));
    }
    if (live && it?.id === live.id) updateLive(it);
    syncWeb();

    // barra de control: se reconstruye solo si cambia su estructura, para no perder clics
    const isAct = it && !isContent(it) && (state.phase === 'active' || state.phase === 'reveal');
    const t = it?.data?.time || 0, left = t && state.phase === 'active' ? Math.max(0, Math.ceil(t - (Date.now() - state.startedAt) / 1000)) : null;
    const webPos = it?.type === 'web' && state.phase === 'slide' ? ` · diapositiva ${(state.sub?.i ?? 0) + 1}` : '';
    const bs = [state.phase, i, items.length, drawer, isAct, left != null, webPos].join('|');
    if (bs !== barSig) {
      barSig = bs;
      ansEl = h('span.h-answers'); timerEl = h('span.h-timer');
      put(bar,
        h('div.h-left',
          h('button.hbtn', { title: 'Anterior (←)', disabled: ended || state.phase === 'lobby' || (i <= 0 && state.phase !== 'board' && !webPos), onclick: act.prev }, icon('left')),
          h('span.h-pos', state.phase === 'lobby' ? 'Sala de espera' : ended ? 'Sesión terminada' : `${i + 1} de ${items.length}${webPos}`),
          isAct && ansEl, left != null && timerEl),
        h('div.h-right',
          h('button.hbtn.txt', { title: 'Lista de contenido', disabled: ended, 'aria-pressed': String(drawer), onclick: () => { drawer = !drawer; sig = ''; draw(); } }, icon('grid', 18), 'Contenido'),
          h('button.hbtn.txt', { title: 'Clasificación', disabled: ended || state.phase === 'lobby', 'aria-pressed': String(state.phase === 'board'), onclick: act.toggleBoard }, icon('trophy', 18), 'Clasificación'),
          h('button.hbtn.txt', { title: 'Descargar resultados en Excel', disabled: state.phase === 'lobby', onclick: () => downloadResults(code) }, icon('down', 18), 'Excel'),
          h('button.hbtn', { title: 'Pantalla completa (F)', onclick: fullscreen }, icon('expand', 18)),
          !ended && h('button.hbtn.txt', { title: 'Terminar la sesión', onclick: act.end }, icon('stop', 16), 'Terminar'),
          ended ? h('button.btn.primary.big', { onclick: () => downloadResults(code) }, icon('down', 18), 'Descargar resultados')
            : h('button.btn.primary.big', { disabled: state.phase === 'lobby' && !items.length, onclick: act.next }, primaryLabel(), icon('right', 18))));
    }
    if (isAct) put(ansEl, h('b', String(answers.length)), ` de ${players.length} ${players.length === 1 ? 'respondió' : 'respondieron'}`);
    if (left != null) { put(timerEl, icon('clock', 18), `${left} s`); timerEl.classList.toggle('low', left <= 5); }
  }
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : shell.requestFullscreen?.());

  async function poll() {
    if (busy || state.phase === 'end') return; busy = true;
    try {
      players = await store.getPlayers(code);
      const it = cur();
      if (it && !isContent(it) && (state.phase === 'active' || state.phase === 'reveal')) answers = await store.getAnswers(code, it.id);
    } catch { /* se reintenta en la siguiente vuelta */ }
    busy = false;
    const it = cur(), t = it?.data?.time || 0;
    if (t && state.phase === 'active' && Date.now() - state.startedAt > t * 1000 + 1200) {
      if (TYPES[it.type].scored) act.reveal(); else draw();
    } else draw();
  }
  const timer = setInterval(poll, 1000); poll();
  // La cuenta regresiva de la presentación previa necesita más precisión que el sondeo.
  const fast = setInterval(() => {
    if (state.phase !== 'intro') return;
    const left = (state.introEnds || 0) - Date.now(), n = stageEl.querySelector('.intro-n');
    if (n) n.textContent = String(Math.max(1, Math.ceil(left / 1000)));
    if (left <= 0) begin();
  }, 200);

  const unS = store.watchSession(code, (s) => { if ((s.rev || 0) >= (state.rev || 0) && stable(s) !== stable(state)) { if (s.itemId !== state.itemId) answers = []; state = s; sig = ''; draw(); } });
  const unI = store.watchItems(pid, (list) => {
    const next = list.filter((i) => !problem(i));
    // La consulta periódica trae la misma lista casi siempre: solo se redibuja si de verdad cambió algo.
    if (stable(next.map(({ id, pos, type, data }) => [id, pos, type, data])) === stable(items.map(({ id, pos, type, data }) => [id, pos, type, data]))) return;
    items = next; preload(); sig = ''; draw();
    state = { ...state, iv: Date.now() }; store.setState(code, state).catch(() => {});
  });
  const onKey = (e) => {
    if (e.target.closest('input,textarea,select,dialog')) return;
    if (e.key === ' ' && e.target.closest('button,a')) return;
    if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); act.next(); }
    else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); act.prev(); }
    else if (e.key.toLowerCase() === 'f') fullscreen();
  };
  window.addEventListener('keydown', onKey);
  preload(); draw();
  return () => { clearInterval(timer); clearInterval(fast); unS(); unI(); decks.forEach((f) => f.destroy()); window.removeEventListener('keydown', onKey); };
}
