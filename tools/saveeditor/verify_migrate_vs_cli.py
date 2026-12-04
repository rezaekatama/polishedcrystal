#!/usr/bin/env python3
"""Differential test: migrate.js (our port) against the official polished-save-patcher CLI.

Builds many random-but-valid version 10 saves, converts each with the official C++ CLI and with
migrate.js, and requires the two outputs to be identical byte for byte (or both to refuse the save).

    git clone --depth 1 https://github.com/fellowship-of-the-roms/polished-save-patcher /path/to/patcher
    (cd /path/to/patcher && make CLI_VERSION=1)
    python3 tools/saveeditor/verify_migrate_vs_cli.py --patcher /path/to/patcher [--n 400] [--seed 1]

The base saves are the two v10 fixtures shipped in that repository (tests/verified-saves/*/v10);
they are only read, never copied into this project. Every case then mutates the save in a different
way: random bytes in the whole saved game data, event/dex/spawn bitfields, Arbok forms in all storages,
valid and invalid box records, old-style names and stars, Battle Facility sets, options, scenes.
Invariants the converter requires (upstairs in a Pokemon Center, markers, checksums) are restored for
most cases; a few cases deliberately break them to check that both programs refuse the save.
"""
import argparse
import glob
import json
import os
import random
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = json.load(open(os.path.join(HERE, "migrate_data.json"), encoding="utf8"))
SYM = DATA["sym"]
SRAM_START = 0xA000


def sram(name):
    bank, addr = SYM[name]
    return bank * 0x2000 + addr - SRAM_START


def rel(name, wbase, sbase):
    return sram(sbase) + SYM[name][1] - SYM[wbase][1]


def player(n): return rel(n, "wPlayerData", "sPlayerData")
def mapd(n): return rel(n, "wCurMapData", "sMapData")
def poke(n): return rel(n, "wPokemonData", "sPokemonData")


def box_checksum(b, at):  # independent re-implementation of the ROM's newbox checksum
    s = 127
    for i in range(32):
        s += b[at + i] * (i + 1)
    for i in range(32, 49):
        s += (b[at + i] & 0x7F) * (i + 2)
    return s & 0xFFFF


def put_box_checksum(b, at, ok=True):
    s = box_checksum(b, at)
    if not ok:
        s ^= 0x0101
    for i in range(16):
        bit = (s >> (15 - i)) & 1
        b[at + 32 + i] = (b[at + 32 + i] & 0x7F) | (0x80 if bit else 0)


def fix_checksums(b, same_backup=True):
    g0, g1 = sram("sGameData"), sram("sGameDataEnd")
    b0, b1 = sram("sBackupGameData"), sram("sBackupGameDataEnd")
    if same_backup:
        b[b0:b1] = b[g0:g1]
    for lo, hi, at in ((g0, g1, sram("sChecksum")), (b0, b1, sram("sBackupChecksum"))):
        s = sum(b[lo:hi]) & 0xFFFF
        b[at] = s & 0xFF
        b[at + 1] = s >> 8


def rnd_bytes(r, n):
    return bytes(r.getrandbits(8) for _ in range(n))


def mutate(base, r, case):
    b = bytearray(base)
    g0, g1 = sram("sGameData"), sram("sGameDataEnd")
    mode = case % 6
    # 1. noise over the whole saved game data
    if mode in (0, 1, 2, 3):
        rate = [0.0, 0.02, 0.2, 0.6][mode]
        for i in range(g0, g1):
            if r.random() < rate:
                b[i] = r.getrandbits(8)
    # 2. bitfields
    ev = player("wEventFlags")
    n_ev = player("wCurBox") - ev
    pat = r.choice([None, 0x00, 0xFF, 0x55, 0xAA])
    for i in range(n_ev):
        b[ev + i] = r.getrandbits(8) if pat is None else pat
    for name in ("wPokedexCaught", "wPokedexSeen"):
        a = poke(name)
        for i in range(50):
            b[a + i] = r.getrandbits(8)
    sp = mapd("wVisitedSpawns")
    for i in range(5):
        b[sp + i] = r.getrandbits(8)
    # 3. scenes with interesting values
    for name, vals in (("wRoute23SceneID", range(0, 12)), ("wPokemonLeagueGateSceneID", range(0, 4)),
                       ("wBurnedTower1FSceneID", range(0, 4)), ("wOlivineCitySceneID", range(0, 4)),
                       ("wDailyTrainerHouseOpponent", range(0, 8))):
        b[player(name)] = r.choice(list(vals))
    # 4. Arbok everywhere
    def arbok(sp_at, form_at):
        ext = r.choice([0, 0, 0x20])
        b[sp_at] = r.choice([24, 24, 24, r.getrandbits(8)])
        b[form_at] = (r.getrandbits(8) & 0xC0) | ext | r.randrange(0, 8)
    for i in range(6):
        arbok(poke("wPartyMon1") + i * 48, poke("wPartyMon1") + i * 48 + 21)
    for n in ("wBreedMon1", "wBreedMon2", "wLevelUpMon", "wContestMon"):
        arbok(poke(n), poke(n) + 21)
    for n in ("wRoamMon1", "wRoamMon2", "wRoamMon3"):
        arbok(poke(n), poke(n) + 9)
        if r.random() < 0.5:
            b[poke(n)] = r.choice([243, 244, 245, 24])
    for a in range(player("wHiddenGrottoContents"), player("wLastMapYCoord"), 3):
        b[a] = r.choice([0, 1, 1, 2])
        arbok(a + 1, a + 2)
    for a in range(sram("sHallOfFame"), sram("sHallOfFameEnd") - 98 + 1, 98):
        for i in range(6):
            arbok(a + 1 + i * 16, a + 1 + i * 16 + 4)
    # 5. box records, valid and not, with v7 stars in the names
    regions = [("sBoxMons1AMons", "sBoxMons1AEnd"), ("sBoxMons1BMons", "sBoxMons1BEnd"), ("sBoxMons1CMons", "sBoxMons1CEnd"),
               ("sBoxMons2AMons", "sBoxMons2AEnd"), ("sBoxMons2BMons", "sBoxMons2BEnd"), ("sBoxMons2CMons", "sBoxMons2CEnd")]
    for lo, hi in regions:
        lo, hi = sram(lo), sram(hi)
        for at in range(lo, hi, 49):
            if r.random() < 0.35:
                b[at:at + 49] = rnd_bytes(r, 49)
                arbok(at, at + 21)
                if r.random() < 0.4:
                    for i in range(32, 49):
                        if r.random() < 0.3:
                            b[at + i] = (b[at + i] & 0x80) | 0x76  # packed v7 star
                if r.random() < 0.3:
                    b[at + 48] |= 0x80
                put_box_checksum(b, at, ok=r.random() < 0.85)
    # 6. old-style default names and stars
    ph = player("wTrendyPhrase")
    rv = player("wRivalName")
    choice = r.randrange(6)
    pats = [[0x8D, 0xAE, 0x4C], [0x8D, 0xAE, 0x0D, 0x3F], [0x8D, 0xAE, 0x0B, 0x40], [0x8F, 0xB1, 0x1A, 0xAC], [0x8F, 0xB1, 0x2A, 0xAC], [0x8F, 0xB1, 0x2A, 0xAC]]
    for i, v in enumerate(pats[choice]):
        b[ph + i] = v
    b[ph + len(pats[choice])] = 0x53
    rp = r.choice([[0x92, 0xA8, 0xAB, 0x1C, 0xB1], [0x92, 0xA8, 0xAB, 0xB5, 0x0E], [0x92, 0xA8, 0xAB, 0xB5, 0xB1]])
    for i, v in enumerate(rp):
        b[rv + i] = v
    b[rv + len(rp)] = 0x53
    for n in ("wPlayerName", "wBackupName"):
        a = player(n)
        b[a + r.randrange(0, 4)] = 0xF6
    # 7. battle facility
    for n in ("sBT_MonParty", "sBT_OTMonParty1", "sBT_OTMonParty2", "sBT_OTMonParty3"):
        a = sram(n)
        for i in range(3):
            b[a + 2 * i] = r.choice([0, 1, 2, 3, 3, 2, 255])
            b[a + 2 * i + 1] = r.choice([0, 50, 51, 52, 87, 88, 100, 101, 102, 142, 143, 144, 255, r.getrandbits(8)])
    b[sram("sBattleTowerChallengeState")] = r.choice([0, 8, 8, 0x18, r.getrandbits(8)])
    # 8. options and sprites
    for n in ("sOptions", "sBackupOptions", "sOptions3", "sBackupOptions3"):
        b[sram(n)] = r.getrandbits(8)
    for i in range(r.randrange(1, 6)):
        b[sram("sOptions") + r.randrange(0, 12)] = r.getrandbits(8)
    vs = player("wVariableSprites")
    for i in range(player("wStatusFlags3") - vs):
        if r.random() < 0.3:
            b[vs + i] = r.choice([0xEF, 0xEE, r.getrandbits(8)])
    b[player("wStatusFlags3")] = r.getrandbits(8)
    # 9. map references: changed maps, centers, unknown
    from_changes = DATA["mapChanges"]
    centers = DATA["centerWarps"]
    def pick_map():
        k = r.random()
        if k < 0.4:
            m = r.choice(from_changes)
            return m[0], m[1]
        if k < 0.8:
            c = r.choice(centers)
            return c[0], c[1]
        return r.randrange(0, 45), r.randrange(0, 30)
    for gname in ("wDigMapGroup", "wLastSpawnMapGroup"):
        g, nn = pick_map()
        b[mapd(gname)], b[mapd(gname) + 1] = g, nn
    g, nn = pick_map()
    b[mapd("wBackupMapGroup")], b[mapd("wBackupMapNumber")] = g, nn
    b[mapd("wBackupWarpNumber")] = r.randrange(0, 12)
    b[mapd("wDigWarpNumber")] = r.randrange(0, 12)
    b[player("wYanmaMapGroup")], b[player("wYanmaMapGroup") + 1] = pick_map()
    b[poke("wDunsparceMapGroup")], b[poke("wDunsparceMapGroup") + 1] = pick_map()
    for n in ("wRoamMon1MapGroup", "wRoamMon2MapGroup", "wRoamMon3MapGroup"):
        b[poke(n)], b[poke(n) + 1] = pick_map()
    b[player("wJohtoBadges")] = r.choice([0, 4, 0xFF, r.getrandbits(8)])

    # invariants required by the converter
    b[sram("sCheckValue1")] = r.choice([97, 99])
    b[sram("sCheckValue2")] = 127
    b[sram("sBackupCheckValue1")] = r.choice([97, 99, 0])
    b[sram("sBackupCheckValue2")] = r.choice([127, 0])
    b[0xBE2], b[0xBE3] = 0, 10
    b[sram("sWritingBackup")] = r.choice([0, 0, 2])
    b[mapd("wMapGroup")], b[mapd("wMapNumber")] = 20, 1
    b[poke("wPartyCount")] = r.randrange(0, 7)

    expect_fail = None
    if case % 17 == 5:     # not upstairs in a Pokemon Center
        b[mapd("wMapNumber")] = r.choice([0, 2, 5])
        expect_fail = "location"
    elif case % 17 == 9:   # bad party count
        b[poke("wPartyCount")] = r.randrange(7, 255)
        expect_fail = "party"
    elif case % 17 == 11:  # interrupted backup write
        b[sram("sWritingBackup")] = 1
        expect_fail = "writing"
    elif case % 17 == 13:  # not version 10
        b[0xBE3] = r.choice([9, 11, 7, 12])
        expect_fail = "version"
    elif case % 17 == 15:  # neither marker pair
        b[sram("sCheckValue1")] = 0
        b[sram("sBackupCheckValue1")] = 0
        expect_fail = "markers"
    fix_checksums(b, same_backup=r.random() < 0.7)
    if case % 17 == 7:     # corrupted checksum
        b[sram("sChecksum")] ^= 0x55
        expect_fail = "checksum"
    # random RTC trailer after the 32 KiB, like emulator saves
    if r.random() < 0.5:
        b = b[:0x8000] + bytearray(rnd_bytes(r, 16))
    return bytes(b), expect_fail


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--patcher", required=True, help="polished-save-patcher checkout (with its CLI built)")
    ap.add_argument("--cli", help="path to the CLI binary (default: PATCHER/build/polished_save_patcher)")
    ap.add_argument("--n", type=int, default=300)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--keep", help="keep the generated saves and both outputs in this directory")
    a = ap.parse_args()
    cli = a.cli or os.path.join(a.patcher, "build", "polished_save_patcher")
    bases = sorted(glob.glob(os.path.join(a.patcher, "tests/verified-saves/*/v10/patched_save.sav")))
    if not bases:
        sys.exit("no v10 fixtures found in the patcher checkout")
    base_bytes = [open(p, "rb").read() for p in bases]

    tmp = a.keep or tempfile.mkdtemp()
    d_in, d_cli, d_js = (os.path.join(tmp, x) for x in ("in", "cli", "js"))
    for d in (d_in, d_cli, d_js):
        os.makedirs(d, exist_ok=True)
    rng = random.Random(a.seed)
    expect = {}
    for i in range(a.n):
        raw, exp = mutate(base_bytes[i % len(base_bytes)], rng, i)
        name = "case%04d.sav" % i
        open(os.path.join(d_in, name), "wb").write(raw)
        expect[name] = exp
    # a few untouched fixtures too
    for j, raw in enumerate(base_bytes):
        name = "fixture%d.sav" % j
        open(os.path.join(d_in, name), "wb").write(raw)
        expect[name] = None

    cli_ok = {}
    for name in sorted(expect):
        out = os.path.join(d_cli, name)
        p = subprocess.run([cli, os.path.join(d_in, name), out], capture_output=True, text=True)
        cli_ok[name] = p.returncode == 0 and os.path.exists(out)
    subprocess.run(["node", os.path.join(HERE, "migrate_cli.js"), "--batch", d_in, d_js], check=True, capture_output=True)
    js = json.load(open(os.path.join(d_js, "results.json")))

    bad = []
    n_ok = n_refused = 0
    cover = {}
    for name in sorted(expect):
        jok = js[name]["ok"]
        if expect[name] == "version":
            # the official CLI chains older migrations (v7-v9 -> v11); migrate.js deliberately handles v10 only
            if jok:
                bad.append((name, "converted a save that is not version 10"))
            else:
                n_refused += 1
            continue
        if cli_ok[name] != jok:
            bad.append((name, "accept/refuse differs: cli=%s js=%s (%s)" % (cli_ok[name], jok, js[name].get("error"))))
            continue
        if expect[name] is not None and jok:
            bad.append((name, "expected a refusal (%s) but both converted" % expect[name]))
            continue
        if expect[name] is None and not jok and name.startswith(("case", "fixture")):
            # unmarked cases must convert; an unexpected refusal is a generator problem worth knowing about
            bad.append((name, "unexpected refusal by both: %s" % js[name].get("error")))
            continue
        if not jok:
            n_refused += 1
            continue
        a_bytes = open(os.path.join(d_cli, name), "rb").read()
        b_bytes = open(os.path.join(d_js, name), "rb").read()
        if a_bytes != b_bytes:
            first = next(i for i in range(min(len(a_bytes), len(b_bytes))) if a_bytes[i] != b_bytes[i]) if a_bytes[:len(b_bytes)] != b_bytes[:len(a_bytes)] else min(len(a_bytes), len(b_bytes))
            bad.append((name, "outputs differ (%d vs %d bytes), first difference at 0x%x: cli=%02x js=%02x" % (
                len(a_bytes), len(b_bytes), first, a_bytes[first] if first < len(a_bytes) else -1, b_bytes[first] if first < len(b_bytes) else -1)))
            continue
        n_ok += 1
        for k, v in (js[name].get("counters") or {}).items():
            cover[k] = cover.get(k, 0) + 1
        if js[name].get("arbok"):
            cover["arbokCases"] = cover.get("arbokCases", 0) + 1
    print("%d saves: %d converted identically, %d refused by both (as intended), %d problems" % (len(expect), n_ok, n_refused, len(bad)))
    print("coverage (cases in which each repair fired):", ", ".join("%s=%d" % kv for kv in sorted(cover.items())))
    for name, why in bad[:30]:
        print("  FAIL", name, why)
    if a.keep:
        print("kept in", tmp)
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
