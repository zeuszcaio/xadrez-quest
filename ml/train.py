"""Treino curto em CPU e exportação para ONNX. Uso: python ml/train.py"""
import argparse
import time

import numpy as np
import torch
from torch import nn


def block(a, b):
    return nn.Sequential(nn.Conv2d(a, b, 3, 2, 1, bias=False), nn.BatchNorm2d(b), nn.ReLU())


class PieceNet(nn.Module):
    """Entrada: recortes [N,4,96,64] em 0..1. Saída: logits de 13 classes (tipo) ou 3 (vazia, branca, preta)."""

    def __init__(self, classes=13):
        super().__init__()
        self.features = nn.Sequential(block(4, 16), block(16, 32), block(32, 64), block(64, 96),
                                      nn.Conv2d(96, 32, 1), nn.ReLU())
        self.head = nn.Sequential(nn.Flatten(), nn.Linear(32 * 6 * 4, 128), nn.ReLU(), nn.Dropout(0.2),
                                  nn.Linear(128, classes))

    def forward(self, x):
        return self.head(self.features((x - 0.5) * 2))


class Probabilities(nn.Module):
    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, x):
        return torch.softmax(self.net(x), 1)


def load(data, name, classes=13, boards=0):
    x = np.load(f"{data}/{name}_x.npy", mmap_mode="r")
    y = torch.from_numpy(np.load(f"{data}/{name}_y.npy"))
    if classes == 3:  # 0 vazia, 1 branca, 2 preta
        y = (y > 0).long() + (y > 6).long()
    n = boards * 64 if boards else len(y)
    return x[:n], y[:n]


def motion_blur(rgb):
    """Borrão de cabeça em movimento: média em linha, horizontal ou vertical, até 25 pixels."""
    length = 2 * int(torch.randint(1, 13, ())) + 1
    pad = length // 2
    kernel, padding = ((1, length), (pad, pad, 0, 0)) if torch.rand(()) < 0.5 else ((length, 1), (0, 0, pad, pad))
    return nn.functional.avg_pool2d(nn.functional.pad(rgb, padding, mode="replicate"), kernel, 1)


def augment(x):
    n = x.shape[0]
    rgb = x[:, :3] * (0.7 + 0.6 * torch.rand(n, 1, 1, 1)) * (0.85 + 0.3 * torch.rand(n, 3, 1, 1))
    rgb = (rgb + 0.15 * torch.rand(n, 1, 1, 1) - 0.075).clamp(0, 1)
    blurred = int(n * 0.5)  # metade do lote, já embaralhado
    rgb[:blurred] = motion_blur(rgb[:blurred])
    dy, dx = torch.randint(-4, 5, (2,)).tolist()
    return torch.roll(torch.cat([rgb, x[:, 3:]], 1), (dy, dx), (2, 3))


@torch.no_grad()
def predict(net, x):
    net.eval()
    return torch.cat([net(torch.from_numpy(np.array(x[i:i + 512])).float() / 255).argmax(1)
                      for i in range(0, len(x), 512)])


def per_board(pred, y):
    wrong = (pred != y).reshape(-1, 64).sum(1).float()
    return wrong.mean().item(), (wrong <= 1).float().mean().item()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="ml/data")
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--classes", type=int, choices=(3, 13), default=13)
    ap.add_argument("--boards", type=int, default=0, help="usar só os primeiros N tabuleiros de treino")
    ap.add_argument("--out")
    args = ap.parse_args()
    args.out = args.out or f"src/model/{'colors' if args.classes == 3 else 'pieces'}-synthetic.onnx"
    torch.manual_seed(0)
    torch.set_num_threads(4)
    x, y = load(args.data, "train", args.classes, args.boards)
    vx, vy = load(args.data, "val", args.classes)
    net = PieceNet(args.classes)
    batch = 256
    opt = torch.optim.AdamW(net.parameters(), 3e-3, weight_decay=0.02)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=args.epochs * (len(y) // batch))
    start = time.time()
    for epoch in range(args.epochs):
        net.train()
        perm = torch.randperm(len(y))
        total = 0.0
        for s in range(len(y) // batch):
            idx = perm[s * batch:(s + 1) * batch].numpy()
            idx.sort()  # leitura do disco em ordem; reembaralha depois
            mix = torch.randperm(batch)
            idx = idx[mix.numpy()]
            xb = augment(torch.from_numpy(x[idx]).float() / 255)
            loss = nn.functional.cross_entropy(net(xb), y[idx])
            opt.zero_grad(); loss.backward(); opt.step(); sched.step()
            total += loss.item()
        mean, ok = per_board(predict(net, vx), vy)
        print(f"época {epoch + 1}: perda {total / (len(y) // batch):.3f} | val: {mean:.2f} casas erradas "
              f"por posição, {ok:.0%} com até 1 | {time.time() - start:.0f}s", flush=True)
    net.eval()
    torch.save(net.state_dict(), f"{args.data}/net{args.classes}.pt")
    torch.onnx.export(Probabilities(net), (torch.zeros(64, 4, 96, 64),), args.out, input_names=["crops"],
                      output_names=["probs"], dynamic_axes={"crops": {0: "n"}, "probs": {0: "n"}},
                      opset_version=17, dynamo=False)
    print("parâmetros:", sum(p.numel() for p in net.parameters()))
