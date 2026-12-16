"""Draws public/sky.webp: a night sky that warms to burgundy at the horizon (the site's one colour).   py scripts/make_sky.py"""
import numpy as np
from PIL import Image

W, H = 1920, 1080
y = np.linspace(0, 1, H)[:, None]
x = np.linspace(-1, 1, W)[None, :]
top, mid, low = np.array([6, 4, 8]), np.array([34, 6, 24]), np.array([150, 18, 48])   # near black, plum, burgundy glow
t = np.clip((y - 0.25) / 0.75, 0, 1) ** 1.6
g = np.where(t[..., None] < 0.5, top + (mid - top) * (t[..., None] / 0.5), mid + (low - mid) * ((t[..., None] - 0.5) / 0.5))
glow = np.exp(-((x * 1.1) ** 2) * 1.6 - ((y - 0.92) * 2.6) ** 2)[..., None] * np.array([80, 20, 30])
img = g + glow
rng = np.random.default_rng(7)
img += rng.normal(0, 1.4, (H, W, 1))          # a little grain so the gradient doesn't band
Image.fromarray(np.clip(img, 0, 255).astype("uint8")).save("public/sky.webp", quality=82, method=6)
print("sky.webp")
