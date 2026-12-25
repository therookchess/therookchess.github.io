// Board rendering, input, and the piece artwork (drawn for this project).
const SHAPES = {
  p: '<circle cx="22.5" cy="12.5" r="6"/><path d="M17 19h11l-2 3c0 7 3 9 6 13H13c3-4 6-6 6-13z"/>',
  r: '<path d="M12 8h5v4h3V8h5v4h3V8h5v9l-4 3v11l4 4H12l4-4V20l-4-3z"/>',
  n: '<path d="M13 35c0-9 8-11 8-17l-7 5c-3 1-5-2-4-5l8-9 2-4 4 4c8 2 11 10 11 17v9z"/><circle class="detail" cx="20" cy="13.5" r="1.4"/>',
  b: '<circle cx="22.5" cy="7" r="3"/><path d="M22.5 10c6 4 9 9 9 13 0 3-2 5-4 6l2 6H15.5l2-6c-2-1-4-3-4-6 0-4 3-9 9-13z"/><path class="line" d="M22.5 16v9M18.5 20.5h8"/>',
  q: '<path d="M13 35l2-7-7-16 9 8 1-13 4.500 12 4.500-12 1 13 9-8-7 16 2 7z"/><circle cx="8" cy="11" r="2.500"/><circle cx="18" cy="6" r="2.500"/><circle cx="27" cy="6" r="2.500"/><circle cx="37" cy="11" r="2.500"/>',
  k: '<path d="M21 3h3v4h4v3h-4v5h-3v-5h-4V7h4z"/><path d="M14 35l1-7c-11-8-5-18 7.500-11C35 10 41 20 30 28l1 7z"/>',
};
const BASE = '<path d="M11 35h23l2 6H9z"/>';

export function pieceSVG(color, type) {
  const [fill, stroke, detail] = color === 'w' ? ['#fbf6ea', '#3b2c20', '#3b2c20'] : ['#342c28', '#0f0b09', '#d9c9b2'];
  const body = (SHAPES[type] + BASE)
    .replaceAll('class="detail"', `fill="${detail}" stroke="none"`)
    .replaceAll('class="line"', `fill="none" style="stroke:${detail}"`);
  return `<svg viewBox="0 0 45 45" fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
}

const FILES = 'abcdefgh';

export class Board {
  // canMove(square) -> legal verbose moves for that square ([] if not allowed); onMove(from, to)
  constructor(el, { canMove, onMove }) {
    Object.assign(this, { el, canMove, onMove, flipped: false, pieces: [], selected: null, state: {} });
    this.grid = document.createElement('div');
    this.grid.className = 'squares';
    el.append(this.grid);
    this.build();
    el.addEventListener('pointerdown', e => this.down(e));
    el.addEventListener('pointermove', e => this.move(e));
    el.addEventListener('pointerup', e => this.up(e));
    el.addEventListener('pointercancel', () => { this.drag = null; this.place(); });
  }

  xy(square) {
    const f = FILES.indexOf(square[0]), r = 8 - Number(square[1]);
    return this.flipped ? [7 - f, 7 - r] : [f, r];
  }

  squareAt(e) {
    const b = this.el.getBoundingClientRect();
    let x = Math.floor((e.clientX - b.left) / b.width * 8), y = Math.floor((e.clientY - b.top) / b.height * 8);
    if (x < 0 || y < 0 || x > 7 || y > 7) return null;
    if (this.flipped) { x = 7 - x; y = 7 - y; }
    return FILES[x] + (8 - y);
  }

  build() {
    this.grid.textContent = '';
    this.squares = {};
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const f = this.flipped ? 7 - x : x, r = this.flipped ? y + 1 : 8 - y;
      const d = document.createElement('div');
      d.className = 'sq' + ((x + y) % 2 ? ' dark' : '');
      for (const [show, cls, text] of [[x === 0, 'rank', r], [y === 7, 'file', FILES[f]]]) {
        if (!show) continue;
        const s = document.createElement('span');
        s.className = 'coord ' + cls; s.textContent = text; d.append(s);
      }
      this.squares[FILES[f] + r] = d;
      this.grid.append(d);
    }
  }

  setFlipped(flipped) {
    if (flipped === this.flipped) return;
    this.flipped = flipped;
    this.build(); this.place(); this.marks();
  }

  // chess: a chess.js instance for the position to show
  render(chess, { last, check } = {}) {
    const want = [];
    chess.board().flat().forEach(p => p && want.push({ square: p.square, key: p.color + p.type }));
    const free = new Set(this.pieces);
    const todo = want.filter(w => {
      const same = [...free].find(p => p.square === w.square && p.key === w.key);
      if (same) free.delete(same);
      return !same;
    });
    for (const w of todo) {
      let p = [...free].find(p => p.key === w.key);
      if (p) { free.delete(p); p.square = w.square; continue; }
      p = { ...w, el: document.createElement('div') };
      p.el.className = 'pc';
      p.el.innerHTML = pieceSVG(w.key[0], w.key[1]);
      this.el.append(p.el);
      this.pieces.push(p);
    }
    for (const p of free) { p.el.remove(); this.pieces.splice(this.pieces.indexOf(p), 1); }
    const fen = chess.fen();
    if (fen !== this.state.fen) this.selected = null;
    this.state = { fen, last, check };
    this.drag = null;
    this.place(); this.marks();
  }

  place() {
    for (const p of this.pieces) {
      const [x, y] = this.xy(p.square);
      p.el.classList.remove('drag');
      p.el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
    }
  }

  marks() {
    const { last, check } = this.state;
    const hints = this.selected ? this.canMove(this.selected) : [];
    for (const [sq, d] of Object.entries(this.squares)) {
      const hint = hints.find(m => m.to === sq);
      d.classList.toggle('last', !!last && (last.from === sq || last.to === sq));
      d.classList.toggle('sel', this.selected === sq);
      d.classList.toggle('check', check === sq);
      d.classList.toggle('hint', !!hint);
      d.classList.toggle('take', !!hint?.captured);
    }
  }

  down(e) {
    const sq = this.squareAt(e);
    if (!sq || e.button) return;
    if (this.selected && this.canMove(this.selected).some(m => m.to === sq)) {
      const from = this.selected;
      this.selected = null;
      this.onMove(from, sq);
      return;
    }
    const piece = this.pieces.find(p => p.square === sq);
    if (piece && this.canMove(sq).length) {
      this.wasSelected = this.selected === sq;
      this.selected = sq;
      this.drag = { piece, from: sq, x: e.clientX, y: e.clientY, moved: false };
      this.el.setPointerCapture(e.pointerId);
    } else this.selected = null;
    this.marks();
  }

  move(e) {
    const d = this.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.moved = true;
    const b = this.el.getBoundingClientRect(), half = b.width / 16;
    d.piece.el.classList.add('drag');
    d.piece.el.style.transform = `translate(${e.clientX - b.left - half}px, ${e.clientY - b.top - half}px)`;
  }

  up(e) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const to = this.squareAt(e);
    if (to && to !== d.from && this.canMove(d.from).some(m => m.to === to)) {
      this.selected = null;
      this.onMove(d.from, to);
    } else {
      if (!d.moved && this.wasSelected) this.selected = null;
      this.place(); this.marks();
    }
  }
}
