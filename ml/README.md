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
python ml/train.py --classes 3 --boards 4000 --epochs 9   # ~15 min em 4 núcleos (make_data.py --scale 0.8)
python ml/evaluate.py
node --test src/model/test/*.test.js
python ml/tests/make_frame.py /tmp/quadro.jpg /tmp/quadro.json
node src/model/test/browser.mjs /tmp/quadro.jpg /tmp/quadro.json vendor   # precisa do playwright
```

`ml/render.py` e `ml/geometry.py` mudam junto com `src/model/`; depois rode
`python ml/tests/make_fixture.py`.

## Resultado em 2026-12-26, casas erradas de 64 (vazia, branca ou preta)

Classificador treinado com borrão de movimento em metade dos recortes; a leitura em uso soma
classificador (0,6) e calibração (0,4).

| Medida | Antes | Agora |
|---|---|---|
| 9 fotos reais, leitura em uso | 0,11 | 0,00 |
| Lances simulados (câmera nova a cada lance) | 0,021 | 0,042 |
| Casas que mudaram, lidas certo | 379/380 | 379/380 |
| Classificador, fotos com borrão de 15 px | 0,83 | 0,00 |
| Classificador, fotos com borrão de 21 px | 3,6 | 0,33 |
| Aparência bem diferente da treinada (sintético) | 1,06 | 3,22 |

Limites para quem manda os cantos (quadro de 1280 px, casa de 35 a 46 px): borrão até metade de
uma casa (~20 px) ainda lê bem; a partir de ~29 px não. Erro nos cantos até 0,1 casa não muda a
leitura; com 0,2 casa já erra ~2 casas.

Ressalvas: as 9 fotos são quase a mesma posição, sem lances; o gerador `set` foi desenhado
olhando para elas. Borrão e erro de canto foram simulados. Nada foi medido no Quest.

## Licenças

- Dados: gerados por `ml/render.py`, com formas próprias. Nenhuma malha, textura, foto, dataset
  ou peso pré-treinado de terceiros.
- Ferramentas: PyTorch (BSD e outras permissivas), ONNX (Apache-2.0), ONNX Runtime (MIT),
  NumPy (BSD), Pillow (MIT-CMU).
- ChessReD é CC BY-NC-SA 4.0 (sem uso comercial): não treinar com ele; no máximo, medir acerto
  (ver `docs/licencas.md`).
- chesscog: o código é MIT, mas não achei a licença do dataset no OSF. Não usar até confirmar.

## Olhar de lado e de outra altura

Os recortes de treino imitam um contorno torto (cada canto ±0,06 casa mais um deslocamento
comum de ±0,1) e a câmera varia de 20° a 75° acima da mesa. Em simulação (peças altas,
calibração de frente a 50°), com o contorno certo não há casas erradas até 30° para os lados;
olhando 30° mais baixo, cerca de 3 casas erradas (antes 5 a 6). O treino inclui peça branca
quase da cor da casa clara. Nada disso foi medido no óculos.
