import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.0.0/+esm';
import { Board, pieceSVG } from './board.js';
import { Net, CODE_RE } from './net.js';
import { BOTS, botFor, bestMove } from './bots.js';

const $ = s => document.querySelector(s);

// Build DOM without innerHTML so names and chat from other people stay plain text.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  Object.assign(el, props);
  el.append(...kids.flat().filter(k => k || k === 0));
  return el;
}
const btn = (label, onclick, className = '', props = {}) => h('button', { type: 'button', textContent: label, onclick, className, ...props });

// ---------- saved data ----------
// ?p=2 gives a second identity in the same browser (handy for testing).
const KEY = 'rookery:' + (new URLSearchParams(location.search).get('p') || '1');
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(n => ALPHABET[n % 32]).join('');
const cleanName = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Player';

let data = {};
try { data = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
data.code ||= newCode();
data.name ||= 'Player ' + data.code.slice(0, 3);
data.friends ||= {};
data.requests ||= {};
data.theme ||= 'walnut';
data.sound ??= true;
const save = () => localStorage.setItem(KEY, JSON.stringify(data));
save();

let game = data.game || null;
let viewPly = null; // null = latest position
let chess = new Chess(); // the latest position
let pendingOut = null; // challenge we sent

// ---------- little UI helpers ----------
function toast(text) {
  const t = h('div', { className: 'toast', textContent: text });
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3500);
}

const modal = $('#modal');
function ask(title, ...body) {
  if (modal.dataset.from) { net.send(modal.dataset.from, { t: 'challenge-decline' }); delete modal.dataset.from; }
  modal.textContent = '';
  modal.append(h('div', { className: 'col' }, h('h2', { textContent: title }), ...body));
  if (!modal.open) modal.showModal();
}
const closeModal = () => modal.open && modal.close();
const confirmAsk = (title, yes, then) => ask(title, h('div', { className: 'row' },
  btn(yes, () => { closeModal(); then(); }, 'primary'), btn('Cancel', closeModal)));

let audio;
function sound(kind) {
  if (!data.sound) return;
  audio ||= new AudioContext();
  audio.resume();
  const notes = { move: [[190, 0]], capture: [[130, 0], [90, .03]], check: [[520, 0], [660, .09]], end: [[392, 0], [494, .12], [587, .24]], ping: [[660, 0], [880, .1]] }[kind];
  for (const [freq, at] of notes) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + .14);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .15);
  }
}

const hue = code => [...code].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 0);
const avatar = (name, code) => h('div', { className: 'avatar', textContent: name[0].toUpperCase(), style: `background:hsl(${hue(code)} 45% 42%)` });

// ---------- network ----------
let wasOnline = false;
const net = window.rookeryNet = new Net(data.code, {
  onStatus(text, cls) { const s = $('#net-status'); s.textContent = text; s.className = 'pill ' + cls; },
  onOpen(code) {
    net.send(code, { t: 'hello', name: data.name });
    if (data.friends[code]?.pending) net.send(code, { t: 'friend-req', name: data.name });
    if (game?.mode === 'online' && game.opp === code) sendSync();
  },
  onPresence() {
    const now = game?.mode === 'online' && net.online(game.opp);
    if (game?.mode === 'online' && !game.result && wasOnline !== now) toast(now ? 'Opponent connected' : 'Opponent disconnected');
    wasOnline = now;
    if (pendingOut && !net.online(pendingOut.code)) { pendingOut = null; closeModal(); }
    renderFriends(); renderPlayers();
  },
  onMessage,
});

function connectAll() {
  const codes = new Set(Object.keys(data.friends));
  if (game?.mode === 'online' && !game.result) codes.add(game.opp);
  codes.forEach(c => net.connect(c));
}
setInterval(connectAll, 8000);
setTimeout(connectAll, 1500);

function addFriend(raw) {
  const code = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!CODE_RE.test(code)) return toast('A friend code is 8 letters and numbers');
  if (code === data.code) return toast("That's your own code");
  if (data.requests[code]) return acceptFriend(code);
  if (data.friends[code] && !data.friends[code].pending) return toast('Already your friend');
  data.friends[code] ||= { name: code, pending: true, w: 0, l: 0, d: 0 };
  save(); renderFriends();
  if (!net.send(code, { t: 'friend-req', name: data.name })) net.connect(code);
  toast('Request will arrive when they have the site open');
}

function acceptFriend(code) {
  const name = data.requests[code] || data.friends[code]?.name || code;
  delete data.requests[code];
  data.friends[code] = { w: 0, l: 0, d: 0, ...data.friends[code], name, pending: false };
  save(); renderFriends();
  if (!net.send(code, { t: 'friend-ok', name: data.name })) net.connect(code);
}

function onMessage(code, m) {
  const friend = data.friends[code];
  if (m.t === 'hello') {
    if (friend) { friend.name = cleanName(m.name); save(); renderFriends(); renderPlayers(); }
    return;
  }
  if (m.t === 'friend-req') {
    if (friend) return acceptFriend(code); // we already asked them, or already friends
    if (!data.requests[code] && Object.keys(data.requests).length >= 20) return;
    if (!data.requests[code]) { sound('ping'); toast(cleanName(m.name) + ' wants to be friends'); }
    data.requests[code] = cleanName(m.name);
    save(); return renderFriends();
  }
  if (!friend) return;
  if (m.t === 'friend-ok') {
    if (friend.pending) toast(cleanName(m.name) + ' is now your friend');
    Object.assign(friend, { name: cleanName(m.name), pending: false });
    save(); return renderFriends();
  }
  if (friend.pending) return;

  if (m.t === 'challenge') return onChallenge(code, m);
  if (m.t === 'challenge-cancel') { if (modal.dataset.from === code) { closeModal(); toast('Challenge withdrawn'); } return; }
  if (m.t === 'challenge-decline') {
    if (pendingOut?.code === code) { pendingOut = null; closeModal(); toast(m.busy ? 'They are in another game' : 'Challenge declined'); }
    return;
  }
  if (m.t === 'challenge-accept') {
    if (pendingOut?.code !== code || pendingOut.id !== m.id) return;
    const { id, tc, color } = pendingOut;
    pendingOut = null; closeModal();
    return startGame({ gid: id, mode: 'online', opp: code, myColor: color, tc });
  }
  if (m.t === 'sync') return onSync(code, m);

  if (game?.mode !== 'online' || game.opp !== code || m.gid !== game.gid) return;
  const theirs = game.myColor === 'w' ? 'b' : 'w';
  if (m.t === 'chat') {
    game.chat.push({ me: false, text: String(m.text).slice(0, 300) });
    save(); sound('ping'); return renderSide();
  }
  if (game.result) return;
  if (m.t === 'move') {
    if (m.ply !== game.moves.length + 1 || chess.turn() !== theirs) return sendSync();
    if (!applyMove({ from: m.from, to: m.to, promotion: m.promotion }, m.clocks)) sendSync();
  } else if (m.t === 'resign') finish(game.myColor, 'resignation');
  else if (m.t === 'timeout') finish(game.myColor, 'time');
  else if (m.t === 'draw-offer') { game.offer = 'draw'; sound('ping'); renderSide(); }
  else if (m.t === 'takeback-offer') { game.offer = 'takeback'; sound('ping'); renderSide(); }
  else if (m.t === 'draw-accept' && game.sent === 'draw') finish(null, 'agreement');
  else if (m.t === 'takeback-accept' && game.sent === 'takeback') takeBack(game.myColor);
  else if (m.t === 'decline') { game.sent = null; toast('Offer declined'); renderSide(); }
}

const toOpp = msg => net.send(game.opp, { ...msg, gid: game.gid });

function sendSync() {
  if (game?.mode !== 'online') return;
  toOpp({ t: 'sync', moves: game.moves, rev: game.rev, clocks: clocksNow(), result: game.result, tc: game.tc, yourColor: game.myColor === 'w' ? 'b' : 'w' });
}

const validClocks = c => c && Number.isFinite(c.w) && Number.isFinite(c.b);
const validTc = tc => tc === null || (Number.isFinite(tc?.base) && Number.isFinite(tc?.inc) && tc.base > 0 && tc.base <= 180 && tc.inc >= 0 && tc.inc <= 60);

// Whoever has seen more of the game wins the merge (rev counts takebacks).
function onSync(code, m) {
  if (!Array.isArray(m.moves) || !validTc(m.tc) || !['w', 'b'].includes(m.yourColor)) return;
  if (!game || game.mode !== 'online' || game.gid !== m.gid) {
    // We lost the start of this game (closed the tab while accepting).
    if (data.accepted !== m.gid || (game?.mode === 'online' && !game.result)) return;
    startGame({ gid: m.gid, mode: 'online', opp: code, myColor: m.yourColor, tc: m.tc });
  }
  if (game.opp !== code) return;
  const newer = m.rev > game.rev || (m.rev === game.rev && m.moves.length > game.moves.length);
  if (newer) {
    const test = new Chess();
    try { m.moves.forEach(x => test.move(x)); } catch { return; }
    chess = test;
    Object.assign(game, { moves: m.moves, rev: m.rev, offer: null, sent: null });
    if (game.tc && validClocks(m.clocks)) { game.clocks = m.clocks; game.turnStart = m.moves.length ? Date.now() : null; }
    viewPly = null;
  }
  if (m.result && !game.result && ['w', 'b', null].includes(m.result.winner)) finish(m.result.winner, String(m.result.reason).slice(0, 30));
  else if (!newer && (m.rev < game.rev || m.moves.length < game.moves.length || (game.result && !m.result))) sendSync();
  save(); render();
}

// ---------- challenges ----------
const TIMES = [['No clock', null], ['1 min', 1, 0], ['3 | 2', 3, 2], ['5 min', 5, 0], ['10 min', 10, 0], ['15 | 10', 15, 10]];
const tcName = tc => tc ? `${tc.base} min${tc.inc ? ' + ' + tc.inc + 's' : ''}` : 'no clock';
const busy = () => game?.mode === 'online' && !game.result;

function choices(options, current, pick) {
  const box = h('div', { className: 'choices' });
  for (const [label, value] of options) {
    box.append(btn(label, e => {
      [...box.children].forEach(c => c.classList.toggle('on', c === e.target));
      pick(value);
    }, value === current ? 'on' : ''));
  }
  return box;
}
const timeChoices = TIMES.map(([label, base, inc]) => [label, base ? `${base},${inc}` : '']);
const parseTc = s => s ? { base: +s.split(',')[0], inc: +s.split(',')[1] } : null;

function setupDialog(title, { extra, go, label }) {
  let time = data.lastTime ?? '10,0', color = 'r';
  ask(title,
    h('h3', { textContent: 'Time' }), choices(timeChoices, time, v => time = v),
    h('h3', { textContent: 'You play' }), choices([['Random', 'r'], ['White', 'w'], ['Black', 'b']], color, v => color = v),
    extra,
    h('div', { className: 'row' }, btn(label, () => {
      data.lastTime = time; save(); closeModal();
      go(parseTc(time), color === 'r' ? (Math.random() < .5 ? 'w' : 'b') : color);
    }, 'primary'), btn('Cancel', closeModal)));
}

function challenge(code, preset) {
  if (busy()) return toast('Finish your current game first');
  const send = (tc, color) => {
    pendingOut = { code, id: newCode(), tc, color };
    if (!net.send(code, { t: 'challenge', id: pendingOut.id, tc, color })) return toast('They are offline');
    ask('Waiting for ' + data.friends[code].name + '…', btn('Cancel challenge', () => {
      net.send(code, { t: 'challenge-cancel' }); pendingOut = null; closeModal();
    }));
  };
  if (preset) return send(preset.tc, preset.color);
  setupDialog('Challenge ' + data.friends[code].name, { go: send, label: 'Send challenge' });
}

function onChallenge(code, m) {
  if (!validTc(m.tc) || !['w', 'b'].includes(m.color) || !CODE_RE.test(m.id)) return;
  if (busy() || pendingOut || modal.dataset.from) return net.send(code, { t: 'challenge-decline', busy: true });
  const mine = m.color === 'w' ? 'b' : 'w';
  sound('ping');
  const answer = yes => {
    delete modal.dataset.from; closeModal();
    if (!yes) return net.send(code, { t: 'challenge-decline' });
    data.accepted = m.id;
    if (!net.send(code, { t: 'challenge-accept', id: m.id })) return toast('They went offline');
    startGame({ gid: m.id, mode: 'online', opp: code, myColor: mine, tc: m.tc });
  };
  ask(data.friends[code].name + ' challenges you!',
    h('p', { textContent: `${tcName(m.tc)} · you play ${mine === 'w' ? 'White' : 'Black'}` }),
    h('div', { className: 'row' }, btn('Accept', () => answer(true), 'primary'), btn('Decline', () => answer(false))));
  modal.dataset.from = code;
}
modal.addEventListener('close', () => {
  if (modal.open) return;
  // Escape key on a challenge popup counts as declining / cancelling.
  if (modal.dataset.from) { net.send(modal.dataset.from, { t: 'challenge-decline' }); delete modal.dataset.from; }
});
modal.addEventListener('cancel', () => {
  if (pendingOut) { net.send(pendingOut.code, { t: 'challenge-cancel' }); pendingOut = null; }
});

// ---------- game ----------
function startGame(opts) {
  const ms = opts.tc ? opts.tc.base * 60000 : 0;
  game = { moves: [], rev: 0, clocks: { w: ms, b: ms }, turnStart: null, result: null, chat: [], offer: null, sent: null, ...opts };
  data.game = game; save();
  chess = new Chess(); viewPly = null;
  wasOnline = game.mode === 'online' && net.online(game.opp);
  board.setFlipped(game.myColor === 'b');
  closeModal(); sound('ping'); render(); think();
}

function leaveGame() {
  game = null; data.game = null; save();
  chess = new Chess(); viewPly = null;
  board.setFlipped(false); render();
}

function clocksNow() {
  const c = { ...game.clocks };
  if (game.turnStart && !game.result) c[chess.turn()] -= Date.now() - game.turnStart;
  return c;
}

// received: the opponent's own clock reading, which we trust over ours
function applyMove(move, received) {
  const mover = chess.turn();
  const clocks = clocksNow();
  let made;
  try { made = chess.move(move); } catch { return false; }
  game.moves.push({ from: made.from, to: made.to, promotion: made.promotion });
  if (game.tc) {
    if (validClocks(received)) game.clocks = { w: received.w, b: received.b };
    else {
      if (game.turnStart) clocks[mover] += game.tc.inc * 1000;
      game.clocks = clocks;
    }
    game.turnStart = Date.now();
  }
  game.offer = game.sent = null;
  if (viewPly !== null && mover !== game.myColor) toast('New move played');
  else viewPly = null;
  sound(chess.inCheck() ? 'check' : made.captured ? 'capture' : 'move');
  if (chess.isCheckmate()) finish(mover, 'checkmate');
  else if (chess.isStalemate()) finish(null, 'stalemate');
  else if (chess.isInsufficientMaterial()) finish(null, 'insufficient material');
  else if (chess.isThreefoldRepetition()) finish(null, 'repetition');
  else if (chess.isDraw()) finish(null, 'the fifty-move rule');
  else { save(); render(); }
  return true;
}

function finish(winner, reason) {
  if (!game || game.result) return;
  game.clocks = clocksNow();
  game.turnStart = null;
  game.result = { winner, reason };
  game.offer = game.sent = null;
  if (game.mode === 'online') {
    const f = data.friends[game.opp];
    if (f && game.moves.length) f[winner === null ? 'd' : winner === game.myColor ? 'w' : 'l']++;
  }
  save(); sound('end'); render();
}

function takeBack(color) {
  // Undo until it is `color`'s turn again, with at least one move removed.
  do { if (!chess.undo()) break; game.moves.pop(); } while (chess.turn() !== color);
  game.rev++;
  game.offer = game.sent = null;
  if (game.tc) game.turnStart = game.moves.length ? Date.now() : null;
  viewPly = null; save(); render();
}

const myTurn = () => game && !game.result && viewPly === null && (game.mode === 'local' || chess.turn() === game.myColor)
  && (game.mode !== 'online' || net.online(game.opp));

const board = new Board($('#board'), {
  canMove: sq => myTurn() ? chess.moves({ square: sq, verbose: true }) : [],
  onMove(from, to) {
    const options = chess.moves({ square: from, verbose: true }).filter(m => m.to === to);
    const play = promotion => {
      if (!myTurn() || !applyMove({ from, to, promotion })) return render();
      if (game.mode === 'online') toOpp({ t: 'move', ply: game.moves.length, from, to, promotion, clocks: game.clocks });
      think();
    };
    if (!options.some(m => m.promotion)) return play();
    render();
    ask('Promote to', h('div', { className: 'choices promo' }, ['q', 'r', 'b', 'n'].map(p =>
      h('button', { type: 'button', innerHTML: pieceSVG(chess.turn(), p), ariaLabel: p, onclick: () => { closeModal(); play(p); } }))));
  },
});

// ---------- computer opponent ----------
let thinkId = 0;
function think() {
  if (game?.mode !== 'ai' || game.result || chess.turn() === game.myColor) return;
  const id = ++thinkId, gid = game.gid, bot = botFor(game.level);
  const current = () => id === thinkId && game?.gid === gid && !game.result;
  const play = move => setTimeout(() => current() && applyMove(move), 350);
  if (Math.random() < (bot.blunder || 0)) {
    const legal = chess.moves({ verbose: true });
    return play(legal[Math.floor(Math.random() * legal.length)]);
  }
  bestMove(game.moves, bot, game.tc ? clocksNow()[chess.turn()] / 20 : Infinity).then(
    move => current() && play(move),
    () => current() && toast('Stockfish could not load. Check your connection and refresh.'));
}

// ---------- rendering ----------
function render() { renderBoard(); renderPlayers(); renderSide(); renderFriends(); }

function renderBoard() {
  let shown = chess;
  const ply = viewPly ?? game?.moves.length ?? 0;
  if (viewPly !== null) {
    shown = new Chess();
    game.moves.slice(0, viewPly).forEach(m => shown.move(m));
  }
  const check = shown.inCheck() && shown.board().flat().find(p => p?.type === 'k' && p.color === shown.turn())?.square;
  board.render(shown, { last: game?.moves[ply - 1], check });
}

const fmt = ms => {
  ms = Math.max(0, ms);
  const s = Math.floor(ms / 1000);
  return ms < 20000 ? (ms / 1000).toFixed(1) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function playerName(color) {
  if (!game) return color === 'w' ? data.name : 'Opponent';
  if (game.mode === 'local') return color === 'w' ? 'White' : 'Black';
  if (color === game.myColor) return data.name;
  return game.mode === 'ai' ? `${botFor(game.level).name} (${botFor(game.level).elo})` : data.friends[game.opp]?.name || game.opp;
}

function renderPlayers() {
  const bottom = board.flipped ? 'b' : 'w';
  const count = { w: {}, b: {} };
  chess.board().flat().forEach(p => p && (count[p.color][p.type] = (count[p.color][p.type] || 0) + 1));
  const points = c => Object.entries({ p: 1, n: 3, b: 3, r: 5, q: 9 }).reduce((s, [t, v]) => s + v * (count[c][t] || 0), 0);
  for (const [sel, color] of [['#player-top', bottom === 'w' ? 'b' : 'w'], ['#player-bottom', bottom]]) {
    const el = $(sel), other = color === 'w' ? 'b' : 'w', name = playerName(color);
    const captured = h('div', { className: 'captured' });
    for (const [t, total] of Object.entries({ q: 1, r: 2, b: 2, n: 2, p: 8 })) {
      for (let i = 0; i < total - (count[other][t] || 0); i++) captured.insertAdjacentHTML('beforeend', pieceSVG(other, t));
    }
    const lead = points(color) - points(other);
    if (lead > 0) captured.append(h('span', { className: 'diff', textContent: '+' + lead }));
    const online = game?.mode === 'online' && color !== game.myColor;
    el.textContent = '';
    el.append(avatar(name, online ? game.opp : name === data.name && (!game || color === game.myColor) ? data.code : name),
      h('div', { className: 'who' },
        h('div', { className: 'name' }, online && h('span', { className: 'dot' + (net.online(game.opp) ? ' on' : '') }), name),
        captured),
      game?.tc ? h('div', { className: 'clock', id: 'clock-' + color }) : '');
  }
  tick();
}

function tick() {
  if (!game?.tc) return;
  const c = clocksNow();
  for (const color of ['w', 'b']) {
    const el = $('#clock-' + color);
    if (!el) continue;
    el.textContent = fmt(c[color]);
    el.classList.toggle('active', !game.result && chess.turn() === color);
    el.classList.toggle('low', c[color] < 20000);
  }
  const turn = chess.turn();
  if (game.result || !game.turnStart || c[turn] > 0) return;
  const winner = turn === 'w' ? 'b' : 'w';
  if (game.mode !== 'online') finish(winner, 'time');
  else if (turn === game.myColor) { toOpp({ t: 'timeout' }); finish(winner, 'time'); }
  else if (c[turn] < -6000) finish(winner, 'time'); // they never reported it (gone)
}
setInterval(tick, 100);

function renderSide() {
  const side = $('#side');
  const typed = $('#chat-input')?.value, focused = document.activeElement?.id === 'chat-input';
  side.textContent = '';
  if (!game) return renderHome(side);

  const { result, mode } = game;
  const who = c => c === 'w' ? 'White' : 'Black';
  const status = result
    ? (result.winner === null ? `Draw by ${result.reason}` : `${mode === 'local' ? who(result.winner) + ' wins' : result.winner === game.myColor ? 'You win' : 'You lose'} by ${result.reason}`)
    : mode === 'local' ? `${who(chess.turn())} to move` : chess.turn() === game.myColor ? 'Your move' : mode === 'ai' ? botFor(game.level).name + ' is thinking…' : 'Waiting for their move';
  side.append(h('div', {}, h('div', { className: 'status', textContent: status }),
    h('div', { className: 'muted', textContent: `${tcName(game.tc)}${!result && chess.inCheck() ? ' · Check!' : ''}` }),
    mode === 'online' && !result && !net.online(game.opp) && h('div', { className: 'muted', textContent: 'Opponent is offline. The game resumes when they come back.' })));

  const sans = chess.history();
  const list = h('div', { className: 'moves' });
  const current = viewPly ?? sans.length;
  sans.forEach((san, i) => {
    if (i % 2 === 0) list.append(h('span', { textContent: i / 2 + 1 + '.' }));
    list.append(btn(san, () => go(i + 1), current === i + 1 ? 'on' : ''));
  });
  side.append(list, h('div', { className: 'row' },
    btn('⏮', () => go(0), 'grow', { title: 'Start' }), btn('◀', () => go(current - 1), 'grow', { title: 'Back' }),
    btn('▶', () => go(current + 1), 'grow', { title: 'Forward' }), btn('⏭', () => go(sans.length), 'grow', { title: 'Latest' }),
    btn('Flip', () => { board.setFlipped(!board.flipped); renderPlayers(); }, 'grow')));
  list.scrollTop = viewPly === null ? 1e6 : Math.floor((viewPly - 1) / 2) * 26 - 80;

  if (game.offer && !result) {
    side.append(h('div', {}, h('h3', { textContent: game.offer === 'draw' ? 'Draw offered' : 'They ask to take back a move' }),
      h('div', { className: 'row' },
        btn('Accept', () => {
          const theirs = game.myColor === 'w' ? 'b' : 'w';
          if (game.offer === 'draw') { toOpp({ t: 'draw-accept' }); finish(null, 'agreement'); }
          else { toOpp({ t: 'takeback-accept' }); takeBack(theirs); }
        }, 'primary'),
        btn('Decline', () => { toOpp({ t: 'decline' }); game.offer = null; renderSide(); }))));
  }

  const actions = h('div', { className: 'row' });
  const offer = kind => { if (toOpp({ t: kind + '-offer' })) { game.sent = kind; toast('Offer sent'); renderSide(); } else toast('Opponent is offline'); };
  const iMoved = game.moves.length >= (game.myColor === 'b' ? 2 : 1);
  if (!result && mode === 'online') {
    actions.append(btn('Offer draw', () => offer('draw'), 'grow', { disabled: !!game.sent }),
      btn('Takeback', () => offer('takeback'), 'grow', { disabled: !!game.sent || !iMoved }),
      btn('Resign', () => confirmAsk('Resign this game?', 'Resign', () => { toOpp({ t: 'resign' }); finish(game.myColor === 'w' ? 'b' : 'w', 'resignation'); }), 'grow'));
    if (!net.online(game.opp)) actions.append(btn('Abandon game', () => confirmAsk('Leave this game without a result?', 'Leave', leaveGame), 'grow'));
  } else if (!result) {
    if (game.moves.length) actions.append(btn('Undo', () => { thinkId++; takeBack(mode === 'ai' ? game.myColor : chess.turn() === 'w' ? 'b' : 'w'); think(); }, 'grow', { disabled: mode === 'ai' && !iMoved }));
    actions.append(btn('Quit game', () => confirmAsk('Quit this game?', 'Quit', leaveGame), 'grow'));
  } else {
    actions.append(btn('Rematch', () => {
      const color = game.myColor === 'w' ? 'b' : 'w';
      if (mode === 'online') return data.friends[game.opp] ? challenge(game.opp, { tc: game.tc, color }) : toast('Add them as a friend first');
      startGame({ gid: newCode(), mode, tc: game.tc, level: game.level, myColor: mode === 'local' ? 'w' : color });
    }, 'primary grow'), btn('Copy PGN', copyPgn, 'grow'), btn('Home', leaveGame, 'grow'));
  }
  side.append(actions);

  if (mode === 'online') {
    const log = h('div', { className: 'chat' }, game.chat.map(c => h('div', {}, h('b', { textContent: (c.me ? 'You' : playerName(game.myColor === 'w' ? 'b' : 'w')) + ': ' }), c.text)));
    const input = h('input', { id: 'chat-input', placeholder: 'Say something…', maxLength: 300, value: typed || '', autocomplete: 'off' });
    const form = h('form', { className: 'row', onsubmit(e) {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      if (!toOpp({ t: 'chat', text })) return toast('Opponent is offline');
      game.chat.push({ me: true, text }); input.value = ''; save(); renderSide();
    } }, h('div', { className: 'grow' }, input), h('button', { textContent: 'Send' }));
    side.append(h('div', {}, log, form));
    log.scrollTop = 1e6;
    if (focused) input.focus();
  }
}

function go(ply) {
  if (!game) return;
  const n = game.moves.length;
  ply = Math.max(0, Math.min(n, ply));
  viewPly = ply === n ? null : ply;
  renderBoard(); renderSide();
}

function copyPgn() {
  chess.header('White', playerName('w'), 'Black', playerName('b'));
  navigator.clipboard.writeText(chess.pgn()).then(() => toast('Game copied'), () => toast('Could not copy'));
}

function renderHome(side) {
  const big = (ico, title, sub, onclick) => h('button', { type: 'button', className: 'big-btn', onclick },
    h('span', { className: 'ico', textContent: ico }), h('span', {}, title, h('small', { textContent: sub })));
  side.append(h('h2', { textContent: 'Play' }),
    big('♞', 'Play a friend', 'Online, from anywhere', () => {
      const online = Object.keys(data.friends).filter(c => !data.friends[c].pending && net.online(c));
      ask('Who do you want to play?',
        online.length ? h('div', { className: 'choices' }, online.map(c => btn(data.friends[c].name, () => challenge(c))))
          : h('p', { className: 'muted', textContent: 'No friends online yet. Send a friend your invite link and ask them to keep the page open.' }),
        h('div', { className: 'row' }, btn('Copy invite link', copyInvite, 'primary'), btn('Close', closeModal)));
    }),
    big('♜', 'Play against bots', '17 ratings, powered by Stockfish', () => {
      let level = botFor(data.level).id;
      setupDialog('Play against a bot', {
        label: 'Start',
        extra: h('div', {}, h('h3', { textContent: 'Opponent' }), choices(BOTS.map(b => [`${b.name} · ${b.elo}`, b.id]), level, v => level = v),
          h('p', { className: 'muted', textContent: 'Numbers are Elo ratings. Ones with ~ are estimates.' })),
        go(tc, myColor) { data.level = level; startGame({ gid: newCode(), mode: 'ai', tc, myColor, level }); },
      });
    }),
    big('♟', 'Two players, one screen', 'Pass and play', () => setupDialog('Pass and play', {
      label: 'Start', go: tc => startGame({ gid: newCode(), mode: 'local', tc, myColor: 'w' }),
    })),
    h('p', { className: 'muted', textContent: 'Tip: click or drag a piece to move. Arrow keys step through the game.' }));
}

function copyInvite() {
  const url = `${location.origin}${location.pathname}#add=${data.code}`;
  navigator.clipboard.writeText(url).then(() => toast('Invite link copied'), () => ask('Your invite link', h('input', { value: url, readOnly: true }), btn('Close', closeModal)));
}

function renderMe() {
  const input = h('input', { value: data.name, maxLength: 20, ariaLabel: 'Your name' });
  input.onchange = () => {
    data.name = cleanName(input.value); input.value = data.name; save(); renderPlayers();
    Object.keys(data.friends).forEach(c => net.send(c, { t: 'hello', name: data.name }));
  };
  const me = $('#me');
  me.textContent = '';
  me.append(h('div', { className: 'row' }, avatar(data.name, data.code), h('div', { className: 'grow' }, input)),
    h('p', { className: 'muted', textContent: 'Your friend code' }),
    h('div', { className: 'row' }, h('span', { className: 'code grow', textContent: data.code }), btn('Invite link', copyInvite, 'small')));
}

function renderFriends() {
  const req = $('#requests');
  req.textContent = '';
  const waiting = Object.entries(data.requests);
  req.hidden = !waiting.length;
  if (waiting.length) req.append(h('h2', { textContent: 'Friend requests' }), h('ul', {}, waiting.map(([code, name]) =>
    h('li', { className: 'friend' }, avatar(name, code), h('div', { className: 'info' }, h('div', { className: 'name', textContent: name }), h('div', { className: 'muted', textContent: code })),
      btn('✓', () => acceptFriend(code), 'small primary', { title: 'Accept' }),
      btn('✕', () => { delete data.requests[code]; save(); renderFriends(); }, 'small', { title: 'Ignore' })))));

  const list = $('#friends');
  list.textContent = '';
  const entries = Object.entries(data.friends).sort(([a], [b]) => net.online(b) - net.online(a));
  if (!entries.length) list.append(h('li', { className: 'muted', textContent: 'No friends yet. Add a code above, or send someone your invite link.' }));
  for (const [code, f] of entries) {
    const on = net.online(code);
    list.append(h('li', { className: 'friend' }, avatar(f.name, code),
      h('div', { className: 'info' }, h('div', { className: 'name', textContent: f.name }),
        h('div', { className: 'muted' }, h('span', { className: 'dot' + (on ? ' on' : '') }),
          f.pending ? 'Request sent' : `${on ? 'Online' : 'Offline'} · ${f.w}W ${f.l}L ${f.d}D`)),
      !f.pending && btn('Play', () => challenge(code), 'small primary', { disabled: !on }),
      btn('✕', () => confirmAsk(`Remove ${f.name}?`, 'Remove', () => { delete data.friends[code]; save(); renderFriends(); }), 'small ghost', { title: 'Remove friend' })));
  }
}

// ---------- settings & shortcuts ----------
document.body.dataset.theme = data.theme;
$('#btn-settings').onclick = () => ask('Settings',
  h('h3', { textContent: 'Board' }),
  choices([['Walnut', 'walnut'], ['Emerald', 'emerald'], ['Slate', 'slate'], ['Rose', 'rose']], data.theme, v => { data.theme = document.body.dataset.theme = v; save(); }),
  h('h3', { textContent: 'Sound' }),
  choices([['On', true], ['Off', false]], data.sound, v => { data.sound = v; save(); }),
  btn('Done', closeModal, 'primary'));

$('#add-form').onsubmit = e => { e.preventDefault(); addFriend($('#add-code').value); $('#add-code').value = ''; };

addEventListener('keydown', e => {
  if (e.target.matches('input') || modal.open || !game) return;
  const at = viewPly ?? game.moves.length;
  if (e.key === 'ArrowLeft') go(at - 1);
  if (e.key === 'ArrowRight') go(at + 1);
});

function readInvite() {
  const invite = location.hash.match(/^#add=([A-Za-z0-9]{8})$/);
  if (!invite) return;
  history.replaceState(null, '', location.pathname + location.search);
  addFriend(invite[1]);
}
addEventListener('hashchange', readInvite);

// ---------- start ----------
if (game) {
  try { game.moves.forEach(m => chess.move(m)); board.setFlipped(game.myColor === 'b'); }
  catch { game = data.game = null; chess = new Chess(); }
}
renderMe(); render(); readInvite(); think();
