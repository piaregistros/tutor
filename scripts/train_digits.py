#!/usr/bin/env python3
"""Train a small on-device CNN for handwritten digits.

Augments MNIST with shift, rotation, shear and scale so slanted and small
strokes still look familiar. Writes public/digit-model.json. Installation
does not need to run this script.
"""

from __future__ import annotations

import gzip
import json
import math
import struct
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "digit-model.json"
MNIST = Path("/tmp/mnist")
FILES = [
    "train-images-idx3-ubyte.gz",
    "train-labels-idx1-ubyte.gz",
    "t10k-images-idx3-ubyte.gz",
    "t10k-labels-idx1-ubyte.gz",
]


def download() -> None:
    MNIST.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        dest = MNIST / name
        if dest.exists() and dest.stat().st_size > 0:
            continue
        url = f"https://ossci-datasets.s3.amazonaws.com/mnist/{name}"
        print("download", url, flush=True)
        urllib.request.urlretrieve(url, dest)


def load_images(path: Path) -> np.ndarray:
    with gzip.open(path, "rb") as handle:
        magic, count, rows, cols = struct.unpack(">IIII", handle.read(16))
        data = np.frombuffer(handle.read(), dtype=np.uint8)
    return data.reshape(count, 1, rows, cols).astype(np.float32) / 255.0


def load_labels(path: Path) -> np.ndarray:
    with gzip.open(path, "rb") as handle:
        _magic, _count = struct.unpack(">II", handle.read(8))
        return np.frombuffer(handle.read(), dtype=np.uint8).copy()


def sample(img: np.ndarray, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
    x0 = np.floor(xs).astype(np.int32)
    y0 = np.floor(ys).astype(np.int32)
    tx = xs - x0
    ty = ys - y0
    def at(x, y):
        ok = (x >= 0) & (y >= 0) & (x < 28) & (y < 28)
        return np.where(ok, img[0, np.clip(y, 0, 27), np.clip(x, 0, 27)], 0)
    return (
        at(x0, y0) * (1 - tx) * (1 - ty)
        + at(x0 + 1, y0) * tx * (1 - ty)
        + at(x0, y0 + 1) * (1 - tx) * ty
        + at(x0 + 1, y0 + 1) * tx * ty
    )


def augment_one(img: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    angle = float(rng.uniform(-22, 22))
    shear = float(rng.uniform(-0.35, 0.35))
    scale = float(rng.uniform(0.75, 1.15))
    shift = rng.uniform(-2.5, 2.5, size=2)
    rad = math.radians(angle)
    c, s = math.cos(rad), math.sin(rad)
    yy, xx = np.mgrid[0:28, 0:28]
    x = (xx - 13.5) / scale
    y = (yy - 13.5) / scale
    xs = c * x + s * y - shear * y + 13.5 - shift[0]
    ys = -s * x + c * y + 13.5 - shift[1]
    out = sample(img, xs, ys).astype(np.float32)
    if rng.random() < 0.5:
        out = np.maximum(out, np.roll(out, 1, axis=1))
    return out.reshape(1, 28, 28)


def im2col(x: np.ndarray, k: int = 3, pad: int = 1) -> np.ndarray:
    n, c, h, w = x.shape
    xp = np.pad(x, ((0, 0), (0, 0), (pad, pad), (pad, pad)))
    cols = np.empty((n, c * k * k, h * w), np.float32)
    for ky in range(k):
        for kx in range(k):
            patch = xp[:, :, ky : ky + h, kx : kx + w].reshape(n, c, h * w)
            base = (ky * k + kx) * c
            cols[:, base : base + c, :] = patch
    return cols


def col2im(cols: np.ndarray, shape: tuple[int, int, int, int], k: int = 3, pad: int = 1) -> np.ndarray:
    n, c, h, w = shape
    xp = np.zeros((n, c, h + 2 * pad, w + 2 * pad), np.float32)
    for ky in range(k):
        for kx in range(k):
            base = (ky * k + kx) * c
            patch = cols[:, base : base + c, :].reshape(n, c, h, w)
            xp[:, :, ky : ky + h, kx : kx + w] += patch
    return xp[:, :, pad : pad + h, pad : pad + w]


def pool(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    n, c, h, w = x.shape
    view = x.reshape(n, c, h // 2, 2, w // 2, 2)
    flat = view.transpose(0, 1, 2, 4, 3, 5).reshape(n, c, h // 2, w // 2, 4)
    idx = flat.argmax(axis=-1)
    return flat.max(axis=-1), idx


def pool_back(dout: np.ndarray, idx: np.ndarray) -> np.ndarray:
    n, c, oh, ow = dout.shape
    mask = np.zeros((n, c, oh, ow, 4), np.float32)
    ns, cs, ys, xs = np.indices(idx.shape)
    mask[ns, cs, ys, xs, idx] = dout
    return mask.reshape(n, c, oh, ow, 2, 2).transpose(0, 1, 2, 4, 3, 5).reshape(n, c, oh * 2, ow * 2)


def main() -> None:
    download()
    images = load_images(MNIST / FILES[0])
    labels = load_labels(MNIST / FILES[1])
    test_x = load_images(MNIST / FILES[2])
    test_y = load_labels(MNIST / FILES[3])
    rng = np.random.default_rng(4)
    c1w = rng.normal(0, math.sqrt(2 / 9), size=(8, 1, 3, 3)).astype(np.float32)
    c1b = np.zeros(8, np.float32)
    c2w = rng.normal(0, math.sqrt(2 / (8 * 9)), size=(16, 8, 3, 3)).astype(np.float32)
    c2b = np.zeros(16, np.float32)
    fw = rng.normal(0, math.sqrt(2 / 784), size=(784, 10)).astype(np.float32)
    fb = np.zeros(10, np.float32)
    params = [c1w, c1b, c2w, c2b, fw, fb]
    moments = [np.zeros_like(p, np.float64) for p in params]
    velocities = [np.zeros_like(p, np.float64) for p in params]
    step = 0

    def adam(grads: list[np.ndarray], lr: float) -> None:
        nonlocal step
        step += 1
        b1, b2, eps = 0.9, 0.999, 1e-8
        for i, grad in enumerate(grads):
            moments[i] = b1 * moments[i] + (1 - b1) * grad
            velocities[i] = b2 * velocities[i] + (1 - b2) * (grad * grad)
            moment = moments[i] / (1 - b1**step)
            velocity = velocities[i] / (1 - b2**step)
            params[i] -= (lr * moment / (np.sqrt(velocity) + eps)).astype(np.float32)

    def forward(x: np.ndarray):
        cols1 = im2col(x)
        z1 = np.einsum("oi,nil->nol", c1w.reshape(8, -1), cols1) + c1b.reshape(1, 8, 1)
        z1 = z1.reshape(x.shape[0], 8, 28, 28)
        h1 = np.maximum(z1, 0)
        p1, i1 = pool(h1)
        cols2 = im2col(p1)
        z2 = np.einsum("oi,nil->nol", c2w.reshape(16, -1), cols2) + c2b.reshape(1, 16, 1)
        z2 = z2.reshape(x.shape[0], 16, 14, 14)
        h2 = np.maximum(z2, 0)
        p2, i2 = pool(h2)
        flat = p2.reshape(x.shape[0], -1)
        logits = flat @ fw + fb
        return logits, (cols1, z1, h1, i1, p1, cols2, z2, h2, i2, flat)

    def accuracy(x: np.ndarray, y: np.ndarray) -> float:
        correct = 0
        for start in range(0, len(y), 256):
            logits, _cache = forward(x[start : start + 256])
            correct += int((logits.argmax(1) == y[start : start + 256]).sum())
        return correct / len(y)

    def run_epoch(lr: float, aug: bool) -> None:
        order = rng.permutation(len(labels))
        for start in range(0, len(labels), 64):
            sel = order[start : start + 64]
            batch = images[sel]
            if aug:
                batch = np.stack([augment_one(img, rng) for img in batch])
            yb = labels[sel]
            logits, cache = forward(batch)
            cols1, z1, h1, i1, p1, cols2, z2, h2, i2, flat = cache
            shifted = logits - logits.max(axis=1, keepdims=True)
            exp = np.exp(shifted)
            prob = exp / exp.sum(axis=1, keepdims=True)
            n = len(yb)
            prob[np.arange(n), yb] -= 1
            prob /= n
            dfw = flat.T @ prob
            dfb = prob.sum(axis=0)
            dflat = prob @ fw.T
            dp2 = dflat.reshape(n, 16, 7, 7)
            dh2 = pool_back(dp2, i2)
            dz2 = dh2 * (z2 > 0)
            dcols2 = np.einsum("oi,nol->nil", c2w.reshape(16, -1), dz2.reshape(n, 16, -1))
            dc2w = np.einsum("nol,nil->oi", dz2.reshape(n, 16, -1), cols2).reshape(c2w.shape)
            dc2b = dz2.sum(axis=(0, 2, 3))
            dp1 = col2im(dcols2, p1.shape)
            dh1 = pool_back(dp1, i1)
            dz1 = dh1 * (z1 > 0)
            dcols1 = np.einsum("oi,nol->nil", c1w.reshape(8, -1), dz1.reshape(n, 8, -1))
            dc1w = np.einsum("nol,nil->oi", dz1.reshape(n, 8, -1), cols1).reshape(c1w.shape)
            dc1b = dz1.sum(axis=(0, 2, 3))
            adam([dc1w, dc1b, dc2w, dc2b, dfw, dfb], lr)

    for epoch, lr in enumerate((0.004, 0.003, 0.002, 0.001), start=1):
        run_epoch(lr, aug=True)
        print(f"epoch {epoch} acc {accuracy(test_x, test_y):.4f}", flush=True)
    run_epoch(0.0006, aug=False)
    acc = accuracy(test_x, test_y)
    print(f"final {acc:.4f}", flush=True)
    model = {
        "kind": "cnn",
        "c1w": [round(float(v), 5) for v in c1w.reshape(-1)],
        "c1b": [round(float(v), 5) for v in c1b],
        "c2w": [round(float(v), 5) for v in c2w.reshape(-1)],
        "c2b": [round(float(v), 5) for v in c2b],
        "fw": [round(float(v), 5) for v in fw.reshape(-1)],
        "fb": [round(float(v), 5) for v in fb],
    }
    OUT.write_text(json.dumps(model, separators=(",", ":")))
    print("wrote", OUT, OUT.stat().st_size, flush=True)


if __name__ == "__main__":
    main()
