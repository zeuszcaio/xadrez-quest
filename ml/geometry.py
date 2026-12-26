"""Geometria dos recortes. Espelho de src/model/geometry.js: mudou aqui, mude lá.

Tabuleiro: u em [0,8] de a para h, v em [0,8] da fileira 8 para a 1, altura em casas.
Cantos da imagem na ordem a8, h8, h1, a1.
"""
import numpy as np

CROP_W, CROP_H = 64, 96
PIECE_HEIGHT = 1.9      # altura da caixa recortada, em casas (rei ~ 1,7)
FOOTPRINT_INSET = 0.08  # margem da base usada para calcular o recorte
BOARD_CORNERS = [(0, 0), (8, 0), (8, 8), (0, 8)]


def homography(corners):
    """Matriz 3x3 que leva (u, v) do tabuleiro a pixels."""
    a, b = [], []
    for (u, v), (x, y) in zip(BOARD_CORNERS, corners):
        a.append([u, v, 1, 0, 0, 0, -x * u, -x * v]); b.append(x)
        a.append([0, 0, 0, u, v, 1, -y * u, -y * v]); b.append(y)
    h = np.linalg.solve(np.array(a, float), np.array(b, float))
    return np.append(h, 1.0).reshape(3, 3)


def projection(corners, width, height):
    """Matriz 3x4 (u, v, altura, 1) -> pixels, supondo o ponto principal no centro."""
    H = homography(corners)
    cx, cy = width / 2, height / 2
    T = np.array([[1, 0, -cx], [0, 1, -cy], [0, 0, 1]], float)
    G = T @ H
    g1, g2 = G[:, 0], G[:, 1]
    a1 = g1[0] * g2[0] + g1[1] * g2[1]
    b1 = g1[2] * g2[2]
    a2 = g1[0] ** 2 + g1[1] ** 2 - g2[0] ** 2 - g2[1] ** 2
    b2 = g1[2] ** 2 - g2[2] ** 2
    # a * (1/f^2) + b = 0 nas duas restrições; mínimos quadrados.
    den = a1 * a1 + a2 * a2
    x = -(a1 * b1 + a2 * b2) / den if den > 0 else 0.0
    f = 1 / np.sqrt(x) if x > 0 else 0.0
    if not 0.4 * width <= f <= 2.0 * width:
        f = 0.8 * width  # olhar quase reto para baixo não define f
    Kinv = np.diag([1 / f, 1 / f, 1.0])
    r1, r2, t = (Kinv @ G).T
    scale = (np.linalg.norm(r1) + np.linalg.norm(r2)) / 2
    if t[2] < 0:
        scale = -scale
    r1, r2, t = r1 / scale, r2 / scale, t / scale
    n = np.cross(r1, r2)
    n /= np.linalg.norm(n)
    if np.dot(n, t) > 0:  # a normal precisa apontar para o lado da câmera
        n = -n
    K = np.diag([f, f, 1.0])
    col = scale * (K @ n)
    P = np.column_stack([G[:, 0], G[:, 1], col, G[:, 2]]) / scale
    Tinv = np.array([[1, 0, cx], [0, 1, cy], [0, 0, 1]], float)
    return Tinv @ P


def project(P, points):
    p = np.c_[points, np.ones(len(points))] @ P.T
    return p[:, :2] / p[:, 2:3]


def square_crop(P, index):
    """(x0, y0, largura, altura) do recorte e polígono da base em coordenadas do recorte."""
    col, row = index % 8, index // 8
    i = FOOTPRINT_INSET
    pts = [(col + du, row + dv, h)
           for h in (0, PIECE_HEIGHT)
           for du, dv in ((i, i), (1 - i, i), (1 - i, 1 - i), (i, 1 - i))]
    xy = project(P, np.array(pts, float))
    lo, hi = xy.min(axis=0), xy.max(axis=0)
    center = (lo + hi) / 2
    w, h = hi - lo
    if w / h > CROP_W / CROP_H:
        h = w * CROP_H / CROP_W
    else:
        w = h * CROP_W / CROP_H
    x0, y0 = center[0] - w / 2, center[1] - h / 2
    base = project(P, np.array([(col, row, 0), (col + 1, row, 0),
                                (col + 1, row + 1, 0), (col, row + 1, 0)], float))
    poly = (base - (x0, y0)) * (CROP_W / w, CROP_H / h)
    return (x0, y0, w, h), poly


def polygon_mask(poly):
    """Máscara CROP_H x CROP_W (0 ou 255) do polígono convexo, testando o centro do pixel."""
    ys, xs = np.mgrid[0:CROP_H, 0:CROP_W] + 0.5
    signs = []
    for k in range(4):
        (ax, ay), (bx, by) = poly[k], poly[(k + 1) % 4]
        signs.append((bx - ax) * (ys - ay) - (by - ay) * (xs - ax))
    s = np.stack(signs)
    return (((s >= 0).all(0) | (s <= 0).all(0)) * 255).astype(np.uint8)


def crops(rgb, corners):
    """64 recortes uint8 [64, 4, CROP_H, CROP_W] (RGB + máscara da casa)."""
    height, width = rgb.shape[:2]
    P = projection(corners, width, height)
    out = np.zeros((64, 4, CROP_H, CROP_W), np.uint8)
    src = rgb.astype(np.float32)
    for index in range(64):
        (x0, y0, w, h), poly = square_crop(P, index)
        xs = x0 + (np.arange(CROP_W) + 0.5) * (w / CROP_W) - 0.5
        ys = y0 + (np.arange(CROP_H) + 0.5) * (h / CROP_H) - 0.5
        xs = np.clip(xs, 0, width - 1); ys = np.clip(ys, 0, height - 1)
        xa = np.floor(xs).astype(int); ya = np.floor(ys).astype(int)
        xb = np.minimum(xa + 1, width - 1); yb = np.minimum(ya + 1, height - 1)
        fx = (xs - xa)[None, :, None].astype(np.float32)
        fy = (ys - ya)[:, None, None].astype(np.float32)
        top = src[ya][:, xa] * (1 - fx) + src[ya][:, xb] * fx
        bottom = src[yb][:, xa] * (1 - fx) + src[yb][:, xb] * fx
        out[index, :3] = np.floor(top * (1 - fy) + bottom * fy + 0.5).astype(np.uint8).transpose(2, 0, 1)
        out[index, 3] = polygon_mask(poly)
    return out
