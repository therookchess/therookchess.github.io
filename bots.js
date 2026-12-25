// Computer opponents, all powered by Stockfish (https://stockfishchess.org, GPL-3.0),
// using the Stockfish.js browser build (https://github.com/nmrugg/stockfish.js).
const BASE = 'https://unpkg.com/stockfish@19.0.2/bin/stockfish-19-lite-single';

// skill: Stockfish "Skill Level" 0-20. elo: Stockfish's own strength limiter.
// blunder: share of turns where the bot plays any legal move instead of asking the engine.
export const BOTS = [
  { id: 'pip', name: 'Pip', label: 'Beginner', skill: 0, depth: 1, blunder: .35 },
  { id: 'nia', name: 'Nia', label: 'Easy', skill: 0, depth: 3, blunder: .12 },
  { id: 'otto', name: 'Otto', label: 'Medium', elo: 1400, movetime: 500 },
  { id: 'vera', name: 'Vera', label: 'Hard', elo: 1800, movetime: 700 },
  { id: 'rex', name: 'Rex', label: 'Expert', elo: 2300, movetime: 1000 },
  { id: 'max', name: 'Stockfish', label: 'Maximum', skill: 20, movetime: 2000 },
];
export const botFor = id => BOTS.find(b => b.id === id) || BOTS[2];

let engine = null; // promise of a ready worker
let listener = () => {};
let queue = Promise.resolve();

function load() {
  return engine ||= new Promise((resolve, reject) => {
    const script = URL.createObjectURL(new Blob([`importScripts('${BASE}.js')`], { type: 'text/javascript' }));
    // The part after # tells the engine where its .wasm file is.
    const worker = new Worker(`${script}#${encodeURIComponent(BASE + '.wasm')}`);
    const fail = () => { clearTimeout(timer); worker.terminate(); engine = null; reject(new Error('Stockfish failed to load')); };
    const timer = setTimeout(fail, 45000);
    worker.onerror = fail;
    worker.onmessage = e => {
      if (e.data === 'uciok') { clearTimeout(timer); resolve(worker); }
      listener(String(e.data));
    };
    worker.postMessage('uci');
  });
}

async function search(moves, bot, maxTime) {
  const worker = await load();
  return new Promise(resolve => {
    listener = line => {
      const found = line.match(/^bestmove ([a-h][1-8])([a-h][1-8])([qrbn])?/);
      if (found) { listener = () => {}; resolve({ from: found[1], to: found[2], promotion: found[3] }); }
    };
    const send = text => worker.postMessage(text);
    send(`setoption name UCI_LimitStrength value ${!!bot.elo}`);
    if (bot.elo) send(`setoption name UCI_Elo value ${bot.elo}`);
    send(`setoption name Skill Level value ${bot.skill ?? 20}`);
    send('position startpos moves ' + moves.map(m => m.from + m.to + (m.promotion || '')).join(' '));
    send(bot.depth ? `go depth ${bot.depth}` : `go movetime ${Math.max(50, Math.min(bot.movetime, maxTime))}`);
  });
}

// One search at a time; a newer request cuts the previous one short.
export function bestMove(moves, bot, maxTime = Infinity) {
  engine?.then(worker => worker.postMessage('stop'), () => {});
  const result = queue.then(() => search(moves, bot, maxTime));
  queue = result.catch(() => {});
  return result;
}
