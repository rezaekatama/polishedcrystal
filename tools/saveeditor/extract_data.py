#!/usr/bin/env python3
"""Extract the game data needed by the Polished Crystal save editor.

Everything is read from the *built* ROM, its .sym file and an assembler state
dump (rgbasm -s), so macro-heavy data (species/forms, learnsets, TM flags...)
is always exactly what the game itself uses.

Usage:
    make                                  # build the ROM (needs rgbds >= 1.0)
    python3 tools/saveeditor/extract_data.py [--rgbds DIR] [--rom ROM.gbc]

Writes tools/saveeditor/data.json (consumed by build.py -> saveeditor.html).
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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import effect_text  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


# --------------------------------------------------------------------------
# inputs
# --------------------------------------------------------------------------
def find_rom(arg):
    if arg:
        return arg
    cands = [p for p in glob.glob(os.path.join(ROOT, "polishedcrystal-*.gbc"))
             if not re.search(r"-(faithful|monochrome|noir|hgss|debug)", p)]
    if not cands:
        sys.exit("No built ROM found. Run `make` first (or pass --rom).")
    return sorted(cands)[0]


def dump_state(rgbds):
    rgbasm = os.path.join(rgbds, "rgbasm") if rgbds else shutil.which("rgbasm")
    if not rgbasm:
        sys.exit("rgbasm not found. Install rgbds >= 1.0 or pass --rgbds DIR.")
    tmp = tempfile.mkdtemp()
    state = os.path.join(tmp, "state.asm")
    subprocess.check_call(
        [rgbasm, "-E", "-Q8", "-P", "includes.asm", "-s", "equ,var:" + state,
         "-o", os.path.join(tmp, "x.o"), "main.asm"], cwd=ROOT)
    return state


def parse_state(path):
    consts = {}
    pat = re.compile(r"def (\S+) (?:equ|=) (\S+)$")
    for line in open(path, encoding="utf8"):
        m = pat.match(line.strip())
        if not m:
            continue
        v = m.group(2)
        try:
            if v.startswith("$"):
                n = int(v[1:], 16)
            elif v.startswith("-$"):
                n = -int(v[2:], 16)
            elif v.startswith("%"):
                n = int(v[1:], 2)
            else:
                n = int(v)
        except ValueError:
            continue
        consts[m.group(1)] = n
    return consts


def parse_sym(path):
    sym = {}
    for line in open(path, encoding="utf8"):
        m = re.match(r"([0-9a-f]{2}):([0-9a-f]{4}) (\S+)$", line.strip())
        if m:
            sym.setdefault(m.group(3), (int(m.group(1), 16), int(m.group(2), 16)))
    return sym


def parse_charmap():
    """Reverse of the `no_ngrams` charmap (byte -> character)."""
    txt = open(os.path.join(ROOT, "constants/charmap.asm"), encoding="utf8").read()
    sec = txt.split("newcharmap compressing")[0]
    cm = {}
    for m in re.finditer(r'charmap "(.+?)",\s+\$([0-9a-fA-F]+)', sec):
        k = m.group(1)
        if len(k) == 1 or (len(k) == 2 and k[0] == "'"):   # also the 'd 's 't... contractions
            cm[int(m.group(2), 16)] = k
        elif k == "<PK>":
            cm[int(m.group(2), 16)] = "PK"
        elif k == "<MN>":
            cm[int(m.group(2), 16)] = "MN"
    return cm


# --------------------------------------------------------------------------
# in-game description texts (data/abilities|moves/descriptions.asm)
# --------------------------------------------------------------------------
# The ROM stores these ngram-compressed, so they are read from the source instead; the
# `if DEF(FAITHFUL)` blocks are resolved for the default (non-faithful) build, which is the ROM
# the rest of the data comes from.  Several labels may share one text body.
KEEP_HYPHEN = ("self-", "same-", "multi-", "status-", "first-", "Water-")


def _join_lines(lines):
    out = ""
    for ln in lines:
        if not out:
            out = ln
        elif out.endswith("-"):
            out = out + ln if out.lower().endswith(KEEP_HYPHEN) else out[:-1] + ln
        else:
            out = out + " " + ln
    return out.replace("#", "Pok\u00e9")      # `#` is the charmap shorthand for "Poké"


def parse_descriptions(path, faithful=False):
    """label -> description text for a descriptions.asm style file."""
    stack = []          # (cond, else_seen)
    labels, body, out = [], None, {}
    for raw in open(path, encoding="utf8"):
        ln = raw.split(";")[0].strip() if '"' not in raw else raw.strip()
        m = re.match(r"if\s+(!?)DEF\(FAITHFUL\)", ln)
        if m:
            stack.append(faithful != bool(m.group(1)))
            continue
        if ln == "else":
            stack[-1] = not stack[-1]
            continue
        if ln == "endc":
            stack.pop()
            continue
        if not all(stack):
            continue
        m = re.match(r"(\w+)::?$", ln)
        if m:
            if body is not None:          # a new label after an unfinished body cannot happen
                body = None
            labels.append(m.group(1))
            continue
        m = re.match(r'(text|next|line|cont|para|page)\s+"(.*)"\s*(;.*)?$', ln)
        if m:
            if body is None:
                body = []
            body.append(m.group(2))
            continue
        if ln in ("done", "prompt"):
            for l in labels:
                out[l] = _join_lines(body or [])
            labels, body = [], None
    return out


def table_labels(path, table):
    """Ordered `dw Label` entries of the named table (until the next label that is not a dw table)."""
    labs, on = [], False
    for raw in open(path, encoding="utf8"):
        ln = raw.strip()
        if re.match(r"%s::?$" % table, ln):
            on = True
            continue
        if on:
            m = re.match(r"dw\s+(\w+)", ln)
            if m:
                labs.append(m.group(1))
            elif re.match(r"\w+::?$", ln):
                break
    return labs


def _active_lines(path, faithful=False):
    """Source lines of the default (non-FAITHFUL) build: comments dropped, `if DEF(FAITHFUL)` resolved."""
    stack = []
    for raw in open(path, encoding="utf8"):
        ln = raw.split(";")[0].strip()
        m = re.match(r"if\s+(!?)DEF\(FAITHFUL\)", ln)
        if m:
            stack.append(faithful != bool(m.group(1)))
        elif ln == "else":
            stack[-1] = not stack[-1]
        elif ln == "endc":
            stack.pop()
        elif ln and all(stack):
            yield ln


def parse_move_rows(path):
    """data/moves/moves.asm -> [(MOVE_CONST, EFFECT_CONST)] in move id order."""
    rows = []
    for ln in _active_lines(path):
        m = re.match(r"move\s+(\w+),\s+(EFFECT_\w+),", ln)
        if m:
            rows.append((m.group(1), m.group(2)))
    return rows


def parse_db_list(path, label):
    """Operand lists of the `db` lines under `label:` up to the `db -1` terminator."""
    out, on = [], False
    for ln in _active_lines(path):
        if re.match(r"%s::?$" % label, ln):
            on = True
        elif on and ln.startswith("db "):
            ops = [x.strip() for x in ln[3:].split(",")]
            if ops == ["-1"]:
                break
            out.append(ops)
    return out


# --------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rom")
    ap.add_argument("--rgbds", help="directory containing rgbasm")
    ap.add_argument("--state", help="existing rgbasm -s state dump")
    ap.add_argument("--out", default=os.path.join(ROOT, "tools/saveeditor/data.json"))
    args = ap.parse_args()

    rom_path = find_rom(args.rom)
    sym_path = os.path.splitext(rom_path)[0] + ".sym"
    rom = open(rom_path, "rb").read()
    sym = parse_sym(sym_path)
    consts = parse_state(args.state or dump_state(args.rgbds))
    cm = parse_charmap()
    C = consts.__getitem__

    def off(label_or_bank, addr=None):
        if addr is None:
            bank, addr = sym[label_or_bank]
        else:
            bank = label_or_bank
        return addr if bank == 0 else bank * 0x4000 + addr - 0x4000

    def decode(o, term=0x53, maxlen=None):
        # maxlen: fixed-width tables (PokemonNames is 10 wide) have no terminator for full-width names
        s = []
        while rom[o] != term and (maxlen is None or len(s) < maxlen):
            s.append(cm.get(rom[o], "?"))
            o += 1
        return "".join(s)

    def read_list(label, n):
        """Read n consecutive '@'-terminated strings (a `list_start`/`li` table)."""
        o = off(label)
        out = []
        for _ in range(n):
            out.append(decode(o))
            while rom[o] != 0x53:
                o += 1
            o += 1
        return out

    def read_ptr_names(label, n):
        bank, addr = sym[label]
        o = off(label)
        out = []
        for i in range(n):
            p = rom[o + 2 * i] | (rom[o + 2 * i + 1] << 8)
            out.append(decode(off(bank, p)))
        return out

    NUM_SPECIES = C("NUM_SPECIES")
    NUM_VARIANTS = C("NUM_VARIANT_FORMS")
    NUM_MOVES_TOTAL = C("NUM_ATTACKS")
    NUM_ITEMS = C("NUM_ITEMS")
    NUM_KEY = C("NUM_KEY_ITEMS")
    BASE_SIZE = C("BASE_DATA_SIZE")
    NUM_TMHM = C("NUM_TM_HM_TUTOR")

    # ---- version
    ver = re.search(r"polishedcrystal-(.+)\.gbc", os.path.basename(rom_path)).group(1)

    # ---- species / forms --------------------------------------------------
    species_names = ["?"] * (NUM_SPECIES + 1)
    o = off("PokemonNames")
    for i in range(NUM_SPECIES + 1):
        species_names[i] = decode(o + i * 10, maxlen=10)
    assert species_names[1] == "Bulbasaur", species_names[:3]
    assert species_names[C("EGG")] == "Egg", species_names[C("EGG")]
    assert species_names[0x101] == "Mismagius", species_names[0x101]

    # species constant names (for form labels)
    src = open(os.path.join(ROOT, "constants/pokemon_constants.asm"), encoding="utf8").read()
    sp_block = src.split("DEF NUM_SPECIES")[0]
    species_const = {}  # NAME -> S
    for m in re.finditer(r"^\s*const (\w+)", sp_block, re.M):
        n = m.group(1)
        if n in consts:
            species_const[n] = consts[n]
    const_by_species = {v: k for k, v in species_const.items()}

    form_consts = {}  # NAME -> value
    for m in re.finditer(r"\b(\w+_FORM)\b", src):
        n = m.group(1)
        if n in consts:
            form_consts[n] = consts[n]
    for n in ("ALOLAN_FORM", "GALARIAN_FORM", "HISUIAN_FORM", "PALDEAN_FORM", "PLAIN_FORM"):
        form_consts[n] = consts[n]

    def pretty(s):
        return " ".join(w.capitalize() for w in s.split("_"))

    def form_label(S, fb):
        form = fb & 0x1F
        sname = const_by_species.get(S, "")
        best = None
        for n, v in form_consts.items():
            if v != form:
                continue
            if n.startswith(sname + "_") and sname:
                best = n
                break
        if best is None:
            for n, v in form_consts.items():
                if v == form and n in ("ALOLAN_FORM", "GALARIAN_FORM", "HISUIAN_FORM", "PALDEAN_FORM", "PLAIN_FORM"):
                    best = n
                    break
        if best is None:
            return "Form %d" % form
        base = best[:-5]
        if base == "PLAIN":
            return "Normal"
        if sname and base.startswith(sname + "_"):
            base = base[len(sname) + 1:]
        return pretty(base)

    def read_dp_table(label, n=None):
        o = off(label)
        out = []
        while True:
            lo, hi = rom[o], rom[o + 1]
            if lo == 0 and (n is None or len(out) >= n):
                break
            if n is not None and len(out) >= n:
                break
            S = lo | (((hi >> 5) & 1) << 8)
            out.append((S, hi & 0x3F))
            o += 2
        return out

    cosmetic = read_dp_table("CosmeticSpeciesAndFormTable", C("NUM_COSMETIC_FORMS"))
    variants = read_dp_table("VariantSpeciesAndFormTable", NUM_VARIANTS)
    assert len(variants) == NUM_VARIANTS

    def base_index(S, fb):
        """Index into BaseData / EvosAttacks / EggMoves (see GetSpeciesAndFormIndex)."""
        fb &= 0x3F
        for k, (vs, vf) in enumerate(variants):
            if vs == S and vf == fb:
                return NUM_SPECIES + k
        if S == C("EGG"):
            return 255
        return S - 1

    species_forms = {}
    for S in range(1, NUM_SPECIES + 1):
        if S == 0x100:
            continue
        species_forms[S] = [(1, form_label(S, 1))]
    for lst in (cosmetic, variants):
        for (S, fb) in lst:
            f = fb & 0x1F
            if all(f != x[0] for x in species_forms[S]):
                species_forms[S].append((f, form_label(S, fb)))
    for S in species_forms:
        species_forms[S].sort()

    species_out = []
    for S in range(1, NUM_SPECIES + 1):
        if S == 0x100 or S == C("EGG"):  # 0x100 is unused, EGG is not a real species
            continue
        species_out.append({
            "id": S, "name": species_names[S],
            "forms": [{"form": f, "label": l} for f, l in species_forms[S]],
        })

    # ---- moves ------------------------------------------------------------
    move_names = read_list("MoveNames", NUM_MOVES_TOTAL)
    types = ["Normal", "Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel",
             "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark", "Fairy", "???"]
    assert C("FIRE") == 9 and C("FAIRY") == 17
    cats = ["Physical", "Special", "Status"]
    moves_out = [None]
    mo = off("Moves")
    for mid in range(1, NUM_MOVES_TOTAL + 1):
        b = rom[mo + (mid - 1) * 8: mo + mid * 8]
        moves_out.append({
            "id": mid, "name": move_names[mid - 1],
            "power": b[2], "type": b[3] & 0x3F, "acc": b[4], "pp": b[5], "cat": b[7] if b[7] < 3 else 2,
        })
    assert move_names[C("THUNDERBOLT") - 1] == "Thunderbolt"

    # ---- move descriptions, effects, flags ----------------------------------------------------
    mdir = os.path.join(ROOT, "data/moves")
    move_rows = parse_move_rows(os.path.join(mdir, "moves.asm"))
    assert len(move_rows) == NUM_MOVES_TOTAL, (len(move_rows), NUM_MOVES_TOTAL)
    effect_names = {v: k for k, v in consts.items() if k.startswith("EFFECT_")}
    mdesc_path = os.path.join(ROOT, "data/moves/descriptions.asm")
    mdesc = parse_descriptions(mdesc_path)
    mlabels = table_labels(mdesc_path, "MoveDescriptions")
    assert len(mlabels) > NUM_MOVES_TOTAL, len(mlabels)

    def move_set(fname, label):
        return {C(ops[0]) for ops in parse_db_list(os.path.join(mdir, fname), label)}

    prio = {C(ops[0]): int(ops[1]) for ops in parse_db_list(os.path.join(mdir, "priorities.asm"), "MovePriorities")
            if ops[0] != "NO_MOVE"}
    flag_sets = [
        ("Critical hit tinggi", move_set("critical_hit_moves.asm", "CriticalHitMoves")),
    ]
    tag_sets = [
        ("Pukulan", move_set("punching_moves.asm", "PunchingMoves")),
        ("Tebasan", move_set("slicing_moves.asm", "SlicingMoves")),
        ("Suara", move_set("sound_moves.asm", "SoundMoves")),
        ("Angin", move_set("wind_moves.asm", "WindMoves")),
        ("Bola/peluru", move_set("bullet_moves.asm", "BulletMoves")),
        ("Bubuk", move_set("powder_moves.asm", "PowderMoves")),
        ("Pulse", move_set("launcher_moves.asm", "LauncherMoves")),
        ("Menembus Substitute", move_set("substitute_bypass_moves.asm", "SubstituteBypassMoves")),
    ]
    abnormal_contact = move_set("abnormal_contact_moves.asm", "AbnormalContactMoves")
    missing_effects = set()
    for mv in moves_out[1:]:
        mid = mv["id"]
        mconst, econst = move_rows[mid - 1]
        assert C(mconst) == mid, (mconst, mid)
        assert effect_names[rom[mo + (mid - 1) * 8 + 1]] == econst, (mconst, econst)   # ROM agrees with the source
        chance = rom[mo + (mid - 1) * 8 + 6]
        mv["desc"] = mdesc[mlabels[mid - 1]]
        if econst not in effect_text.EFFECT_TEXT and mconst not in effect_text.MOVE_TEXT:
            missing_effects.add(econst)
        eff = effect_text.render(econst, mconst, chance, mv["power"])
        if eff:
            mv["eff"] = eff
        flags = []
        if mid in prio and prio[mid]:
            flags.append("Prioritas %+d" % prio[mid])
        for label, st in flag_sets:
            if mid in st:
                flags.append(label)
        if mv["cat"] != 2 and ((mv["cat"] == 0) != (mid in abnormal_contact)):
            flags.append("Kontak")
        for label, st in tag_sets:
            if mid in st:
                flags.append(label)
        if flags:
            mv["flags"] = flags
        # coverage helpers: damage that ignores the type chart, and Hidden Power (type comes from the IVs)
        if econst in ("EFFECT_STATIC_DAMAGE", "EFFECT_LEVEL_DAMAGE", "EFFECT_SUPER_FANG", "EFFECT_COUNTER"):
            mv["fixed"] = 1
        if econst == "EFFECT_HIDDEN_POWER":
            mv["vtype"] = 1

    if missing_effects:
        print("WARNING: no Indonesian text in effect_text.py for: " + ", ".join(sorted(missing_effects)), file=sys.stderr)

    # ---- type chart (TypeMatchups: attacker, defender, multiplier; $fe starts the Foresight-only rows) ----
    mult = {C("NO_EFFECT"): 0, C("NOT_VERY_EFFECTIVE"): 0.5, C("SUPER_EFFECTIVE"): 2}
    tc, o = [], off("TypeMatchups")
    while rom[o] != 0xFF:
        if rom[o] == 0xFE:
            o += 1
            continue
        a, d, x = rom[o], rom[o + 1], rom[o + 2]
        assert a < 18 and d < 18 and x in mult, (a, d, x)
        tc.append([a, d, mult[x]])
        o += 3
    assert len(tc) > 100, len(tc)
    assert [C("FIRE"), C("GRASS"), 2] in tc and [C("ELECTRIC"), C("GROUND"), 0] in tc, "type chart looks wrong"
    # Ground -> Flying is commented out of the table ("checks airborne state instead", CheckAirborne in
    # engine/battle/effect_commands.asm): a Flying-type defender is airborne, so a normal Ground move has no effect.
    # Levitate, Air Balloon, Iron Ball, Ring Target and Gravity change that in battle; the editor models the base case.
    assert [C("GROUND"), C("FLYING"), 0] not in tc and "GROUND,    FLYING,    NO_EFFECT -- checks airborne state instead" in open(
        os.path.join(ROOT, "data/types/type_matchups.asm")).read(), "Ground vs Flying handling changed upstream"
    tc.append([C("GROUND"), C("FLYING"), 0])

    # ---- TM/HM/tutors -----------------------------------------------------
    tmhm_moves = list(rom[off("TMHMMoves"): off("TMHMMoves") + NUM_TMHM])
    nTM, nHM = C("NUM_TMS"), C("NUM_HMS")
    tmhm_out = []
    for i, mv in enumerate(tmhm_moves):
        if i < nTM:
            kind, label = "TM", "TM%02d" % (i + 1)
        elif i < nTM + nHM:
            kind, label = "HM", "HM%02d" % (i - nTM + 1)
        else:
            kind, label = "Tutor", "Tutor"
        tmhm_out.append({"idx": i, "move": mv, "kind": kind, "label": label})

    # ---- items ------------------------------------------------------------
    item_names = read_list("ItemNames", NUM_ITEMS + 1)
    ia = off("ItemAttributes")
    ATTR = C("ITEMATTR_STRUCT_LENGTH")
    pocket_names = {C("ITEM"): "Items", C("MEDICINE"): "Medicine", C("BALL"): "Balls",
                    C("TM_HM"): "TM/HM", C("BERRIES"): "Berries", C("KEY_ITEM"): "Key Items"}
    items_out = []
    for iid in range(1, NUM_ITEMS + 1):
        a = rom[ia + (iid - 1) * ATTR: ia + iid * ATTR]
        pocket = a[C("ITEMATTR_POCKET")]
        name = item_names[iid]
        if not name or name in ("?", "Cancel") or pocket not in pocket_names:
            continue
        items_out.append({"id": iid, "name": name, "pocket": pocket})
    key_names = read_list("KeyItemNames", NUM_KEY + 1)
    key_items = [{"id": i, "name": key_names[i]} for i in range(1, NUM_KEY + 1)]

    # ---- abilities / natures ---------------------------------------------
    abilities = read_ptr_names("AbilityNames", C("NUM_ABILITIES"))
    adesc_path = os.path.join(ROOT, "data/abilities/descriptions.asm")
    adesc = parse_descriptions(adesc_path)
    alabels = table_labels(adesc_path, "AbilityDescriptions")
    assert len(alabels) == len(abilities), (len(alabels), len(abilities))
    ability_desc = [adesc[l] for l in alabels]
    squash = lambda t: re.sub(r"[^a-z0-9]", "", t.lower())
    for n, l in zip(abilities, alabels):          # the table must line up with the ability ids
        if n != "---" and squash(l[:-len("Description")]) != squash(n):
            print("note: ability %r uses description label %s" % (n, l))
    nat_src = open(os.path.join(ROOT, "data/natures.asm"), encoding="utf8").read()
    natures = re.findall(r'^\.\w+:\s+db "(.+?)@"', nat_src, re.M)[:C("NUM_NATURES")]
    assert len(natures) == C("NUM_NATURES"), natures

    # ---- base data --------------------------------------------------------
    bd = off("BaseData")
    nbase = NUM_SPECIES + NUM_VARIANTS
    base_out = []
    for i in range(nbase):
        b = rom[bd + i * BASE_SIZE: bd + (i + 1) * BASE_SIZE]
        base_out.append({
            "stats": list(b[0:6]),  # hp atk def spe sat sdf
            "types": [b[6], b[7]],
            "gender": b[C("BASE_GENDER")] >> 4,
            "abilities": [b[C("BASE_ABILITY_1")], b[C("BASE_ABILITY_2")], b[C("BASE_ABILITY_3")]],
            "growth": b[C("BASE_GROWTH_RATE")],
            "tmhm": bytes(b[C("BASE_TMHM"):C("BASE_TMHM") + (NUM_TMHM + 7) // 8]).hex(),
        })

    # ---- evolutions + level-up learnsets ---------------------------------
    eb, _ = sym["EvosAttacksPointers"]
    ep = off("EvosAttacksPointers")
    EVOLVE_PARTY = C("EVOLVE_PARTY")
    two_param = {C("EVOLVE_STAT"), C("EVOLVE_HOLDING")}
    learn_out, evo_out = [], []
    for i in range(nbase):
        p = rom[ep + 2 * i] | (rom[ep + 2 * i + 1] << 8)
        o = off(eb, p)
        evos = []
        while rom[o] != 0xFF:
            t = rom[o]
            o += 1
            o += 2 if t == EVOLVE_PARTY else 1
            if t in two_param:
                o += 1
            lo, hi = rom[o], rom[o + 1]
            o += 2
            evos.append([lo | (((hi >> 5) & 1) << 8), hi & 0x3F, t])
        o += 1
        ls = []
        while rom[o] != 0xFF:
            ls.append([rom[o], rom[o + 1]])
            o += 2
        learn_out.append(ls)
        evo_out.append(evos)

    # ---- egg moves --------------------------------------------------------
    gb, _ = sym["EggSpeciesMovesPointers"]
    gp = off("EggSpeciesMovesPointers")
    egg_out = []
    for i in range(nbase):
        p = rom[gp + 2 * i] | (rom[gp + 2 * i + 1] << 8)
        o = off(gb, p) + 2  # skip the leading `dp BASESPECIES, FORM`
        mv = []
        while rom[o] != 0xFF:
            mv.append(rom[o])
            o += 1
        egg_out.append(mv)

    # ---- growth rates -----------------------------------------------------
    gr = off("GrowthRates")
    growth = []
    for r in range(C("NUM_GROWTH_RATES")):
        b = rom[gr + r * 4: gr + r * 4 + 4]
        c = b[1] & 0x7F
        if b[1] & 0x80:
            c = -c
        growth.append({"a": b[0] >> 4, "b": b[0] & 0xF, "c": c, "d": b[2], "e": b[3]})

    # ---- layout (SRAM file offsets) --------------------------------------
    def sram(label):
        bank, addr = sym[label]
        return bank * 0x2000 + addr - 0xA000

    def wram(label):
        return sym[label][1]

    layout = {
        "saveSize": 0x8000,
        "sSaveVersion": sram("sSaveVersion"),
        "sOptions": sram("sOptions"),
        "sCheckValue1": sram("sCheckValue1"), "sCheckValue2": sram("sCheckValue2"),
        "sBackupCheckValue1": sram("sBackupCheckValue1"), "sBackupCheckValue2": sram("sBackupCheckValue2"),
        "sGameData": sram("sGameData"), "sGameDataEnd": sram("sGameDataEnd"),
        "sPlayerData": sram("sPlayerData"), "sPokemonData": sram("sPokemonData"),
        "sChecksum": sram("sChecksum"),
        "sBackupGameData": sram("sBackupGameData"), "sBackupGameDataEnd": sram("sBackupGameDataEnd"),
        "sBackupPlayerData": sram("sBackupPlayerData"), "sBackupPokemonData": sram("sBackupPokemonData"),
        "sBackupChecksum": sram("sBackupChecksum"),
        "sNewBox1": sram("sNewBox1"), "sBackupNewBox1": sram("sBackupNewBox1"),
        "wPlayerData": wram("wPlayerData"), "wPokemonData": wram("wPokemonData"),
        "sBackupOptions": sram("sBackupOptions"),
        "wOptions": wram("wOptions"), "wInitialOptions": wram("wInitialOptions"),
        "wInitialOptions2": wram("wInitialOptions2"),
        "wPlayerID": wram("wPlayerID"), "wPlayerName": wram("wPlayerName"),
        "wPartyCount": wram("wPartyCount"), "wPartyMons": wram("wPartyMons"),
        "wPartyMonOTs": wram("wPartyMonOTs"), "wPartyMonNicknames": wram("wPartyMonNicknames"),
        "wTMsHMs": wram("wTMsHMs"), "wKeyItems": wram("wKeyItems"),
        "wNumItems": wram("wNumItems"), "wNumMedicine": wram("wNumMedicine"),
        "wNumBalls": wram("wNumBalls"), "wNumBerries": wram("wNumBerries"),
        "wNumPCItems": wram("wNumPCItems"),
        "wPokedexCaught": wram("wPokedexCaught"), "wPokedexSeen": wram("wPokedexSeen"),
        "wMoney": wram("wMoney"),
        "pokedb": {},
    }
    for name in ("1A", "1B", "1C", "2A", "2B", "2C"):
        layout["pokedb"][name] = sram("sBoxMons" + name)

    # the options a new game starts with (DefaultOptions is laid out from wOptions3)
    dflt = off("DefaultOptions")
    default_options = [rom[dflt + wram("wInitialOptions") - wram("wOptions3")],
                       rom[dflt + wram("wInitialOptions2") - wram("wOptions3")]]

    consts_out = {k: C(k) for k in (
        "NUM_SPECIES", "NUM_NATURES", "NUM_MOVES", "MAX_LEVEL", "MIN_LEVEL", "PARTY_LENGTH",
        "MONS_PER_BOX", "MONDB_ENTRIES_A", "MONDB_ENTRIES_B", "MONDB_ENTRIES_C", "NUM_BOXES",
        "MAX_ITEMS", "MAX_MEDICINE", "MAX_BALLS", "MAX_BERRIES", "MAX_PC_ITEMS", "MAX_ITEM_STACK",
        "NUM_KEY_ITEMS", "NUM_TMS", "NUM_HMS", "NUM_TM_HM_TUTOR", "NUM_UNIQUE_POKEMON",
        "PARTYMON_STRUCT_LENGTH", "SAVEMON_STRUCT_LENGTH", "PLAYER_NAME_LENGTH", "MON_NAME_LENGTH",
        "BOX_NAME_LENGTH", "NUM_ABILITIES", "STAT_MIN_HP", "STAT_MIN_NORMAL", "EGG", "MODERN_EV_LIMIT",
        "MODERN_MAX_EV", "HYPER_LEVEL_REQ", "SAVE_CHECK_VALUE_1", "SAVE_CHECK_VALUE_1_OLD", "SAVE_CHECK_VALUE_2",
        "SAVE_VERSION", "BASE_HAPPINESS", "MAX_RETURN_HAPPINESS", "MAX_MONEY",
        "PP_UP_MASK", "PP_MASK", "POKERUS_CURED", "SPECIAL_TYPES", "FAIRY",
        "NATURES_OPT", "ABILITIES_OPT", "COLOR_VARY_OPT", "PERFECT_IVS_OPT", "TRADED_AS_OT_OPT", "AFFECTION_OPT",
        "SCALED_EXP_OPT", "PSS_OPT", "NO_EXP_OPT", "RTC_OPT", "EVOLVE_IN_BATTLE_OPT", "RESET_INIT_OPTS", "EV_OPTMASK",
        "EVS_OPT_DISABLED", "EVS_OPT_CLASSIC", "EVS_OPT_MODERN", "NO_RTC_SPEEDUP")}

    # full char table for names (both directions are built client side)
    chars = {}
    txt = open(os.path.join(ROOT, "constants/charmap.asm"), encoding="utf8").read().split("newcharmap compressing")[0]
    for m in re.finditer(r'charmap "(.)",\s+\$([0-9a-fA-F]+)', txt):
        chars[int(m.group(2), 16)] = m.group(1)

    out = {
        "version": ver,
        "consts": consts_out,
        "layout": layout,
        "species": species_out,
        "variants": [[s, f] for s, f in variants],
        "types": types, "categories": cats, "typeChart": tc, "defaultOptions": default_options,
        "moves": moves_out[1:],
        "tmhm": tmhm_out,
        "items": items_out,
        "keyItems": key_items,
        "pockets": {str(k): v for k, v in pocket_names.items()},
        "pocketIds": {"items": C("ITEM"), "medicine": C("MEDICINE"), "balls": C("BALL"),
                      "tmhm": C("TM_HM"), "berries": C("BERRIES"), "key": C("KEY_ITEM")},
        "abilities": abilities,
        "abilityDesc": ability_desc,
        "natures": natures,
        "base": base_out,
        "learn": learn_out,
        "evo": evo_out,
        "egg": egg_out,
        "growth": growth,
        "chars": {str(k): v for k, v in chars.items()},
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("wrote %s (%d bytes): %d species, %d moves, %d items, %d base entries"
          % (args.out, os.path.getsize(args.out), len(species_out), len(moves_out) - 1,
             len(items_out), nbase))


if __name__ == "__main__":
    main()
