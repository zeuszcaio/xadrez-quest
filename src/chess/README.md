# Módulo Xadrez

Implementa a parte "Xadrez" das interfaces v4: entram `BoardReading` e `UserCommand`; saem `Position`,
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

## Modo partida (padrão)

Começa na posição inicial (ou no `fen` de `startGame`) e deduz cada lance só por casa vazia, branca ou preta.

- O lance só entra quando um único lance legal explica a leitura; enquanto isso a dica é apagada.
- O último lance pode ser ajustado nas peças (torre antes do rei, peça movida de novo, lance desfeito).
- Parado sem explicação por 2,5 s: o painel oferece lances possíveis, ou dois lances seguidos se foi isso.
  Também dá para tocar a peça e o destino, voltar o lance ou dizer "Está certo" (erro de leitura).
- Promoção assume dama e oferece a troca. Peça que falta no conjunto: toque a casa e escolha "Vazia".

## Histórico e retomada

A cada mudança a partida é salva no `localStorage` (`xadrez-quest:partida`): posição de partida,
lances, vez, correções e orientação do diagrama. Ao recarregar, `createChess` a retoma sozinho; o
comando `resumeGame` faz o mesmo. A posição retomada vale de saída, para o Modelo calibrar, e a
primeira leitura mostra as casas que não batem. "Nova partida" pede um segundo toque.

Casa lida com `pColor: 0` (coberta) mantém o último valor confirmado.

## Modo livre (`mode: 'free'`, para depois)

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
