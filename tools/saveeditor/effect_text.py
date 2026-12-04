# -*- coding: utf-8 -*-
"""Human readable (Indonesian) explanations of the move effects of Polished Crystal.

The in-game move descriptions are two short lines; this table spells out what the battle engine
(data/moves/effects.asm + engine/battle/**) really does for every EFFECT_* used by data/moves/moves.asm.
Every entry was checked against the effect script / battle command, not only against the description.

A text starting with "%" is a secondary effect that triggers with the move's effect chance:
    "%membakar target."  ->  "Peluang 10% membakar target."   (chance < 100)
                         ->  "Membakar target."                (chance 100)
Other placeholders: {p} = the move's power (fixed-damage moves).

MOVE_TEXT overrides EFFECT_TEXT for single moves that share an effect with different behaviour.
"""

EFFECT_TEXT = {
    # ---- plain / modified damage ------------------------------------------------------------
    "EFFECT_NORMAL_HIT": "",
    "EFFECT_PRIORITY_HIT": "",
    "EFFECT_PSYSTRIKE": "Move special, tetapi damage dihitung dari Defense target (bukan Sp. Def).",
    "EFFECT_ALWAYS_HIT": "Tidak pernah meleset.",
    "EFFECT_LEECH_HIT": "Memulihkan HP pengguna sebesar 1/2 damage yang diberikan.",
    "EFFECT_DOUBLE_HIT": "Menyerang 2 kali berturut-turut.",
    "EFFECT_MULTI_HIT": "Menyerang 2–5 kali berturut-turut.",
    "EFFECT_RECOIL_HIT": "Pengguna terkena recoil 1/4 dari damage yang diberikan (tidak ada recoil dengan ability Rock Head / Magic Guard).",
    "EFFECT_STATIC_DAMAGE": "Selalu memberi damage tetap {p} HP.",
    "EFFECT_LEVEL_DAMAGE": "Damage tetap sebesar level pengguna.",
    "EFFECT_SUPER_FANG": "Memotong HP target saat ini menjadi setengahnya.",
    "EFFECT_LOW_KICK": "Damage bergantung pada berat target (makin berat makin kuat).",
    "EFFECT_GYRO_BALL": "Makin lambat pengguna dibanding target, makin besar damage.",
    "EFFECT_RETURN": "Kekuatan naik seiring tingkat kedekatan (friendship) dengan trainer.",
    "EFFECT_REVERSAL": "Makin sedikit HP pengguna, makin besar damage.",
    "EFFECT_MAGNITUDE": "Kekuatan acak (Magnitude 4–10, power 10–150). Damage ganda terhadap target yang sedang di bawah tanah.",
    "EFFECT_HIDDEN_POWER": "Tipe move ditentukan oleh IV pengguna.",
    "EFFECT_FALSE_SWIPE": "Selalu menyisakan target dengan minimal 1 HP.",
    "EFFECT_EARTHQUAKE": "Damage ganda terhadap target yang sedang di bawah tanah (Dig).",
    "EFFECT_GUST": "Damage ganda terhadap target yang sedang terbang (Fly).",
    "EFFECT_CONDITIONAL_BOOST": "Damage naik jika syarat tertentu terpenuhi.",
    "EFFECT_COUNTER": "Membalas serangan fisik terakhir dengan damage 2 kali lipat.",
    "EFFECT_SUCKER_PUNCH": "Bergerak lebih dulu, tetapi gagal jika target tidak memilih move serangan.",
    "EFFECT_PURSUIT": "Jika target sedang ganti Pokémon, diserang sebelum ia keluar dengan damage ganda.",
    "EFFECT_PAY_DAY": "Menebar koin; uangnya didapat setelah battle.",
    "EFFECT_DREAM_EATER": "Hanya mempan pada target yang sedang tidur; memulihkan HP pengguna sebesar 1/2 damage.",
    "EFFECT_EXPLOSION": "Pengguna langsung pingsan setelah menyerang.",
    "EFFECT_JUMP_KICK": "Jika meleset, pengguna terluka (crash damage).",
    "EFFECT_KNOCK_OFF": "Menjatuhkan item yang dipegang target. Damage ×1,5 jika target bisa kehilangan item.",
    "EFFECT_BUG_BITE": "Memakan Berry yang dipegang target dan mendapatkan efeknya.",
    "EFFECT_THIEF": "Mencuri item target jika pengguna sedang tidak memegang item.",
    "EFFECT_BRICK_BREAK": "Menghancurkan Reflect dan Light Screen di sisi target.",
    "EFFECT_RAPID_SPIN": "Menaikkan Speed pengguna 1 tingkat dan melepas Leech Seed, Spikes, Toxic Spikes serta jeratan (Wrap dll.) dari sisi pengguna.",
    "EFFECT_SWITCH_HIT": "Pengguna ganti Pokémon setelah menyerang.",
    "EFFECT_TRAP": "Menjerat target selama 2–5 giliran dan memberi damage tiap giliran.",
    "EFFECT_RAGE": "Selama Rage aktif, Attack pengguna naik tiap kali ia terkena serangan.",
    "EFFECT_RAMPAGE": "Menyerang 2–3 giliran berturut-turut, lalu pengguna menjadi bingung (confused).",
    "EFFECT_ROLLOUT": "Menyerang 5 giliran berturut-turut dengan kekuatan yang naik tiap giliran.",
    "EFFECT_FLY": "Giliran pertama bersiap (tidak terkena sebagian besar serangan), giliran kedua menyerang.",
    "EFFECT_SOLAR_BEAM": "Mengumpulkan tenaga di giliran pertama, menyerang di giliran kedua. Tanpa pengisian saat cuaca terik (sun).",
    "EFFECT_HYPER_BEAM": "Pengguna harus istirahat (recharge) di giliran berikutnya.",
    "EFFECT_FUTURE_SIGHT": "Serangan baru mengenai target 3 giliran kemudian.",
    # ---- secondary effects of damaging moves ---------------------------------------------------
    "EFFECT_FLINCH_HIT": "%membuat target flinch (gagal bergerak jika pengguna bergerak lebih dulu).",
    "EFFECT_POISON_HIT": "%meracuni (poison) target.",
    "EFFECT_BURN_HIT": "%membakar (burn) target.",
    "EFFECT_PARALYZE_HIT": "%melumpuhkan (paralyze) target.",
    "EFFECT_FREEZE_HIT": "%membekukan (freeze) target.",
    "EFFECT_CONFUSE_HIT": "%membuat target bingung (confused).",
    "EFFECT_SACRED_FIRE": "%membakar (burn) target.",
    "EFFECT_TRI_ATTACK": "%membakar, melumpuhkan, atau membekukan target (salah satu, acak).",
    "EFFECT_THUNDER": "%melumpuhkan (paralyze) target. Tidak pernah meleset saat hujan, akurasi turun jadi 50% saat cuaca terik.",
    "EFFECT_STOMP": "%membuat target flinch. Damage ganda terhadap target yang memakai Minimize.",
    "EFFECT_BODY_SLAM": "%melumpuhkan (paralyze) target. Damage ganda terhadap target yang memakai Minimize.",
    "EFFECT_FLARE_BLITZ": "%membakar (burn) target. Pengguna terkena recoil 1/3 dari damage (tidak ada recoil dengan Rock Head / Magic Guard).",
    "EFFECT_ATTACK_UP_HIT": "%menaikkan Attack pengguna 1 tingkat.",
    "EFFECT_DEFENSE_UP_HIT": "%menaikkan Defense pengguna 1 tingkat.",
    "EFFECT_SPEED_UP_HIT": "%menaikkan Speed pengguna 1 tingkat.",
    "EFFECT_ALL_UP_HIT": "%menaikkan semua stat pengguna (Attack, Defense, Speed, Sp. Atk, Sp. Def) masing-masing 1 tingkat.",
    "EFFECT_ATTACK_DOWN_HIT": "%menurunkan Attack target 1 tingkat.",
    "EFFECT_DEFENSE_DOWN_HIT": "%menurunkan Defense target 1 tingkat.",
    "EFFECT_SPEED_DOWN_HIT": "%menurunkan Speed target 1 tingkat.",
    "EFFECT_SP_ATK_DOWN_HIT": "%menurunkan Sp. Atk target 1 tingkat.",
    "EFFECT_SP_DEF_DOWN_HIT": "%menurunkan Sp. Def target 1 tingkat.",
    "EFFECT_ACCURACY_DOWN_HIT": "%menurunkan akurasi target 1 tingkat.",
    "EFFECT_CLOSE_COMBAT": "Setelah menyerang, Defense dan Sp. Def pengguna turun masing-masing 1 tingkat.",
    # ---- status moves: target -----------------------------------------------------------------
    "EFFECT_POISON": "Meracuni (poison) target.",
    "EFFECT_TOXIC": "Meracuni parah (badly poisoned) target; damage racun naik tiap giliran.",
    "EFFECT_BURN": "Membakar (burn) target.",
    "EFFECT_PARALYZE": "Melumpuhkan (paralyze) target.",
    "EFFECT_SLEEP": "Membuat target tertidur.",
    "EFFECT_CONFUSE": "Membuat target bingung (confused).",
    "EFFECT_ATTRACT": "Membuat target lawan jenis jatuh cinta (infatuated); ia bisa gagal menyerang.",
    "EFFECT_SWAGGER": "Menaikkan Attack target 2 tingkat dan membuatnya bingung (confused).",
    "EFFECT_ATTACK_DOWN": "Menurunkan Attack target 1 tingkat.",
    "EFFECT_ATTACK_DOWN_2": "Menurunkan Attack target 2 tingkat.",
    "EFFECT_DEFENSE_DOWN": "Menurunkan Defense target 1 tingkat.",
    "EFFECT_DEFENSE_DOWN_2": "Menurunkan Defense target 2 tingkat.",
    "EFFECT_SPEED_DOWN_2": "Menurunkan Speed target 2 tingkat.",
    "EFFECT_ACCURACY_DOWN": "Menurunkan akurasi target 1 tingkat.",
    "EFFECT_LEECH_SEED": "Menanam benih yang menyedot HP target tiap giliran untuk pengguna. Tipe Grass kebal.",
    "EFFECT_DISABLE": "Menonaktifkan move terakhir target selama beberapa giliran.",
    "EFFECT_ENCORE": "Memaksa target mengulang move terakhirnya selama beberapa giliran.",
    "EFFECT_MEAN_LOOK": "Mencegah target kabur atau ganti Pokémon.",
    "EFFECT_FORESIGHT": "Menghapus kenaikan evasion target dan membuat move Normal/Fighting bisa mengenai tipe Ghost.",
    "EFFECT_ROAR": "Memaksa target ganti Pokémon; mengakhiri battle liar.",
    "EFFECT_TRICK": "Menukar item yang dipegang pengguna dengan milik target.",
    "EFFECT_SKILL_SWAP": "Menukar ability pengguna dengan ability target.",
    "EFFECT_PAIN_SPLIT": "Merata-ratakan HP pengguna dan target.",
    "EFFECT_DESTINY_BOND": "Jika pengguna pingsan karena serangan target, target ikut pingsan.",
    "EFFECT_PERISH_SONG": "Semua Pokémon di lapangan pingsan setelah 3 giliran kecuali diganti.",
    "EFFECT_TRANSFORM": "Pengguna berubah menjadi target.",
    # ---- status moves: user / field -----------------------------------------------------------
    "EFFECT_ATTACK_UP_2": "Menaikkan Attack pengguna 2 tingkat.",
    "EFFECT_DEFENSE_UP_2": "Menaikkan Defense pengguna 2 tingkat.",
    "EFFECT_SPEED_UP_2": "Menaikkan Speed pengguna 2 tingkat.",
    "EFFECT_SP_ATK_UP_2": "Menaikkan Sp. Atk pengguna 2 tingkat.",
    "EFFECT_SP_DEF_UP_2": "Menaikkan Sp. Def pengguna 2 tingkat.",
    "EFFECT_EVASION_UP": "Menaikkan evasion pengguna 1 tingkat.",
    "EFFECT_MINIMIZE": "Menaikkan evasion pengguna 2 tingkat; pengguna jadi menerima damage ganda dari Stomp dan Body Slam.",
    "EFFECT_BULK_UP": "Menaikkan Attack dan Defense pengguna masing-masing 1 tingkat.",
    "EFFECT_CALM_MIND": "Menaikkan Sp. Atk dan Sp. Def pengguna masing-masing 1 tingkat.",
    "EFFECT_DRAGON_DANCE": "Menaikkan Attack dan Speed pengguna masing-masing 1 tingkat.",
    "EFFECT_HONE_CLAWS": "Menaikkan Attack dan akurasi pengguna masing-masing 1 tingkat.",
    "EFFECT_GROWTH": "Menaikkan Attack dan Sp. Atk pengguna 1 tingkat (2 tingkat saat cuaca terik).",
    "EFFECT_SHELL_SMASH": "Menurunkan Defense dan Sp. Def pengguna 1 tingkat, menaikkan Attack, Sp. Atk dan Speed masing-masing 2 tingkat.",
    "EFFECT_DEFENSE_CURL": "Menaikkan Defense pengguna 1 tingkat dan menguatkan Rollout.",
    "EFFECT_FOCUS_ENERGY": "Menaikkan peluang critical hit pengguna.",
    "EFFECT_BELLY_DRUM": "Mengorbankan 1/2 HP maksimum pengguna untuk menaikkan Attack ke maksimum.",
    "EFFECT_CURSE": "Tipe Ghost: mengorbankan 1/2 HP maksimum untuk mengutuk target. Tipe lain: Attack dan Defense naik, Speed turun 1 tingkat.",
    "EFFECT_HEAL": "Memulihkan 1/2 HP maksimum pengguna.",
    "EFFECT_ROOST": "Memulihkan 1/2 HP maksimum pengguna; tipe Flying pengguna hilang sementara di giliran itu.",
    "EFFECT_HEALING_LIGHT": "Memulihkan HP pengguna; jumlahnya bergantung pada cuaca.",
    "EFFECT_HEAL_BELL": "Menyembuhkan status buruk seluruh Pokémon di party pengguna.",
    "EFFECT_HAZE": "Mengembalikan semua perubahan stat kedua pihak ke normal.",
    "EFFECT_REFLECT": "Mengurangi damage fisik yang diterima sisi pengguna selama 5 giliran.",
    "EFFECT_LIGHT_SCREEN": "Mengurangi damage special yang diterima sisi pengguna selama 5 giliran.",
    "EFFECT_SAFEGUARD": "Melindungi sisi pengguna dari status buruk selama 5 giliran.",
    "EFFECT_PROTECT": "Menahan semua serangan di giliran itu; makin sering dipakai berturut-turut, makin besar peluang gagal.",
    "EFFECT_ENDURE": "Bertahan dengan minimal 1 HP dari serangan apa pun di giliran itu; bisa gagal jika dipakai berturut-turut.",
    "EFFECT_SUBSTITUTE": "Mengorbankan 1/4 HP maksimum untuk membuat boneka pengganti.",
    "EFFECT_BATON_PASS": "Pengguna ganti Pokémon dan mewariskan perubahan stat serta sebagian efek ke penggantinya.",
    "EFFECT_SPIKES": "Menebar Spikes di sisi target; Pokémon non-Flying yang masuk terkena damage.",
    "EFFECT_TOXIC_SPIKES": "Menebar Toxic Spikes di sisi target; Pokémon non-Flying yang masuk keracunan.",
    "EFFECT_CONVERSION": "Mengubah tipe pengguna menjadi tipe salah satu movenya.",
    "EFFECT_SKETCH": "Menyalin move terakhir target secara permanen.",
    "EFFECT_METRONOME": "Memakai move acak.",
    "EFFECT_SLEEP_TALK": "Memakai salah satu movenya secara acak saat pengguna sedang tidur.",
    "EFFECT_TELEPORT": "Kabur dari battle liar.",
    "EFFECT_SPLASH": "Tidak berefek apa pun.",
    "EFFECT_TRICK_ROOM": "Selama 5 giliran, Pokémon yang lebih lambat bergerak lebih dulu.",
    "EFFECT_RAIN_DANCE": "Memanggil hujan selama 5 giliran; move Water menguat.",
    "EFFECT_SUNNY_DAY": "Memanggil cuaca terik selama 5 giliran; move Fire menguat.",
    "EFFECT_SANDSTORM": "Memulai badai pasir selama 5 giliran; Pokémon selain Rock/Ground/Steel terkena damage tiap giliran.",
    "EFFECT_HAIL": "Memulai hujan es selama 5 giliran; Pokémon selain Ice terkena damage tiap giliran.",
}

# Per-move overrides (constant names from constants/move_constants.asm).
MOVE_TEXT = {
    "DRAINING_KISS": "Memulihkan HP pengguna sebesar 3/4 damage yang diberikan.",
    "DOUBLE_EDGE": "Pengguna terkena recoil 1/3 dari damage yang diberikan (tidak ada recoil dengan Rock Head / Magic Guard).",
    "STRUGGLE": "Dipakai otomatis saat semua PP habis. Pengguna terkena recoil 1/4 HP maksimumnya.",
    "MIRROR_COAT": "Membalas serangan special terakhir dengan damage 2 kali lipat.",
    "FLY": "Giliran pertama terbang ke udara (tidak terkena sebagian besar serangan), giliran kedua menyerang.",
    "DIG": "Giliran pertama menggali ke bawah tanah (tidak terkena sebagian besar serangan), giliran kedua menyerang.",
    "REST": "Pengguna tertidur 2 giliran, HP pulih penuh dan statusnya sembuh.",
    "ACROBATICS": "Damage ganda jika pengguna tidak memegang item.",
    "HEX": "Damage ganda jika target memiliki status buruk.",
    "AVALANCHE": "Damage ganda jika pengguna sudah terkena serangan dari target di giliran itu.",
    "VENOSHOCK": "Damage ganda jika target sedang keracunan.",
    "FACADE": "Damage ganda jika pengguna sedang burn, poison, atau paralyze.",
}


def render(effect_name, move_const, chance, power):
    """The final effect text for a move ('' when there is nothing to tell)."""
    t = MOVE_TEXT.get(move_const)
    if t is None:
        t = EFFECT_TEXT.get(effect_name)
    if t is None:      # unknown future effect: fall back to a readable constant name
        return effect_name[len("EFFECT_"):].replace("_", " ").capitalize() + "."
    if t.startswith("%"):
        pred = t[1:]
        if chance >= 100:
            t = pred[0].upper() + pred[1:]
        else:
            t = "Peluang %d%% %s" % (chance, pred)
    return t.replace("{p}", str(power))
