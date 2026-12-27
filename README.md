# xadrez-quest

Augmented reality chess trainer in the Meta Quest 3S browser: it sees a real board, follows the moves
and shows the best one. For practice only, with no integration with online games. Everything runs on
the headset; there is no server of our own. The app's interface is in Portuguese.

The full history, with the decisions and the result of each test, is in
[docs/historico.md](docs/historico.md).

## Addresses

| Version | Link | What it is | Tested on the headset |
|---|---|---|---|
| V2.1 | [/treinador-teste/](https://zeuszcaio.github.io/xadrez-quest/treinador-teste/) | Fixes and new items (side, beeps, hand as a guide, angle, invalid-move warning) | Yes, it failed when not viewed from the front; the fix has not been tested yet |
| V1.4 | [/treinador/](https://zeuszcaio.github.io/xadrez-quest/treinador/) | Calibration, arrow and history | Yes, with problems in the outline and fast moves |
| V1.2 | [/partida/](https://zeuszcaio.github.io/xadrez-quest/partida/) | First game, from the image only, with a diagram | Yes, moves recognized well |
| V1.3 | [/etapa1/](https://zeuszcaio.github.io/xadrez-quest/etapa1/) | Panel adjustments | No |
| V1.1 | [/](https://zeuszcaio.github.io/xadrez-quest/) | Phase 1 feasibility test | Yes |

The list of all versions is in the [history](docs/historico.md#versions).

## How to use

The names in bold are the on-screen labels.

1. Set up the starting position, with good light.
2. Open the link in the headset browser, tap **Abrir câmera** (open camera; also allow the headset
   cameras) and then **Entrar em AR** (enter AR).
3. Tap **Calibrar tabuleiro** (calibrate board) and mark the 4 corners of the squares, without the
   border, touching the board.
4. Look at the board from a few angles until **Ajuste pronto** (fit ready) appears, and play.
5. At `/treinador-teste/`, choose your side on the panel; the hint only appears on your turn.
6. To report a problem, tap **Copiar relatório** (copy report).

`/partida/` has no calibration: just look at the whole board and confirm white's side.

## How it works

The page finds the board from its lines, reads each square as empty, white or black (colors calibrated
on the starting position) and accepts a move when the rules explain the change. Stockfish computes the
hint.

| Folder | Contents |
|---|---|
| `src/ar/` | Camera, AR, calibration, panels and arrow |
| `src/vision/` | [Finding the board](src/vision/README.md) |
| `src/model/`, `ml/` | [Reading the pieces and training](ml/README.md) |
| `src/chess/` | [Rules, move deduction, engine and panel](src/chess/README.md) |
| `src/pwa/`, `docs/` | [Offline cache](docs/offline.md), [licenses](docs/licencas.md), [interfaces](docs/interfaces.md) |

## Run and test

`python3 -m http.server` and open `http://localhost:8000`.

`node --test src/*/test/*.test.js`

The site is published by GitHub Pages from the `fase-1-viabilidade` branch; a merge into `main`
publishes nothing.

## License

GPL-3.0 (see `LICENSE`), because the project distributes Stockfish. Third-party components and their
licenses: [docs/licencas.md](docs/licencas.md).
