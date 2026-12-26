"""Um quadro sintético com rótulos, para o teste no navegador.
Uso: python ml/tests/make_frame.py saida.jpg saida.json"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import render  # noqa: E402

START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
rng = np.random.default_rng([99, 0])
labels = np.array([0 if c == "." else render.PIECES.index(c) + 1
                   for c in "rnbqkbnrpppppppp" + "." * 32 + "PPPPPPPPRNBQKBNR"])
img, corners = render.render(rng, labels, "set")
Image.fromarray(img).save(sys.argv[1], quality=95)
Path(sys.argv[2]).write_text(json.dumps({"corners": corners.tolist(), "labels": labels.tolist(), "fen": START}))
