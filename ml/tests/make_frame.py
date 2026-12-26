"""Um quadro sintético com rótulos, para o teste no navegador.
Uso: python ml/tests/make_frame.py saida.jpg saida.json"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import render  # noqa: E402

rng = np.random.default_rng([99, 0])
labels = render.random_position(rng)
img, corners = render.render(rng, labels)
Image.fromarray(img).save(sys.argv[1], quality=95)
Path(sys.argv[2]).write_text(json.dumps({"corners": corners.tolist(), "labels": labels.tolist()}))
