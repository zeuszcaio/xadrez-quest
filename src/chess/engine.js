// UCI conversation with Stockfish, which already runs in its own Web Worker.
import { describeUci } from './rules.js';

export const ENGINE_URL = new URL('./vendor/stockfish/stockfish-19-lite-single.js', import.meta.url);

export class Engine {
  /**
   * @param {() => {postMessage(line:string):void, onmessage:any, onerror?:any, terminate?():void}} [createWorker]
   * @param {{loadMs?: number, graceMs?: number}} [limits] how long to wait before giving up on the worker
   */
  constructor(createWorker = () => new Worker(ENGINE_URL), { loadMs = 30000, graceMs = 5000 } = {}) {
    this.createWorker = createWorker;
    this.limits = { loadMs, graceMs };
    this.request = 0;
    this.queue = Promise.resolve();
    this.worker = null;
    this.running = false;
    this.searching = false;
    this.#start();
  }

  #start() {
    const worker = this.createWorker();
    this.worker = worker;
    this.listeners = new Set();
    this.failed = new Promise((_, reject) => {
      worker.onerror = (e) => {
        reject(new Error(`O Stockfish parou: ${e?.message ?? 'erro no worker'}`));
        if (!this.running) this.#discard();
      };
    });
    this.failed.catch(() => {});
    worker.onmessage = (event) => {
      for (const line of String(event.data).split('\n')) {
        for (const listener of [...this.listeners]) listener(line);
      }
    };
    this.ready = this.#command('uci', (l) => l === 'uciok', this.limits.loadMs)
      .then(() => this.#command('isready', (l) => l === 'readyok', this.limits.loadMs));
    this.ready.catch(() => {});
  }

  // A worker that failed does not come back: the next request creates another.
  #discard() {
    this.worker?.terminate?.();
    this.worker = null;
  }

  #command(command, done, limitMs, onLine) {
    let timer;
    const reply = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('O Stockfish não respondeu.')), limitMs);
      const listener = (line) => {
        onLine?.(line);
        if (!done(line)) return;
        this.listeners.delete(listener);
        resolve(line);
      };
      this.listeners.add(listener);
      this.worker.postMessage(command);
    });
    return Promise.race([reply, this.failed]).finally(() => clearTimeout(timer));
  }

  /**
   * Best move of a legal position. A new request interrupts the previous one,
   * which then returns null.
   * @returns {Promise<import('./types.js').MoveHint|null>}
   */
  analyze(fen, { movetime = 800 } = {}) {
    const request = ++this.request;
    if (this.searching) this.worker.postMessage('stop');
    const result = this.queue.then(() => this.#search(fen, movetime, request));
    this.queue = result.catch(() => {});
    return result;
  }

  async #search(fen, movetime, request) {
    if (request !== this.request) return null;
    this.running = true;
    try {
      if (!this.worker) this.#start();
      await this.ready;
      if (request !== this.request) return null;

      let info = { scoreCp: null, mate: null, depth: 0 };
      this.worker.postMessage(`position fen ${fen}`);
      this.searching = true;
      const best = await this.#command(`go movetime ${movetime}`, (l) => l.startsWith('bestmove'),
        movetime + this.limits.graceMs, (line) => {
          const m = /^info .*?\bdepth (\d+)\b.*?\bscore (cp|mate) (-?\d+)(?! (?:lower|upper)bound)\b/.exec(line);
          if (m) {
            info = {
              depth: Number(m[1]),
              scoreCp: m[2] === 'cp' ? Number(m[3]) : null,
              mate: m[2] === 'mate' ? Number(m[3]) : null,
            };
          }
        });
      if (request !== this.request) return null;
      const uci = best.split(' ')[1];
      const move = uci && describeUci(fen, uci);
      return move ? { fen, uci, ...move, ...info } : null;
    } catch (error) {
      this.#discard();
      throw error;
    } finally {
      this.running = false;
      this.searching = false;
    }
  }

  /** Abandons the analysis in progress. */
  cancel() {
    this.request++;
    if (this.searching) this.worker.postMessage('stop');
  }

  destroy() {
    this.cancel();
    this.#discard();
  }
}
