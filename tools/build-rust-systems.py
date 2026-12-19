"""Builds the Rust system catalogue and raster media from the web assets.

Input:  assets/data/systems-info.js + assets/systems/{logos,backgrounds,images}
Output: rust/data/systems-info.json + rust/data/systems/{logos,backgrounds,images}

Run: python tools/build-rust-systems.py
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
WEB_INFO = ROOT / "assets" / "data" / "systems-info.js"
WEB_MEDIA = ROOT / "assets" / "systems"
OUT_DATA = ROOT / "rust" / "data"
OUT_MEDIA = OUT_DATA / "systems"
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
LOGO_BOX = (600, 200)
IMAGE_BOX = (420, 420)


def load_systems() -> list[dict]:
    text = WEB_INFO.read_text(encoding="utf-8")
    marker = "window.SYSTEMS_INFO = "
    start = text.index(marker) + len(marker)
    end = text.rindex(";")
    data = json.loads(text[start:end].strip())
    entries = list(data.values())
    for entry in entries:
        color = str(entry.get("color") or "")
        if color and not color.startswith("#"):
            entry["color"] = "#" + color
        sid = entry["id"]
        entry["logo"] = f"systems/logos/{sid}.png"
        entry["background"] = f"systems/backgrounds/{sid}.png"
        entry["image"] = f"systems/images/{sid}.png"
    return entries


def copy_backgrounds(entries: list[dict]) -> None:
    target = OUT_MEDIA / "backgrounds"
    target.mkdir(parents=True, exist_ok=True)
    for entry in entries:
        source = WEB_MEDIA / "backgrounds" / f"{entry['id']}.png"
        if source.exists():
            shutil.copyfile(source, target / source.name)


def convert_images(entries: list[dict]) -> None:
    target = OUT_MEDIA / "images"
    target.mkdir(parents=True, exist_ok=True)
    for entry in entries:
        source = WEB_MEDIA / "images" / f"{entry['id']}.webp"
        if not source.exists():
            continue
        image = Image.open(source).convert("RGBA")
        image.thumbnail(IMAGE_BOX, Image.Resampling.LANCZOS)
        image.save(target / f"{entry['id']}.png", "PNG", optimize=True)


def rasterize_logos(entries: list[dict]) -> None:
    from playwright.sync_api import sync_playwright

    target = OUT_MEDIA / "logos"
    target.mkdir(parents=True, exist_ok=True)
    box_w, box_h = LOGO_BOX
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=EDGE, headless=True)
        page = browser.new_page(viewport={"width": box_w + 40, "height": box_h + 40})
        for entry in entries:
            source = WEB_MEDIA / "logos" / f"{entry['id']}.svg"
            if not source.exists():
                continue
            svg = source.read_text(encoding="utf-8")
            match = re.search(r'viewBox="([^"]+)"', svg)
            if match:
                values = [float(v) for v in re.split(r"[ ,]+", match.group(1).strip()) if v]
                vb_w, vb_h = values[2], values[3]
            else:
                vb_w, vb_h = 4.0, 1.0
            scale = min(box_w / vb_w, box_h / vb_h)
            width, height = vb_w * scale, vb_h * scale
            style = (
                "<style>html,body{margin:0;padding:0;background:transparent}"
                f"svg{{display:block;width:{width:.2f}px;height:{height:.2f}px}}</style>"
            )
            page.set_viewport_size({"width": max(40, int(width) + 8), "height": max(40, int(height) + 8)})
            page.set_content(style + svg)
            page.locator("svg").first.screenshot(
                path=str(target / f"{entry['id']}.png"), omit_background=True
            )
        browser.close()


def main() -> None:
    entries = load_systems()
    OUT_MEDIA.mkdir(parents=True, exist_ok=True)
    copy_backgrounds(entries)
    convert_images(entries)
    rasterize_logos(entries)
    (OUT_DATA / "systems-info.json").write_text(
        json.dumps(entries, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(f"systems: {len(entries)}")
    for folder in ("backgrounds", "images", "logos"):
        files = list((OUT_MEDIA / folder).glob("*"))
        total = sum(f.stat().st_size for f in files)
        print(f"  {folder}: {len(files)} files, {total / 1048576:.2f} MB")


if __name__ == "__main__":
    main()
