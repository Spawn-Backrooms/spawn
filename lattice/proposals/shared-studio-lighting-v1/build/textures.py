"""PNG textures for the studio lighting pack (all original, procedural)."""
import sys, os, math
import numpy as np
from PIL import Image, ImageFilter

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
rng = np.random.default_rng(7)

def save(name, arr):
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(os.path.join(out, name), optimize=True)

# Warm diffuser: radial falloff with a faint hot ring, used on base colour + emissive.
n = 256
y, x = np.mgrid[0:n, 0:n] / (n - 1) * 2 - 1
r = np.sqrt(x * x + y * y)
core = np.clip(1 - r, 0, 1) ** 0.6
ring = np.exp(-((r - 0.72) / 0.06) ** 2) * 0.35
v = np.clip(core * 0.85 + ring + 0.15, 0, 1)
warm = np.stack([255 * v, 214 * v, 160 * v ** 1.2], -1)
save("diffuser_warm.png", warm)

# Sconce glass: vertical gradient with a bright filament stripe in the middle.
w, h = 128, 256
u = np.linspace(-1, 1, w)[None, :]
t = np.linspace(0, 1, h)[:, None]
fil = np.exp(-(u / 0.07) ** 2) * (0.35 + 0.65 * (np.abs(np.sin(t * math.pi * 14)) > 0.3))
glow = 0.35 + 0.45 * np.exp(-(u / 0.6) ** 2) + 0.2 * (1 - np.abs(t - 0.5) * 2)
v = np.clip(glow + fil * 0.8, 0, 1)
save("sconce_glass.png", np.stack([255 * v, 205 * v, 140 * v ** 1.3], -1) + np.zeros((h, w, 3)))

# Neon tube: hot white core fading to mint at the edges (U runs around the tube).
w, h = 64, 16
u = np.linspace(-1, 1, w)[None, :] + np.zeros((h, 1))
core = np.exp(-(u / 0.35) ** 2)
mint = np.array([76, 255, 169]) / 255
c = mint[None, None, :] * (0.55 + 0.45 * (1 - np.abs(u)))[..., None]
c = c * (1 - core[..., None]) + np.array([0.86, 1.0, 0.94])[None, None, :] * core[..., None]
save("neon_mint.png", c * 255)

# Stone base: light terrazzo, tileable enough for a small cylinder.
n = 512
base = np.full((n, n, 3), [196, 192, 184], float)
noise = rng.normal(0, 6, (n, n))
base += noise[..., None]
for _ in range(900):
    cx, cy = rng.integers(0, n, 2)
    rad = rng.integers(2, 7)
    col = rng.choice([[120, 118, 112], [232, 228, 220], [150, 140, 128], [88, 96, 92]])
    yy, xx = np.ogrid[-cy:n - cy, -cx:n - cx]
    m = xx * xx + yy * yy <= rad * rad
    base[m] = col
img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
img.save(os.path.join(out, "terrazzo_base.png"), optimize=True)

# Backboard: dark smoked acrylic with faint vertical grain.
w, h = 256, 256
g = 18 + rng.normal(0, 2.5, (1, w)).repeat(h, 0) + rng.normal(0, 1.2, (h, w))
save("smoked_acrylic.png", np.stack([g, g + 2, g + 2], -1))
print("textures ok")
