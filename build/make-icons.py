"""Generates the Windows .ico, Android launcher icons and splash screens."""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "icon-512.png"
BUILD = ROOT / "build"

image = Image.open(SOURCE).convert("RGBA")

# Windows icon: multi-resolution ICO.
image.save(
    BUILD / "icon.ico",
    format="ICO",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print("build/icon.ico")

RES = ROOT / "build" / "android-app" / "android" / "app" / "src" / "main" / "res"

DENSITIES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

if RES.exists():
    for folder, size in DENSITIES.items():
        target = RES / folder
        target.mkdir(parents=True, exist_ok=True)
        icon = image.resize((size, size), Image.LANCZOS)
        icon.save(target / "ic_launcher.png")
        icon.save(target / "ic_launcher_round.png")
        foreground = image.resize((int(size * 1.35), int(size * 1.35)), Image.LANCZOS)
        foreground.save(target / "ic_launcher_foreground.png")
    print("android launcher icons updated")

    background = RES / "values" / "ic_launcher_background.xml"
    background.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        '    <color name="ic_launcher_background">#0B0F0C</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )
    print("android launcher background updated")

    for splash in RES.rglob("splash.png"):
        width, height = Image.open(splash).size
        canvas = Image.new("RGBA", (width, height), (11, 15, 12, 255))
        logo_size = int(min(width, height) * 0.26)
        logo = image.resize((logo_size, logo_size), Image.LANCZOS)
        canvas.alpha_composite(logo, ((width - logo_size) // 2, (height - logo_size) // 2))
        canvas.convert("RGB").save(splash)
    print("android splash screens updated")
else:
    print("android res not found (run again after 'cap add android')")
