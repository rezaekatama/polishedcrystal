#!/usr/bin/env node
/* Unit tests for migrate.js (v10 -> v11 converter) using a synthetic version 10 save built from the
 * editor's own demo save.  The byte-for-byte comparison against the official patcher lives in
 * verify_migrate_vs_cli.py; the real-ROM check lives in verify_continue_in_emulator.py.
 *
 *   node tools/saveeditor/test_migrate.js
 */
'use strict';
var fs = require('fs'), path = require('path');
var D = JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8'));
var MD = JSON.parse(fs.readFileSync(path.join(__dirname, 'migrate_data.json'), 'utf8'));
var E = require('./core.js').create(D);
var M = require('./migrate.js').create(MD);
var L = D.layout, K = D.consts, I = M._internals;

var pass = 0;
function t(name, fn) { fn(); pass++; console.log('ok  ' + name); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || 'nilai berbeda') + ': ' + a + ' !== ' + b); }
function ok(c, msg) { if (!c) throw new Error(msg || 'asersi gagal'); }

var BACKUP_SHIFT = L.sBackupGameData - L.sGameData;  // offset between the two copies of the game data

function fixSums(b) {
  var s = new E.Save(b); s.finalize(); return s.b;
}
/** A version 10 save: the demo save with the version byte rewritten, saved upstairs in a Pokemon Center. */
function v10Save(mutate) {
  var b = new Uint8Array(E.demoSave());
  b[L.sSaveVersion] = 0; b[L.sSaveVersion + 1] = 10;
  [0, BACKUP_SHIFT].forEach(function (d) {
    b[I.mapd('wMapGroup') + d] = 20; b[I.mapd('wMapNumber') + d] = 1;
  });
  if (mutate) mutate(b);
  return fixSums(b);
}
function both(b, off, fn) { [0, BACKUP_SHIFT].forEach(function (d) { fn(off + d); }); }
function partyForm(b, slot, copy) { return b[I.pokemon('wPartyMon1') + slot * 48 + 21 + (copy ? BACKUP_SHIFT : 0)]; }

t('demo save stores its version big endian (00 0B), like SaveCurrentVersion', function () {
  var d = E.demoSave();
  eq(d[L.sSaveVersion], 0, 'high byte'); eq(d[L.sSaveVersion + 1], K.SAVE_VERSION, 'low byte');
  eq(new E.Save(d).status().version, K.SAVE_VERSION);
});

t('detect: v10 is convertible, v11 current, v9 older, tiny files invalid', function () {
  eq(M.detect(v10Save()).kind, 'convertible');
  eq(M.detect(E.demoSave()).kind, 'current');
  var b9 = v10Save(); b9[L.sSaveVersion + 1] = 9; eq(M.detect(b9).kind, 'older');
  var b12 = v10Save(); b12[L.sSaveVersion + 1] = 12; eq(M.detect(b12).kind, 'unknown');
  eq(M.detect(new Uint8Array(100)).kind, 'invalid');
});

t('a v10 save converts: version 11, both checksums valid, backup mirrors the main copy', function () {
  var r = M.convert10to11(v10Save());
  ok(r.ok, r.error);
  var s = new E.Save(r.bytes), st = s.status();
  eq(st.version, 11); ok(st.mainOk && st.backupOk, 'checksums'); ok(st.checkValues, 'markers');
  eq(r.bytes[L.sSaveVersion], 0); eq(r.bytes[L.sSaveVersion + 1], 11);
  for (var i = L.sGameData; i < L.sGameDataEnd; i++) if (r.bytes[i] !== r.bytes[i + (L.sBackupGameData - L.sGameData)]) throw new Error('backup differs at ' + i);
  ok(r.log.length >= 3, 'log lines');
});

t('the Continue-time map rebuild is requested in both copies (wStatusFlags3 bit 1)', function () {
  var r = M.convert10to11(v10Save());
  var at = I.player('wStatusFlags3');
  ok(r.bytes[at] & 2, 'main'); ok(r.bytes[at + BACKUP_SHIFT] & 2, 'backup');
});

t('party, bag, money and box Pokémon survive unchanged', function () {
  var before = new E.Save(v10Save()), after = new E.Save(M.convert10to11(v10Save()).bytes);
  var a = before.getParty(), b = after.getParty();
  eq(a.length, b.length);
  a.forEach(function (m, i) { eq(JSON.stringify(m), JSON.stringify(b[i]), 'party slot ' + i); });
  eq(JSON.stringify(before.getBag()), JSON.stringify(after.getBag()), 'bag');
  eq(before.money(), after.money(), 'money');
  eq(JSON.stringify(before.getBoxes()), JSON.stringify(after.getBoxes()), 'boxes');
});

t('trainer Arbok forms 3-5 become 4-6 in party and boxes; other forms and species are untouched', function () {
  var b = v10Save(function (b) {
    // party slot 1 = Arbok form 3, slot 2 = Arbok form 5 with the gender bit, slot 3 = another species with "form 4"
    [[0, 24, 3], [1, 24, 0x80 | 5], [2, 25, 4]].forEach(function (e) {
      both(b, I.pokemon('wPartyMon1') + e[0] * 48, function (o) { b[o] = e[1]; b[o + 21] = e[2]; });
    });
  });
  var r = M.convert10to11(b); ok(r.ok, r.error);
  eq(partyForm(r.bytes, 0), 4); eq(partyForm(r.bytes, 1), 0x80 | 6, 'gender bit kept'); eq(partyForm(r.bytes, 2), 4, 'other species unchanged');
  eq(partyForm(r.bytes, 0, true), 4, 'backup copy too');
  eq(r.stats.arbok, 2);
});

t('box Arbok is converted and its record checksum rewritten (invalid records stay invalid)', function () {
  var trainer = { id: [1, 2], name: E.strToBytes('Gold', 7) };
  var b = new Uint8Array(v10Save());
  var s = new E.Save(b), mon = E.newMon(24, 3, 20, trainer);
  s.setBoxMon(0, 5, mon); s.setBoxMon(0, 6, mon); s.finalize();
  var recs = [];
  E.D.layout.pokedb && Object.keys(E.D.layout.pokedb).forEach(function (k) { recs.push(E.D.layout.pokedb[k]); });
  // locate the two records: they are the ones whose species byte is 24 and whose checksum is valid
  var found = [];
  [L.pokedb['1A'], L.pokedb['1B'], L.pokedb['1C'], L.pokedb['2A'], L.pokedb['2B'], L.pokedb['2C']].forEach(function (base, i) {
    var n = [K.MONDB_ENTRIES_A, K.MONDB_ENTRIES_B, K.MONDB_ENTRIES_C][i % 3];
    for (var e = 0; e < n; e++) { var at = base + e * K.SAVEMON_STRUCT_LENGTH; if (s.b[at] === 24 && E.dbChecksumOk(s.b, at)) found.push(at); }
  });
  ok(found.length >= 2, 'found box records: ' + found.length);
  s.b[found[1] + 48] |= 0x80;           // padding bit set -> must be skipped and left invalid
  var r = M.convert10to11(s.b); ok(r.ok, r.error);
  eq(r.bytes[found[0] + 21] & 0x1f, 4, 'form shifted'); ok(E.dbChecksumOk(r.bytes, found[0]), 'checksum rewritten');
  eq(r.bytes[found[1] + 21] & 0x1f, 3, 'invalid record not touched');
});

t('event flags: retained IDs keep their bit, reserved IDs are dropped, new ones are initialised', function () {
  var ev = I.player('wEventFlags');
  function setEv(b, bit) { both(b, ev + (bit >> 3), function (o) { b[o] |= 1 << (bit & 7); }); }
  var b = v10Save(function (b) { [0, 100, 605, 606, 609, 621, 1729, 2000, 2239, 2258, 745].forEach(function (e) { setEv(b, e); }); });
  var r = M.convert10to11(b); ok(r.ok, r.error);
  function has(bit) { return (r.bytes[ev + (bit >> 3)] & (1 << (bit & 7))) !== 0; }
  [0, 100, 605, 621, 2000, 2258, 745].forEach(function (e) { ok(has(e), 'bit ' + e + ' kept'); });
  [606, 609, 1729, 2239].forEach(function (e) { ok(!has(e), 'bit ' + e + ' dropped'); });
  ok(has(620), 'emergency door comes from the old emergency switch (609)');
  ok(has(2265), 'Cianwood boulders solved when Chuck was beaten (745)');
  ok(has(2259) && has(2270) && has(2261), 'Beta / Firebreather ashes defaults');
  ok(!has(2296), 'the new Silver Leaf flag in master starts clear');
});

t('Pokédex gets a gap at index 0x13f and the League gate unlocks from the Indigo visit', function () {
  var caught = I.pokemon('wPokedexCaught'), spawns = I.mapd('wVisitedSpawns');
  var b = v10Save(function (b) {
    both(b, caught + (0x13e >> 3), function (o) { b[o] |= 1 << (0x13e & 7); });   // last index before the insert point
    both(b, caught + (0x13f >> 3), function (o) { b[o] |= 1 << (0x13f & 7); });   // first index that moves
    both(b, spawns + (14 >> 3), function (o) { b[o] |= 1 << (14 & 7); });         // Indigo Plateau visited
  });
  var r = M.convert10to11(b); ok(r.ok, r.error);
  function dex(bit) { return (r.bytes[caught + (bit >> 3)] & (1 << (bit & 7))) !== 0; }
  ok(dex(0x13e), 'index below the insert stays'); ok(!dex(0x13f), 'new slot is clear'); ok(dex(0x140), 'old 0x13f moved up by one');
  ok(r.bytes[spawns + (15 >> 3)] & (1 << (15 & 7)), 'League gate unlocked');
});

t('map references are translated (Radio Tower 1F 3:20 -> 3:16) and the stairs warp comes from the centre table', function () {
  var b = v10Save(function (b) {
    both(b, I.mapd('wBackupMapGroup'), function (o) { b[o] = 26; b[o + 1] = 6; });   // Cherrygrove Pokemon Center 1F
    both(b, I.mapd('wDigMapGroup'), function (o) { b[o] = 3; b[o + 1] = 20; });
  });
  var r = M.convert10to11(b); ok(r.ok, r.error);
  eq(r.bytes[I.mapd('wBackupMapGroup')], 26); eq(r.bytes[I.mapd('wBackupMapNumber')], 6); eq(r.bytes[I.mapd('wBackupWarpNumber')], 3);
  eq(r.bytes[I.mapd('wDigMapGroup')], 26, 'Dig return uses the centre\'s outdoor map'); eq(r.bytes[I.mapd('wDigMapNumber')], 4);
  ok(!(r.bytes[I.player('wStatusFlags3')] & 4), 'no relocation notice for an ordinary centre');
  var snow = M.convert10to11(v10Save(function (b) { both(b, I.mapd('wBackupMapGroup'), function (o) { b[o] = 36; b[o + 1] = 5; }); }));
  ok(snow.bytes[I.player('wStatusFlags3')] & 4, 'Snowtop: removed stairs -> notice bit');
});

t('an unknown return map falls back to Goldenrod with the Plain Badge, else Cherrygrove', function () {
  function run(badges) {
    return M.convert10to11(v10Save(function (b) {
      both(b, I.mapd('wBackupMapGroup'), function (o) { b[o] = 1; b[o + 1] = 99; });
      both(b, I.player('wJohtoBadges'), function (o) { b[o] = badges; });
    }));
  }
  var g = run(4), c = run(0);
  eq(g.bytes[I.mapd('wBackupMapGroup')] + ':' + g.bytes[I.mapd('wBackupMapNumber')], '11:24');
  eq(c.bytes[I.mapd('wBackupMapGroup')] + ':' + c.bytes[I.mapd('wBackupMapNumber')], '26:6');
  ok(g.log.some(function (l) { return l.level === 'warn'; }), 'warns');
});

t('options: nickname bits cleared in both option copies, other bits kept', function () {
  var b = v10Save(function (b) { b[I.sram('sOptions3')] = 0xff; b[I.sram('sBackupOptions3')] = 0xff; });
  var r = M.convert10to11(b);
  eq(r.bytes[I.sram('sOptions3')], 0xf9); eq(r.bytes[I.sram('sBackupOptions3')], 0xf9);
});

t('the RTC footer after the 32 KiB and unrelated SRAM are preserved', function () {
  var b = new Uint8Array(0x8000 + 48); b.set(v10Save());
  for (var i = 0; i < 48; i++) b[0x8000 + i] = 0xa0 + i;
  b[0x7000] = 0x5a;  // bank 3 has nothing the migration touches
  var r = M.convert10to11(b); ok(r.ok, r.error);
  eq(r.bytes.length, b.length);
  for (i = 0; i < 48; i++) eq(r.bytes[0x8000 + i], 0xa0 + i, 'footer byte ' + i);
  eq(r.bytes[0x7000], 0x5a);
});

t('refuses: already v11, wrong location, bad checksum, interrupted backup, no markers, bad party count, tiny file', function () {
  function bad(mutate, fragment) {
    var r = M.convert10to11(mutate());
    ok(!r.ok, 'harus ditolak: ' + fragment);
    ok(r.error.indexOf(fragment) >= 0, 'pesan "' + r.error + '" tidak memuat "' + fragment + '"');
    ok(r.bytes === null);
  }
  bad(function () { return E.demoSave(); }, 'butuh save versi 10');
  bad(function () { return v10Save(function (b) { b[I.mapd('wMapNumber')] = 5; }); }, 'lantai 2 Pokémon Center');
  bad(function () { var b = v10Save(); b[L.sChecksum] ^= 1; return b; }, 'Checksum');
  bad(function () { var b = v10Save(); b[L.sBackupChecksum] ^= 1; return b; }, 'Checksum');
  bad(function () { return v10Save(function (b) { b[I.sram('sWritingBackup')] = 1; }); }, 'terputus');
  bad(function () { var b = v10Save(); b[L.sCheckValue1] = 0; b[L.sBackupCheckValue1] = 0; return b; }, 'penanda');
  bad(function () { return v10Save(function (b) { b[I.pokemon('wPartyCount')] = 9; }); }, 'party');
  bad(function () { return new Uint8Array(1000); }, 'terlalu kecil');
});

t('the first marker 99 (pre-v7 format) is accepted when the other pair is fine', function () {
  var b = v10Save(function (b) { b[L.sCheckValue1] = 99; });
  ok(M.convert10to11(b).ok);
  eq(new E.Save(b).status().checkValues, true);
});

t('converting twice is refused (the result is already version 11) and the input is never modified', function () {
  var input = v10Save(), copy = new Uint8Array(input);
  var r = M.convert10to11(input); ok(r.ok);
  eq(Buffer.compare(Buffer.from(input), Buffer.from(copy)), 0, 'input untouched');
  ok(!M.convert10to11(r.bytes).ok);
});

t('a converted save can be edited and re-exported by the editor core', function () {
  var r = M.convert10to11(v10Save());
  var s = new E.Save(r.bytes); s.setMoney(999); s.finalize();
  var st = s.status(); ok(st.mainOk && st.backupOk); eq(st.version, 11);
  eq(new E.Save(s.b).money(), 999);
});

console.log('\n' + pass + ' tests passed');
