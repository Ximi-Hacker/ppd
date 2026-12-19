"""Set the app name and picture (splash + icons).

    python tools/make_brand.py --name "Имя приложения" --photo path/to/photo.jpg
    python tools/make_brand.py --name "Имя"            # keep current picture, draw default logo if none
"""
import argparse
import json
import os
import re

from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "ppdgraph", "web")
BRAND = os.path.join(WEB, "brand")
BG = (5, 8, 12)


def default_logo(size=1024) -> Image.Image:
    """Network glyph on a dark-blue gradient (used until a photo is supplied)."""
    img = Image.new("RGB", (size, size), BG)
    grad = Image.new("L", (size, size))
    gd = ImageDraw.Draw(grad)
    for r in range(size // 2, 0, -4):
        gd.ellipse([size / 2 - r, size * .45 - r, size / 2 + r, size * .45 + r], fill=int(255 * (1 - r / (size / 2))))
    img = Image.composite(Image.new("RGB", (size, size), (34, 58, 112)), img, grad.filter(ImageFilter.GaussianBlur(40)))
    d = ImageDraw.Draw(img)
    c = (size / 2, size / 2)
    pts = [(.24, .26, (46, 204, 113)), (.78, .22, (241, 196, 15)), (.84, .58, (230, 126, 34)),
           (.66, .84, (231, 76, 60)), (.26, .8, (155, 89, 182)), (.13, .52, (26, 188, 156))]
    pts = [(x * size, y * size, col) for x, y, col in pts]
    for x, y, _ in pts:
        d.line([c, (x, y)], fill=(91, 147, 255), width=size // 90)
    for i in range(len(pts)):
        x1, y1, _ = pts[i]; x2, y2, _ = pts[(i + 1) % len(pts)]
        if i % 2 == 0:
            d.line([(x1, y1), (x2, y2)], fill=(60, 80, 120), width=size // 140)
    for x, y, col in pts:
        r = size * .055
        d.ellipse([x - r, y - r, x + r, y + r], fill=col, outline=(255, 255, 255), width=size // 150)
    r = size * .13
    d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=(61, 126, 255), outline=(255, 255, 255), width=size // 100)
    # person glyph in the hub
    hr = r * .32
    d.ellipse([c[0] - hr, c[1] - r * .55 - hr * .2, c[0] + hr, c[1] - r * .55 + hr * 1.8], fill="white")
    d.pieslice([c[0] - r * .62, c[1] + r * .1, c[0] + r * .62, c[1] + r * 1.1], 180, 360, fill="white")
    return img


def square(img: Image.Image, size: int) -> Image.Image:
    return ImageOps.fit(ImageOps.exif_transpose(img).convert("RGB"), (size, size), Image.LANCZOS, centering=(.5, .4))


def make_icons(src: Image.Image) -> None:
    os.makedirs(BRAND, exist_ok=True)
    # logo: round, transparent outside the circle (splash reticle, toolbar)
    lg = square(src, 400).convert("RGBA")
    mask = Image.new("L", lg.size, 0)
    ImageDraw.Draw(mask).ellipse([14, 14, 386, 386], fill=255)
    lg.putalpha(mask.filter(ImageFilter.GaussianBlur(6)))
    lg.quantize(256, method=Image.FASTOCTREE).save(os.path.join(BRAND, "logo.png"), optimize=True)
    for s in (180, 192, 512):
        square(src, s).save(os.path.join(BRAND, f"icon-{s}.png"), optimize=True)
    # maskable: keep the picture inside the 80% safe zone
    m = Image.new("RGB", (512, 512), BG)
    m.paste(square(src, 410), (51, 51))
    m.save(os.path.join(BRAND, "icon-maskable-512.png"), optimize=True)
    square(src, 256).save(os.path.join(ROOT, "ppdgraph", "icon.ico"), sizes=[(16, 16), (32, 32), (48, 48), (256, 256)])


def set_name(name: str) -> None:
    idx = os.path.join(WEB, "index.html")
    html = open(idx, encoding="utf-8").read()
    html = re.sub(r'(<meta name="apple-mobile-web-app-title" content=")[^"]*(")', rf"\g<1>{name}\g<2>", html)
    html = re.sub(r"<title>[^<]*</title>", f"<title>{name}</title>", html)
    # wordmark: last 3 letters glow cyan ("GHOST" + "NET")
    head, tail = (name[:-3], name[-3:]) if len(name) > 4 else (name, "")
    word = f'<span class="g">{head}</span><span class="n">{tail}</span>'
    html = re.sub(r'(<div class="sp-word" id="splash-name">).*?(</div>)', lambda m: m.group(1) + word + m.group(2), html)
    html = re.sub(r'(<span class="brand-name">).*?(</span></div>)', lambda m: m.group(1) + word + m.group(2), html)
    open(idx, "w", encoding="utf-8").write(html)
    man_p = os.path.join(WEB, "manifest.webmanifest")
    man = json.load(open(man_p, encoding="utf-8"))
    man["name"] = name
    man["short_name"] = name[:14]
    json.dump(man, open(man_p, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    cfg = os.path.join(ROOT, "ppdgraph", "brand.json")
    json.dump({"name": name}, open(cfg, "w", encoding="utf-8"), ensure_ascii=False)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--name")
    ap.add_argument("--photo")
    a = ap.parse_args()
    if a.photo:
        make_icons(Image.open(a.photo))
    elif not os.path.exists(os.path.join(BRAND, "logo.png")):
        make_icons(default_logo())
    if a.name:
        set_name(a.name)
    print("ok")
