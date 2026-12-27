"""Measures wrong squares per position with the exported ONNX. Usage: python ml/evaluate.py"""
import argparse
import json

import numpy as np
import onnxruntime as ort

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="ml/data")
    ap.add_argument("--model", default="src/model/colors-synthetic.onnx")
    args = ap.parse_args()
    session = ort.InferenceSession(args.model, providers=["CPUExecutionProvider"])
    report = {}
    for split in ("test", "shifted", "set"):
        x = np.load(f"{args.data}/{split}_x.npy", mmap_mode="r")
        y = np.load(f"{args.data}/{split}_y.npy")
        pred = np.concatenate([session.run(None, {"crops": x[i:i + 64].astype(np.float32) / 255})[0].argmax(1)
                               for i in range(0, len(x), 64)])
        if session.get_outputs()[0].shape[1] == 3:
            y = (y > 0).astype(int) + (y > 6)
        wrong = (pred != y).reshape(-1, 64).sum(1)
        occupied = y > 0
        report[split] = {
            "posicoes": len(wrong),
            "casas_erradas_media": round(float(wrong.mean()), 2),
            "casas_erradas_mediana": float(np.median(wrong)),
            "casas_erradas_pior": int(wrong.max()),
            "posicoes_com_ate_1_erro": round(float((wrong <= 1).mean()), 3),
            "acerto_casas_ocupadas": round(float((pred == y)[occupied].mean()), 3),
            "acerto_casas_vazias": round(float((pred == y)[~occupied].mean()), 3),
        }
    print(json.dumps(report, indent=2))
