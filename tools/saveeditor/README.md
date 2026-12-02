# Polished Crystal Save Editor

Editor save (`.sav`) untuk Polished Crystal, satu file HTML yang jalan offline di browser.

**Pakai langsung:** buka `saveeditor.html` di browser, lalu "Buka save (.sav)". Semua proses terjadi
di browser; file save tidak dikirim ke mana pun. Backup save asli dulu.

## Fitur

| Area | Isi |
|---|---|
| Party & PC Box | Edit 6 slot party dan 20 box × 20 slot. Tambah, hapus, salin lalu tempel Pokémon, ganti nama box. |
| Dasar | Spesies, form, nickname, level (exp ikut otomatis), exp, item yang dipegang, OT, ID trainer, egg. |
| Nature, gender, ability, shiny | Dipilih lewat kontrol biasa. Gender dikunci untuk spesies dengan rasio tetap atau tanpa gender. |
| PID | PID dibuat otomatis dari kombinasi nature + gender + ability + shiny + egg + form. PID hex manual juga bisa diketik dan diurai balik ke kombinasinya. |
| IV & EV | IV 0–15 per stat, EV mengikuti mode di save (modern: 252 per stat, total 510; klasik: 255 per stat), Hyper Training, stat akhir dihitung langsung dengan rumus game. |
| Move | 4 slot, PP Up, dan picker dengan tab **Bisa dipelajari / Level-up / TM-HM / Tutor / Egg / Pre-evo / Semua move**, pencarian, tipe, kategori, power, akurasi, PP, dan badge sumbernya (mis. `Lv 48`, `TM35`, `Tutor`, `Egg move`, `Pre-evo: Cyndaquil Lv 40`). Move di luar daftar legal ditandai. |
| Pokérus | Tidak ada, terinfeksi (strain 1–4 dan sisa hari), atau sembuh. |
| Tas | Items, Medicine, Balls, Berries, PC Items (jumlah dan kapasitas), TM/HM, Key Items, uang. |
| Simpan | Checksum utama dan cadangan dihitung ulang. Bagian yang tidak Anda ubah tetap sama persis dengan file asli, byte per byte. |

## Cara pakai singkat

1. Buka `saveeditor.html`. Anda melihat save contoh untuk mencoba.
2. "Buka save (.sav)" lalu pilih file save (32 KB; footer RTC dari emulator dibiarkan utuh).
3. Edit di tab Party, PC Box, atau Tas.
4. "Unduh save". File baru bernama `<nama>-edit.sav`. Di dalam Claude artifact file dikirim sebagai `.zip` berisi `.sav` karena `.sav` tidak boleh diunduh langsung di sana.
5. Muat di emulator lewat Continue.

Saat diunduh, Pokémon yang Anda ubah dipulihkan ke HP dan PP penuh. Party, tas, dan Pokémon di PC yang tidak Anda sentuh tidak ditulis ulang.

## Membangun ulang

Semua data game (spesies, move, item, learnset, TM/tutor, egg move, evolusi, offset save) dibaca dari ROM
hasil build, jadi tidak ada angka yang disalin tangan.

```sh
make                                                   # butuh rgbds >= 1.0, menghasilkan polishedcrystal-<versi>.gbc dan .sym
python3 tools/saveeditor/extract_data.py [--rgbds DIR] # -> tools/saveeditor/data.json
python3 tools/saveeditor/build.py                      # -> tools/saveeditor/saveeditor.html
python3 tools/saveeditor/build.py --artifact DIR       # fragmen halaman + data.json untuk di-host (data diambil lewat fetch)
```

`data.json` dan `saveeditor.html` ikut di-commit supaya editor bisa dipakai tanpa build. Jalankan ulang
ketiga langkah di atas setiap kali data game atau tata letak save berubah (mis. versi baru).

## Pengujian

```sh
node tools/saveeditor/test_core.js        # 20 unit test: format struct, checksum, PID, legalitas move, bag, boxes, zip
node tools/saveeditor/test_ui.js          # UI di Chromium headless (butuh `playwright`): edit, unduh, baca ulang

pip install pyboy
python3 tools/saveeditor/verify_in_emulator.py        # 80 entri box buatan core.js dibaca DecodeTempMon milik game
python3 tools/saveeditor/verify_save_in_emulator.py   # save utuh: checksum, party, tas, 400 box mon lewat rutin load/flush milik game
python3 tools/saveeditor/verify_save_in_emulator.py --save file.sav   # cek checksum dan party save sungguhan
```

Dua skrip terakhir menjalankan ROM hasil build di emulator PyBoy tanpa layar dan memanggil rutin game
sendiri, jadi yang dibandingkan adalah hasil kode game, bukan tafsiran kami.

## Format yang ditulis

- Save SRAM 32 KB (MBC3). Salinan utama dan cadangan (`sBackup*`) selalu ditulis bersamaan; game memuat cadangan ke salinan aktif.
- Checksum: jumlah byte 16 bit di `sChecksum` / `sBackupChecksum`.
- Party: struct 48 byte, OT 8 byte + 3 byte tambahan (byte pertama = hyper training), nickname 11 byte.
- PC: pokedb 49 byte per Pokémon (nama 7 bit, checksum di bit atas), dua bank, tiga seksi; tiap box menyimpan penunjuk entri dan bit bank.
- "PID" = 2 byte kepribadian: byte 0 = `shiny(7) ability(6-5) nature(4-0)`, byte 1 = `gender(7, 1 = betina) egg(6) spesies-ekstra(5) form(4-0)`.
- Rumus stat, exp, PP, dan indeks spesies/form (`baseIndex`) mengikuti kode game.

## Batasan

- Pokédex tidak diperbarui saat spesies baru ditambahkan atau diganti.
- Surat yang dibawa Pokémon, flag event, dan data cerita tidak diedit.
- Move ilegal tetap bisa disimpan (hanya ditandai).
- Nickname dan nama OT dibatasi ke karakter yang selamat dari penyimpanan 7 bit di PC.
- Diuji pada save sintetis dan lewat kode game di emulator, belum pada save yang dimainkan manusia. Backup dulu.
