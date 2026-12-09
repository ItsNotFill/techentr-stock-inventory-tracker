"""Build the StoQ brand files from the original square JPEG (grey background).

Every pixel of the source is a mix of the background B and one of two flat
greens (dark D, sage S). We unmix it: alpha = how far along B->F it is, colour = F.
Work at 4x so icons larger than the source stay crisp.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter, ImageDraw

SRC, OUT = sys.argv[1], sys.argv[2]  # source jpeg, repo root

B = np.array([247, 247, 247], float)
D = np.array([44, 67, 54], float)    # "Sto" and the two lower layers
S = np.array([104, 136, 99], float)  # "Q" and the top layer
LIGHT_D = (234, 243, 222)            # on dark backgrounds: --sidebar-title #EAF3DE
LIGHT_S = (163, 199, 149)            # a lighter sage, readable on #1F3D2B
CREAM = (247, 245, 240)              # --background #F7F5F0

img = np.asarray(Image.open(SRC).convert("RGB"), float)


def unmix(F):
    v = F - B
    t = ((img - B) @ v) / (v @ v)
    t = np.clip(t, 0, 1)
    resid = np.linalg.norm(img - (B + t[..., None] * v), axis=-1)
    return t, resid


tD, rD = unmix(D)
tS, rS = unmix(S)
isS = rS < rD
alpha = np.where(isS, tS, tD)
# JPEG noise: flat background and flat fills.
alpha = np.clip((alpha - 0.06) / (0.94 - 0.06), 0, 1)

# Colour label: trust pixels that are mostly ink, then grow the sage label 3 px
# so the soft edges take the colour of the shape they belong to.
trustedS = ((alpha > 0.5) & isS).astype(np.uint8) * 255
labelS = np.asarray(Image.fromarray(trustedS).filter(ImageFilter.MaxFilter(7))) > 0

# Crop to the ink.
ys, xs = np.nonzero(alpha > 0.02)
y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
alpha, labelS = alpha[y0:y1, x0:x1], labelS[y0:y1, x0:x1]
print("ink box", x0, y0, x1, y1, "size", x1 - x0, y1 - y0)

# The gap between the mark and the wordmark: the widest run of empty columns.
empty = (alpha > 0.02).sum(axis=0) == 0
runs, start = [], None
for i, e in enumerate(empty):
    if e and start is None:
        start = i
    if not e and start is not None:
        runs.append((i - start, start, i)); start = None
gap = max(runs)
mark_end = gap[1]
print("gap", gap)

SCALE = 4


def upscale(a, label):
    h, w = a.shape
    A = Image.fromarray((a * 255).astype(np.uint8)).resize((w * SCALE, h * SCALE), Image.LANCZOS)
    A = np.asarray(A, float) / 255
    A = np.clip((A - 0.5) * 2.5 + 0.5, 0, 1)  # tighten the edge back to ~1 source px
    L = Image.fromarray(label.astype(np.uint8) * 255).resize((w * SCALE, h * SCALE), Image.NEAREST)
    return A, np.asarray(L) > 0


def render(a, label, dark_rgb, sage_rgb):
    rgb = np.where(label[..., None], np.array(sage_rgb, float), np.array(dark_rgb, float))
    out = np.dstack([rgb, a * 255]).astype(np.uint8)
    return Image.fromarray(out)


def pad(im, frac):
    w, h = im.size
    p = round(max(w, h) * frac)
    canvas = Image.new("RGBA", (w + 2 * p, h + 2 * p), (0, 0, 0, 0))
    canvas.paste(im, (p, p))
    return canvas


def fit_width(im, width):
    w, h = im.size
    return im.resize((width, round(h * width / w)), Image.LANCZOS)


def fit_height(im, height):
    w, h = im.size
    return im.resize((round(w * height / h), height), Image.LANCZOS)


A, L = upscale(alpha, labelS)
mA, mL = upscale(alpha[:, :mark_end], labelS[:, :mark_end])
# Trim the mark's own empty columns on the right.
cols = np.nonzero((mA > 0.02).sum(axis=0))[0]
mA, mL = mA[:, : cols.max() + 1], mL[:, : cols.max() + 1]

logo = render(A, L, D.astype(int), S.astype(int))
logo_light = render(A, L, LIGHT_D, LIGHT_S)
mark = render(mA, mL, D.astype(int), S.astype(int))
mark_light = render(mA, mL, LIGHT_D, LIGHT_S)

def small(im):
    """Flat colours: an indexed PNG is a fraction of the size."""
    return im.quantize(colors=128, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)


brand = OUT + "/public/brand/"
small(fit_width(pad(logo, 0.01), 800)).save(brand + "stoq-logo.png", optimize=True)
small(fit_width(pad(logo_light, 0.01), 800)).save(brand + "stoq-logo-light.png", optimize=True)
small(fit_height(pad(mark, 0.02), 512)).save(brand + "stoq-mark.png", optimize=True)
small(fit_height(pad(mark_light, 0.02), 512)).save(brand + "stoq-mark-light.png", optimize=True)
for f in ["stoq-logo.png", "stoq-logo-light.png", "stoq-mark.png", "stoq-mark-light.png"]:
    print(f, Image.open(brand + f).size)


def icon(size, mark_frac, rounded, bg=CREAM):
    """The mark centred on a cream square; `mark_frac` is the mark's height as a share of the icon."""
    big = size * 4
    canvas = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    tile = Image.new("RGBA", (big, big), bg + (255,))
    if rounded:
        m = Image.new("L", (big, big), 0)
        ImageDraw.Draw(m).rounded_rectangle([0, 0, big - 1, big - 1], radius=round(big * 0.22), fill=255)
        canvas.paste(tile, (0, 0), m)
    else:
        canvas = tile
    mk = fit_height(mark, round(big * mark_frac))
    canvas.alpha_composite(mk, ((big - mk.width) // 2, (big - mk.height) // 2))
    return canvas.resize((size, size), Image.LANCZOS)


icons = OUT + "/public/icons/"
icon(192, 0.68, True).save(icons + "icon-192.png", optimize=True)
icon(512, 0.68, True).save(icons + "icon-512.png", optimize=True)
# Maskable: full bleed; the mark stays inside the 80% safe circle.
icon(512, 0.56, False).convert("RGB").save(icons + "maskable-512.png", optimize=True)
# Tab icon: as large as the tile allows, it is shown at 16-32 px.
icon(192, 0.74, True).save(OUT + "/app/icon.png", optimize=True)
# iOS rounds the corners itself and shows transparency as black: full bleed.
icon(180, 0.66, False).convert("RGB").save(OUT + "/app/apple-icon.png", optimize=True)
print("icons done")
