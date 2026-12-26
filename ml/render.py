"""Renderizador sintético próprio (sem malhas, texturas ou fotos de terceiros).

`variant="base"` é o domínio de treino. `variant="shifted"` muda proporções e cores,
para mostrar quanto o acerto cai fora do que foi treinado.
"""
import io

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

PIECES = "PNBRQKpnbrqk"
SEGMENTS = 14

# Perfis de revolução (raio, altura) em casas.
BASE = [(0.34, 0.0), (0.34, 0.08), (0.27, 0.13), (0.24, 0.17)]
PROFILES = {
    "p": BASE + [(0.13, 0.45), (0.2, 0.52), (0.09, 0.58), (0.17, 0.68), (0.17, 0.76), (0.09, 0.85), (0.0, 0.87)],
    "r": BASE + [(0.19, 0.72), (0.27, 0.78), (0.27, 1.0), (0.18, 1.0), (0.18, 0.93), (0.0, 0.93)],
    "n": BASE + [(0.25, 0.28), (0.0, 0.3)],
    "b": BASE + [(0.12, 0.66), (0.21, 0.73), (0.11, 0.8), (0.18, 0.95), (0.16, 1.06), (0.04, 1.22), (0.07, 1.27), (0.0, 1.31)],
    "q": BASE + [(0.12, 0.95), (0.22, 1.02), (0.14, 1.1), (0.26, 1.42), (0.17, 1.38), (0.08, 1.46), (0.07, 1.54), (0.0, 1.57)],
    "k": BASE + [(0.14, 1.02), (0.23, 1.1), (0.15, 1.18), (0.23, 1.42), (0.09, 1.48), (0.0, 1.5)],
}
KNIGHT_HEAD = [(-0.22, 0.26), (0.2, 0.26), (0.17, 0.55), (0.02, 0.68), (0.33, 0.72), (0.34, 0.86),
               (0.1, 1.06), (0.04, 1.17), (-0.03, 1.07), (-0.18, 0.98), (-0.27, 0.72)]


def lathe(profile):
    ang = np.linspace(0, 2 * np.pi, SEGMENTS, endpoint=False)
    rings = [np.c_[r * np.cos(ang), r * np.sin(ang), np.full(SEGMENTS, h)] for r, h in profile]
    faces = []
    for a, b in zip(rings, rings[1:]):
        for i in range(SEGMENTS):
            j = (i + 1) % SEGMENTS
            faces.append(np.array([a[i], a[j], b[j], b[i]]))
    return faces


def box(cx, cy, z0, sx, sy, sz):
    x0, x1, y0, y1, z1 = cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, z0 + sz
    v = lambda *p: np.array(p, float)
    return [v((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)),
            v((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)),
            v((x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)),
            v((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)),
            v((x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1))]


def extrude(outline, depth):
    front = np.array([(x, depth / 2, z) for x, z in outline])
    back = np.array([(x, -depth / 2, z) for x, z in outline])
    faces = [front, back[::-1]]
    for i in range(len(outline)):
        j = (i + 1) % len(outline)
        faces.append(np.array([front[i], back[i], back[j], front[j]]))
    return faces


def normal(face):
    n = np.zeros(3)  # método de Newell, vale para polígono não convexo
    for a, b in zip(face, np.roll(face, -1, axis=0)):
        n += np.cross(a, b)
    return n / (np.linalg.norm(n) or 1)


def piece_mesh(kind):
    """Lista de (face, normal para fora)."""
    groups = [lathe(PROFILES[kind])]
    if kind == "n":
        groups.append(extrude(KNIGHT_HEAD, 0.22))
    if kind == "k":
        groups.append(box(0, 0, 1.48, 0.07, 0.07, 0.3) + box(0, 0, 1.6, 0.24, 0.07, 0.07))
    if kind == "q":
        for a in np.linspace(0, 2 * np.pi, 7, endpoint=False):
            groups.append(box(0.22 * np.cos(a), 0.22 * np.sin(a), 1.38, 0.07, 0.07, 0.12))
    mesh = []
    for faces in groups:
        center = np.mean([f.mean(axis=0) for f in faces], axis=0)
        for f in faces:
            n = normal(f)
            radial = f.mean(axis=0) - center
            if np.dot(n, radial) < 0:
                n = -n
            mesh.append((f, n))
    return mesh


MESHES = {k: piece_mesh(k) for k in PROFILES}


def random_position(rng):
    """64 rótulos: 0 = vazia, 1..12 = PIECES. Amostragem equilibrada, não é jogo legal."""
    labels = np.zeros(64, np.int64)
    count = rng.integers(14, 40)
    idx = rng.choice(64, count, replace=False)
    labels[idx] = rng.integers(1, 13, count)
    return labels


def random_camera(rng, width, height):
    """Câmera em volta do tabuleiro, como alguém sentado olhando para ele."""
    for _ in range(100):
        f = width * rng.uniform(0.62, 0.95)
        elev = np.radians(rng.uniform(32, 72))
        side = rng.choice([0, 180, 90, 270], p=[0.4, 0.4, 0.1, 0.1])
        azim = np.radians(side + rng.uniform(-30, 30))
        dist = rng.uniform(10, 16)
        target = np.array([4 + rng.uniform(-0.6, 0.6), 4 + rng.uniform(-0.6, 0.6), 0])
        # mundo: x = u, y = -v (mão direita), z para cima
        t = target * (1, -1, 1)
        eye = t + dist * np.array([np.cos(elev) * np.sin(azim), -np.cos(elev) * np.cos(azim), np.sin(elev)])
        fwd = (t - eye) / np.linalg.norm(t - eye)
        right = np.cross(fwd, (0, 0, 1)); right /= np.linalg.norm(right)
        down = np.cross(fwd, right)
        roll = np.radians(rng.uniform(-8, 8))
        right, down = (np.cos(roll) * right + np.sin(roll) * down,
                       -np.sin(roll) * right + np.cos(roll) * down)
        cam = (np.array([right, down, fwd]), eye, f, width / 2, height / 2)
        corners = to_pixels(cam, np.array([(0, 0, 0), (8, 0, 0), (8, -8, 0), (0, -8, 0)], float))
        if (corners > 10).all() and (corners < (width - 10, height - 10)).all():
            return cam, corners
    raise RuntimeError("sem câmera válida")


def to_pixels(cam, pts):
    R, eye, f, cx, cy = cam
    p = (pts - eye) @ R.T
    return p[:, :2] / p[:, 2:3] * f + (cx, cy)


def render(rng, labels, variant="base", width=1280, height=960):
    """Devolve (imagem RGB uint8, cantos a8 h8 h1 a1 em pixels)."""
    shifted = variant == "shifted"
    cam, corners = random_camera(rng, width, height)
    eye = cam[1]
    table = rng.integers(30, 220, 3)
    img = Image.new("RGB", (width, height), tuple(int(c) for c in table))
    draw = ImageDraw.Draw(img)
    for _ in range(25):  # tralha na mesa
        x, y = rng.uniform(0, width), rng.uniform(0, height)
        r = rng.uniform(10, 120)
        draw.ellipse([x - r, y - r * 0.6, x + r, y + r * 0.6], fill=tuple(int(c) for c in rng.integers(0, 256, 3)))

    def poly(pts, color):
        draw.polygon([tuple(p) for p in to_pixels(cam, np.asarray(pts, float))],
                     fill=tuple(int(c) for c in np.clip(color, 0, 255)))

    themes = [((238, 217, 181), (181, 136, 99)), ((235, 236, 208), (115, 149, 82)),
              ((222, 227, 230), (140, 162, 173)), ((230, 230, 230), (60, 60, 60)),
              ((240, 200, 140), (120, 70, 40))]
    light_sq, dark_sq = (np.array(c, float) for c in themes[rng.integers(len(themes))])
    if shifted:
        light_sq, dark_sq = np.array((200, 190, 220.0)), np.array((90, 60, 110.0))
    jitter = rng.uniform(-18, 18, 3)
    border = rng.uniform(0.0, 0.7)
    poly([(-border, border, 0), (8 + border, border, 0), (8 + border, -8 - border, 0), (-border, -8 - border, 0)],
         dark_sq * rng.uniform(0.4, 1.0))
    for row in range(8):
        for col in range(8):
            color = (light_sq if (row + col) % 2 == 0 else dark_sq) + jitter + rng.uniform(-6, 6, 3)
            poly([(col, -row, 0), (col + 1, -row, 0), (col + 1, -row - 1, 0), (col, -row - 1, 0)], color)

    white = np.array((225, 210, 180.0)) + rng.uniform(-25, 25, 3)
    black = np.array((55, 42, 35.0)) + rng.uniform(-25, 25, 3)
    if shifted:
        white, black = np.array((215, 215, 225.0)), np.array((110, 35, 30.0))
    light = np.array((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(0.6, 1.6)))
    light /= np.linalg.norm(light)
    ambient = rng.uniform(0.35, 0.65)

    placed = []
    for i in np.nonzero(labels)[0]:
        ch = PIECES[labels[i] - 1]
        x = i % 8 + 0.5 + rng.uniform(-0.12, 0.12)
        y = -(i // 8 + 0.5 + rng.uniform(-0.12, 0.12))
        placed.append((np.linalg.norm(eye - (x, y, 0.5)), ch, x, y))
    ang = np.linspace(0, 2 * np.pi, 14, endpoint=False)
    for _, _, x, y in placed:  # sombra de contato
        poly(np.c_[x + 0.4 * np.cos(ang) - 0.12 * light[0], y + 0.4 * np.sin(ang) - 0.12 * light[1], 0 * ang],
             dark_sq * 0.55)

    for _, ch, x, y in sorted(placed, reverse=True):
        color = white if ch.isupper() else black
        scale = np.array((1, 1, 1.0)) * rng.uniform(0.9, 1.08)
        if shifted:
            scale = scale * (0.82, 0.82, 1.15)
        if ch in "Nn":
            a = (0 if ch == "N" else np.pi) + np.pi / 2 + rng.uniform(-0.9, 0.9)
        else:
            a = rng.uniform(0, 2 * np.pi)
        rot = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
        visible = []
        for face, n in MESHES[ch.lower()]:
            pts = face * scale @ rot.T + (x, y, 0)
            nw = rot @ n
            center = pts.mean(axis=0)
            if np.dot(nw, eye - center) <= 0:
                continue
            visible.append((np.linalg.norm(eye - center), pts, nw))
        for _, pts, nw in sorted(visible, key=lambda v: -v[0]):
            shade = ambient + (1 - ambient) * max(0.0, float(np.dot(nw, light)))
            poly(pts, color * shade * 1.1)

    img = img.filter(ImageFilter.GaussianBlur(float(rng.uniform(0.3, 1.6))))
    arr = np.asarray(img, np.float32)
    arr = (arr * rng.uniform(0.6, 1.25) * rng.uniform(0.9, 1.1, 3) + rng.uniform(-15, 15)
           + rng.normal(0, rng.uniform(1, 7), arr.shape[:2])[..., None])
    buf = io.BytesIO()
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=int(rng.integers(55, 93)))
    return np.asarray(Image.open(buf).convert("RGB")), corners
