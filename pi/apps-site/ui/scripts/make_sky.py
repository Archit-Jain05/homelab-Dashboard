"""Draws src/assets/sky.webp: a night sky full of stars with a faint cyan glow at the bottom (the shooting stars are CSS, halo-ring-hero.css).   py scripts/make_sky.py"""
import numpy as np
from PIL import Image, ImageFilter

W, H = 2400, 1500
rng = np.random.default_rng(7)
y, x = np.mgrid[0:H, 0:W].astype(float)

# the sky itself: black overhead, a little deep blue towards the bottom
t = (y / H)[..., None]
img = np.array([2, 3, 8]) * (1 - t) + np.array([9, 14, 32]) * t


def clouds(cell):
    """Smooth noise, for the patchy glow of the milky way."""
    small = Image.fromarray((rng.random((H // cell + 2, W // cell + 2)) * 255).astype("uint8"))
    return np.asarray(small.resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(cell / 2.5)), float) / 255


# the milky way: a soft, patchy band from the lower left to the upper right
across = (y - (H * 0.78 - x * 0.42)) / (H * 0.17)
band = np.exp(-across ** 2)
img += (band * (0.4 + clouds(160) * 0.8) * (0.25 + clouds(70) * 0.55))[..., None] * np.array([26, 28, 44])


def stars(n, radius, bright, where=None):
    xs, ys = rng.integers(3, W - 3, n), rng.integers(3, H - 3, n)
    if where is not None:   # thicker inside the milky way
        keep = rng.random(n) < where[ys, xs]
        xs, ys = xs[keep], ys[keep]
    d = np.arange(-3, 4)
    for cx, cy, b, warm in zip(xs, ys, rng.uniform(*bright, len(xs)) , rng.random(len(xs))):
        spot = np.exp(-(d[None, :] ** 2 + d[:, None] ** 2) / (2 * radius ** 2))
        tint = np.array([1.0, 0.93, 0.82]) if warm < 0.12 else np.array([0.82, 0.89, 1.0])
        img[cy - 3:cy + 4, cx - 3:cx + 4] += spot[..., None] * b * tint


stars(5200, 0.55, (25, 120))          # dust
stars(5000, 0.5, (30, 100), band)     # more of it in the band
stars(650, 0.8, (90, 200))
stars(70, 1.25, (170, 255))           # the few you'd name

# a very light cyan glow rising from the bottom, strongest in the middle
up = np.clip((y / H - 0.45) / 0.55, 0, 1) ** 2
img += (up * (0.55 + 0.45 * np.exp(-((x / W - 0.5) * 2.2) ** 2)))[..., None] * np.array([6, 58, 68])

Image.fromarray(np.clip(img + rng.normal(0, 1.1, (H, W, 1)), 0, 255).astype("uint8")).save("src/assets/sky.webp", quality=84, method=6)
print("sky.webp")
