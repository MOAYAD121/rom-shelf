#!/usr/bin/env python3
"""Build the LaunchBox media mapping and bundled fallback assets for ROM Shelf.

Reads the system catalogue from the repository and the local LaunchBox media
packs, then regenerates:

  * assets/systems/lb-logos/<id>.webp  - clear logos, alpha preserved,
                                          max 960px wide x 320px tall, WebP q86
                                          (never upscaled)
  * assets/systems/lb-icons/<id>.png   - platform icons copied as PNG
  * assets/data/systems-launchbox.js   - window.SYSTEMS_LAUNCHBOX = {...}

LaunchBox location
------------------
Defaults to E:\\LaunchBox. Override it with the LAUNCHBOX_DIR environment
variable (or the --launchbox-dir option):

  PowerShell:  $env:LAUNCHBOX_DIR = 'D:\\LaunchBox'
               python tools/build-launchbox-media.py

  cmd.exe:     set LAUNCHBOX_DIR=D:\\LaunchBox
               python tools\\build-launchbox-media.py

  bash:        LAUNCHBOX_DIR=/mnt/d/LaunchBox python tools/build-launchbox-media.py

The expected layout under LAUNCHBOX_DIR is:

  Images/Media Packs/Platform Clear Logos/Nostalgic Platform Clear Logos/Platforms/
  Images/Media Packs/Platform Icons/Nostalgic Platform Icons/Platforms/
  Games/

Matching rules
--------------
For every system id in assets/data/systems-info.js (183 systems) the script
tries the LaunchBox platform name (systems-specs.js launchbox.name), then the
system name, short name and id, comparing case- and punctuation-insensitively.
Explicit aliases below cover LaunchBox spelling differences, the generic
"Arcade" platform, and systems LaunchBox has no dedicated entry for.

For downloads, the script uses the real folder name found under
<LAUNCHBOX_DIR>/Games when one matches; otherwise it falls back to the
LaunchBox platform name, or the catalogue name when LaunchBox has none,
sanitized for Windows (path separators become "_").

The script is idempotent: it rebuilds every output from scratch, removes stale
generated files in the two output directories and prints a verification
report. Requires Pillow (for WebP encoding); everything else is stdlib.

Usage
-----
  python tools/build-launchbox-media.py
  python tools/build-launchbox-media.py --launchbox-dir "D:\\LaunchBox"
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import unicodedata
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # pragma: no cover - dependency check
    sys.exit("Pillow is required: python -m pip install Pillow")

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "assets" / "data"
SYSTEMS_INFO_JS = DATA_DIR / "systems-info.js"
SYSTEMS_SPECS_JS = DATA_DIR / "systems-specs.js"
OUT_JS = DATA_DIR / "systems-launchbox.js"
OUT_LOGO_DIR = REPO_ROOT / "assets" / "systems" / "lb-logos"
OUT_ICON_DIR = REPO_ROOT / "assets" / "systems" / "lb-icons"

DEFAULT_LAUNCHBOX_DIR = r"E:\LaunchBox"
LOGO_SUBDIR = Path(
    "Images/Media Packs/Platform Clear Logos/"
    "Nostalgic Platform Clear Logos/Platforms"
)
ICON_SUBDIR = Path(
    "Images/Media Packs/Platform Icons/"
    "Nostalgic Platform Icons/Platforms"
)
GAMES_SUBDIR = Path("Games")

EXPECTED_SYSTEMS = 183
LOGO_MAX_WIDTH = 960
LOGO_MAX_HEIGHT = 320
LOGO_WEBP_QUALITY = 86
# method=4 keeps WebP within ~0.5% of method=6 on these logos while encoding
# ~70x faster (libwebp's exhaustive method=6 is multi-second per image here).
LOGO_WEBP_METHOD = 4

# ---------------------------------------------------------------------------
# Explicit aliases / overrides.
#
# Values are exact filenames from the two LaunchBox media packs. They are
# needed when the LaunchBox name cannot match a file, when LaunchBox has no
# platform entry for a catalogue system, or when LaunchBox maps several
# systems to the generic "Arcade" platform while dedicated art exists.
# Every target is verified against the real folder contents at build time.
# ---------------------------------------------------------------------------

LOGO_OVERRIDES = {
    # LaunchBox platform name is the generic "Arcade"; dedicated art exists.
    "cps": "Capcom Play System.png",
    "cps1": "Capcom CPS1.png",
    "cps2": "Capcom CPS2.png",
    "cps3": "Capcom CPS3.png",
    "daphne": "Daphne.png",
    "mame-advmame": "MAME.png",  # AdvanceMAME is a MAME derivative
    # LaunchBox spelling / naming differences.
    "dragon32": "Dragon.png",  # short name "DRAGON"
    "gamecom": "Tiger Gamecom.png",  # icon uses "Tiger Game.com.png"
    "gamate": "Gamate.png",  # no launchbox.name
    "playdate": "Panic Playdate.png",  # no launchbox.name
    "sgb": "Nintendo Super Game Boy.png",  # no launchbox.name
    "videopac": "Phillips Videopac.png",  # pack spells "Phillips"; icon has "+"
    "vsmile": "VTech V Smile.png",  # LaunchBox name "VTech V.Smile"
    # Tano Dragon is a Dragon 32/64 clone and has no LaunchBox entry.
    "tanodragon": "Dragon.png",
}

ICON_OVERRIDES = {
    "apple2gs": "Apple IIGS.png",  # no LaunchBox platform entry
    "coco": "TRS 80 Color Computer.png",  # launchbox.name TRS-80 Color Computer
    "dragon32": "Dragon 32 64.png",  # launchbox.name Dragon 32/64
    "gamecom": "Tiger Game.com.png",  # logo uses "Tiger Gamecom.png"
    "mugen": "MUGEN.png",  # no LaunchBox platform entry
    "multivision": "Othello Multivision.png",  # no LaunchBox platform entry
    "openbor": "OpenBOR.png",  # info.name Open Beats of Rage
    "pcfx": "NEC PC FX.png",  # launchbox.name NEC PC-FX
    "spectravideo": "Spectravideo.png",  # no LaunchBox platform entry
    "tanodragon": "Dragon 32 64.png",  # Dragon 32/64 clone
    "videopac": "Philips Videopac+.png",  # launchbox.name Philips Videopac+
    "vpinball": "Pinball.png",  # launchbox.name Pinball
    "vsmile": "VTech V Smile.png",  # LaunchBox name "VTech V.Smile"
}

# Folder overrides point at a real folder under <LAUNCHBOX_DIR>/Games.
# Tano Dragon is Dragon 32/64 compatible and LaunchBox has no folder of its
# own for it, so downloads belong with the Dragon 32/64 library.
FOLDER_OVERRIDES = {
    "tanodragon": "Dragon 32_64",
}

INVALID_WINDOWS_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
RESERVED_WINDOWS_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}


# ---------------------------------------------------------------------------
# Text / matching helpers
# ---------------------------------------------------------------------------

def strip_accents(text: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFKD", text)
        if not unicodedata.combining(ch)
    )


def norm(text: str) -> str:
    """Case/punctuation-insensitive key: "VTech V.Smile" == "VTech V Smile"."""
    text = strip_accents(text).lower().replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", "", text)


def loose(text: str) -> str:
    """Like norm() but keeps '+', so "MSX2+" does not collide with "MSX2"."""
    text = strip_accents(text).lower().replace("&", " and ")
    return re.sub(r"[^a-z0-9+]+", "", text)


def load_window_object(path: Path, marker: str) -> dict:
    """Extract the JSON object assigned to ``window.<marker>`` in a JS file."""
    text = path.read_text(encoding="utf-8")
    marker_at = text.find(marker)
    if marker_at < 0:
        raise RuntimeError(f"{path}: could not find {marker}")
    brace_at = text.find("{", marker_at + len(marker))
    if brace_at < 0:
        raise RuntimeError(f"{path}: no object after {marker}")
    try:
        obj, _ = json.JSONDecoder().raw_decode(text[brace_at:])
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"{path}: invalid JSON payload: {exc}") from exc
    if not isinstance(obj, dict):
        raise RuntimeError(f"{path}: {marker} is not an object")
    return obj


def image_files(directory: Path) -> list[str]:
    if not directory.is_dir():
        raise RuntimeError(f"LaunchBox media folder not found: {directory}")
    return sorted(
        p.name for p in directory.iterdir()
        if p.is_file() and p.suffix.lower() in {".png", ".webp", ".jpg", ".jpeg"}
    )


def build_index(files: list[str], key) -> dict[str, list[str]]:
    index: dict[str, list[str]] = {}
    for name in files:
        index.setdefault(norm(key(name)), []).append(name)
    return index


def best_match(index: dict[str, list[str]], candidate: str, key) -> str | None:
    """Return the best file for ``candidate`` from a normalized index."""
    matches = index.get(norm(candidate))
    if not matches:
        return None
    if len(matches) == 1:
        return matches[0]
    # Prefer an exact case-insensitive match (e.g. "Tiger Game.com.png").
    for name in matches:
        if key(name).lower() == candidate.lower():
            return name
    # Then a match that still respects punctuation such as "+" (MSX2+).
    for name in matches:
        if loose(key(name)) == loose(candidate):
            return name
    return matches[0]


def resolve_override(
    wanted: str,
    files: list[str],
    kind: str,
) -> str:
    """Resolve an explicit override against the real files on disk."""
    if wanted in files:
        return wanted
    by_loose = [f for f in files if loose(key_for(kind, f)) == loose(wanted)]
    if len(by_loose) == 1:
        return by_loose[0]
    if by_loose:
        raise RuntimeError(
            f"{kind} override {wanted!r} is ambiguous: {by_loose}"
        )
    raise RuntimeError(
        f"{kind} override {wanted!r} not found in the LaunchBox media folder"
    )


def key_for(kind: str, name: str) -> str:
    if kind == "folder":
        return name
    return Path(name).stem


def sanitize_folder(name: str, fallback: str) -> str:
    """Make a Windows-safe folder name; guarantees no separators or blanks."""
    cleaned = INVALID_WINDOWS_CHARS.sub("_", str(name or "")).strip().rstrip(" .")
    if not cleaned:
        cleaned = INVALID_WINDOWS_CHARS.sub("_", str(fallback or "")).strip().rstrip(" .")
    if not cleaned:
        cleaned = "_"
    if cleaned.upper() in RESERVED_WINDOWS_NAMES:
        cleaned += "_"
    return cleaned


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

def build(launchbox_dir: Path) -> dict:
    info = load_window_object(SYSTEMS_INFO_JS, "window.SYSTEMS_INFO")
    specs = load_window_object(SYSTEMS_SPECS_JS, "window.SYSTEMS_SPECS")

    ids = list(info.keys())
    if len(ids) != EXPECTED_SYSTEMS:
        raise RuntimeError(
            f"expected {EXPECTED_SYSTEMS} systems in systems-info.js, found {len(ids)}"
        )
    missing_specs = [sid for sid in ids if sid not in specs]
    if missing_specs:
        raise RuntimeError(f"systems-specs.js is missing: {', '.join(missing_specs)}")

    logo_src = launchbox_dir / LOGO_SUBDIR
    icon_src = launchbox_dir / ICON_SUBDIR
    games_src = launchbox_dir / GAMES_SUBDIR
    if not games_src.is_dir():
        raise RuntimeError(f"LaunchBox Games folder not found: {games_src}")

    logo_files = image_files(logo_src)
    icon_files = image_files(icon_src)
    game_dirs = sorted(p.name for p in games_src.iterdir() if p.is_dir())
    if not game_dirs:
        raise RuntimeError(f"no game folders found under {games_src}")

    logo_index = build_index(logo_files, lambda f: Path(f).stem)
    icon_index = build_index(icon_files, lambda f: Path(f).stem)
    game_index = build_index(game_dirs, lambda f: f)

    logos: dict[str, str] = {}
    icons: dict[str, str] = {}
    folders: dict[str, str] = {}
    folder_sources: dict[str, str] = {}  # id -> "game" | "launchbox" | "info" | "override"

    for sid in ids:
        entry = info[sid]
        spec = specs[sid]
        lb_name = (spec.get("launchbox") or {}).get("name")
        candidates = [lb_name, entry.get("name"), entry.get("short"), sid]

        # --- clear logo ---
        if sid in LOGO_OVERRIDES:
            logos[sid] = resolve_override(
                LOGO_OVERRIDES[sid], logo_files, "logo"
            )
        else:
            for candidate in candidates:
                if not candidate:
                    continue
                hit = best_match(logo_index, candidate, key_for_logo)
                if hit:
                    logos[sid] = hit
                    break

        # --- platform icon ---
        if sid in ICON_OVERRIDES:
            icons[sid] = resolve_override(
                ICON_OVERRIDES[sid], icon_files, "icon"
            )
        else:
            for candidate in candidates:
                if not candidate:
                    continue
                hit = best_match(icon_index, candidate, key_for_icon)
                if hit:
                    icons[sid] = hit
                    break

        # --- download folder ---
        if sid in FOLDER_OVERRIDES:
            wanted = FOLDER_OVERRIDES[sid]
            matches = [g for g in game_dirs if g == wanted]
            if not matches:
                matches = [g for g in game_dirs if loose(g) == loose(wanted)]
            if len(matches) != 1:
                raise RuntimeError(
                    f"folder override {wanted!r} for {sid} did not match exactly "
                    f"one LaunchBox Games folder: {matches}"
                )
            folders[sid] = matches[0]
            folder_sources[sid] = "override"
            continue

        matched = None
        for candidate in candidates:
            if not candidate:
                continue
            hit = best_match(game_index, candidate, key_for_folder)
            if hit:
                matched = hit
                break
        if matched:
            folders[sid] = matched
            folder_sources[sid] = "game"
        else:
            base = lb_name or entry.get("name") or sid
            folders[sid] = sanitize_folder(base, sid)
            folder_sources[sid] = "launchbox" if lb_name else "info"

    # --- validate mapping shape before touching the filesystem ---
    if len(folders) != len(ids):
        raise RuntimeError("folder mapping is incomplete")
    for sid, folder in folders.items():
        if not folder or folder.strip() != folder:
            raise RuntimeError(f"invalid folder for {sid}: {folder!r}")
        if "/" in folder or "\\" in folder:
            raise RuntimeError(f"path separator in folder for {sid}: {folder!r}")
        if INVALID_WINDOWS_CHARS.search(folder):
            raise RuntimeError(f"invalid Windows character in folder for {sid}: {folder!r}")

    # --- write bundled fallbacks ---
    OUT_LOGO_DIR.mkdir(parents=True, exist_ok=True)
    OUT_ICON_DIR.mkdir(parents=True, exist_ok=True)

    expected_logo_names = {f"{sid}.webp" for sid in logos}
    expected_icon_names = {f"{sid}.png" for sid in icons}
    for path in OUT_LOGO_DIR.iterdir():
        if path.is_file() and path.suffix.lower() == ".webp" and path.name not in expected_logo_names:
            path.unlink()
    for path in OUT_ICON_DIR.iterdir():
        if path.is_file() and path.suffix.lower() == ".png" and path.name not in expected_icon_names:
            path.unlink()

    logo_bytes = 0
    logo_source_seethrough: dict[str, bool] = {}
    for sid, filename in logos.items():
        src = logo_src / filename
        dst = OUT_LOGO_DIR / f"{sid}.webp"
        with Image.open(src) as image:
            image.load()
            image = image.convert("RGBA")
            # Remember whether the source actually uses its alpha channel.
            # Fully opaque sources may validly encode as RGB WebP.
            logo_source_seethrough[sid] = image.getchannel("A").getextrema()[0] < 255
            width, height = image.size
            scale = min(1.0, LOGO_MAX_WIDTH / width, LOGO_MAX_HEIGHT / height)
            if scale < 1.0:
                size = (
                    max(1, round(width * scale)),
                    max(1, round(height * scale)),
                )
                resample = getattr(Image, "Resampling", Image).LANCZOS
                image = image.resize(size, resample)
            image.save(
                dst,
                "WEBP",
                quality=LOGO_WEBP_QUALITY,
                method=LOGO_WEBP_METHOD,
                alpha_quality=100,
            )
        logo_bytes += dst.stat().st_size

    icon_bytes = 0
    for sid, filename in icons.items():
        src = icon_src / filename
        dst = OUT_ICON_DIR / f"{sid}.png"
        with Image.open(src) as image:
            image.verify()
        # The platform icons are already tiny PNGs; copy them byte for byte.
        shutil.copyfile(src, dst)
        icon_bytes += dst.stat().st_size

    # --- write the JS mapping ---
    payload = {
        "logos": {
            sid: {
                "file": logos[sid],
                "src": f"assets/systems/lb-logos/{sid}.webp",
            }
            for sid in ids if sid in logos
        },
        "icons": {
            sid: {
                "file": icons[sid],
                "src": f"assets/systems/lb-icons/{sid}.png",
            }
            for sid in ids if sid in icons
        },
        "folders": {sid: folders[sid] for sid in ids},
    }
    body = json.dumps(payload, ensure_ascii=False, indent=2)
    header = (
        "/* Generated by tools/build-launchbox-media.py. Do not edit by hand.\n"
        " *\n"
        " * LaunchBox media for all 183 systems.\n"
        " *   logos   - LaunchBox clear-logo filename (`file`) + bundled WebP fallback (`src`).\n"
        " *   icons   - LaunchBox platform-icon filename (`file`) + bundled PNG fallback (`src`).\n"
        " *   folders - LaunchBox Games folder name used for downloads.\n"
        " * `file` is resolved against the local LaunchBox media pack on desktop; `src` is\n"
        " * the bundled fallback for web/Android. Regenerate with:\n"
        " *   python tools/build-launchbox-media.py\n"
        " *\n"
        f" * Mapped: logos {len(logos)}/183, icons {len(icons)}/183, folders {len(folders)}/183.\n"
        " */\n"
    )
    # newline="\n" keeps the generated file LF-only like the other generated
    # data scripts in this repository (Windows' default would write CRLF).
    with OUT_JS.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(header + "window.SYSTEMS_LAUNCHBOX = " + body + ";\n")

    # --- verify what was written ---
    malformed: list[str] = []
    for sid, filename in logos.items():
        path = OUT_LOGO_DIR / f"{sid}.webp"
        try:
            with Image.open(path) as image:
                image.load()
                if image.format != "WEBP":
                    malformed.append(f"{path}: format={image.format}")
                if image.width > LOGO_MAX_WIDTH or image.height > LOGO_MAX_HEIGHT:
                    malformed.append(f"{path}: size={image.size}")
                # Transparency must survive; a fully opaque source may encode as RGB.
                if logo_source_seethrough.get(sid, False):
                    if image.mode != "RGBA":
                        malformed.append(f"{path}: transparency lost (mode={image.mode})")
                    elif image.getchannel("A").getextrema()[0] == 255:
                        malformed.append(f"{path}: alpha channel is fully opaque")
        except Exception as exc:  # noqa: BLE001 - report every bad file
            malformed.append(f"{path}: {exc}")
        if not (logo_src / filename).is_file():
            malformed.append(f"missing source logo for {sid}: {filename}")

    for sid, filename in icons.items():
        path = OUT_ICON_DIR / f"{sid}.png"
        try:
            with Image.open(path) as image:
                image.load()
                if image.format != "PNG":
                    malformed.append(f"{path}: format={image.format}")
        except Exception as exc:  # noqa: BLE001
            malformed.append(f"{path}: {exc}")
        if not (icon_src / filename).is_file():
            malformed.append(f"missing source icon for {sid}: {filename}")

    for sid, entry in payload["logos"].items():
        if not (REPO_ROOT / entry["src"]).is_file():
            malformed.append(f"missing bundled logo: {entry['src']}")
    for sid, entry in payload["icons"].items():
        if not (REPO_ROOT / entry["src"]).is_file():
            malformed.append(f"missing bundled icon: {entry['src']}")

    js_text = OUT_JS.read_text(encoding="utf-8")
    prefix = "window.SYSTEMS_LAUNCHBOX = "
    at = js_text.find(prefix)
    if at < 0:
        malformed.append("systems-launchbox.js: assignment prefix not found")
    else:
        try:
            parsed, end = json.JSONDecoder().raw_decode(js_text[at + len(prefix):])
            if js_text[at + len(prefix) + end:].strip() != ";":
                malformed.append("systems-launchbox.js: trailing content after object")
            if set(parsed.get("folders", {})) != set(ids):
                malformed.append("systems-launchbox.js: folders do not cover all systems")
            if set(parsed.get("logos", {})) != set(logos):
                malformed.append("systems-launchbox.js: logos mismatch")
            if set(parsed.get("icons", {})) != set(icons):
                malformed.append("systems-launchbox.js: icons mismatch")
        except json.JSONDecodeError as exc:
            malformed.append(f"systems-launchbox.js: {exc}")

    return {
        "launchbox_dir": launchbox_dir,
        "ids": ids,
        "logos": logos,
        "icons": icons,
        "folders": folders,
        "folder_sources": folder_sources,
        "logo_bytes": logo_bytes,
        "icon_bytes": icon_bytes,
        "js_bytes": OUT_JS.stat().st_size,
        "malformed": malformed,
        "logo_total": len(logo_files),
        "icon_total": len(icon_files),
        "game_total": len(game_dirs),
    }


def key_for_logo(name: str) -> str:
    return Path(name).stem


def key_for_icon(name: str) -> str:
    return Path(name).stem


def key_for_folder(name: str) -> str:
    return name


# ---------------------------------------------------------------------------
# Report / entry point
# ---------------------------------------------------------------------------

def print_report(result: dict) -> int:
    ids = result["ids"]
    logos = result["logos"]
    icons = result["icons"]
    folders = result["folders"]
    sources = result["folder_sources"]
    missing_logos = [sid for sid in ids if sid not in logos]
    missing_icons = [sid for sid in ids if sid not in icons]
    fallback_folders = [sid for sid in ids if sources[sid] != "game"]

    def mib(value: int) -> str:
        return f"{value / (1024 * 1024):.2f} MiB"

    print("LaunchBox build report")
    print("=" * 22)
    print(f"LaunchBox dir        : {result['launchbox_dir']}")
    print(f"Systems              : {len(ids)} (logos: {result['logo_total']} source files, "
          f"icons: {result['icon_total']} source files, games folders: {result['game_total']})")
    print(f"Logos mapped         : {len(logos)}/{len(ids)}")
    print(f"Icons mapped         : {len(icons)}/{len(ids)}")
    print(f"Folders mapped       : {len(folders)}/{len(ids)}")
    counts = {key: sum(1 for sid in ids if sources[sid] == key)
              for key in ("game", "override", "launchbox", "info")}
    print(f"  actual Games folder: {counts['game'] + counts['override']} "
          f"({counts['game']} matched + {counts['override']} override)")
    print(f"  LaunchBox name     : {counts['launchbox']}")
    print(f"  catalogue name     : {counts['info']}")
    print(f"Bundled logo assets  : {len(logos)} files, {result['logo_bytes']:,} bytes "
          f"({mib(result['logo_bytes'])})")
    print(f"Bundled icon assets  : {len(icons)} files, {result['icon_bytes']:,} bytes "
          f"({result['icon_bytes'] / 1024:.1f} KiB)")
    print(f"systems-launchbox.js : {result['js_bytes']:,} bytes")
    print(f"Malformed files      : {len(result['malformed'])}")
    for problem in result["malformed"]:
        print(f"  ! {problem}")

    print("\nSystems with no local logo (fallback to existing SVG):")
    print("  " + (", ".join(missing_logos) if missing_logos else "(none)"))
    print("\nSystems with no local icon (fallback to inline icon):")
    print("  " + (", ".join(missing_icons) if missing_icons else "(none)"))
    print("\nSystems whose folder is not an actual LaunchBox Games folder:")
    for sid in fallback_folders:
        kind = "override" if sources[sid] == "override" else sources[sid]
        print(f"  {sid:<15} -> {folders[sid]}  [{kind}]")

    print("\nOverrides used:")
    for sid in ids:
        if sid in LOGO_OVERRIDES:
            print(f"  logo   {sid:<15} -> {logos[sid]}")
        if sid in ICON_OVERRIDES:
            print(f"  icon   {sid:<15} -> {icons[sid]}")
        if sid in FOLDER_OVERRIDES:
            print(f"  folder {sid:<15} -> {folders[sid]}")

    return 1 if result["malformed"] else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Build the LaunchBox media mapping and bundled fallback assets "
            "(assets/systems/lb-logos, assets/systems/lb-icons, "
            "assets/data/systems-launchbox.js)."
        )
    )
    parser.add_argument(
        "--launchbox-dir",
        default=os.environ.get("LAUNCHBOX_DIR", DEFAULT_LAUNCHBOX_DIR),
        help=(
            "LaunchBox installation directory (default: LAUNCHBOX_DIR env var "
            f"or {DEFAULT_LAUNCHBOX_DIR})"
        ),
    )
    args = parser.parse_args(argv)

    launchbox_dir = Path(args.launchbox_dir).expanduser()
    try:
        result = build(launchbox_dir)
    except RuntimeError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    return print_report(result)


if __name__ == "__main__":
    raise SystemExit(main())
