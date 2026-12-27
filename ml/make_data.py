"""Generates labeled crops. Usage: python ml/make_data.py --out ml/data"""
import argparse
import multiprocessing as mp
from pathlib import Path

import numpy as np

import geometry
import render

# name: (boards, variant, seed)
SPLITS = {"train": (5000, "mix", 0), "val": (100, "set", 1), "test": (200, "base", 2),
          "shifted": (100, "shifted", 3), "set": (200, "set", 4)}
SET_SHARE = 0.7  # part of the training that imitates the user's set
CORNER_JITTER = 0.06  # simulated error of each corner, in squares
CORNER_SHIFT = 0.1  # error common to the 4 corners (shifted outline, common when looking from the side)


def one(job):
    split_seed, variant, i = job
    rng = np.random.default_rng([split_seed, i])
    if variant == "mix":
        variant = "set" if rng.random() < SET_SHARE else "base"
    labels = render.random_position(rng)
    img, corners = render.render(rng, labels, variant)
    H = geometry.homography(corners)
    jittered = geometry.project(np.c_[H[:, 0], H[:, 1], H[:, 2]],
                                np.array(geometry.BOARD_CORNERS) + rng.normal(0, CORNER_JITTER, (4, 2))
                                + rng.normal(0, CORNER_SHIFT, 2))
    return geometry.crops(img, jittered), labels


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="ml/data")
    ap.add_argument("--scale", type=float, default=1.0, help="fração da quantidade de tabuleiros")
    args = ap.parse_args()
    out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
    with mp.Pool() as pool:
        for name, (boards, variant, seed) in SPLITS.items():
            n = max(1, int(boards * args.scale))
            x = np.lib.format.open_memmap(out / f"{name}_x.npy", "w+", np.uint8,
                                          (n * 64, 4, geometry.CROP_H, geometry.CROP_W))
            y = np.zeros(n * 64, np.int64)
            for i, (crops, labels) in enumerate(pool.imap(one, [(seed, variant, i) for i in range(n)], chunksize=4)):
                x[i * 64:(i + 1) * 64] = crops
                y[i * 64:(i + 1) * 64] = labels
            x.flush(); np.save(out / f"{name}_y.npy", y)
            print(name, n, "tabuleiros")
