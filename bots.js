// Computer opponents, all powered by Stockfish (https://stockfishchess.org, GPL-3.0),
// using the Stockfish.js browser build (https://github.com/nmrugg/stockfish.js).
const BASE = 'https://unpkg.com/stockfish@19.0.2/bin/stockfish-19-lite-single';

// skill: Stockfish "Skill Level" 0-20. limit: Stockfish's own strength limiter (1320-3190).
// blunder: share of turns where the bot plays any legal move instead of asking the engine.
// elo: the rating shown to players. A "~" means an estimate that has not been measured.
export const BOTS = [
  { id: 'pebble', name: 'Pebble', elo: '~100', skill: 0, depth: 1, blunder: .85 },
  { id: 'dot', name: 'Dot', elo: '~250', skill: 0, depth: 1, blunder: .65 },
  { id: 'pip', name: 'Pip', elo: '~400', skill: 0, depth: 1, blunder: .48 },
  { id: 'milo', name: 'Milo', elo: '~600', skill: 0, depth: 1, blunder: .32 },
  { id: 'nia', name: 'Nia', elo: '~800', skill: 0, depth: 2, blunder: .2 },
  { id: 'juno', name: 'Juno', elo: '~1000', skill: 0, depth: 3, blunder: .1 },
  { id: 'kit', name: 'Kit', elo: '~1150', skill: 0, depth: 4, blunder: .04 },
  { id: 'otto', name: 'Otto', elo: '1320', limit: 1320, movetime: 400 },
  { id: 'ivy', name: 'Ivy', elo: '1500', limit: 1500, movetime: 500 },
  { id: 'felix', name: 'Felix', elo: '1700', limit: 1700, movetime: 600 },
  { id: 'vera', name: 'Vera', elo: '1900', limit: 1900, movetime: 700 },
  { id: 'hugo', name: 'Hugo', elo: '2100', limit: 2100, movetime: 800 },
  { id: 'rex', name: 'Rex', elo: '2300', limit: 2300, movetime: 1000 },
  { id: 'nova', name: 'Nova', elo: '2550', limit: 2550, movetime: 1200 },
  { id: 'orion', name: 'Orion', elo: '2850', limit: 2850, movetime: 1500 },
  { id: 'atlas', name: 'Atlas', elo: '3190', limit: 3190, movetime: 1800 },
  { id: 'max', name: 'Stockfish', elo: '3200+', skill: 20, movetime: 2500 },
];
export const botFor = id => BOTS.find(b => b.id === id) || BOTS.find(b => b.id === 'juno');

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
    send(`setoption name UCI_LimitStrength value ${!!bot.limit}`);
    if (bot.limit) send(`setoption name UCI_Elo value ${bot.limit}`);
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
