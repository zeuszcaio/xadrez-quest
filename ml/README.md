# Modelo das peças

Escala mínima, para provar o caminho: dados sintéticos → treino curto na CPU → ONNX → medida
de casas erradas → Worker no navegador. **Nada aqui foi testado com tabuleiro real nem no Quest.**
O modelo publicado (`src/model/pieces-synthetic.onnx`) não serve para uso real.

## Como funciona

- Dos 4 cantos sai a pose aproximada da câmera. Para cada casa, recorta-se a caixa que a peça
  ocuparia (base + 1,9 casa de altura), em 64x96, com um 4º canal marcando a base da casa.
- Uma CNN pequena (183 mil parâmetros, 0,7 MB) classifica os 64 recortes em uma passada:
  vazia ou uma das 12 peças.

## Rodar

```sh
pip install -r ml/requirements.txt
python ml/make_data.py          # 1500 tabuleiros de treino, ~2 min em 4 núcleos, ~2,7 GB
python ml/train.py --epochs 16  # ~10 min em 4 núcleos
python ml/evaluate.py
node --test src/model/test/*.test.js
python ml/tests/make_frame.py /tmp/quadro.jpg /tmp/quadro.json
node src/model/test/browser.mjs /tmp/quadro.jpg /tmp/quadro.json vendor   # precisa do playwright
```

`ml/render.py` e `ml/geometry.py` mudam junto com `src/model/`; depois rode
`python ml/tests/make_fixture.py`.

## Resultado em 2026-12-26 (só dados sintéticos)

| Conjunto | Posições | Casas erradas (média / pior) | Com até 1 erro | Acerto em casas ocupadas |
|---|---|---|---|---|
| Mesmo gerador do treino | 200 | 2,24 / 9 | 43% | 91,8% |
| Cores e proporções diferentes | 100 | 6,31 / 14 | 6% | 76,2% |

A meta da fase 2 (até 1 casa errada, fotos reais, 20+ posições, 2 luzes) **não** está atingida,
e estes números não dizem qual é o acerto no tabuleiro real. A segunda linha mostra o quanto o
modelo cai quando a aparência muda.

No Chromium de um servidor (não no Quest): 31 ms de preparo e 38 ms de inferência por quadro.

## Licenças

- Dados: gerados por `ml/render.py`, com formas próprias. Nenhuma malha, textura, foto, dataset
  ou peso pré-treinado de terceiros.
- Ferramentas: PyTorch (BSD e outras permissivas), ONNX (Apache-2.0), ONNX Runtime (MIT),
  NumPy (BSD), Pillow (MIT-CMU).
- ChessReD é CC BY-NC-SA 4.0 (sem uso comercial): não treinar com ele; no máximo, medir acerto
  (ver `docs/licencas.md`).
- chesscog: o código é MIT, mas não achei a licença do dataset no OSF. Não usar até confirmar.
