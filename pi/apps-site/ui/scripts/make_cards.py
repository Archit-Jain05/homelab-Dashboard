"""Builds the site's pictures from the raw screenshots in shots-src/<slug>/ (not committed).   py scripts/make_cards.py

For each app: public/shots/<slug>-N.webp (the screenshots on its page, shrunk) and public/cards/<slug>-N.webp (the 9:16 cards on
the hero ring: the screenshot sharp on top of a darkened, blurred copy of itself). Writes "screens" and "cards" into ../apps.json.
PocketDesk also gets a drawn card (its icon), and its icon alone is its carousel picture."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

HERE = Path(__file__).resolve().parent.parent
SRC, PUB = HERE / "shots-src", HERE / "public"
APPS = HERE.parent / "apps.json"
FONT = HERE.parent / "fonts" / "Rubik-SemiBold.woff"
CW, CH = 432, 768
COVER = {"pulse": 2}   # which ring card is an app's carousel picture (default: the first)
SHOTS = {
    "pocketdesk": [("1-apps.png", "Pinned apps grid"), ("2-taskbar.png", "The taskbar: open windows"), ("3-stats.png", "Live PC stats"),
                   ("4-now-playing.png", "Now playing, on a turntable"), ("5-keyboard.png", "A full keyboard"), ("6-cat-hop.png", "Cat Hop, the runner game")],  # slug: [(file, alt)]; the order is the order on the page and on the ring
    "homelab": [("hl-overview.png", "Memory, apps and sessions at a glance"), ("hl-apps.png", "Every app and its containers, with start, restart and stop"),
                ("hl-sessions.png", "Claude Code sessions running on the server")],
    "livewall": [("1-lock-screen.png", "The lock screen: your video, a clock and a greeting"), ("2-desktop-settings.png", "LiveWall Settings: desktop wallpaper and playback options")],
    "pulse": [("overview.jpg", "Pulse on the desktop"), ("left-column.jpg", "Calendar, AI limits and GitHub"),
              ("right-column.jpg", "Battery, CPU, memory, GPUs, network, weather and screen time"), ("screen-time-detail.jpg", "The screen time breakdown")],
}


def rounded(im, r):
    m = Image.new("L", im.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, *im.size), r, fill=255)
    out = im.convert("RGBA")
    out.putalpha(m)
    return out


def card(shot):
    im = shot.convert("RGB")
    bg = ImageOps.fit(im, (CW, CH), Image.LANCZOS).filter(ImageFilter.GaussianBlur(28))
    bg = Image.blend(bg, Image.new("RGB", (CW, CH), (6, 4, 8)), 0.62)
    box = (CW - 44, CH - 150) if im.width / im.height > 0.7 else (CW - 56, CH - 64)   # landscape shots sit in a band, tall ones fill
    fg = ImageOps.contain(im, box, Image.LANCZOS)
    fg = rounded(fg, 22 if im.width / im.height > 0.7 else 30)
    bg = bg.convert("RGBA")
    bg.alpha_composite(fg, ((CW - fg.width) // 2, (CH - fg.height) // 2))
    ImageDraw.Draw(bg).rounded_rectangle((0, 0, CW - 1, CH - 1), 30, outline=(255, 255, 255, 30), width=1)
    return bg.convert("RGB")


def art(kind, name, text=True):
    img = Image.new("RGB", (CW, CH), (6, 4, 8))
    px = img.load()
    for y in range(CH):                                   # a burgundy glow rising from the bottom
        k = max(0, (y - CH * 0.45) / (CH * 0.55)) ** 1.8
        for x in range(CW):
            px[x, y] = (int(6 + 120 * k), int(4 + 8 * k), int(8 + 38 * k))
    d = ImageDraw.Draw(img)
    big, small = ImageFont.truetype(str(FONT), 46), ImageFont.truetype(str(FONT), 22)
    if kind == "icon":
        z = 216 if text else 300
        ic = rounded(Image.open(HERE.parent / "icons" / "pocketdesk.png").resize((z, z), Image.LANCZOS), z * 0.23)
        img.paste(ic, ((CW - z) // 2, 230 if text else 210), ic)
        ImageDraw.Draw(img).rounded_rectangle(((CW - z) // 2, 230 if text else 210, (CW + z) // 2 - 1, (230 if text else 210) + z - 1), z * 0.23, outline=(44, 42, 48), width=1)   # a faint edge, so its black square reads against the dark card
        if text:
            d.text((CW / 2, 520), name, font=big, fill=(242, 242, 242), anchor="mm")
            d.text((CW / 2, 566), "A stream deck from your phone", font=small, fill=(196, 196, 196), anchor="mm")
    else:
        cat = Image.open(SRC / "pocketdesk" / "cat.png").convert("RGBA")
        w = 300 if text else 360
        cat = cat.resize((w, int(w * cat.height / cat.width)), Image.NEAREST)   # the cat is pixel art: keep it crisp
        img.paste(cat, ((CW - w) // 2, 250 if text else 190), cat)
        if text:
            d.text((CW / 2, 520), "Cat Hop", font=big, fill=(242, 242, 242), anchor="mm")
            d.text((CW / 2, 566), "A runner game, built in", font=small, fill=(196, 196, 196), anchor="mm")
    return img


def webp(im, path, q=82):
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, quality=q, method=6)


def main():
    apps = json.loads(APPS.read_text("utf-8"))
    for app in apps:
        slug = app["slug"]
        screens, cards = [], []
        for i, (f, alt) in enumerate(SHOTS.get(slug, []), 1):
            im = Image.open(SRC / slug / f).convert("RGB")
            tall = im.height > im.width
            im = ImageOps.contain(im, (1200, 1000) if not tall else (560, 1000), Image.LANCZOS)
            webp(im, PUB / "shots" / f"{slug}-{i}.webp")
            screens.append({"src": f"shots/{slug}-{i}.webp", "w": im.width, "h": im.height, "alt": alt})
            webp(card(Image.open(SRC / slug / f)), PUB / "cards" / f"{slug}-{i}.webp", 80)
            cards.append(f"cards/{slug}-{i}.webp")
        if slug == "pocketdesk":
            webp(art("icon", app["name"]), PUB / "cards" / f"{slug}-art-icon.webp", 82)   # the drawn card leads its turn on the ring
            cards.insert(0, f"cards/{slug}-art-icon.webp")
        if slug == "pocketdesk":   # the carousel card writes the name itself, so its picture has none
            webp(art("icon", app["name"], text=False), PUB / "cards" / f"{slug}-cover.webp", 82)
        app["screens"], app["cards"] = screens, cards
        app["cover"] = f"cards/{slug}-cover.webp" if slug == "pocketdesk" else cards[COVER.get(slug, 0)]
        print(slug, len(screens), "screens", len(cards), "cards")
    APPS.write_text(json.dumps(apps, indent=2, ensure_ascii=False) + "\n", "utf-8", newline="\n")


main()
