#!/usr/bin/env python3
"""Generate migrate_data.json for the v10 -> v11 save migration in migrate.js.

The migration is a port of the v10 -> v11 step of polished-save-patcher (MIT, fellowship-of-the-roms),
so its tables are read from that repository instead of being copied by hand:

  * every WRAM/SRAM label the C++ migration looks up (taken from the string literals in the sources),
    with its bank:address from resources/version11/version11.sym;
  * mapChanges[] and centerWarps[] from include/patching/Version11Maps.h.

    git clone --depth 1 https://github.com/fellowship-of-the-roms/polished-save-patcher /path/to/patcher
    python3 tools/saveeditor/gen_migrate_data.py /path/to/patcher [--game-sym polishedcrystal-3.2.3.sym]

With --game-sym the labels are also checked against the symbol file of a ROM you built, so a layout drift
between the patcher and your build is reported instead of silently producing a bad save.
"""
import argparse
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))

SOURCES = [
    "src/patching/PatchVersion10to11.cpp",
    "src/patching/SavedText.cpp",
    "src/core/PokemonRecords.cpp",
    "src/core/CommonPatchFunctions.cpp",
    "src/core/SymbolDatabase.cpp",
]
# looked up implicitly (SymbolDatabase::get*Address and GameDataBlocks)
IMPLICIT = ["wPlayerData", "sPlayerData", "wCurMapData", "sMapData", "wPokemonData", "sPokemonData",
            "wOptions", "sOptions", "sGameData", "sGameDataEnd", "sChecksum",
            "sBackupGameData", "sBackupGameDataEnd", "sBackupChecksum", "sSaveVersion"]


def load_sym(path):
    sym = {}
    for line in open(path, encoding="utf8"):
        m = re.match(r"^([0-9a-fA-F]{2}):([0-9a-fA-F]{4}) ([A-Za-z0-9_.]+)\s*$", line)
        if m:
            sym[m.group(3)] = [int(m.group(1), 16), int(m.group(2), 16)]
    return sym


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("patcher", help="checkout of polished-save-patcher")
    ap.add_argument("--game-sym", help="symbol file of your own ROM build, to check the layout against")
    ap.add_argument("--out", default=os.path.join(HERE, "migrate_data.json"))
    a = ap.parse_args()

    sym = load_sym(os.path.join(a.patcher, "resources/version11/version11.sym"))
    saved = {n: v for n, v in sym.items() if 0xA000 <= v[1] < 0xE000}

    names = set(IMPLICIT)
    for rel in SOURCES:
        text = open(os.path.join(a.patcher, rel), encoding="utf8").read()
        for lit in re.findall(r'"([A-Za-z_][A-Za-z0-9_]*)"', text):
            if lit in saved:
                names.add(lit)
    missing = sorted(n for n in names if n not in saved)
    if missing:
        sys.exit("labels missing from version11.sym: %s" % missing)

    maps_h = open(os.path.join(a.patcher, "include/patching/Version11Maps.h"), encoding="utf8").read()
    changes = [[int(x) for x in m] for m in re.findall(r"\{(\d+), (\d+), (\d+), (\d+)\},", maps_h.split("constexpr CenterWarp")[0])]
    cw_text = maps_h.split("constexpr CenterWarp centerWarps[] = {")[1].split("};")[0]
    centers = []
    for m in re.finditer(r"\{(\d+), (\d+), (\d+), (\d+), (\d+), (\d+)(, true)?\}", cw_text):
        centers.append([int(m.group(i)) for i in range(1, 7)] + [1 if m.group(7) else 0])
    if not changes or not centers:
        sys.exit("could not parse Version11Maps.h")

    head = subprocess.run(["git", "-C", a.patcher, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    data = {
        "source": "fellowship-of-the-roms/polished-save-patcher",
        "sourceRevision": head,
        "gameRevision": re.search(r"// master: (\w+)", maps_h).group(1),
        "sym": {n: saved[n] for n in sorted(names)},
        "mapChanges": changes,
        "centerWarps": centers,
    }

    if a.game_sym:
        game = load_sym(a.game_sym)
        bad = [n for n in sym if 0xA000 <= sym[n][1] < 0xE000 and game.get(n) != sym[n]]
        extra = [n for n in game if 0xA000 <= game[n][1] < 0xE000 and n not in sym]
        print("layout check vs %s: %d saved labels, %d differ, %d only in your build"
              % (a.game_sym, len([1 for v in sym.values() if 0xA000 <= v[1] < 0xE000]), len(bad), len(extra)))
        if bad or extra:
            print("  differ:", bad[:10], "only in build:", extra[:10])
            sys.exit(1)
        data["layoutCheckedAgainst"] = os.path.basename(a.game_sym)

    with open(a.out, "w", encoding="utf8") as f:
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
    print("wrote %s: %d labels, %d map changes, %d center warps" % (a.out, len(data["sym"]), len(changes), len(centers)))


if __name__ == "__main__":
    main()
