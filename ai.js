// Computer opponent: alpha-beta search, run in a worker so the page stays smooth.
// Uses chess.js 1.0.0 internals (_moves, _makeMove…) because they are far faster,
// so keep the version pinned.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.0.0/+esm';

const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const square = i => 'abcdefgh'[i & 15] + (8 - (i >> 4));
let game, deadline;

function evaluate() {
  let score = 0;
  for (let i = 0; i < 128; i++) {
    if (i & 0x88) { i += 7; continue; }
    const p = game._board[i];
    if (!p) continue;
    const file = i & 15, rank = i >> 4;
    const centre = 7 - Math.abs(3.5 - file) - Math.abs(3.5 - rank);
    const advance = p.color === 'w' ? 6 - rank : rank - 1;
    let bonus = centre * ({ n: 8, b: 5, p: 3, q: 2, r: 1, k: -4 }[p.type]);
    if (p.type === 'p') bonus += advance * 6;
    score += (p.color === 'w' ? 1 : -1) * (VALUE[p.type] + bonus);
  }
  return game.turn() === 'w' ? score : -score;
}

const order = moves => moves.sort((a, b) =>
  (b.captured ? VALUE[b.captured] * 10 - VALUE[b.piece] : 0) - (a.captured ? VALUE[a.captured] * 10 - VALUE[a.piece] : 0));

function search(depth, alpha, beta, ply) {
  if (performance.now() > deadline) throw 'time';
  const moves = game._moves();
  if (!moves.length) return game.inCheck() ? -100000 + ply : 0;
  if (depth <= 0) {
    const stand = evaluate();
    if (stand >= beta || depth < -3) return stand;
    alpha = Math.max(alpha, stand);
  }
  for (const m of order(depth > 0 ? moves : moves.filter(m => m.captured))) {
    game._makeMove(m);
    let score;
    try { score = -search(depth - 1, -beta, -alpha, ply + 1); }
    finally { game._undoMove(); }
    if (score >= beta) return score;
    alpha = Math.max(alpha, score);
  }
  return alpha;
}

onmessage = ({ data: { id, moves, level } }) => {
  game = new Chess();
  for (const m of moves) game.move(m);
  const root = order(game._moves());
  const [maxDepth, time, noise] = { easy: [1, 500, 160], medium: [2, 1500, 25], hard: [5, 2500, 5] }[level];
  deadline = performance.now() + time;
  let best = root[Math.floor(Math.random() * root.length)];
  try {
    for (let depth = 1; depth <= maxDepth; depth++) {
      let top = -Infinity, pick = null;
      for (const m of root) {
        game._makeMove(m);
        let score;
        try {
          score = -search(depth - 1, -Infinity, -(top - noise), 1) + Math.random() * noise;
          if (game.isThreefoldRepetition()) score = 0;
        } finally { game._undoMove(); }
        if (score > top) { top = score; pick = m; }
      }
      best = pick;
      root.splice(root.indexOf(pick), 1); root.unshift(pick);
    }
  } catch (e) { if (e !== 'time') throw e; }
  postMessage({ id, move: { from: square(best.from), to: square(best.to), promotion: best.promotion } });
};
