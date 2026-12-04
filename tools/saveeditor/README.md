# Polished Crystal Save Editor

Editor save (`.sav`) untuk Polished Crystal, satu file HTML yang jalan offline di browser.

**Pakai langsung:** buka `saveeditor.html` di browser, lalu "Buka save (.sav)". Semua proses terjadi
di browser; file save tidak dikirim ke mana pun. Backup save asli dulu.

## Fitur

| Area | Isi |
|---|---|
| Party & PC Box | Edit 6 slot party dan 20 box × 20 slot. Tambah, hapus, salin lalu tempel Pokémon, ganti nama box. |
| Dasar | Spesies, form, nickname, level (exp ikut otomatis), exp, item yang dipegang, OT, ID trainer, egg. |
| Nature, gender, ability, shiny | Dipilih lewat kontrol biasa. Gender dikunci untuk spesies dengan rasio tetap atau tanpa gender. Di bawah pilihan ability tampil kotak **Fungsi ability**: deskripsi ability yang dipilih, persis teks di dalam game, dan ikut berganti saat slot ability diubah. |
| PID | PID dibuat otomatis dari kombinasi nature + gender + ability + shiny + egg + form. PID hex manual juga bisa diketik dan diurai balik ke kombinasinya. |
| IV & EV | IV 0–15 per stat, EV mengikuti mode di save (modern: 252 per stat, total 510; klasik: 255 per stat), Hyper Training, stat akhir dihitung langsung dengan rumus game. |
| Move | 4 slot, PP Up, dan picker dengan tab **Bisa dipelajari / Level-up / TM-HM / Tutor / Egg / Pre-evo / Semua move**, pencarian, tipe, kategori, power, akurasi, PP, dan badge sumbernya (mis. `Lv 48`, `TM35`, `Tutor`, `Egg move`, `Pre-evo: Cyndaquil Lv 40`). Move di luar daftar legal ditandai. Tiap baris di picker menampilkan deskripsi move di game, **efek**-nya (mis. "Peluang 10% membakar (burn) target") dan tag khusus (prioritas, critical hit tinggi, kontak, pukulan, suara, tebasan, angin, bola, bubuk, pulse, menembus Substitute). Pencarian juga mencari di teks efek (mis. `membakar`, `flinch`). Move yang sudah dipilih menampilkan kartu detail yang sama di bawah slotnya. |
| Type coverage | Tepat di bawah bagian Move: ringkasan serangan terbaik dari moveset terhadap tiap tipe lawan, dikelompokkan **Super effective (2×) / Netral (1×) / Not very effective (½×)** dan **Tidak berefek (0×)** bila ada, lengkap dengan move mana yang menjangkaunya. "Rincian per move" membuka tabel semua move × 18 tipe. Tabel tipe dibaca dari `TypeMatchups` di ROM (ditambah Ground → Flying, yang di game ditentukan lewat status melayang). Hidden Power dihitung dengan tipe dari IV Pokémon itu dan ikut berubah saat IV diedit; move status dan move damage tetap (Seismic Toss, Counter, dst.) dilewati. Hanya berdasarkan tipe move: ability, item, dan STAB tidak diperhitungkan. |
| Opsi gameplay | Panel di paling atas (lipat/buka) berisi semua opsi layar New Game: Nature, Ability, split fisik/spesial, perolehan EV (mati/klasik/modern), perolehan Exp (lama/baru/mati), bonus keakraban, real-time clock, IV sempurna, Pokémon tukaran patuh, evolusi saat battle, variasi warna, plus penanda **Tampilkan layar opsi awal saat Continue**. Tombol "Bawaan game baru" memakai nilai `DefaultOptions` dari ROM. Perubahan langsung berlaku di editor (stat, batas EV, kategori move, catatan ability) dan ditulis ke salinan utama dan cadangan (`sOptions`, `sBackupOptions`) saat diunduh. Bit lain di byte opsi dipertahankan. |
| Pokérus | Tidak ada, terinfeksi (strain 1–4 dan sisa hari), atau sembuh. |
| Tas | Items, Medicine, Balls, Berries, PC Items (jumlah dan kapasitas), TM/HM, Key Items, uang. |
| Konverter v10 → v11 | Save versi 10 dikonversi otomatis saat dibuka, supaya game versi 11 (layar "Game version: 00011 / Save version: 00010") bisa Continue. Lihat bagian di bawah. |
| Simpan | Checksum utama dan cadangan dihitung ulang. Bagian yang tidak Anda ubah tetap sama persis dengan file asli, byte per byte. |

## Cara pakai singkat

1. Buka `saveeditor.html`. Anda melihat save contoh untuk mencoba.
2. "Buka save (.sav)" lalu pilih file save (32 KB; footer RTC dari emulator dibiarkan utuh).
3. Edit di tab Party, PC Box, atau Tas.
4. "Unduh save". File baru bernama `<nama>-edit.sav`. Di dalam Claude artifact file dikirim sebagai `.zip` berisi `.sav` karena `.sav` tidak boleh diunduh langsung di sana.
5. Muat di emulator lewat Continue.

Saat diunduh, Pokémon yang Anda ubah dipulihkan ke HP dan PP penuh. Party, tas, dan Pokémon di PC yang tidak Anda sentuh tidak ditulis ulang.

## Konverter save v10 → v11

Game versi 3.3.0 (master, versi save 11) menolak save versi 10 dengan layar *"Your save file does not match the
game version of this ROM"* dan berhenti di sana. Editor ini mengonversinya sendiri begitu file dibuka:

1. "Buka save (.sav)" dengan save v10 Anda. Banner hijau muncul dan hasil konversi sudah ada di editor.
2. Edit kalau perlu, lalu "Unduh save". Nama file hasil berakhiran `-v11.sav`; file asli tidak diubah.
3. Muat di emulator lewat Continue. **Setelah Continue, keluar dari Pokémon Center lantai 2 dulu sebelum
   berinteraksi dengan apa pun.** Game menampilkan pemberitahuan save sudah di-patch.

Syarat save: versi 10 (rilis 3.2.x), disimpan di **lantai 2 Pokémon Center dekat tangga**, checksum utama dan
cadangan valid. Kalau syarat tidak terpenuhi, banner merah menjelaskan alasannya dan tidak ada yang diubah. Save
versi 9 atau lebih lama harus dinaikkan dulu ke v10 dengan [Polished Save Patcher](https://fellowship-of-the-roms.github.io/polished-save-patcher/).
Baris `node tools/saveeditor/migrate_cli.js lama.sav baru.sav` melakukan hal yang sama dari terminal.

`migrate.js` adalah port baris per baris dari langkah v10 → v11 di
[polished-save-patcher](https://github.com/fellowship-of-the-roms/polished-save-patcher) (MIT, © 2026 vulcandth; teks lisensinya ada di `LICENSE-polished-save-patcher`),
termasuk catatan audit [`docs/v3.3.0-save-audit.md`](https://github.com/fellowship-of-the-roms/polished-save-patcher/blob/main/docs/v3.3.0-save-audit.md).
Yang diubah: indeks Pokédex dan titik Fly (Orange Arbok dan gerbang Liga disisipkan), bentuk Arbok trainer
(form 3–5 menjadi 4–6) di party, Day Care, roamer, grotto, PC, dan Hall of Fame, ID map dan warp tangga Pokémon
Center, flag event (yang dicadangkan dikosongkan, progres Eusine disimpulkan), scene cerita, indeks Battle Facility,
cuaca/palet, opsi, dan permintaan bangun-ulang map saat Continue. Tim, tas, uang, dan kemajuan cerita dipertahankan.

**Bagaimana ini diuji.** Hasilnya dibandingkan byte per byte dengan CLI C++ resmi pada ribuan save v10 acak
(`verify_migrate_vs_cli.py`), dan dijalankan di ROM master lewat emulator (`verify_continue_in_emulator.py`):
save v10 mentah berhenti di layar versi, hasil konversi memuat Pokémon Center 2F.
Kode tabel (label RAM, tabel map, warp) dibuat dengan `gen_migrate_data.py` dari repositori patcher dan dicocokkan
dengan build ROM: 23.378 label WRAM/SRAM sama persis dengan `version11.sym` milik patcher.

## Membangun ulang

Semua data game (spesies, move, item, learnset, TM/tutor, egg move, evolusi, offset save) dibaca dari ROM
hasil build, jadi tidak ada angka yang disalin tangan.

```sh
make                                                   # butuh rgbds >= 1.0, menghasilkan polishedcrystal-<versi>.gbc dan .sym
python3 tools/saveeditor/extract_data.py [--rgbds DIR] # -> tools/saveeditor/data.json
python3 tools/saveeditor/build.py                      # -> tools/saveeditor/saveeditor.html
python3 tools/saveeditor/build.py --artifact DIR       # fragmen halaman + data.json untuk di-host (data diambil lewat fetch)
```

Deskripsi ability dan move dibaca dari `data/abilities/descriptions.asm` dan `data/moves/descriptions.asm` (ROM
menyimpannya terkompres, jadi sumbernya dipakai langsung; blok `if DEF(FAITHFUL)` diselesaikan untuk build biasa),
sedangkan prioritas, critical hit, kontak, dan tag lain dibaca dari daftar di `data/moves/*.asm`. Penjelasan efek
ditulis di `effect_text.py` (satu entri per `EFFECT_*`, dicocokkan dengan skrip efek di `data/moves/effects.asm` dan
perintah battle di `engine/battle`); `extract_data.py` memberi peringatan kalau ada efek baru yang belum punya teks.

`data.json`, `migrate_data.json` dan `saveeditor.html` ikut di-commit supaya editor bisa dipakai tanpa build.
Jalankan ulang langkah di atas setiap kali data game atau tata letak save berubah (mis. versi baru). Tabel
konverter dibuat dari repositori patcher dan diperiksa terhadap `.sym` build Anda; berhenti dengan galat kalau
tata letak berbeda:

```sh
git clone --depth 1 https://github.com/fellowship-of-the-roms/polished-save-patcher /path/to/patcher
python3 tools/saveeditor/gen_migrate_data.py /path/to/patcher --game-sym polishedcrystal-<versi>.sym   # -> migrate_data.json
```

## Pengujian

```sh
node tools/saveeditor/test_core.js        # 27 unit test: format struct, checksum, PID, legalitas move, bag, boxes, zip, opsi game baru, tabel tipe, coverage
node tools/saveeditor/test_migrate.js     # 17 unit test konverter v10 → v11: Arbok, event, Pokédex, map, opsi, penolakan
node tools/saveeditor/test_ui.js          # UI di Chromium headless (butuh `playwright`): edit, unduh, baca ulang, konversi otomatis, type coverage, panel opsi

pip install pyboy
python3 tools/saveeditor/verify_in_emulator.py        # 80 entri box buatan core.js dibaca DecodeTempMon milik game
python3 tools/saveeditor/verify_save_in_emulator.py   # save utuh: checksum, party, tas, 400 box mon lewat rutin load/flush milik game
python3 tools/saveeditor/verify_save_in_emulator.py --save file.sav   # cek checksum dan party save sungguhan
```

Dua skrip terakhir menjalankan ROM hasil build di emulator PyBoy tanpa layar dan memanggil rutin game
sendiri, jadi yang dibandingkan adalah hasil kode game, bukan tafsiran kami.

Untuk konverter ada dua pemeriksaan tambahan:

```sh
# 1. bandingkan dengan CLI resmi, byte per byte, pada save v10 acak (butuh checkout patcher dengan CLI-nya: make CLI_VERSION=1)
python3 tools/saveeditor/verify_migrate_vs_cli.py --patcher /path/to/patcher --n 1500 --seed 1

# 2. tekan Continue di ROM sungguhan dengan save lama dan hasil konversinya (pip install pyboy pillow)
python3 tools/saveeditor/verify_continue_in_emulator.py --rom polishedcrystal-3.2.3.gbc \
    --save lama-v10.sav --save baru-v11.sav [--shots DIR] [--clear-initial-options]
```

Skrip yang sama membuktikan opsi gameplay hasil editor: setelah Continue ia membaca `wInitialOptions` dan
`wInitialOptions2` dari WRAM, dan `--expect-options A,B` menggagalkan pemeriksaan bila game memuat nilai lain
(save dengan penanda "layar opsi awal" membuka layar opsi asli di game saat Continue).

## Format yang ditulis

- Save SRAM 32 KB (MBC3). Salinan utama dan cadangan (`sBackup*`) selalu ditulis bersamaan; game memuat cadangan ke salinan aktif.
- Versi save di `sSaveVersion` disimpan **big endian** (byte tinggi dulu): v10 = `00 0A`, v11 = `00 0B`.
- Checksum: jumlah byte 16 bit di `sChecksum` / `sBackupChecksum`.
- Party: struct 48 byte, OT 8 byte + 3 byte tambahan (byte pertama = hyper training), nickname 11 byte.
- PC: pokedb 49 byte per Pokémon (nama 7 bit, checksum di bit atas), dua bank, tiga seksi; tiap box menyimpan penunjuk entri dan bit bank.
- "PID" = 2 byte kepribadian: byte 0 = `shiny(7) ability(6-5) nature(4-0)`, byte 1 = `gender(7, 1 = betina) egg(6) spesies-ekstra(5) form(4-0)`.
- Rumus stat, exp, PP, dan indeks spesies/form (`baseIndex`) mengikuti kode game.
- Opsi game baru: `wInitialOptions` (bit 0 nature, 1 ability, 2 variasi warna, 3 IV sempurna, 4 tukaran patuh, 5 keakraban, 6 exp berskala, 7 split fisik/spesial) dan `wInitialOptions2` (bit 0–1 mode EV, 2 tanpa exp, 3 RTC, 4 evolusi saat battle, 7 tampilkan layar opsi di Continue). Disimpan di `sOptions` dan `sBackupOptions` (di luar area checksum), jadi keduanya ditulis bersamaan.

## Batasan

- Pokédex tidak diperbarui saat spesies baru ditambahkan atau diganti.
- Surat yang dibawa Pokémon, flag event, dan data cerita tidak diedit.
- Move ilegal tetap bisa disimpan (hanya ditandai).
- Type coverage tidak menghitung ability (mis. Levitate), item, STAB, cuaca, atau efek move yang mengubah tipe di tengah battle; lawan dua tipe dihitung dengan mengalikan dua nilai tipe tunggal.
- Mengubah opsi tidak mengubah Pokémon yang sudah ada: IV dan EV tersimpan tetap, hanya cara game menghitung stat (dan, untuk EV, batasnya) yang berbeda.
- Deskripsi ability dan move memakai teks game apa adanya (bahasa Inggris); penjelasan efek dan tag ditulis dalam Bahasa Indonesia. Teks diambil dari build biasa, bukan varian `FAITHFUL`.
- Nickname dan nama OT dibatasi ke karakter yang selamat dari penyimpanan 7 bit di PC.
- Konverter hanya v10 → v11 untuk save di lantai 2 Pokémon Center. Build pengembangan yang mengubah tata letak
  save tapi masih menulis versi 10 tidak bisa dibedakan dari rilis 3.2.x; pakai save yang terakhir ditulis game rilis.
  Tabel map dan warp dihitung patcher untuk revisi `63c0913`. Perubahan sesudahnya di master (14 commit, sampai 04a2897)
  hanya menambah satu flag event (Silver Leaf di Goldenrod, bit 2296, sudah dikosongkan konverter) serta mengubah
  gambar, palet, koordinat/objek map, dan level satu trainer; tidak ada yang menggeser warp, ID map, atau tata letak save.
- Diuji pada save sintetis, dua save v10 uji dari repositori patcher, dan lewat kode game di emulator, belum pada
  save yang dimainkan banyak orang. Backup dulu.
