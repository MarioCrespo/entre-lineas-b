'use strict';

const $ = selector => document.querySelector(selector);
const card = $('#card');
const confettiCanvas = $('#confetti');
const decks = new Map([
  ['Figuras retóricas', ['“', '#6d4ae0']],
  ['Estrofas', ['¶', '#0f766e']],
  ['Esquemas de estrofas', ['≋', '#c2410c']],
  ['Poemas: ¿qué rima tiene?', ['♪', '#4d7c0f']],
  ['Tópicos literarios', ['Æ', '#1d4ed8']]
]);
// Mazos especiales: no son temas del libro, se forman con las tarjetas de todos los temas.
const ALL_DECK = 'Todas las cartas';
const DOUBT_DECK = 'Mi taco de dudas';
const specialDecks = new Map([
  [ALL_DECK, ['★', '#a21caf']],
  [DOUBT_DECK, ['?', '#be123c']]
]);
const deckInfo = name => decks.get(name) || specialDecks.get(name);
const OK_TO_LEAVE = 2; // aciertos seguidos para salir del taco de dudas
const KNOW_MESSAGES = [
  'Esa ya es tuya.',
  'Hasta la sinalefa te hace la ola.',
  'Nivel Selectividad desbloqueado.',
  'Clavada. Ni una coma fuera de sitio.',
  'A este paso corriges tú el examen.',
  'Ritmo impecable; que siga la rima.',
  'Directa al bolsillo.',
  'Punto para ti, cero dudas.',
  'Esto en el comentario de texto entra solo.',
  'Más fácil que hacer una sinalefa.',
  'Ni una duda se ha colado.',
  'Brillante. Siguiente ronda.'
];
const MISS_MESSAGES = [
  'Se apunta a la revancha.',
  'Esta se ha puesto en modo difícil.',
  'Tranquila, esta vuelve luego.',
  'Al montón de «luego te pillo».',
  'A veces el libro tampoco ayuda, todo sea dicho.',
  'Mejor fallarla aquí que el día del examen.',
  'Se queda en el banquillo un rato.',
  'De esta te acuerdas en la segunda vuelta, fijo.',
  'Esta tiene trampa hasta para los de Letras.',
  'A la carpeta de asuntos pendientes.',
  'Casi. La dejamos respirar y volvemos.',
  'Hoy se resiste, mañana cae.'
];

const byId = new Map(TARJETAS.map(item => [item.id, item]));
const storageKey = 'entre-lineas.v1';
const modeStorageKey = 'entre-lineas.mode.v1';
const hintStorageKey = 'entre-lineas.hint.v1';
const statsStorageKey = 'entre-lineas.stats.v1';
let sessions = {};
let stats = {}; // id → { miss: veces que dijo «no me la sé», ok: aciertos seguidos desde el último fallo }
let storageAvailable = true;
let preferredMode = null; // 'normal' | 'reverse' | 'mixed'
let hintSeen = false;
try {
  const mode = localStorage.getItem(modeStorageKey);
  if (['normal', 'reverse', 'mixed'].includes(mode)) preferredMode = mode;
  hintSeen = localStorage.getItem(hintStorageKey) === '1';
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) sessions = saved;
  const savedStats = JSON.parse(localStorage.getItem(statsStorageKey));
  if (savedStats && typeof savedStats === 'object' && !Array.isArray(savedStats)) stats = savedStats;
  // Al actualizar desde la versión 1.0 (sin estadísticas), las falladas guardadas pasan al taco de dudas.
  if (savedStats === null) {
    for (const old of Object.values(sessions)) {
      if (!old || !Array.isArray(old.order) || !Array.isArray(old.grades)) continue;
      old.grades.forEach((grade, i) => {
        const id = old.order[i];
        if (grade === false && byId.has(id)) stats[id] = { miss: 1, ok: 0 };
      });
    }
  }
} catch (error) {
  if (!(error instanceof SyntaxError)) storageAvailable = false;
}

let deck, session, gesture, throwTimer = null, turned = false;
let confettiFrame = 0, confettiWaveTimer = null;
let hintTimer = null, hintFadeTimer = null;
let lastMsgIndex = { know: -1, miss: -1 };

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
    if (key === storageKey) storageAvailable = true;
  }
  catch { storageAvailable = false; }
  $('#storageNotice').hidden = storageAvailable;
}
function save() {
  writeStorage(storageKey, JSON.stringify(sessions));
}
function saveStats() {
  writeStorage(statsStorageKey, JSON.stringify(stats));
}
function inDoubt(id) {
  const st = stats[id];
  return !!st && st.miss > 0 && (st.ok || 0) < OK_TO_LEAVE;
}
// Taco de dudas: primero las más falladas.
function doubtIds() {
  return TARJETAS.filter(item => inDoubt(item.id))
    .sort((a, b) => stats[b.id].miss - stats[a.id].miss)
    .map(item => item.id);
}
function recordGrade(id, known) {
  const st = stats[id] || { miss: 0, ok: 0 };
  if (known) st.ok = (st.ok || 0) + 1; else { st.miss++; st.ok = 0; }
  stats[id] = st;
  saveStats();
}
function validSession(s, name) {
  if (!s || !Array.isArray(s.order) || !s.order.length || !Array.isArray(s.grades)) return false;
  const belongs = specialDecks.has(name) ? id => byId.has(id) : id => byId.get(id)?.mazo === name;
  return s.order.every(belongs) &&
    new Set(s.order).size === s.order.length && s.grades.length <= s.order.length &&
    s.grades.every(grade => typeof grade === 'boolean');
}
function shuffled(ids) {
  const order = ids.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
function stopConfetti() {
  clearTimeout(confettiWaveTimer);
  confettiWaveTimer = null;
  if (confettiFrame) {
    cancelAnimationFrame(confettiFrame);
    confettiFrame = 0;
  }
  if (!confettiCanvas) return;
  try {
    const ctx = confettiCanvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
  } catch {}
}
function launchConfetti(tier) {
  stopConfetti();
  if (!confettiCanvas || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let ctx = null;
  try { ctx = confettiCanvas.getContext('2d'); } catch { ctx = null; }
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  confettiCanvas.width = Math.round(w * dpr);
  confettiCanvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const perfect = tier === 'perfect';
  const colors = perfect
    ? ['#ffd166', '#b6a6ff', '#6d4ae0', '#ff8fab', '#5be49b', '#7cc4ff', '#ffffff']
    : ['#b6a6ff', '#6d4ae0', '#ff8fab', '#5be49b', '#7cc4ff', '#ffd166'];
  const pieces = [];
  function addBurst(originX, originY, baseAngle, spread, speedMin, speedMax, count) {
    for (let i = 0; i < count; i++) {
      const angle = baseAngle + (Math.random() - 0.5) * spread;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      pieces.push({
        x: originX + (Math.random() - 0.5) * (perfect ? w * 0.24 : w * 0.4),
        y: originY + (Math.random() - 0.5) * 36,
        vx: Math.cos(angle) * speed + (Math.random() - 0.5) * 2.5,
        vy: Math.sin(angle) * speed - Math.random() * 2.5,
        size: (perfect ? 6.5 : 6) + Math.random() * 6,
        aspect: 0.45 + Math.random() * 0.45,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.24,
        color: colors[(pieces.length + i) % colors.length],
        round: perfect && i % 4 === 0,
        life: 1
      });
    }
  }

  if (perfect) {
    addBurst(w * 0.5, h * 0.44, -Math.PI / 2, 1.5, 5, 13, 95);
    confettiWaveTimer = setTimeout(() => {
      confettiWaveTimer = null;
      addBurst(w * 0.14, h * 0.52, -Math.PI / 2 + 0.45, 0.8, 6, 13, 40);
      addBurst(w * 0.86, h * 0.52, -Math.PI / 2 - 0.45, 0.8, 6, 13, 40);
    }, 300);
  } else {
    addBurst(w * 0.5, h * 0.42, -Math.PI / 2, 1.4, 5, 12, tier === 'good' ? 60 : 28);
  }

  const fadeStart = perfect ? 2300 : tier === 'good' ? 1600 : 1200;
  const fadeSpan = perfect ? 1200 : tier === 'good' ? 1100 : 900;
  const maxDuration = fadeStart + fadeSpan + 100;
  const start = performance.now();
  function tick(now) {
    const elapsed = now - start;
    ctx.clearRect(0, 0, w, h);
    let alive = 0;
    for (const p of pieces) {
      p.vy += 0.24;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vRot;
      if (elapsed > fadeStart) p.life = Math.max(0, 1 - (elapsed - fadeStart) / fadeSpan);
      if (p.y < h + 30 && p.life > 0.02) {
        alive++;
        ctx.save();
        ctx.globalAlpha = p.life;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size / 2, (-p.size * p.aspect) / 2, p.size, p.size * p.aspect);
        }
        ctx.restore();
      }
    }
    if ((alive > 0 || confettiWaveTimer !== null) && elapsed < maxDuration) confettiFrame = requestAnimationFrame(tick);
    else stopConfetti();
  }
  confettiFrame = requestAnimationFrame(tick);
}
function dismissCardHint(immediate = false) {
  clearTimeout(hintTimer);
  hintTimer = null;
  clearTimeout(hintFadeTimer);
  hintFadeTimer = null;
  const hint = $('#cardHint');
  if (!hint || hint.hidden) return;
  if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    hint.classList.remove('is-hiding');
    hint.hidden = true;
    return;
  }
  hint.classList.add('is-hiding');
  hintFadeTimer = setTimeout(() => {
    hintFadeTimer = null;
    hint.classList.remove('is-hiding');
    hint.hidden = true;
  }, 230);
}
function showCardHint() {
  const hint = $('#cardHint');
  if (!hint || hintSeen) return;
  hintSeen = true;
  writeStorage(hintStorageKey, '1');
  clearTimeout(hintTimer);
  clearTimeout(hintFadeTimer);
  hintFadeTimer = null;
  hint.classList.remove('is-hiding');
  hint.hidden = false;
  hintTimer = setTimeout(() => dismissCardHint(), 4500);
}
function show(view) {
  if (view !== 'end') stopConfetti();
  if (view !== 'study') dismissCardHint(true);
  for (const section of document.querySelectorAll('main > section')) section.hidden = section.id !== view;
  // Una entrada en el historial para que el «atrás» de Android vuelva al inicio en vez de cerrar la app.
  if (view !== 'home' && !(history.state && history.state.inDeck)) history.pushState({ inDeck: true }, '');
}
function goHome() {
  if (history.state && history.state.inDeck) history.back(); else home();
}
window.addEventListener('popstate', () => { if ($('#home').hidden) home(); });
function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}
function cardsOf(name) { return TARJETAS.filter(item => item.mazo === name); }
function deckIds(name) {
  if (name === ALL_DECK) return TARJETAS.map(item => item.id);
  if (name === DOUBT_DECK) return doubtIds();
  return cardsOf(name).map(item => item.id);
}
function syncModeButtons(mode) {
  for (const btn of document.querySelectorAll('.mode-switch button')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode));
  }
}
// Modo de una sesión; las sesiones antiguas solo guardaban «reverse».
function sessionMode(s) {
  if (s && ['normal', 'reverse', 'mixed'].includes(s.mode)) return s.mode;
  return s && s.reverse === true ? 'reverse' : 'normal';
}
// En el modo mezclado, cada carta tiene su sentido sorteado y guardado (no cambia al recargar).
function ensureFlips(s) {
  if (!Array.isArray(s.flips) || s.flips.length !== s.order.length) {
    s.flips = s.order.map(() => Math.random() < 0.5);
  }
}
function isReverseAt(s, n) {
  const mode = sessionMode(s);
  if (mode === 'mixed') { ensureFlips(s); return s.flips[n] === true; }
  return mode === 'reverse';
}
function applyMode(s, mode) {
  s.mode = mode;
  s.reverse = mode === 'reverse';
  if (mode === 'mixed') ensureFlips(s);
}
function setMode(mode) {
  if (throwTimer !== null) return;
  dismissCardHint();
  preferredMode = mode;
  writeStorage(modeStorageKey, mode);
  syncModeButtons(mode);
  if (session && !$('#study').hidden) {
    resetDrag();
    applyMode(session, mode);
    save();
    render();
  }
}
function home() {
  clearTimeout(throwTimer);
  throwTimer = null;
  resetDrag();
  card.style.opacity = '';
  show('home');
  syncModeButtons(preferredMode ?? 'normal');
  armReset(false);
  $('#storageNotice').hidden = storageAvailable;
  const container = $('#decks');
  container.replaceChildren();
  const doubts = doubtIds().length;
  const entries = [...decks, ...specialDecks];
  for (const [name, [symbol, color]] of entries) {
    if (name === ALL_DECK) container.append(element('p', 'Para darlo todo', 'deck-sep'));
    if (name === DOUBT_DECK) {
      const s = sessions[name];
      const pending = validSession(s, name) && s.grades.length < s.order.length;
      const button = element('button', '', 'deck deck-doubt');
      button.type = 'button';
      button.style.setProperty('--accent', color);
      const mark = element('span', symbol, 'mark');
      mark.setAttribute('aria-hidden', 'true');
      const title = element('span', '');
      title.append(element('b', name));
      if (doubts) title.append(element('small', doubts === 1 ? '1 carta que se te resiste' : doubts + ' cartas que se te resisten'));
      else title.append(element('small', 'Vacío: aquí caen las que marques «No me la sé»'));
      if (pending) title.append(element('small', 'Continuar · ' + s.grades.length + '/' + s.order.length));
      button.append(mark, title, element('span', '→'));
      button.disabled = !doubts && !pending;
      button.onclick = () => openDeck(name);
      container.append(button);
      continue;
    }
    const total = deckIds(name).length;
    const s = sessions[name];
    const button = element('button', '', 'deck');
    button.type = 'button';
    button.style.setProperty('--accent', color);
    const mark = element('span', symbol, 'mark');
    mark.setAttribute('aria-hidden', 'true');
    const title = element('span', '');
    title.append(element('b', name));
    const valid = validSession(s, name);
    // En cada repaso solo entran las falladas. Las que quedan fuera ya se saben.
    const known = valid ? total - s.order.length + s.grades.filter(Boolean).length : 0;
    title.append(element('small', 'Te sabes ' + known + ' de ' + total));
    if (valid) {
      const count = s.grades.length + '/' + s.order.length;
      if (s.grades.length === s.order.length) title.append(element('small', 'Ver resumen'));
      else if (s.retry || s.order.length < total) title.append(element('small', 'Repaso de falladas · ' + count));
      else if (s.grades.length) title.append(element('small', 'Continuar · ' + count));
    }
    const bar = element('span', '', 'deck-bar');
    const fill = element('span', '');
    fill.style.width = (known / total * 100) + '%';
    bar.append(fill);
    title.append(bar);
    button.append(mark, title, element('span', '→'));
    button.onclick = () => openDeck(name);
    container.append(button);
  }
}
let resetTimer = null;
function armReset(armed) {
  clearTimeout(resetTimer);
  resetTimer = null;
  const btn = $('#reset');
  btn.classList.toggle('is-armed', armed);
  btn.textContent = armed ? '⚠️ ¿Segura? Toca otra vez para borrarlo todo' : '🧹 Borrar mi progreso';
  if (armed) resetTimer = setTimeout(() => armReset(false), 4000);
}
function resetProgress() {
  if (!$('#reset').classList.contains('is-armed')) { armReset(true); return; }
  sessions = {};
  stats = {};
  session = null;
  save();
  saveStats();
  home();
  $('#resetDone').hidden = false;
  setTimeout(() => { $('#resetDone').hidden = true; }, 3500);
}
function newRound(ids, retry = false) {
  if (!ids.length) { goHome(); return; }
  const mode = preferredMode ?? sessionMode(session);
  // El taco de dudas sale en orden: primero las más falladas.
  session = { order: deck === DOUBT_DECK && !retry ? ids.slice() : shuffled(ids), grades: [], retry };
  applyMode(session, mode);
  sessions[deck] = session;
  save();
  render(true);
}
function openDeck(name) {
  deck = name;
  document.documentElement.style.setProperty('--accent', deckInfo(name)[1]);
  session = sessions[name];
  // El taco de dudas terminado se vuelve a formar con las dudas de ahora.
  const stale = name === DOUBT_DECK && session && session.grades?.length === session.order?.length;
  if (!stale && validSession(session, name)) {
    applyMode(session, preferredMode ?? sessionMode(session));
    render(true);
  } else {
    session = null;
    newRound(deckIds(name));
  }
}
function example(face, item, showAuthor = true) {
  if (!item.ejemplo) return;
  const quote = element('blockquote', item.ejemplo);
  if (showAuthor && item.autor) quote.append(element('cite', item.autor));
  face.append(quote);
}
function definition(face, item) { face.append(element('p', item.definicion, 'definition')); }
function setTurn(value) {
  if (value) dismissCardHint();
  turned = value;
  card.classList.toggle('turned', value);
  const front = $('.front'), rear = $('.rear');
  front.setAttribute('aria-hidden', String(value));
  rear.setAttribute('aria-hidden', String(!value));
  card.setAttribute('aria-label', (value ? rear : front).textContent.replace(/\s+/g, ' ').trim() + '. Girar tarjeta');
}
function updatePiles() {
  const knowCount = session.grades.filter(Boolean).length;
  const missCount = session.grades.length - knowCount;
  const missBtn = $('#miss');
  const knowBtn = $('#know');
  missBtn.textContent = '😵 No me la sé · ' + missCount;
  knowBtn.textContent = '😎 Me la sé · ' + knowCount;
  missBtn.classList.toggle('has-cards', missCount > 0);
  knowBtn.classList.toggle('has-cards', knowCount > 0);
}
function pickMessage(known) {
  const list = known ? KNOW_MESSAGES : MISS_MESSAGES;
  const key = known ? 'know' : 'miss';
  let idx = Math.floor(Math.random() * list.length);
  if (list.length > 1 && idx === lastMsgIndex[key]) idx = (idx + 1) % list.length;
  lastMsgIndex[key] = idx;
  return list[idx];
}
function showThrowFeedback(known) {
  const pill = element('span', pickMessage(known), 'feedback-pill ' + (known ? 'is-know' : 'is-miss'));
  $('#feedback').replaceChildren(pill);
}
function bumpPile(known) {
  const pile = $(known ? '#know' : '#miss');
  pile.classList.remove('bump');
  void pile.offsetWidth;
  pile.classList.add('bump');
}
function showSwipeEffect(known, intensity = 1) {
  card.classList.add('dragging');
  card.classList.toggle('is-know', known);
  card.classList.toggle('is-miss', !known);
  const alpha = (intensity * 0.34).toFixed(3);
  $('.swipe-tint').style.backgroundColor = known
    ? 'rgba(34, 197, 94, ' + alpha + ')'
    : 'rgba(244, 63, 94, ' + alpha + ')';
  const stampOpacity = Math.min(1, intensity * 1.25).toFixed(3);
  const stampScale = (0.82 + intensity * 0.22).toFixed(3);
  const knowStamp = $('.stamp-know');
  const missStamp = $('.stamp-miss');
  if (known) {
    knowStamp.style.opacity = stampOpacity;
    knowStamp.style.transform = 'rotate(-14deg) scale(' + stampScale + ')';
    missStamp.style.opacity = '0';
  } else {
    missStamp.style.opacity = stampOpacity;
    missStamp.style.transform = 'rotate(14deg) scale(' + stampScale + ')';
    knowStamp.style.opacity = '0';
  }
}
function clearSwipeEffect() {
  card.classList.remove('dragging', 'is-know', 'is-miss');
  $('.swipe-tint').style.backgroundColor = '';
  $('.stamp-know').style.opacity = '0';
  $('.stamp-miss').style.opacity = '0';
}
function render(clearFeedback = false) {
  const n = session.grades.length;
  if (n === session.order.length) {
    const wasEnd = !$('#end').hidden;
    show('end');
    const known = session.grades.filter(Boolean).length;
    const perfect = known === n;
    $('#end').classList.toggle('is-perfect', perfect);
    $('.finish').classList.toggle('is-perfect', perfect);
    $('#endDeck').textContent = deck;
    $('#endBadge').hidden = !perfect;
    $('#endBadge').textContent = session.retry ? '100 % · Repaso clavado' : '100 % · Sin fallos';
    if (perfect) {
      $('#endTitle').replaceChildren('¡Pleno', document.createElement('br'), 'absoluto!');
    } else {
      $('#endTitle').replaceChildren('¡Mazo', document.createElement('br'), 'terminado!');
    }
    $('#summary').textContent = 'Te sabes ' + known + ' de ' + n + '.';
    let spark, endMsg;
    if (perfect) {
      spark = '🏆';
      endMsg = session.retry
        ? '¡Remontada perfecta! Ya te sabes el mazo entero.'
        : '¡Ni un fallo! Hoy te has pasado el tema de principio a fin.';
    } else if (known > n / 2) {
      spark = '🎉';
      endMsg = 'Vas muy bien encaminada. Un repaso rápido a las que faltan y lo bordas.';
    } else {
      spark = '💪';
      endMsg = 'Buen primer tanteo. Dale a repasar las que no te sabes y verás cómo suben.';
    }
    $('#endSpark').textContent = spark;
    $('#endMessage').textContent = endMsg;
    $('#retry').hidden = perfect;
    $('#restart').hidden = deck === DOUBT_DECK && !doubtIds().length;
    if (deck === DOUBT_DECK) {
      const left = doubtIds().length;
      endMsg = left
        ? (left === 1 ? 'Te queda 1 carta en el taco de dudas.' : 'Te quedan ' + left + ' cartas en el taco de dudas.') + ' Cada carta sale del taco al acertarla dos veces seguidas.'
        : '¡Taco de dudas vacío! Ya no se te resiste ninguna.';
      $('#endMessage').textContent = endMsg;
    }
    (perfect ? $('#restart') : $('#retry')).focus();
    if (!wasEnd) launchConfetti(perfect ? 'perfect' : known > n / 2 ? 'good' : 'low');
    return;
  }
  show('study');
  const item = byId.get(session.order[n]);
  card.style.setProperty('--accent', specialDecks.has(deck) ? decks.get(item.mazo)[1] : '');
  const remaining = session.order.length - n;
  $('.stack-1').hidden = remaining < 2;
  $('.stack-2').hidden = remaining < 3;
  $('.stack-3').hidden = remaining < 4;
  $('#deckTitle').textContent = deck;
  $('#count').textContent = 'Carta ' + (n + 1) + ' de ' + session.order.length;
  $('#progress').max = session.order.length;
  $('#progress').value = n;
  syncModeButtons(sessionMode(session));
  updatePiles();
  const reverse = isReverseAt(session, n);
  const front = $('.front'), rear = $('.rear');
  front.classList.toggle('is-reverse', reverse);
  const scheme = item.esquema;
  const poem = item.poema;
  front.replaceChildren(element('span', reverse && !poem ? (scheme ? '¿Cuál es su esquema?' : '¿Qué concepto es?') : item.grupo, 'label'));
  rear.replaceChildren(element('span', specialDecks.has(deck) ? item.mazo + ' · ' + item.grupo : item.grupo, 'label'));
  const rearBody = element('div', '', 'rear-body');
  if (poem) {
    // Mazo de poemas: siempre el poema delante y su rima detrás (no tiene sentido al revés).
    // Un verso por línea; si un verso no cabe, sigue con sangría para que se vea dónde acaba (y su rima).
    const long = poem.length > 260;
    const quote = element('blockquote', '', long ? 'poem long' : 'poem');
    for (const line of poem.split('\n')) quote.append(element('span', line, line ? 'verse' : 'gap'));
    quote.append(element('cite', item.autor + ' · ' + item.nombre));
    front.append(quote);
    rearBody.append(element('h2', scheme, scheme.length > 30 ? 'scheme small' : 'scheme'));
  } else if (scheme) {
    // Mazo de esquemas: el esquema métrico por un lado y el nombre de la estrofa por el otro.
    if (reverse) {
      front.append(element('h2', item.nombre));
      rearBody.append(element('h2', scheme, 'scheme'));
    } else {
      front.append(element('h2', scheme, 'scheme'));
      rearBody.append(element('h2', item.nombre));
    }
  } else if (reverse) {
    definition(front, item);
    if (!item.ocultarEjemploAlReves) example(front, item, false);
    rearBody.append(element('h2', item.nombre));
  } else {
    front.append(element('h2', item.nombre));
  }
  if (item.alias) rearBody.append(element('p', item.alias, 'alias'));
  if (item.traduccion) rearBody.append(element('p', item.traduccion, 'translation'));
  if (!reverse || scheme) definition(rearBody, item);
  if (poem) {
    rearBody.append(element('cite', item.autor + ' · ' + item.nombre));
  } else if (scheme) {
    // Las cartas de esquemas no llevan ejemplo.
  } else if (!reverse || item.ocultarEjemploAlReves) {
    example(rearBody, item);
  } else if (item.autor) {
    rearBody.append(element('cite', item.autor));
  }
  if (item.truco) rearBody.append(element('p', '💡 Tu truco · ' + item.truco, 'tip'));
  if (item.extra) rearBody.append(element('p', item.extra, 'extra'));
  if (item.relacionados?.length) rearBody.append(element('p', '🔗 Relacionado: ' + item.relacionados.join(', '), 'related'));
  const misses = stats[item.id]?.miss || 0;
  if (deck === DOUBT_DECK && misses) rearBody.append(element('p', '😬 Se te ha resistido ' + (misses === 1 ? '1 vez' : misses + ' veces'), 'related'));
  if (item.pendiente) rearBody.append(element('p', 'Definición pendiente de cotejar con el libro.', 'label'));
  rear.append(rearBody);
  // Restablecer el anverso antes de mostrar los datos de la carta siguiente.
  const inner = $('.flip');
  inner.style.transition = 'none';
  setTurn(false);
  void inner.offsetWidth;
  inner.style.transition = '';
  front.scrollTop = rear.scrollTop = 0;
  card.classList.remove('card-enter');
  void card.offsetWidth;
  card.classList.add('card-enter');
  if (clearFeedback) $('#feedback').replaceChildren();
  card.focus({ preventScroll: true });
  if (clearFeedback && !hintSeen) showCardHint();
}
function classify(known) {
  if (throwTimer !== null || $('#study').hidden) return;
  dismissCardHint();
  gesture = null;
  card.classList.remove('card-enter');
  recordGrade(session.order[session.grades.length], known);
  session.grades.push(known);
  save();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) {
    try { navigator.vibrate?.(known ? 12 : [12, 36, 12]); } catch {}
  }
  const stageRect = $('.stage').getBoundingClientRect();
  const pileRect = $(known ? '#know' : '#miss').getBoundingClientRect();
  let targetTransform;
  if (stageRect.width > 0 && pileRect.width > 0) {
    const dx = (pileRect.left + pileRect.width / 2) - (stageRect.left + stageRect.width / 2);
    const dy = (pileRect.top + pileRect.height / 2) - (stageRect.top + stageRect.height / 2);
    targetTransform = 'translate(' + Math.round(dx) + 'px, ' + Math.round(dy) + 'px) scale(0.24) rotate(' + (known ? 18 : -18) + 'deg)';
  } else {
    targetTransform = 'translateX(' + (known ? 125 : -125) + 'vw) rotate(' + (known ? 18 : -18) + 'deg)';
  }
  if (!reduced) {
    showSwipeEffect(known, 0.95);
    void card.offsetWidth;
  }
  card.style.transition = reduced ? 'none' : 'transform .28s cubic-bezier(.22, .85, .36, 1), opacity .26s ease-in';
  card.style.transform = targetTransform;
  card.style.opacity = '0';
  throwTimer = setTimeout(() => {
    card.style.transition = 'none';
    card.style.transform = '';
    card.style.opacity = '';
    clearSwipeEffect();
    throwTimer = null;
    render();
    if (!$('#study').hidden) {
      bumpPile(known);
      showThrowFeedback(known);
    }
  }, reduced ? 0 : 285);
}
function resetDrag() {
  gesture = null;
  clearSwipeEffect();
  card.style.transition = 'transform .16s ease-out';
  card.style.transform = '';
}
card.onanimationend = e => { if (e.target === card) card.classList.remove('card-enter'); };
card.onpointerdown = e => {
  if (throwTimer !== null || gesture || !e.isPrimary || e.button !== 0) return;
  dismissCardHint();
  card.classList.remove('card-enter');
  gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, start: performance.now(), moved: false, horizontal: false };
  card.setPointerCapture(e.pointerId);
  card.style.transition = 'none';
};
card.onpointermove = e => {
  if (gesture?.id !== e.pointerId) return;
  const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
  if (!gesture.moved && Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
    gesture.moved = true;
    gesture.horizontal = Math.abs(dx) > Math.abs(dy);
  }
  if (gesture.horizontal) {
    const tilt = Math.max(-14, Math.min(14, dx / 12));
    const liftY = Math.max(-16, Math.min(16, dy * 0.12));
    card.style.transform = 'translate(' + dx + 'px, ' + liftY + 'px) rotate(' + tilt + 'deg)';
    const intensity = Math.min(1, Math.abs(dx) / Math.max(90, card.clientWidth * 0.32));
    showSwipeEffect(dx > 0, intensity);
  }
};
card.onpointerup = e => {
  if (gesture?.id !== e.pointerId) return;
  const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
  const distance = Math.abs(dx);
  const speed = distance / Math.max(1, performance.now() - gesture.start);
  if (distance > Math.abs(dy) && (!gesture.moved || gesture.horizontal) &&
      (distance > card.clientWidth * .24 || (distance > 32 && speed > .5))) {
    classify(dx > 0);
  } else {
    if (!gesture.moved && Math.max(distance, Math.abs(dy)) <= 8) setTurn(!turned);
    resetDrag();
  }
};
card.onlostpointercapture = card.onpointercancel = e => { if (gesture?.id === e.pointerId) resetDrag(); };
card.onclick = e => { if (throwTimer === null && e.detail === 0) setTurn(!turned); };
card.onkeydown = e => {
  if (throwTimer !== null || e.repeat || !['Enter', ' ', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  if (e.key.startsWith('Arrow')) classify(e.key === 'ArrowRight');
  else setTurn(!turned);
};
$('#know').onclick = () => classify(true);
$('#miss').onclick = () => classify(false);
for (const btn of document.querySelectorAll('.mode-switch button')) {
  btn.onclick = () => setMode(btn.dataset.mode);
}
for (const button of document.querySelectorAll('.back')) button.onclick = goHome;
$('#retry').onclick = () => newRound(session.order.filter((_, i) => !session.grades[i]), true);
$('#restart').onclick = () => newRound(deckIds(deck));
$('#reset').onclick = resetProgress;
home();
if (!window.Capacitor && ['https:', 'http:'].includes(location.protocol) && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
  // Cuando se publica una versión nueva, recargar una vez para que se vea sin tener que abrir la app dos veces.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
}
