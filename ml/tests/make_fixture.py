"""Generates the Python x JavaScript parity case. Usage: python ml/tests/make_fixture.py"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import geometry  # noqa: E402

W, H = 160, 120
corners = [[41.0, 30.5], [118.0, 33.0], [139.0, 101.0], [18.0, 96.0]]
ys, xs = np.mgrid[0:H, 0:W]
rgb = np.stack([(xs * 3 + ys) % 256, (ys * 5) % 256, (xs * ys) % 256], -1).astype(np.uint8)
crops = geometry.crops(rgb, corners)
samples = [[s, c, y, x, int(crops[s, c, y, x])]
           for s in (0, 7, 27, 36, 56, 63) for c in range(4) for y in (3, 48, 77, 92) for x in (5, 31, 60)]
out = Path(__file__).resolve().parents[2] / "src/model/test/parity.json"
out.write_text(json.dumps({"width": W, "height": H, "corners": corners,
                           "projection": geometry.projection(corners, W, H).tolist(), "samples": samples},
                          separators=(",", ":")))
print(out)
