# Modelo das peças

Escala mínima, para provar o caminho: dados sintéticos → treino curto na CPU → ONNX → medida
de casas erradas → Worker no navegador. **Nada aqui foi testado com tabuleiro real nem no Quest.**
O modelo publicado (`src/model/pieces-synthetic.onnx`) não serve para uso real.

## Como funciona

- Dos 4 cantos sai a pose aproximada da câmera. O Worker usa o **classificador de cor**
  (`src/model/colors-synthetic.onnx`: vazia, branca, preta) junto com uma **calibração** feita na
  posição conhecida do começo da partida (`color.js`, `color-reader.js`). Peso 0,6 e 0,4.
- O classificador de tipo (13 classes, `pieces-synthetic.onnx`) não é usado: nas fotos reais
  acertou só 43% das peças.

## Rodar

```sh
pip install -r ml/requirements.txt
python ml/make_data.py                              # ~10 min, ~9 GB
python ml/train.py --classes 3 --boards 2500 --epochs 6   # ~6 min em 4 núcleos
python ml/evaluate.py
node --test src/model/test/*.test.js
python ml/tests/make_frame.py /tmp/quadro.jpg /tmp/quadro.json
node src/model/test/browser.mjs /tmp/quadro.jpg /tmp/quadro.json vendor   # precisa do playwright
```

`ml/render.py` e `ml/geometry.py` mudam junto com `src/model/`; depois rode
`python ml/tests/make_fixture.py`.

## Resultado em 2026-12-26, casas erradas de 64 (vazia, branca ou preta)

| Leitura | 9 fotos reais | Lances simulados (câmera nova a cada lance) |
|---|---|---|
| Modelo de 13 tipos (antigo), reduzido a cor | 4,6 | não medido |
| Classificador de cor | 0,22 | 0,047 |
| Só calibração | 0 | muito pior (câmera muda demais) |
| Os dois (em uso) | 0,11 | 0,021 |

Ressalvas: as 9 fotos são quase a mesma posição, sem lances; o gerador `set` foi desenhado
olhando para elas e o peso 0,4 foi escolhido nestas mesmas medidas, então os números reais são
otimistas. Os lances foram medidos só em imagens sintéticas (379 de 380 casas que mudaram lidas
certo, com a posição anterior confirmada). Nada foi medido com os cantos automáticos, com mão na
frente ou rodando no Quest.

## Licenças

- Dados: gerados por `ml/render.py`, com formas próprias. Nenhuma malha, textura, foto, dataset
  ou peso pré-treinado de terceiros.
- Ferramentas: PyTorch (BSD e outras permissivas), ONNX (Apache-2.0), ONNX Runtime (MIT),
  NumPy (BSD), Pillow (MIT-CMU).
- ChessReD é CC BY-NC-SA 4.0 (sem uso comercial): não treinar com ele; no máximo, medir acerto
  (ver `docs/licencas.md`).
- chesscog: o código é MIT, mas não achei a licença do dataset no OSF. Não usar até confirmar.
