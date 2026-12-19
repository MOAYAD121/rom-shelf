#!/usr/bin/env python3
"""Augment assets/classics-data.js with LaunchBox's MaxPlayers/Cooperative.

Usage: python tools/augment-classics-specs.py [--db PATH] [--snapshot PATH]

Reads the local LaunchBox Metadata SQLite database (read-only) and matches
snapshot rows by normalized title + LaunchBox platform name. Adds two compact
fields (maxPlayers, cooperative) to every snapshot row so the game page can
show players/co-op immediately without waiting for an external metadata call.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sqlite3
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DB = Path(os.environ.get("LAUNCHBOX_DB", r"E:\LaunchBox\Metadata\LaunchBox.Metadata.db"))
DEFAULT_SNAPSHOT = ROOT / "assets" / "classics-data.js"


def norm(value: object) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).lower()
    return re.sub(r"[^a-z0-9\u0600-\u06ff\u3040-\u30ff\uac00-\ud7af\u4e00-\u9fff]+", "", text)


def read_snapshot(path: Path) -> tuple[str, dict]:
    text = path.read_text(encoding="utf-8")
    marker = "JSON.parse("
    start = text.index(marker) + len(marker)
    end = text.rindex(");")
    inner = json.loads(text[start:end])  # JS/JSON string literal
    return text, json.loads(inner)


def write_snapshot(path: Path, data: dict, header: str) -> None:
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    encoded = json.dumps(payload, ensure_ascii=False)
    path.write_text(header + "\nwindow.CLASSICS_DATA = JSON.parse(" + encoded + ");\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    parser.add_argument("--snapshot", type=Path, default=DEFAULT_SNAPSHOT)
    parser.add_argument("--no-backup", action="store_true")
    args = parser.parse_args()

    if not args.db.is_file():
        print(f"LaunchBox metadata database not found: {args.db}", file=sys.stderr)
        return 2

    original, data = read_snapshot(args.snapshot)
    fields = list(data.get("fields") or [])
    games = data.get("games") or []
    platforms = data.get("platforms") or {}

    for name in ("maxPlayers", "cooperative"):
        if name not in fields:
            fields.append(name)
    idx = {name: i for i, name in enumerate(fields)}
    title_i, platform_i = idx["title"], idx["platform"]

    con = sqlite3.connect(f"file:{args.db}?mode=ro", uri=True)
    cur = con.cursor()
    rows = cur.execute("SELECT DatabaseID, Name, Platform, MaxPlayers, Cooperative, Genres FROM Games").fetchall()
    lookup: dict[tuple[str, str], tuple[int, int, int, bool, str]] = {}
    for _rid, name, platform, max_players, cooperative, genres in rows:
        key = (norm(name), norm(platform))
        has_max = 1 if max_players not in (None, "", 0) else 0
        has_genre = 1 if genres else 0
        coop = 1 if cooperative else 0
        score = has_max * 4 + has_genre * 2 + coop
        existing = lookup.get(key)
        if existing is None or score > existing[0]:
            lookup[key] = (score, int(max_players) if has_max else None, coop, True, platform or "")

    matched = 0
    with_players = 0
    coop_yes = 0
    for game in games:
        title = game[title_i] if title_i < len(game) else ""
        platform_key = game[platform_i] if platform_i < len(game) else ""
        platform_name = platforms.get(platform_key, platform_key)
        record = lookup.get((norm(title), norm(platform_name)))
        if record:
            matched += 1
            players = record[1]
            coop = record[2]
            if players is not None:
                with_players += 1
            if coop:
                coop_yes += 1
        else:
            players = None
            coop = None
        game.extend([players, coop])

    data["fields"] = fields
    data["specsSource"] = "LaunchBox Metadata.db (MaxPlayers, Cooperative)"
    data["specsUpdatedAt"] = "2026-12-18"
    header = "/* Generated from LaunchBox GamesDB; MaxPlayers/Cooperative added from LaunchBox Metadata.db. */"
    if not args.no_backup:
        backup = Path(r"E:\dsh-tmp") / ("classics-data-before-specs-" + str(int(__import__("time").time())) + ".js")
        try:
            shutil.copy2(args.snapshot, backup)
            print("backup:", backup)
        except Exception as exc:  # noqa: BLE001
            print("backup skipped:", exc, file=sys.stderr)
    write_snapshot(args.snapshot, data, header)
    print(f"matched {matched}/{len(games)} rows; maxPlayers known {with_players}; cooperative yes {coop_yes}; fields {fields}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())