"""Draws the app icon (a dark tick on the app's lime) and writes every size Android and the website need.

Usage, from the project folder:  python tools/make_icons.py .
Needs Pillow (pip install pillow). Change the colors or the tick below and run it again.
"""
import os
import sys
from PIL import Image, ImageDraw

proj = sys.argv[1] if len(sys.argv) > 1 else '.'
LIME = (214, 242, 74)
INK = (20, 22, 15)
BG = (15, 16, 18)  # the app's background, behind the logo on the start screen
SS = 4  # everything is drawn four times too big and scaled down, for smooth edges

# The tick, as points in a 1x1 square.
TICK = [(0.27, 0.53), (0.44, 0.70), (0.74, 0.36)]
THICK = 0.115


def tick(size, scale=1.0):
    """The tick alone on a transparent square. `scale` shrinks it around the middle."""
    big = size * SS
    im = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    pts = [((0.5 + (x - 0.5) * scale) * big, (0.5 + (y - 0.5) * scale) * big) for x, y in TICK]
    w = THICK * scale * big
    d.line(pts, fill=INK + (255,), width=int(w), joint='curve')
    for x, y in pts:
        d.ellipse((x - w / 2, y - w / 2, x + w / 2, y + w / 2), fill=INK + (255,))
    return im.resize((size, size), Image.LANCZOS)


def square(size, scale=1.0):
    """Lime filling the whole square, with the tick."""
    im = Image.new('RGBA', (size, size), LIME + (255,))
    im.alpha_composite(tick(size, scale))
    return im


def masked(size, draw_mask):
    big = size * SS
    mask = Image.new('L', (big, big), 0)
    draw_mask(ImageDraw.Draw(mask), big)
    out = square(size)
    out.putalpha(mask.resize((size, size), Image.LANCZOS))
    return out


def rounded(size):
    """The tile with rounded corners (transparent outside)."""
    return masked(size, lambda d, big: d.rounded_rectangle((0, 0, big - 1, big - 1), radius=int(big * 0.225), fill=255))


def circle(size):
    return masked(size, lambda d, big: d.ellipse((0, 0, big - 1, big - 1), fill=255))


res = os.path.join(proj, 'android/app/src/main/res')
for density, k in {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}.items():
    folder = f'{res}/mipmap-{density}'
    os.makedirs(folder, exist_ok=True)
    rounded(int(48 * k)).save(f'{folder}/ic_launcher.png')
    circle(int(48 * k)).save(f'{folder}/ic_launcher_round.png')
    # Adaptive icon: the tick on its own. Android puts it on the lime from
    # values/ic_launcher_background.xml and cuts the shape; only the middle two thirds are always visible.
    tick(int(108 * k), 0.62).save(f'{folder}/ic_launcher_foreground.png')

# The picture Android shows for a moment while the app starts: the logo on the app's background.
SPLASH = {
    'drawable': (480, 320),
    'drawable-land-mdpi': (480, 320), 'drawable-land-hdpi': (800, 480), 'drawable-land-xhdpi': (1280, 720),
    'drawable-land-xxhdpi': (1600, 960), 'drawable-land-xxxhdpi': (1920, 1280),
    'drawable-port-mdpi': (320, 480), 'drawable-port-hdpi': (480, 800), 'drawable-port-xhdpi': (720, 1280),
    'drawable-port-xxhdpi': (960, 1600), 'drawable-port-xxxhdpi': (1280, 1920),
}
for folder, (w, h) in SPLASH.items():
    os.makedirs(f'{res}/{folder}', exist_ok=True)
    splash = Image.new('RGBA', (w, h), BG + (255,))
    s = int(min(w, h) * 0.28)
    splash.alpha_composite(rounded(s), ((w - s) // 2, (h - s) // 2))
    splash.convert('RGB').save(f'{res}/{folder}/splash.png')

os.makedirs(f'{proj}/public/icons', exist_ok=True)
rounded(192).save(f'{proj}/public/icon.png')
# Website / home-screen icons. iPhones and "maskable" icons need a full square with no transparency.
rounded(192).save(f'{proj}/public/icons/icon-192.png')
rounded(512).save(f'{proj}/public/icons/icon-512.png')
square(512, 0.72).convert('RGB').save(f'{proj}/public/icons/icon-maskable-512.png')
square(180).convert('RGB').save(f'{proj}/public/icons/apple-touch-icon.png')
print('icons written')
