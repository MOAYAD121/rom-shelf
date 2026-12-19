#!/usr/bin/env python3
"""Sync the 1080x1080 WebP system artwork in assets/systems/images/.

Reads tools/system-art-map.json ({system_id: source_basename}) and rebuilds the
artwork from the Colorful 4K Images collection (2160x2160 PNGs):

  * mapped id      -> download <SYSTEM_ART_SOURCE>/<source_basename>.png,
                      resize to 1080x1080 with LANCZOS (RGBA alpha kept) and
                      save as WebP quality 84, method 6.
  * unmapped id    -> re-encode the existing assets/systems/images/<id>.webp
                      (downscaling to 1080x1080 with LANCZOS if needed). The
                      current unmapped ids are ags, chailove, doom, lutris,
                      mess, playdate, symbian and zmachine.
  * failed source  -> a URL is tried once more; if it still fails, the
                      existing image is optimized instead and the id is listed
                      in the report, so a bad URL never leaves a hole.

Duplicate source basenames (e.g. snes/snesna/snesh/snesnah) are downloaded
and encoded only once and the same bytes are written for every id. Files are
written atomically through a temporary file and then fully decoded again to
prove they are valid, untruncated 1080x1080 WebP files.

Mapped ids are reproduced from the sources, so their output is deterministic
(and cached downloads make repeat runs fast). Unmapped ids have no online
source: each run re-encodes whatever is currently in assets/systems/images,
which means a second run is a second lossy pass. For repeat runs either use
--only on mapped ids or restore the fallback originals from a backup first.

Usage (from the repo root; Python 3.9+ with Pillow built with WebP support):
    python tools/sync-system-images.py
    python tools/sync-system-images.py --verbose
    python tools/sync-system-images.py --only nes,snes --verbose
    python tools/sync-system-images.py --check-only

Environment:
    SYSTEM_ART_SOURCE  Base URL holding the source PNGs. Defaults to the
                       CkauNui/ckau-book-addons-Colorful-4K-Images raw path.
                       A local directory path is accepted too (offline runs).
    SYSTEM_ART_CACHE   Download cache directory. Defaults to
                       E:/dsh-tmp/system-art-cache when E:/dsh-tmp exists,
                       otherwise <system temp>/system-art-cache.

Options:
    --quality N        WebP quality, default 84 (tested range 80-84).
    --method N         WebP encoder method, default 6 (slowest / smallest).
    --workers N        Parallel downloads + encodes, default 12.
    --only IDS         Comma-separated system ids (partial sync / testing).
    --cache-dir PATH   Override the download cache directory.
    --force-download   Ignore cached PNGs and fetch fresh copies.
    --check-only       Verify the files only; do not download or write.
    --expect-count N   Required number of .webp files (default 183; 0 = skip).
    --verbose          Print a line for every processed image.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import errno
import io
import json
import os
import re
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

try:
    from PIL import Image, features
except ImportError:  # pragma: no cover - dependency guard
    sys.exit("Pillow is required: python -m pip install Pillow")

ROOT = Path(__file__).resolve().parent.parent
MAP_FILE = ROOT / "tools" / "system-art-map.json"
IMAGES_DIR = ROOT / "assets" / "systems" / "images"
SIZE = (1080, 1080)
DEFAULT_SOURCE = (
    "https://raw.githubusercontent.com/CkauNui/"
    "ckau-book-addons-Colorful-4K-Images/main/ckau-book-addons/_inc/arts/4K/"
)
DEFAULT_QUALITY = 84
DEFAULT_METHOD = 6
DEFAULT_WORKERS = 12
DEFAULT_EXPECT_COUNT = 183
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
USER_AGENT = "ROM-Shelf-art-sync/1.0 (system image optimizer)"
DOWNLOAD_TIMEOUT = 300
PNG_NAME_RE = re.compile(r"^[^/\\]+$")


@dataclass
class Result:
    sysid: str
    kind: str  # mapped | fallback | fallback-download-failed | error
    data: bytes | None = None
    detail: str = ""


def eprint(*args, **kwargs):
    print(*args, file=sys.stderr, **kwargs)


def is_url(value: str) -> bool:
    return bool(re.match(r"^https?://", value, re.I))


def source_base() -> str:
    return os.environ.get("SYSTEM_ART_SOURCE") or DEFAULT_SOURCE


def default_cache_dir() -> Path:
    env = os.environ.get("SYSTEM_ART_CACHE")
    if env:
        return Path(env).expanduser()
    tmp_root = Path("E:/dsh-tmp")
    if tmp_root.is_dir():
        return tmp_root / "system-art-cache"
    return Path(tempfile.gettempdir()) / "system-art-cache"


def default_work_dir() -> Path:
    tmp_root = Path("E:/dsh-tmp")
    if tmp_root.is_dir():
        return tmp_root / "system-art-work"
    return Path(tempfile.gettempdir()) / "system-art-work"


def looks_like_png(data: bytes) -> bool:
    """Cheap integrity check: PNG signature and trailing IEND chunk."""
    return (
        len(data) > 64
        and data.startswith(PNG_MAGIC)
        and data[-8:-4] == b"IEND"
    )


def write_atomic(target: Path, data: bytes, work_dir: Path) -> None:
    """Write via a temp file outside the repo, then rename into place."""
    work_dir.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".art-", suffix=".tmp", dir=str(work_dir))
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        try:
            os.replace(tmp_name, target)
        except OSError as exc:  # cache/work dir on another volume
            if exc.errno != errno.EXDEV:
                raise
            target.write_bytes(data)
    finally:
        try:
            os.unlink(tmp_name)
        except FileNotFoundError:
            pass


def http_get(url: str) -> bytes:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "image/png,*/*;q=0.8"},
    )
    with urllib.request.urlopen(request, timeout=DOWNLOAD_TIMEOUT) as response:
        data = response.read()
    if not data:
        raise ValueError("empty response")
    return data


def fetch_png(base: str, name: str, cache_dir: Path, force: bool) -> tuple[bytes, str]:
    """Return (png_bytes, origin). Retries a URL once; raises after that."""
    filename = name + ".png"
    cache_path = cache_dir / filename
    if not force and cache_path.is_file():
        cached = cache_path.read_bytes()
        if looks_like_png(cached):
            return cached, "cache"

    if is_url(base):
        url = base.rstrip("/") + "/" + urllib.parse.quote(filename)
        failures = []
        for attempt in (1, 2):
            try:
                data = http_get(url)
                if not looks_like_png(data):
                    raise ValueError("response is not a complete PNG")
                write_atomic(cache_path, data, cache_dir)
                return data, "download"
            except Exception as exc:  # noqa: BLE001 - report any download error
                failures.append(f"attempt {attempt}: {exc}")
                if attempt == 1:
                    time.sleep(2)
        raise RuntimeError("; ".join(failures))

    local_path = Path(base).expanduser() / filename
    data = local_path.read_bytes()
    if not looks_like_png(data):
        raise RuntimeError(f"{local_path} is not a complete PNG")
    return data, str(local_path)


def decode_png(data: bytes) -> Image.Image:
    with Image.open(io.BytesIO(data)) as image:
        if image.format != "PNG":
            raise ValueError(f"expected PNG, got {image.format}")
        image.load()
        return image.convert("RGBA")


def decode_webp(path: Path) -> Image.Image:
    with Image.open(path) as image:
        if image.format != "WEBP":
            raise ValueError(f"expected WebP, got {image.format}")
        image.load()
        return image.convert("RGBA")


def optimize_image(image: Image.Image, quality: int, method: int) -> bytes:
    """Resize/keep 1080x1080, keep alpha, encode WebP, and verify the result."""
    if image.mode != "RGBA":
        image = image.convert("RGBA")
    if image.size != SIZE:
        image = image.resize(SIZE, Image.Resampling.LANCZOS)

    buffer = io.BytesIO()
    image.save(buffer, format="WEBP", quality=quality, method=method)
    data = buffer.getvalue()

    with Image.open(io.BytesIO(data)) as check:
        check.load()
        if check.format != "WEBP":
            raise RuntimeError(f"encoded data is {check.format}, not WEBP")
        if check.size != SIZE:
            raise RuntimeError(f"encoded size is {check.size}, not {SIZE}")
    return data


def load_mapping() -> dict[str, str]:
    if not MAP_FILE.is_file():
        sys.exit(f"Mapping file not found: {MAP_FILE}")
    with MAP_FILE.open(encoding="utf-8") as handle:
        mapping = json.load(handle)
    if not isinstance(mapping, dict) or not mapping:
        sys.exit(f"{MAP_FILE} must be a non-empty JSON object of id -> basename")
    clean: dict[str, str] = {}
    for sysid, basename in mapping.items():
        if not isinstance(sysid, str) or not sysid:
            sys.exit(f"Invalid system id in {MAP_FILE}: {sysid!r}")
        if not isinstance(basename, str) or not basename.strip():
            sys.exit(f"Invalid source basename for {sysid!r} in {MAP_FILE}")
        name = basename.strip()
        if name.lower().endswith(".png"):
            name = name[:-4]
        if not PNG_NAME_RE.match(name) or name in {".", ".."}:
            sys.exit(f"Unsafe source basename for {sysid!r}: {basename!r}")
        clean[sysid] = name
    return clean


def verify(expect_count: int, mapping: dict[str, str]) -> tuple[dict, list[str]]:
    """Fully decode every .webp and check count, format, dimensions and map coverage."""
    files = sorted(IMAGES_DIR.glob("*.webp"))
    issues: list[str] = []
    stats: list[tuple[int, str]] = []
    for path in files:
        try:
            with Image.open(path) as image:
                fmt, size = image.format, image.size
                image.load()  # full decode: catches truncated files
            if fmt != "WEBP":
                issues.append(f"{path.name}: format is {fmt}, not WEBP")
            if size != SIZE:
                issues.append(f"{path.name}: size is {size}, not {SIZE}")
            stats.append((path.stat().st_size, path.name))
        except Exception as exc:  # noqa: BLE001 - report every unreadable file
            issues.append(f"{path.name}: unreadable/truncated ({exc})")
    for sysid in mapping:
        if not (IMAGES_DIR / f"{sysid}.webp").is_file():
            issues.append(f"{sysid}.webp: mapped id has no image file")
    if expect_count and len(files) != expect_count:
        issues.append(f"expected {expect_count} .webp files, found {len(files)}")
    total = sum(size for size, _ in stats)
    report = {
        "count": len(files),
        "total": total,
        "min": min(stats) if stats else (0, "-"),
        "max": max(stats) if stats else (0, "-"),
        "avg": (total / len(stats)) if stats else 0,
        "issues": issues,
    }
    return report, issues


def dir_total() -> tuple[int, int]:
    files = list(IMAGES_DIR.glob("*.webp"))
    return len(files), sum(path.stat().st_size for path in files)


def mb(value: int) -> str:
    return f"{value / 1048576:.3f} MB"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Rebuild assets/systems/images/*.webp as optimized 1080x1080 WebP.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Examples:\n"
            "  python tools/sync-system-images.py\n"
            "  python tools/sync-system-images.py --verbose\n"
            "  python tools/sync-system-images.py --only nes,snes --verbose\n"
            "  python tools/sync-system-images.py --check-only\n"
        ),
    )
    parser.add_argument("--quality", type=int, default=DEFAULT_QUALITY, help=f"WebP quality (default {DEFAULT_QUALITY})")
    parser.add_argument("--method", type=int, default=DEFAULT_METHOD, help=f"WebP method (default {DEFAULT_METHOD})")
    parser.add_argument("--workers", type=int, default=DEFAULT_WORKERS, help=f"Parallel jobs (default {DEFAULT_WORKERS})")
    parser.add_argument("--only", default="", help="Comma-separated system ids to rebuild")
    parser.add_argument("--cache-dir", default="", help="Download cache directory")
    parser.add_argument("--force-download", action="store_true", help="Ignore cached PNGs")
    parser.add_argument("--check-only", action="store_true", help="Only verify existing files")
    parser.add_argument("--expect-count", type=int, default=DEFAULT_EXPECT_COUNT, help=f"Expected .webp count (default {DEFAULT_EXPECT_COUNT}; 0 disables)")
    parser.add_argument("--verbose", action="store_true", help="Print every processed image")
    args = parser.parse_args(argv)

    if not features.check("webp"):
        sys.exit("This Pillow build has no WebP support; install a Pillow with WebP enabled.")
    if not IMAGES_DIR.is_dir():
        sys.exit(f"Images directory not found: {IMAGES_DIR}")
    if not 0 <= args.quality <= 100:
        sys.exit("--quality must be between 0 and 100")
    if not 0 <= args.method <= 6:
        sys.exit("--method must be between 0 and 6")
    if args.workers < 1:
        sys.exit("--workers must be at least 1")

    mapping = load_mapping()
    cache_dir = Path(args.cache_dir).expanduser() if args.cache_dir else default_cache_dir()
    work_dir = default_work_dir()
    base = source_base()

    if args.check_only:
        report, issues = verify(args.expect_count, mapping)
        print("=== system art verification ===")
        print(f"files      : {report['count']} (expected {args.expect_count or 'any'})")
        print(f"total      : {mb(report['total'])}")
        print(f"per-image  : min {report['min'][0] / 1024:.1f} KB ({report['min'][1]}), "
              f"max {report['max'][0] / 1024:.1f} KB ({report['max'][1]}), "
              f"avg {report['avg'] / 1024:.1f} KB")
        print(f"verification: {'OK - all files are valid 1080x1080 WebP' if not issues else 'FAILED'}")
        for issue in issues:
            print(f"  - {issue}")
        return 1 if issues else 0

    existing = {path.stem for path in IMAGES_DIR.glob("*.webp")}
    targets = sorted(set(mapping) | existing)
    if args.only:
        wanted = [part.strip() for part in args.only.split(",") if part.strip()]
        unknown = sorted(set(wanted) - set(targets))
        if unknown:
            sys.exit("Unknown --only system id(s): " + ", ".join(unknown))
        targets = sorted(set(wanted))

    mapped_groups: dict[str, list[str]] = defaultdict(list)
    unmapped: list[str] = []
    for sysid in targets:
        if sysid in mapping:
            mapped_groups[mapping[sysid]].append(sysid)
        else:
            unmapped.append(sysid)

    before_count, before_total = dir_total()
    eprint(f"Syncing {len(targets)} image(s) from {base}")
    eprint(f"  mapped: {sum(len(v) for v in mapped_groups.values())} id(s) / "
           f"{len(mapped_groups)} unique source(s); unmapped fallback: {len(unmapped)}")
    eprint(f"  cache: {cache_dir}")
    eprint(f"  workers: {args.workers}; quality: {args.quality}; method: {args.method}")

    def fallback_result(sysid: str, kind: str, detail: str) -> Result:
        path = IMAGES_DIR / f"{sysid}.webp"
        try:
            image = decode_webp(path)
            data = optimize_image(image, args.quality, args.method)
            if args.verbose:
                eprint(f"  {kind:24s} {sysid:18s} {len(data) / 1024:8.1f} KB  <- existing image")
            return Result(sysid, kind, data, detail)
        except Exception as exc:  # noqa: BLE001 - surface the concrete failure
            eprint(f"  ERROR {sysid}: {exc} (source detail: {detail})")
            return Result(sysid, "error", None, f"{detail}; fallback failed: {exc}")

    def work_mapped(name: str, sysids: list[str]) -> list[Result]:
        try:
            png, origin = fetch_png(base, name, cache_dir, args.force_download)
            data = optimize_image(decode_png(png), args.quality, args.method)
            if args.verbose:
                for sysid in sysids:
                    eprint(f"  mapped                   {sysid:18s} {len(data) / 1024:8.1f} KB  <- {name}.png ({origin}, {len(png) / 1048576:.2f} MB)")
            return [Result(sysid, "mapped", data, name) for sysid in sysids]
        except Exception as exc:  # noqa: BLE001 - retried already; fall back
            eprint(f"  WARN source failed for {', '.join(sysids)} ({name}.png): {exc}")
            eprint("       -> optimizing existing image(s) instead")
            return [fallback_result(sysid, "fallback-download-failed", f"{name}.png: {exc}") for sysid in sysids]

    def work_unmapped(sysid: str) -> list[Result]:
        return [fallback_result(sysid, "fallback", "unmapped id")]

    results: list[Result] = []
    total_jobs = len(mapped_groups) + len(unmapped)
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = []
        for name, sysids in sorted(mapped_groups.items()):
            futures.append(pool.submit(work_mapped, name, sysids))
        for sysid in unmapped:
            futures.append(pool.submit(work_unmapped, sysid))
        for future in concurrent.futures.as_completed(futures):
            results.extend(future.result())
            done += 1
            if done % 20 == 0 or done == total_jobs:
                eprint(f"  progress: {done}/{total_jobs} jobs")

    # Write everything only after all encodes succeeded/were accounted for.
    for result in results:
        if result.data is not None:
            target = IMAGES_DIR / f"{result.sysid}.webp"
            write_atomic(target, result.data, work_dir)

    mapped_ids = {r.sysid for r in results if r.kind == "mapped"}
    unmapped_ids = {r.sysid for r in results if r.kind == "fallback"}
    failed_ids = {r.sysid for r in results if r.kind == "fallback-download-failed"}
    error_ids = {r.sysid for r in results if r.kind == "error"}

    after_count, after_total = dir_total()
    report, issues = verify(args.expect_count, mapping)

    print("=== system art sync report ===")
    print(f"targets         : {len(targets)} (mapped {sum(len(v) for v in mapped_groups.values())}, unmapped {len(unmapped)}); "
          f"source: {base}")
    print(f"mapped          : {len(mapped_ids)} from 4K source PNG")
    print(f"fallback        : {len(unmapped_ids)} unmapped id(s) re-encoded from existing image")
    print(f"fallback failed : {len(failed_ids)} mapped id(s) whose download failed after one retry")
    print(f"errors          : {len(error_ids)}")
    if failed_ids or error_ids:
        print("problem ids     :")
        for result in sorted(results, key=lambda r: r.sysid):
            if result.kind in {"fallback-download-failed", "error"}:
                print(f"  - {result.sysid} [{result.kind}]: {result.detail}")
    print(f"old total       : {mb(before_total)} ({before_count} files)")
    print(f"new total       : {mb(after_total)} ({after_count} files)")
    if before_total:
        delta = (after_total - before_total) / before_total * 100
        print(f"size change     : {delta:+.1f}%")
    print(f"per-image       : min {report['min'][0] / 1024:.1f} KB ({report['min'][1]}), "
          f"max {report['max'][0] / 1024:.1f} KB ({report['max'][1]}), "
          f"avg {report['avg'] / 1024:.1f} KB")
    print(f"quality/method  : {args.quality} / {args.method}")
    print(f"verification    : {'OK - all files are valid, complete 1080x1080 WebP' if not issues else 'FAILED'}")
    for issue in issues:
        print(f"  - {issue}")

    return 1 if (issues or error_ids) else 0


if __name__ == "__main__":
    raise SystemExit(main())
