#!/usr/bin/env python3
"""Press CONTINUE on a real ROM with a given save and report what the game does.

For every --save the script boots the built ROM headless in PyBoy, goes through the title menu
(Start, Continue, confirm) and then looks at the game's own state:

  * the "Your save file does not match the game version of this ROM" screen (VerifyGameVersion), which
    stops the game for good: reported with the two version numbers the game shows, or
  * the map actually loading (wMapGroup/wMapNumber), with the Continue-time map rebuild flag consumed.

    pip install pyboy pillow
    python3 tools/saveeditor/verify_continue_in_emulator.py --rom polishedcrystal-3.2.3.gbc \
        --save old-v10.sav --save converted-v11.sav [--shots DIR] [--expect-options 135,26]

--shots writes a screenshot after each step. Saves that still carry the "choose your initial options" flag
(set by older patch chains) wait on that prompt; pass --clear-initial-options to clear the flag in the
in-memory copy that is fed to the emulator (your file is not touched).
"""
import argparse
import os
import re
import shutil
import sys
import tempfile

from pyboy import PyBoy

HERE = os.path.dirname(os.path.abspath(__file__))
RESET_INIT_OPTS = 0x80  # bit 7 of wInitialOptions2


def load_sym(path):
    sym = {}
    for line in open(path, encoding="utf8"):
        m = re.match(r"([0-9a-f]{2}):([0-9a-f]{4}) (\S+)$", line.strip())
        if m:
            sym.setdefault(m.group(3), (int(m.group(1), 16), int(m.group(2), 16)))
    return sym


def run(rom, sym, sav_bytes, shots, label, clear_opts):
    tmp = tempfile.mkdtemp()
    rp = os.path.join(tmp, "t.gbc")
    shutil.copy(rom, rp)
    ram = bytearray(sav_bytes[:0x8000])
    if clear_opts:
        # sOptions .. holds wOptions; wInitialOptions2 is at the same distance from wOptions as in WRAM
        d = sym["wInitialOptions2"][1] - sym["wOptions"][1]
        for name in ("sOptions", "sBackupOptions"):
            bank, addr = sym[name]
            ram[bank * 0x2000 + addr - 0xA000 + d] &= ~RESET_INIT_OPTS & 0xFF
    open(rp + ".ram", "wb").write(bytes(ram))
    pb = PyBoy(rp, window="null", sound_emulated=False)
    pb.set_emulation_speed(0)

    def wait(n):
        for _ in range(n):
            pb.tick(1, False)

    def shot(tag):
        if shots:
            pb.tick(1, True)
            pb.screen.image.save(os.path.join(shots, "%s_%s.png" % (label, tag)))

    def mem(name, off=0):
        return pb.memory[sym[name][1] + off]

    wait(400)
    shot("0title")
    steps = [("start", "menu"), ("a", "info"), ("a", "continue")]
    for key, tag in steps:
        pb.button(key, 4)
        wait(90)
        shot(tag)
    # dismiss the notice(s) the game prints after a patched save, then let the map settle
    for i in range(6):
        pb.button("a", 4)
        wait(60)
    wait(120)
    shot("map")

    result = {
        "map": (mem("wMapGroup"), mem("wMapNumber")),
        "xy": (mem("wXCoord"), mem("wYCoord")),
        "flags3": mem("wStatusFlags3"),
        "game_ver": (mem("wStringBuffer1") << 8) | mem("wStringBuffer1", 1),
        "save_ver": (mem("wStringBuffer2") << 8) | mem("wStringBuffer2", 1),
        "options_prompt": False,
        "opts": (mem("wInitialOptions"), mem("wInitialOptions2")),
    }
    pb.stop(save=False)
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rom", required=True)
    ap.add_argument("--save", action="append", required=True)
    ap.add_argument("--shots")
    ap.add_argument("--clear-initial-options", action="store_true")
    ap.add_argument("--expect-options", metavar="A,B",
                    help="wInitialOptions,wInitialOptions2 (decimal or 0x..) that the game must have loaded after Continue; "
                         "checks that the options written by the editor are really the ones the game uses")
    a = ap.parse_args()
    sym = load_sym(os.path.splitext(a.rom)[0] + ".sym")
    if a.shots:
        os.makedirs(a.shots, exist_ok=True)
    bad = 0
    expect = [int(x, 0) for x in a.expect_options.split(",")] if a.expect_options else None
    for path in a.save:
        label = os.path.splitext(os.path.basename(path))[0]
        r = run(a.rom, sym, open(path, "rb").read(), a.shots, label, a.clear_initial_options)
        if r["map"] == (0, 0):
            print("%s: BERHENTI. Game tidak memuat map. Versi game %05d, versi save %05d (layar 'save file does not match')"
                  % (label, r["game_ver"], r["save_ver"]))
            bad += 1
        else:
            consumed = not (r["flags3"] & 0x02)
            print("%s: OK. Continue memuat map %d:%d di (%d,%d); flag 'muat ulang map' %s (wStatusFlags3=%#04x)"
                  % (label, r["map"][0], r["map"][1], r["xy"][0], r["xy"][1], "sudah dipakai ROM" if consumed else "MASIH menyala", r["flags3"]))
            if not consumed:
                bad += 1
            print("    opsi awal di WRAM: wInitialOptions=%#04x wInitialOptions2=%#04x" % r["opts"])
            if expect and list(r["opts"]) != expect:
                print("    TIDAK COCOK dengan yang diharapkan (%#04x, %#04x)" % tuple(expect))
                bad += 1
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
