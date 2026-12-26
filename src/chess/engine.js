// Conversa UCI com o Stockfish, que já roda no próprio Web Worker.
import { describeUci } from './rules.js';

export const ENGINE_URL = new URL('./vendor/stockfish/stockfish-19-lite-single.js', import.meta.url);

export class Engine {
  /** @param {{postMessage(line:string):void, onmessage:any, terminate?():void}} [worker] */
  constructor(worker = new Worker(ENGINE_URL)) {
    this.worker = worker;
    this.listeners = new Set();
    this.request = 0;
    this.busy = null;
    this.failed = new Promise((_, reject) => {
      worker.onerror = (e) => reject(new Error(`O Stockfish não carregou: ${e?.message ?? 'erro no worker'}`));
    });
    this.failed.catch(() => {});
    worker.onmessage = (event) => {
      for (const line of String(event.data).split('\n')) {
        for (const listener of [...this.listeners]) listener(line);
      }
    };
    this.ready = this.#command('uci', (l) => l === 'uciok')
      .then(() => this.#command('isready', (l) => l === 'readyok'));
    this.ready.catch(() => {});
  }

  #command(command, done, onLine) {
    const reply = new Promise((resolve) => {
      const listener = (line) => {
        onLine?.(line);
        if (!done(line)) return;
        this.listeners.delete(listener);
        resolve(line);
      };
      this.listeners.add(listener);
      this.worker.postMessage(command);
    });
    return Promise.race([reply, this.failed]);
  }

  /**
   * Melhor lance de uma posição legal. Um pedido novo interrompe o anterior,
   * que então devolve null.
   * @returns {Promise<import('./types.js').MoveHint|null>}
   */
  async analyze(fen, { movetime = 800 } = {}) {
    const request = ++this.request;
    await this.ready;
    if (this.busy) {
      this.worker.postMessage('stop');
      await this.busy.catch(() => {});
    }
    if (request !== this.request) return null;

    let info = { scoreCp: null, mate: null, depth: 0 };
    this.worker.postMessage(`position fen ${fen}`);
    this.busy = this.#command(`go movetime ${movetime}`, (l) => l.startsWith('bestmove'), (line) => {
      const m = /^info .*?\bdepth (\d+)\b.*?\bscore (cp|mate) (-?\d+)(?! (?:lower|upper)bound)\b/.exec(line);
      if (m) {
        info = {
          depth: Number(m[1]),
          scoreCp: m[2] === 'cp' ? Number(m[3]) : null,
          mate: m[2] === 'mate' ? Number(m[3]) : null,
        };
      }
    });
    const best = await this.busy;
    this.busy = null;
    if (request !== this.request) return null;
    const uci = best.split(' ')[1];
    const move = uci && describeUci(fen, uci);
    return move ? { fen, uci, ...move, ...info } : null;
  }

  /** Abandona a análise em andamento. */
  cancel() {
    this.request++;
    if (this.busy) this.worker.postMessage('stop');
  }

  destroy() {
    this.cancel();
    this.worker.terminate?.();
  }
}
