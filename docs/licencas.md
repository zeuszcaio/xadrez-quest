# Licenses

Survey of 2026-12-26. This is not legal advice.

## Already in the repository (PR 1)
| Component | License | File | Compatible with GPL-3.0 |
|---|---|---|---|
| Project code | GPL-3.0 | `LICENSE` | — |
| three.js | MIT | `vendor/three.LICENSE` | yes |
| ONNX Runtime Web 1.31.1 | MIT | `vendor/ort/LICENSE` | yes |
| js-aruco2 (includes BSD, MIT and LGPL-3.0 parts) | MIT and others | `vendor/aruco/LICENSE.txt` | yes |
| YOLOX nano and tiny (weights trained on COCO) | Apache-2.0 | `models/YOLOX.LICENSE` | yes |

## Coming with PR 3 (Chess), in `src/chess/vendor/`
| Component | License | What to do |
|---|---|---|
| chess.js 1.4.0 | BSD-2-Clause | copy the license file along |
| Stockfish.js 19 (`lite-single`, about 1.9 MB) | GPL-3.0 | see below |

## Effect of Stockfish's GPL
- The GPL applies when the program is **distributed**. Publishing on GitHub Pages distributes the engine
  to whoever opens the site. Using it only on your own computer, without publishing, requires nothing.
- The project already adopted GPL-3.0 for all its code. So there is no need to decide whether Stockfish
  in a Worker is a combined work with the app or merely aggregated with it.
- When publishing the engine you must: keep the GPL text; say so in the interface itself, with "no
  warranty" (`src/pwa/licencas.html`); and offer the **source code of the same version** as the binary,
  as easy to get as the binary. Recommendation: use the `.js` and `.wasm` unmodified, note the exact
  version and point to the matching tag in
  [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js), or keep a copy of the source in a
  release of this repository, which does not depend on third parties.
- The app's HTML and JavaScript are served without minification: what is downloaded is already the source.
- The GPL does not forbid personal or commercial use. It requires giving the source to whoever receives
  the program.
- PR 3's `ORIGEM.md` points to the source at tag `v19.0.2`. I could not open that page to confirm the
  tag exists: check before publishing.
- The NNUE network is embedded in the engine. Stockfish states that it is trained with Leela Chess Zero
  data under ODbL; I found no separate license for the network file.

## Model and data (before training)
| Source | Status |
|---|---|
| Ultralytics YOLO (v5, v8, v11...) | **Avoid.** Ultralytics declares AGPL-3.0 for the code and for models trained with it. |
| YOLOX (code and weights) | Apache-2.0. Recommended option for detection. |
| Poly Haven (textures, HDRIs, 3D models) | CC0. Fine for synthetic data. |
| Other 3D piece models | Check one by one and record here. |
| ChessReD (real photos) | **CC BY-NC-SA 4.0**: no commercial use, and derivatives carry the same license. Do not train a model published in this GPL-3.0 project with it; if used, only to measure accuracy. |
| Roboflow "Chess Pieces" (292 photos) | **License not confirmed.** The page only says "public license". |
| Photos taken by you | No third-party restrictions. |

## Pending
- The ONNX Runtime npm package does not include the third-party notices embedded in the `.wasm`. It is
  worth copying `ThirdPartyNotices.txt` from the `microsoft/onnxruntime` repository (version 1.31.1)
  into `vendor/ort/`.
- Every module that adds a library, model or data records its license here and in
  `src/pwa/licencas.html`.

## Sources
- [GPL FAQ (GNU)](https://www.gnu.org/licenses/gpl-faq)
- [Stockfish](https://github.com/official-stockfish/Stockfish) and [Stockfish.js](https://github.com/nmrugg/stockfish.js)
- [Ultralytics license](https://ultralytics.com/license)
- [ChessReD on 4TU](https://data.4tu.nl/datasets/99b5c721-280b-450b-b058-b2900b69a90f/2)
- [Poly Haven license](https://polyhaven.com/license)
- [Roboflow Chess Pieces](https://public.roboflow.com/object-detection/chess-full)
