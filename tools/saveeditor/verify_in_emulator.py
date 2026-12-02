#!/usr/bin/env python3
"""Verify the editor's box-mon encoding against the *real game code*.

Runs the built ROM headless in PyBoy, feeds entries produced by core.js into the
game's own DecodeTempMon (checksum + 7-bit name decoding + stat calculation +
PP restore) and compares everything with what the editor expects.

    pip install pyboy
    python3 tools/saveeditor/verify_in_emulator.py [--rom ROM.gbc] [--count 80]
"""
import argparse
import glob
import json
import os
import re
import subprocess
import sys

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
    ap.add_argument("--count", type=int, default=80)
    ap.add_argument("--seed", type=int, default=12345)
    a = ap.parse_args()
    rom = a.rom or sorted(p for p in glob.glob(os.path.join(ROOT, "polishedcrystal-*.gbc"))
                          if not re.search(r"-(faithful|monochrome|noir|hgss|debug)", p))[0]
    sym = load_sym(os.path.splitext(rom)[0] + ".sym")
    raw = subprocess.check_output(["node", os.path.join(HERE, "gen_vectors.js"), str(a.count), str(a.seed)])
    data = json.loads(raw)

    pb = PyBoy(rom, window="null", sound_emulated=False)
    pb.set_emulation_speed(0)
    for _ in range(240):
        pb.tick(1, False)

    rf = pb.register_file
    bank_decode, addr_decode = sym["DecodeTempMon"]
    hrombank = sym["hROMBank"][1]
    enc = sym["wEncodedTempMon"][1]
    tmp = sym["wTempMon"][1]

    # trampoline: `jr $` patched into unused ROM bank 0 space
    rombytes = open(rom, "rb").read()
    tramp = 0x3FF0
    assert all(b == 0xFF for b in rombytes[tramp:tramp + 2]), "trampoline spot not free"
    pb.memory[0, tramp] = 0x18          # explicit ROM bank 0 => override (not an MBC command)
    pb.memory[0, tramp + 1] = 0xFE

    pb.memory[0xCFF6] = data["opts"]["natures"]            # wInitialOptions: natures on
    pb.memory[0xCFF7] = data["opts"]["evMode"]             # wInitialOptions2: modern EVs

    base_sp = rf.SP

    def call(bank, addr):
        sp = (base_sp - 16) & 0xFFFF
        pb.memory[sp] = tramp & 0xFF
        pb.memory[sp + 1] = tramp >> 8
        rf.SP = sp
        pb.memory[0x2000] = bank          # MBC3 ROM bank select
        pb.memory[hrombank] = bank        # interrupt handlers restore the bank from hROMBank
        rf.PC = addr
        for _ in range(600):
            pb.tick(1, False)
            if rf.PC == tramp:
                return rf.F
        raise RuntimeError("function did not return")

    def be16(addr):
        return (pb.memory[1, addr] << 8) | pb.memory[1, addr + 1]

    bad = 0
    for n, v in enumerate(data["vectors"]):
        e = v["expect"]
        pb.memory[1, enc:enc + 49] = v["encoded"]
        f = call(bank_decode, addr_decode)
        carry = bool(f & 0x10)
        got = {}
        t = lambda off, ln=1: [pb.memory[1, tmp + off + i] for i in range(ln)]
        got["species"] = t(0)[0]
        got["item"] = t(1)[0]
        got["moves"] = t(2, 4)
        got["id"] = t(6, 2)
        got["exp"] = (t(8)[0] << 16) | (t(9)[0] << 8) | t(10)[0]
        got["evs"] = t(11, 6)
        got["dvs"] = t(17, 3)
        got["personality"] = t(20, 2)
        got["pp"] = t(22, 4)
        got["happiness"] = t(26)[0]
        got["pokerus"] = t(27)[0]
        got["level"] = t(31)[0]
        got["stats"] = [be16(tmp + 36)] + [be16(tmp + 38 + 2 * i) for i in range(5)]
        nick_off = sym["wTempMonNickname"][1] - tmp
        ot_off = sym["wTempMonOT"][1] - tmp
        nick = []
        for i in range(11):
            b = pb.memory[1, tmp + nick_off + i]
            if b == 0x53:
                break
            nick.append(b)
        ot = []
        for i in range(8):
            b = pb.memory[1, tmp + ot_off + i]
            if b == 0x53:
                break
            ot.append(b)
        got["nick"], got["ot"] = nick, ot
        got["hyper"] = pb.memory[1, tmp + (sym["wTempMonHyperTraining"][1] - tmp)] & 0xFC

        problems = []
        if carry:
            problems.append("game reports invalid checksum (Bad Egg)")
        for k in ("species", "item", "moves", "id", "exp", "evs", "dvs", "personality", "pp",
                  "happiness", "pokerus", "level", "stats", "nick", "ot", "hyper"):
            if got[k] != e[k]:
                problems.append("%s: game=%s editor=%s" % (k, got[k], e[k]))
        if problems:
            bad += 1
            print("FAIL #%d %s" % (n, v["label"]))
            for p in problems:
                print("    " + p)
    print("%d/%d vectors decoded identically by the game's own DecodeTempMon"
          % (len(data["vectors"]) - bad, len(data["vectors"])))
    pb.stop(save=False)
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
