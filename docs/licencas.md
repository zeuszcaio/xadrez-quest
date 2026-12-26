# Licenças

Levantamento de 26/12/2026. Não é parecer jurídico.

## Já no repositório (PR 1)
| Componente | Licença | Arquivo | Compatível com GPL-3.0 |
|---|---|---|---|
| Código do projeto | GPL-3.0 | `LICENSE` | — |
| three.js | MIT | `vendor/three.LICENSE` | sim |
| ONNX Runtime Web 1.31.1 | MIT | `vendor/ort/LICENSE` | sim |
| js-aruco2 (inclui trechos BSD, MIT e LGPL-3.0) | MIT e outras | `vendor/aruco/LICENSE.txt` | sim |
| YOLOX nano e tiny (pesos treinados em COCO) | Apache-2.0 | `models/YOLOX.LICENSE` | sim |

## Entram com o PR 3 (Xadrez), em `src/chess/vendor/`
| Componente | Licença | O que fazer |
|---|---|---|
| chess.js 1.4.0 | BSD-2-Clause | copiar o arquivo de licença junto |
| Stockfish.js 19 (`lite-single`, cerca de 1,9 MB) | GPL-3.0 | ver abaixo |

## Efeito da GPL do Stockfish
- A GPL vale quando o programa é **distribuído**. Publicar no GitHub Pages distribui o motor para
  quem abrir o site. Uso só no próprio computador, sem publicar, não obriga a nada.
- O projeto já adotou GPL-3.0 para o código todo. Com isso, não é preciso decidir se o Stockfish
  num Worker é obra combinada com o app ou só agregada a ele.
- Ao publicar o motor é preciso: manter o texto da GPL; avisar na própria interface, com "sem
  garantia" (`src/pwa/licencas.html`); e oferecer o **código-fonte da mesma versão** do binário,
  com acesso tão fácil quanto o dele. Recomendação: usar o `.js` e o `.wasm` sem modificar, anotar
  a versão exata e apontar para a tag correspondente em
  [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js), ou guardar uma cópia do fonte
  numa release do próprio repositório, que não depende de terceiros.
- O HTML e o JavaScript do app são servidos sem minificação: o que se baixa já é o fonte.
- GPL não impede uso pessoal nem comercial. Ela obriga a entregar o fonte a quem receber o programa.
- O `ORIGEM.md` do PR 3 aponta o fonte na tag `v19.0.2`. Não consegui abrir essa página para confirmar
  que a tag existe: conferir antes de publicar.
- A rede NNUE vai embutida no motor. O Stockfish informa que ela é treinada com dados do Leela
  Chess Zero sob ODbL; não encontrei uma licença separada para o arquivo da rede.

## Modelo e dados (antes de treinar)
| Fonte | Situação |
|---|---|
| Ultralytics YOLO (v5, v8, v11...) | **Evitar.** A Ultralytics declara AGPL-3.0 para o código e para os modelos treinados com ele. |
| YOLOX (código e pesos) | Apache-2.0. Opção recomendada para detecção. |
| Poly Haven (texturas, HDRIs, modelos 3D) | CC0. Serve para dados sintéticos. |
| Outros modelos 3D de peças | Conferir um a um e registrar aqui. |
| ChessReD (fotos reais) | **CC BY-NC-SA 4.0**: sem uso comercial, e o que for derivado leva a mesma licença. Não usar no treino de um modelo publicado neste projeto GPL-3.0; se usar, só para medir acerto. |
| Roboflow "Chess Pieces" (292 fotos) | **Licença não confirmada.** A página só diz "public license". |
| Fotos tiradas por você | Sem restrição de terceiros. |

## Pendências
- O pacote npm do ONNX Runtime não traz os avisos de terceiros embutidos no `.wasm`. Vale copiar o
  `ThirdPartyNotices.txt` do repositório `microsoft/onnxruntime` (versão 1.31.1) para `vendor/ort/`.
- Cada módulo que adicionar biblioteca, modelo ou dado registra a licença aqui e em
  `src/pwa/licencas.html`.

## Fontes
- [Perguntas sobre a GPL (GNU)](https://www.gnu.org/licenses/gpl-faq)
- [Stockfish](https://github.com/official-stockfish/Stockfish) e [Stockfish.js](https://github.com/nmrugg/stockfish.js)
- [Licença Ultralytics](https://ultralytics.com/license)
- [ChessReD no 4TU](https://data.4tu.nl/datasets/99b5c721-280b-450b-b058-b2900b69a90f/2)
- [Licença Poly Haven](https://polyhaven.com/license)
- [Roboflow Chess Pieces](https://public.roboflow.com/object-detection/chess-full)
