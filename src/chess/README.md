# Módulo Xadrez

Implementa a parte "Xadrez" das interfaces v3.1: entram `BoardReading` e `UserCommand`; saem `Position`,
`MoveHint`, `ClearHint` e um painel 1280×960 com diagrama e seta.

```js
import { createChess, PANEL_WIDTH, PANEL_HEIGHT } from './src/chess/index.js';

const canvas = document.createElement('canvas');
const chess = createChess({
  canvas,
  onDraw: () => { texture.needsUpdate = true; },          // textura no AR
  onMessage: (m) => { /* position, clearHint, moveHint */ },
});
chess.handle(boardReadingOuComando);
chess.select(uv.x * PANEL_WIDTH, (1 - uv.y) * PANEL_HEIGHT); // raio do controle no painel
```

- A vez começa desconhecida e sem ela não há dica. Depois de um lance legal ela passa sozinha.
  Durante um lance em etapas (peça na mão, capturada já retirada) ela some e volta quando o lance fecha.
  Enquanto desconhecida, `Position.turn` é `null` e o FEN traz `w` só para ser um FEN válido.
- Voltar a uma posição anterior (lance desfeito) devolve a vez que ela tinha.
- Se o Stockfish parar ou não responder, o worker é trocado no pedido seguinte.
- Roque e en passant começam em `-` e chegam por comando; depois o módulo os mantém.
- A correção manual cai quando a leitura confirmada da casa muda. Cai também quando a peça corrigida,
  que o modelo lia como vazio, aparece em outra casa.
- Arquivos que o cache offline precisa incluir: todos os `.js` desta pasta, `vendor/chess.js/chess.js`
  e `vendor/stockfish/stockfish-19-lite-single.{js,wasm}`.

Testes: `node --test src/chess/test/*.test.js`. Demonstração: sirva a raiz do repositório
(`python3 -m http.server`) e abra `/src/chess/demo.html`.

Licenças: chess.js 1.4.0 (BSD-2-Clause), Stockfish.js 19.0.2 (GPL-3.0).
