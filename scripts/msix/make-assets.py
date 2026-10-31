"""Makes the MSIX / Microsoft Store logo images from the app icon.

Usage: python scripts/msix/make-assets.py <icon.png> <out-dir>
Writes the tile, taskbar and splash images AppxManifest.xml refers to, plus the 1:1 and 2:3 Store listing logos.
"""
import sys
from pathlib import Path

from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
icon = Image.open(src).convert('RGBA')
BG = (255, 241, 230, 255)  # the app's warm off-white


def square(size: int, pad: float = 0.0) -> Image.Image:
    """The icon on a transparent square, `pad` (fraction of the side) left around it."""
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    inner = max(1, round(size * (1 - 2 * pad)))
    canvas.alpha_composite(icon.resize((inner, inner), Image.LANCZOS), ((size - inner) // 2, (size - inner) // 2))
    return canvas


def banner(w: int, h: int, bg=(0, 0, 0, 0), scale: float = 0.8) -> Image.Image:
    """The icon centred on a w×h canvas."""
    canvas = Image.new('RGBA', (w, h), bg)
    side = round(min(w, h) * scale)
    canvas.alpha_composite(icon.resize((side, side), Image.LANCZOS), ((w - side) // 2, (h - side) // 2))
    return canvas


# Tiles and the taskbar icon (manifest names; no resource qualifiers, so no resources.pri is needed).
square(44).save(out / 'Square44x44Logo.png')
square(150, 0.12).save(out / 'Square150x150Logo.png')
square(310, 0.12).save(out / 'Square310x310Logo.png')
banner(310, 150).save(out / 'Wide310x150Logo.png')
square(50).save(out / 'StoreLogo.png')
banner(620, 300).save(out / 'SplashScreen.png')

# Partner Center listing logos (uploaded on the Store listing page).
listing = out.parent / 'StoreListingLogos'
listing.mkdir(exist_ok=True)
banner(300, 300, BG, 0.78).save(listing / 'StoreLogo_1x1_300x300.png')
banner(1080, 1080, BG, 0.78).save(listing / 'StoreLogo_1x1_1080x1080.png')


def themed(w: int, h: int) -> Image.Image:
    """The app's pastel background: mint → pink → butter gradient with a faint white grid."""
    top, mid, bottom = (0xC9, 0xEF, 0xE6), (0xF6, 0xD9, 0xE6), (0xFB, 0xEF, 0xC9)
    canvas = Image.new('RGBA', (w, h))
    px = canvas.load()
    for y in range(h):
        t = y / (h - 1)
        a, b, f = (top, mid, t / 0.55) if t < 0.55 else (mid, bottom, (t - 0.55) / 0.45)
        row = tuple(round(a[i] + (b[i] - a[i]) * f) for i in range(3)) + (255,)
        for x in range(w):
            px[x, y] = row
    grid = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    gp = grid.load()
    step = max(24, w // 60)
    for y in range(h):
        for x in range(w):
            if x % step == 0 or y % step == 0:
                gp[x, y] = (255, 255, 255, 112)
    canvas.alpha_composite(grid)
    return canvas


def with_wordmark(w: int, h: int, fill: float) -> Image.Image:
    """The logo with the TINKER FOX wordmark, fitted to `fill` of the canvas, on the themed background."""
    art = Image.open(wordmark).convert('RGBA')
    scale = min(w * fill / art.width, h * fill / art.height)
    art = art.resize((round(art.width * scale), round(art.height * scale)), Image.LANCZOS)
    canvas = themed(w, h)
    canvas.alpha_composite(art, ((w - art.width) // 2, (h - art.height) // 2))
    return canvas


# Poster (2:3) and hero (16:9) art carry the wordmark when there is one (src-tauri/icons/wordmark.png).
wordmark = src.with_name('wordmark.png')
if wordmark.exists():
    with_wordmark(720, 1080, 0.86).save(listing / 'PosterArt_2x3_720x1080.png')
    with_wordmark(1920, 1080, 0.82).save(listing / 'HeroArt_16x9_1920x1080.png')
else:
    banner(720, 1080, BG, 0.6).save(listing / 'PosterArt_2x3_720x1080.png')
    banner(1920, 1080, BG, 0.5).save(listing / 'HeroArt_16x9_1920x1080.png')
print('assets written to', out, 'and', listing)
