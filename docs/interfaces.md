# Interfaces entre os módulos (v3.2)

Fluxo: quadro da câmera → cantos → posição FEN → lance → seta.
Cada módulo trabalha com dados simulados neste formato, sem esperar os outros.
Mudança de formato: avisar antes quem produz e quem consome.

## Convenções
- Módulos ES em JavaScript com tipos em JSDoc. Toda mensagem é um objeto simples com `type`, próprio para `postMessage`.
- A página principal (Câmera e AR) repassa as mensagens entre os módulos.
- Tempo `t`: milissegundos de `performance.now()` da página principal. Quem recebe repassa o `t` e o `frameId` do quadro original.
- Pixels: origem no canto superior esquerdo do quadro, na resolução informada nele.
- Casas: texto `"e4"`. Listas de 64 seguem o FEN: 0 = a8, 7 = h8, 56 = a1, 63 = h1.
- Peças: `PNBRQK` brancas, `pnbrqk` pretas, `null` = casa vazia.

## Formatos
```js
// 1. Câmera → Visão e Modelo (uma cópia do bitmap para cada; ver "Fila de quadros")
Frame = { type: "frame", frameId, t, width, height, image: ImageBitmap }

// 2. Visão e Modelo → Câmera: terminei ou descartei, posso receber outro
FrameDone = { type: "frameDone", from: "vision" | "model", frameId, dropped: boolean }

// 3. Visão → Modelo. A Visão responde a TODO quadro que recebe, mesmo sem achar o tabuleiro.
BoardCorners = { type: "boardCorners", frameId, t,
                 corners: [[x,y] x4] | null,   // cantos externos das casas, sem a borda
                 oriented: boolean,            // true: ordem a8, h8, h1, a1
                 confidence: 0..1, source: "markers" | "lines" | "manual" }

// 4. Modelo → Xadrez (leitura de um único quadro, 64 itens)
BoardReading = { type: "boardReading", frameId, t, squares: [{ piece: "P"|...|null, p: 0..1 }] }

// 5. Xadrez → painel e AR, depois de confirmar em vários quadros. positionId só cresce.
// turn null = vez desconhecida: a interface pede a vez. Nesse caso o FEN traz "w" só para ser válido; não usar.
Position = { type: "position", positionId, t, fen, turn: "w" | "b" | null, status: "confirmed" | "uncertain",
             uncertain: ["e4"], corrected: ["d5"] }

// 6. Xadrez → AR e painel. scoreCp e mate: ponto de vista de quem joga; um deles é null.
MoveHint = { type: "moveHint", positionId, fen, from: "g1", to: "f3", promotion: "q" | null,
             uci: "g1f3", san: "Nf3", scoreCp: number | null, mate: number | null, depth }

// 7. Xadrez → AR e painel: apagar a seta e o lance
ClearHint = { type: "clearHint", positionId, reason: "changed" | "uncertain" | "noTurn" | "invalid" | "gameOver" }

// 8. AR: tabuleiro no espaço do óculos (metros), calibrado pelo usuário, ordem a8, h8, h1, a1
BoardPose = { type: "boardPose", t, corners: [{x,y,z} x4], tracked: boolean }

// 9. Usuário → dono indicado na tabela de comandos
UserCommand = { type: "command", t, name, ...dados }
```

## Orientação: qual canto é o a8
- **Com marcadores (padrão):** cada ID tem canto fixo: 0 = a8, 1 = h8, 2 = h1, 3 = a1. Um único ID legível já orienta. A Visão envia `oriented: true`.
- **Sem marcadores:** as linhas dão os 4 cantos, mas não o a8. A Visão envia os cantos em sentido horário na imagem, começando em qualquer um, com `oriented: false`, até o usuário indicar o lado das brancas.
- O usuário toca no lado das brancas. O lado `k` vai de `corners[k]` a `corners[(k+1)%4]`, no quadro `frameId`. Então `corners[k]` = h1, `corners[k+1]` = a1, `corners[k+2]` = a8 e `corners[k+3]` = h8 (índices módulo 4).
- Depois disso, a Visão acompanha os cantos quadro a quadro. Se perder o tabuleiro sem marcadores, volta a `oriented: false` e pede a indicação de novo. Não adivinha.
- Conferência: a1 e h8 são casas escuras. Isso acusa giro de 90°, mas não de 180°.
- Com `oriented: false`, o Modelo não lê as peças.

## Comandos do usuário
A interface no AR (Câmera e AR) cria os comandos. O dono é quem guarda o valor e o aplica.

| `name` | Dados | Dono | Efeito |
|---|---|---|---|
| `setTurn` | `turn: "w" \| "b"` | Xadrez | Define de quem é a vez |
| `setPiece` | `square, piece` (`null` = vazia) | Xadrez | Corrige a casa |
| `clearPiece` | `square` | Xadrez | Desfaz a correção |
| `setCastling` | `castling: "KQkq"` ou `"-"` | Xadrez | Direitos de roque |
| `setEnPassant` | `square` ou `null` | Xadrez | Casa de en passant |
| `setWhiteSide` | `frameId, whiteEdge: 0..3` | Visão | Orienta o tabuleiro |
| `setCorners` | `frameId, corners` (a8, h8, h1, a1) | Visão | Cantos manuais, ponto de partida do acompanhamento |
| `recalibrate` | `target: "image" \| "ar" \| "all"` | Visão (`image`), AR (`ar`) | Esquece os cantos e pede de novo |

- **Vez:** começa sem valor (`turn: null`), e sem ela não há dica. Se a mudança entre duas posições confirmadas for um lance legal, o Xadrez troca a vez e atualiza roque e en passant sozinho. Se não for, volta a `turn: null` e a interface pergunta de novo. Lance em etapas (peça na mão, capturada já retirada) também deixa `turn: null`, que volta sozinho quando o lance legal se completa.
- **Roque e en passant:** começam em `-`. O en passant informado vale só para a posição atual.
- **Correção de peça:** vale enquanto o Modelo repetir naquela casa a mesma leitura que foi corrigida. Se a leitura confirmada mudar, a correção cai. Se a peça corrigida era lida como vazia, a correção cai também quando a peça aparece em outra casa.
- Qualquer comando que altere o FEN gera nova `Position` e apaga a dica anterior.

## Dica antiga
- Só há `MoveHint` para `Position` com `status: "confirmed"`, vez definida e posição legal.
- Quando a posição muda, fica `uncertain`, é inválida ou o jogo acabou, o Xadrez primeiro envia `ClearHint`, para o cálculo do Stockfish e só depois recalcula, se puder.
- `ClearHint` leva o `positionId` novo. AR e painel apagam tudo de imediato e ignoram qualquer `MoveHint` com `positionId` menor que o último visto.
- Antes de enviar, o Xadrez confere se o resultado do Stockfish ainda é do `positionId` atual.
- Tabuleiro fora da vista não muda a posição: a dica fica. Na volta, a primeira leitura diferente deixa a posição `uncertain` e apaga a dica.
- `recalibrate` com `ar` ou `tracked: false` esconde a seta (AR); o painel continua.

## Fila de quadros
Não existe fila: cada consumidor tem no máximo **um** quadro em mãos.

1. A Câmera só cria um quadro quando a Visão está livre (recebeu o `FrameDone` dela). O Modelo recebe cópia do mesmo quadro só se também estiver livre; senão, aquele quadro vai apenas para a Visão.
2. O que a câmera captar enquanto todos estão ocupados não é guardado. O próximo envio usa sempre a imagem mais recente.
3. Cada consumidor chama `close()` na sua cópia e envia `FrameDone`, com sucesso, descarte ou erro.
4. **O Modelo guarda o bitmap em um único espaço**, até chegar o `BoardCorners` do mesmo `frameId`:
   - mesmo `frameId`, com cantos e `oriented: true`: lê as peças, fecha, `FrameDone`;
   - mesmo `frameId`, sem cantos ou `oriented: false`: fecha, `FrameDone` com `dropped: true`;
   - `BoardCorners` de `frameId` maior que o guardado: o quadro está atrasado, fecha e descarta;
   - `BoardCorners` de `frameId` menor: ignora;
   - nada em 500 ms: fecha e descarta.
5. Se o `BoardCorners` chegar antes do bitmap, o Modelo guarda só o último recebido e o usa quando o bitmap do mesmo `frameId` chegar.
6. Sem `FrameDone` por 5 s, a Câmera considera o Worker travado e o recria.

Os tempos (500 ms e 5 s) são valores iniciais, a ajustar com as medições no óculos.

## Limite conhecido
`BoardCorners` (pixels) e `BoardPose` (metros) são independentes: o navegador não informa a posição da câmera. A seta usa só `BoardPose`. Se ela ficar imprecisa, vale o painel com diagrama, que usa só `Position`, `MoveHint` e `ClearHint`.

## Quem é dono de quais arquivos
| Módulo | Arquivos | Produz |
|---|---|---|
| Câmera e AR | raiz (página da fase 1, `sw.js`, manifesto, `LICENSE`, `vendor/`) e `src/ar/` | `Frame`, `BoardPose`, `UserCommand`, seta |
| Visão | `src/vision/` | `BoardCorners`, `FrameDone` |
| Modelo | `src/model/`, `ml/` | `BoardReading`, `FrameDone`, arquivo ONNX |
| Xadrez | `src/chess/` | `Position`, `MoveHint`, `ClearHint`, desenho do painel |
| PWA | `src/pwa/`, `docs/` | cache do app completo, levantamento de licenças |

Cada módulo guarda seus testes e dados simulados na própria pasta. Quem precisar mudar um arquivo da raiz pede ao módulo Câmera e AR.
