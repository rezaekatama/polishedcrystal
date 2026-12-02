#!/usr/bin/env python3
"""End-to-end check of a save written by the editor, using the game's own routines.

Builds a synthetic save with core.js (gen_save.js), puts it in the cartridge RAM of the built
ROM running headless in PyBoy, then calls the *game's* VerifyChecksum / VerifyBackupChecksum,
LoadPlayerData / LoadPokemonData, LoadStorageSystem / FlushStorageSystem and
GetStorageBoxMon, and compares what the game sees with what the editor intended.

    pip install pyboy
    python3 tools/saveeditor/verify_save_in_emulator.py [--rom ROM.gbc]
    python3 tools/saveeditor/verify_save_in_emulator.py --save my.sav   # just check checksums/party of a real save
"""
import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

from pyboy import PyBoy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))


def load_sym(path):
    sym = {}
    for line in open(path, encoding="utf8"):
        m = re.match(r"([0-9a-f]{2}):([0-9a-f]{4}) (\S+)$", line.strip())
        if m:
            sym.setdefault(m.group(3), (int(m.group(1), 16), int(m.group(2), 16)))
    return sym


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rom")
    ap.add_argument("--save", help="check an existing .sav instead of a synthetic one")
    a = ap.parse_args()
    rom = a.rom or sorted(p for p in glob.glob(os.path.join(ROOT, "polishedcrystal-*.gbc"))
                          if not re.search(r"-(faithful|monochrome|noir|hgss|debug)", p))[0]
    sym = load_sym(os.path.splitext(rom)[0] + ".sym")
    tmp = tempfile.mkdtemp()
    sav = os.path.join(tmp, "test.sav")
    expect = None
    if a.save:
        shutil.copy(a.save, sav)
    else:
        raw = subprocess.check_output(["node", os.path.join(HERE, "gen_save.js"), sav])
        expect = json.loads(raw)
    rompath = os.path.join(tmp, "test.gbc")
    shutil.copy(rom, rompath)
    ram = open(sav, "rb").read()[:0x8000]
    open(rompath + ".ram", "wb").write(ram)

    pb = PyBoy(rompath, window="null", sound_emulated=False)
    pb.set_emulation_speed(0)
    for _ in range(240):
        pb.tick(1, False)
    rf = pb.register_file
    tramp = 0x3FF0
    pb.memory[0, tramp] = 0x18
    pb.memory[0, tramp + 1] = 0xFE
    hrombank = sym["hROMBank"][1]
    base_sp = rf.SP
    pb.memory[0xCFF6] = 1   # natures on
    pb.memory[0xCFF7] = 2   # modern EVs

    def call(name, **regs):
        bank, addr = sym[name]
        sp = (base_sp - 16) & 0xFFFF
        pb.memory[sp] = tramp & 0xFF
        pb.memory[sp + 1] = tramp >> 8
        rf.SP = sp
        pb.memory[0x2000] = bank
        pb.memory[hrombank] = bank
        for k, v in regs.items():
            setattr(rf, k, v)
        rf.PC = addr
        for _ in range(3000):
            pb.tick(1, False)
            if rf.PC == tramp:
                return rf.F
        raise RuntimeError(name + " did not return")

    def rd(addr, n=1):
        return [pb.memory[1, addr + i] if addr >= 0xD000 else pb.memory[addr + i] for i in range(n)]

    def be16(addr):
        x = rd(addr, 2)
        return (x[0] << 8) | x[1]

    problems = []

    z = lambda f: bool(f & 0x80)
    c = lambda f: bool(f & 0x10)
    if not z(call("VerifyChecksum")):
        problems.append("game rejects the main checksum")
    if not z(call("VerifyBackupChecksum")):
        problems.append("game rejects the backup checksum")

    call("LoadPlayerData")
    call("LoadPokemonData")
    party_n = rd(sym["wPartyCount"][1])[0]
    print("party count seen by the game:", party_n)

    def check_mon(label, got, e):
        for k in ("species", "level", "item", "id", "exp", "moves", "personality", "stats", "nick", "ot", "hyper"):
            if got.get(k) != e[k]:
                problems.append("%s %s: game=%s editor=%s" % (label, k, got.get(k), e[k]))

    if expect:
        if party_n != len(expect["party"]):
            problems.append("party count %d != %d" % (party_n, len(expect["party"])))
        pm = sym["wPartyMon1"][1]
        otbase = sym["wPartyMonOTs"][1]
        nickbase = sym["wPartyMonNicknames"][1]
        for i, e in enumerate(expect["party"]):
            o = pm + 48 * i
            got = {
                "species": rd(o)[0], "item": rd(o + 1)[0], "moves": rd(o + 2, 4), "id": rd(o + 6, 2),
                "exp": (rd(o + 8)[0] << 16) | (rd(o + 9)[0] << 8) | rd(o + 10)[0],
                "personality": rd(o + 20, 2), "level": rd(o + 31)[0],
                "stats": [be16(o + 36)] + [be16(o + 38 + 2 * k) for k in range(5)],
            }
            nick, ot = [], []
            for k in range(11):
                b = rd(nickbase + 11 * i + k)[0]
                if b == 0x53:
                    break
                nick.append(b)
            for k in range(8):
                b = rd(otbase + 11 * i + k)[0]
                if b == 0x53:
                    break
                ot.append(b)
            got["nick"], got["ot"] = nick, ot
            got["hyper"] = rd(otbase + 11 * i + 8)[0] & 0xFC
            check_mon("party[%d]" % i, got, e)

        # bag / money as the game sees it
        def pocket(name, maxn):
            base = sym[name][1]
            n = rd(base)[0]
            return [{"id": rd(base + 1 + 2 * k)[0], "qty": rd(base + 2 + 2 * k)[0]} for k in range(n)]
        bag = expect["bag"]
        for key, name in (("items", "wNumItems"), ("medicine", "wNumMedicine"), ("balls", "wNumBalls"),
                          ("berries", "wNumBerries"), ("pc", "wNumPCItems")):
            if pocket(name, 0) != bag["pockets"][key]:
                problems.append("bag pocket %s: game=%s editor=%s" % (key, pocket(name, 0), bag["pockets"][key]))
        kb = sym["wKeyItems"][1]
        keys = []
        for k in range(40):
            v = rd(kb + k)[0]
            if not v:
                break
            keys.append(v)
        if keys != bag["key"]:
            problems.append("key items: game=%s editor=%s" % (keys, bag["key"]))
        tb = sym["wTMsHMs"][1]
        flags = [(rd(tb + (k >> 3))[0] >> (k & 7)) & 1 for k in range(len(bag["tmhm"]))]
        if flags != bag["tmhm"]:
            problems.append("TM/HM flags differ")
        mb = sym["wMoney"][1]
        money = (rd(mb)[0] << 16) | (rd(mb + 1)[0] << 8) | rd(mb + 2)[0]
        if money != expect["money"]:
            problems.append("money: game=%d editor=%d" % (money, expect["money"]))

        # PC boxes: game's own storage code
        call("LoadStorageSystem")
        call("FlushStorageSystem")
        tmp_addr = sym["wTempMon"][1]
        nick_off = sym["wTempMonNickname"][1]
        ot_off = sym["wTempMonOT"][1]
        n_ok = 0
        for item in expect["boxes"]:
            f = call("GetStorageBoxMon", B=item["box"], C=item["slot"])
            label = "box %d slot %d" % (item["box"], item["slot"])
            if z(f):
                problems.append(label + ": game says the slot is empty")
                continue
            if c(f):
                problems.append(label + ": game reports a Bad Egg (checksum)")
                continue
            o = tmp_addr
            got = {
                "species": rd(o)[0], "item": rd(o + 1)[0], "moves": rd(o + 2, 4), "id": rd(o + 6, 2),
                "exp": (rd(o + 8)[0] << 16) | (rd(o + 9)[0] << 8) | rd(o + 10)[0],
                "personality": rd(o + 20, 2), "level": rd(o + 31)[0],
                "stats": [be16(o + 36)] + [be16(o + 38 + 2 * k) for k in range(5)],
            }
            nick, ot = [], []
            for k in range(11):
                b = rd(nick_off + k)[0]
                if b == 0x53:
                    break
                nick.append(b)
            for k in range(8):
                b = rd(ot_off + k)[0]
                if b == 0x53:
                    break
                ot.append(b)
            got["nick"], got["ot"] = nick, ot
            got["hyper"] = rd(sym["wTempMonHyperTraining"][1])[0] & 0xFC
            before = len(problems)
            check_mon(label, got, item["e"])
            if len(problems) == before:
                n_ok += 1
        banks = {}
        for item in expect["boxes"]:
            banks[item["db"]["bank"]] = banks.get(item["db"]["bank"], 0) + 1
        print("box mons read back correctly by the game: %d/%d (pokedb banks used: %s)"
              % (n_ok, len(expect["boxes"]), banks))
    else:
        for i in range(party_n):
            o = sym["wPartyMon1"][1] + 48 * i
            print("  party[%d]: species %d, level %d" % (i, rd(o)[0], rd(o + 31)[0]))

    for p in problems[:40]:
        print("PROBLEM:", p)
    print("RESULT:", "OK" if not problems else "%d problem(s)" % len(problems))
    pb.stop(save=False)
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
