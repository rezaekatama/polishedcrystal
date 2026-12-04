#!/usr/bin/env node
/* Self-test for core.js using a synthetic save.  Run: node tools/saveeditor/test_core.js */
'use strict';
var fs = require('fs'), path = require('path'), assert = require('assert');
var D = JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8'));
var E = require('./core.js').create(D);
var L = D.layout, K = D.consts;

var pass = 0;
function t(name, fn) { fn(); pass++; console.log('ok  ' + name); }

function blankSave() {
  var b = new Uint8Array(0x8000);
  b[L.sCheckValue1] = K.SAVE_CHECK_VALUE_1; b[L.sCheckValue2] = K.SAVE_CHECK_VALUE_2;
  b[L.sSaveVersion] = K.SAVE_VERSION >> 8; b[L.sSaveVersion + 1] = K.SAVE_VERSION & 255; // big endian, like SaveCurrentVersion
  var s = new E.Save(b);
  // empty lists like _ResetWRAM_InitList: count 0, first slot -1
  s.copies.forEach(function (c) {
    E.POCKETS.forEach(function (p) { var o = s.wOff(c, L[p.num]); s.b[o] = 0; s.b[o + 1] = 0xff; });
  });
  s.setParty([]);
  s.finalize();
  return s;
}
function mkMon(species, form, level) {
  var m = E.newMon(species, form, level, { id: [0x12, 0x34], name: E.strToBytes('RED', 7) });
  return m;
}
var PIKACHU = 25, RAICHU = 26;

// ---- independent transliteration of ChecksumTempMon (bills_pc.asm) -------
function refChecksum(enc) { // enc: 49 bytes
  var hl = 127, e = 0, d = 32, i = 0;
  function doChecksum(dInit, start) {
    d = dInit; var idx = start;
    for (;;) {
      e = (e + 1) & 255; d = (d - 1) & 255;
      if (d & 0x40) return idx;
      var a = enc[idx++];
      if (d & 0x80) a &= 0x7f;
      hl = (hl + a * e) & 0xffff;
    }
  }
  doChecksum(32, 0);
  doChecksum(0x80 | 17, 32);
  return hl;
}

t('stat formula matches hand calculation', function () {
  var m = mkMon(PIKACHU, 1, 50);
  m.dvs = [15, 15, 15, 15, 15, 15]; m.evs = [0, 0, 0, 0, 0, 0]; m.nature = 0;
  var s = E.calcStats(m, { natures: true, evMode: 2, perfectIVs: false });
  // Pikachu base 40/60/40/100/60/50 (hp atk def spe sat sdf), level 50, DV 15
  assert.deepStrictEqual(s, [115, 80, 65, 135, 80, 70].map(function (x, i) { return x; }).slice(0, 0).concat([
    Math.floor(((40 + 15) * 2 + 1) * 50 / 100) + 50 + 10,
    Math.floor(((60 + 15) * 2 + 1) * 50 / 100) + 5,
    Math.floor(((40 + 15) * 2 + 1) * 50 / 100) + 5,
    Math.floor(((100 + 15) * 2 + 1) * 50 / 100) + 5,
    Math.floor(((60 + 15) * 2 + 1) * 50 / 100) + 5,
    Math.floor(((50 + 15) * 2 + 1) * 50 / 100) + 5]));
  m.nature = 3; // Adamant: +Atk -SpA
  s = E.calcStats(m, { natures: true, evMode: 2, perfectIVs: false });
  assert.strictEqual(s[1], Math.floor(80 * 11 / 10)); assert.strictEqual(s[4], Math.floor(80 * 9 / 10));
  m.nature = 6; // Docile (neutral)
  s = E.calcStats(m, { natures: true, evMode: 2, perfectIVs: false });
  assert.strictEqual(s[1], 80);
  m.evs = [252, 0, 0, 0, 0, 0]; m.nature = 0;
  s = E.calcStats(m, { natures: true, evMode: 2, perfectIVs: false });
  assert.strictEqual(s[0], Math.floor((((40 + 15) * 2 + 1) + 63) * 50 / 100) + 60);
});

t('hyper training forces DV 15', function () {
  var m = mkMon(PIKACHU, 1, 50); m.dvs = [0, 0, 0, 0, 0, 0]; m.hyper = 0x80; // HP only
  var a = E.calcStats(m, { natures: false, evMode: 0 });
  m.hyper = 0;
  var b = E.calcStats(m, { natures: false, evMode: 0 });
  assert(a[0] > b[0]); assert.strictEqual(a[1], b[1]);
});

t('exp table: medium fast / medium slow', function () {
  assert.strictEqual(E.expAtLevel(0, 50), 125000);
  assert.strictEqual(E.expAtLevel(1, 2), 9);
  assert.strictEqual(E.expAtLevel(1, 100), 1059860);
  assert.strictEqual(E.expAtLevel(2, 100), 800000);
  assert.strictEqual(E.expAtLevel(3, 100), 1250000);
  assert.strictEqual(E.levelFromExp(0, 125000), 50); assert.strictEqual(E.levelFromExp(0, 124999), 49);
});

t('PID generate/parse round trip for every nature/gender/shiny/ability', function () {
  var n = 0;
  for (var nat = 0; nat < 25; nat++) for (var g = 0; g < 2; g++) for (var sh = 0; sh < 2; sh++) for (var ab = 1; ab <= 3; ab++) {
    var o = { species: PIKACHU, form: 1, nature: nat, female: g, shiny: sh, ability: ab, isEgg: 0 };
    var pid = E.generatePID(o), p = E.parsePID(pid, PIKACHU);
    assert.strictEqual(p.nature, nat); assert.strictEqual(p.female, g); assert.strictEqual(p.shiny, sh);
    assert.strictEqual(p.ability, ab); assert.strictEqual(p.form, 1); assert.strictEqual(p.ext, 0); n++;
  }
  assert.strictEqual(n, 25 * 2 * 2 * 3);
  // extspecies bit comes from the species
  assert.strictEqual(E.generatePID({ species: 0x101, form: 1, nature: 0, female: 0, shiny: 0, ability: 1, isEgg: 0 }), '2021');
  assert.strictEqual(E.generatePID({ species: PIKACHU, form: 1, nature: 3, female: 1, shiny: 1, ability: 2, isEgg: 0 }), 'C381');
  assert.strictEqual(E.parsePID('zz', 1), null);
});

t('gender rules follow the species ratio', function () {
  var p = mkMon(PIKACHU, 1, 5); assert.strictEqual(E.genderKind(p), 'either');
  var tauros = mkMon(128, 1, 5); assert.strictEqual(E.genderKind(tauros), 'male');
  var chansey = mkMon(113, 1, 5); assert.strictEqual(E.genderKind(chansey), 'female');
  var magnemite = mkMon(81, 1, 5); assert.strictEqual(E.genderKind(magnemite), 'genderless');
  chansey.female = 0; E.normalizeGender(chansey); assert.strictEqual(chansey.female, 1);
  tauros.female = 1; E.normalizeGender(tauros); assert.strictEqual(tauros.female, 0);
});

t('species/form indexing: variants, cosmetic and extended species', function () {
  assert.strictEqual(E.baseIndex(PIKACHU, 1), 24);
  assert(E.baseIndex(RAICHU, 2) >= K.NUM_SPECIES);            // Alolan Raichu
  assert.strictEqual(E.baseIndex(201, 5), 200);                // Unown E is cosmetic
  assert.strictEqual(E.baseIndex(0x101, 0x21), 0x100);         // extspecies (Mismagius)
  var alolan = E.monBase({ species: RAICHU, form: 2 });
  assert.notDeepStrictEqual(alolan.types, E.monBase({ species: RAICHU, form: 1 }).types);
});

t('learnable moves: sources per category', function () {
  var l = E.learnable(RAICHU, 1);
  var tb = D.moves.filter(function (m) { return m.name === 'Thunderbolt'; })[0].id;
  assert(l[tb] && l[tb].src.some(function (s) { return s.t === 'tm' && /^TM\d+/.test(s.label); }));
  var lv = Object.keys(l).filter(function (k) { return l[k].src.some(function (s) { return s.t === 'lvl'; }); });
  assert.strictEqual(lv.length, 5); // data/pokemon/evos_attacks.asm: RaichuPlain has 5 Lv1 moves
  assert.strictEqual(Object.keys(E.learnable(RAICHU, 2)).filter(function (k) { return E.learnable(RAICHU, 2)[k].src.some(function (s) { return s.t === 'lvl'; }); }).length, 6);
  var pre = Object.keys(l).filter(function (k) { return l[k].src.some(function (s) { return s.t === 'pre' && s.from === 'Pikachu'; }); });
  assert(pre.length > 5, 'Raichu should inherit Pikachu level-up moves');
  var egg = Object.keys(E.learnable(PIKACHU, 1)).filter(function (k) { return E.learnable(PIKACHU, 1)[k].src.some(function (s) { return s.t === 'egg'; }); });
  assert.strictEqual(egg.length, 4); // Disarm Voice, DoubleSlap, Encore, Reversal (data/pokemon/egg_moves.asm)
  var tut = Object.keys(E.learnable(PIKACHU, 1)).some(function (k) { return E.learnable(PIKACHU, 1)[k].src.some(function (s) { return s.t === 'tutor'; }); });
  assert(tut);
});

t('max PP with PP Ups (cap of +7 per up)', function () {
  var id = function (n) { return D.moves.filter(function (m) { return m.name === n; })[0].id; };
  assert.strictEqual(E.maxPP(id('Thunderbolt'), 0), 15);
  assert.strictEqual(E.maxPP(id('Thunderbolt'), 3), 24);
  var tackle = id('Tackle'); assert.strictEqual(E.maxPP(tackle, 3), 35 + 7 * 3);
});

t('party round trip + both save copies + checksum', function () {
  var s = blankSave();
  var m = mkMon(PIKACHU, 1, 37);
  m.nature = 10; m.female = 1; m.shiny = 1; m.ability = 3; m.item = D.items.filter(function (i) { return i.name === 'Leftovers'; })[0].id;
  m.evs = [4, 252, 0, 252, 0, 0]; m.dvs = [15, 14, 13, 12, 11, 10]; m.pokerus = 0x2d; m.hyper = 0xfc;
  m.nick = E.strToBytes('Sparky', 10); m.happiness = 255;
  s.setParty([m, mkMon(RAICHU, 2, 50)]);
  s.finalize();
  var st = s.status();
  assert(st.mainOk && st.backupOk && st.checkValues);
  var s2 = new E.Save(s.b);
  var p = s2.getParty();
  assert.strictEqual(p.length, 2);
  var q = p[0];
  ['species', 'form', 'nature', 'female', 'shiny', 'ability', 'item', 'level', 'happiness', 'pokerus', 'hyper'].forEach(function (k) {
    assert.strictEqual(q[k], m[k], k);
  });
  assert.deepStrictEqual(q.evs, m.evs); assert.deepStrictEqual(q.dvs, m.dvs); assert.deepStrictEqual(q.moves, m.moves);
  assert.strictEqual(E.bytesToStr(q.nick), 'Sparky'); assert.strictEqual(E.bytesToStr(q.ot), 'RED');
  assert.strictEqual(q.exp, m.exp);
  assert.strictEqual(p[1].form, 2);
  // stats written to the struct equal calcStats (HP stored in hpMax)
  var cs = E.calcStats(q, s2.options());
  assert.strictEqual(q.hpMax, cs[0]);
  // backup copy identical
  var b1 = s2.copies[0], b2 = s2.copies[1];
  for (var i = 0; i < (L.sPokemonData - L.sPlayerData); i++) { /* player data not touched here */ }
  var off1 = s2.wOff(b1, L.wPartyCount), off2 = s2.wOff(b2, L.wPartyCount);
  for (i = 0; i < 0x120; i++) assert.strictEqual(s2.b[off1 + i], s2.b[off2 + i]);
});

t('removing a party member clears the slot', function () {
  var s = blankSave(); s.setParty([mkMon(PIKACHU, 1, 20), mkMon(RAICHU, 1, 30)]);
  s.setParty([mkMon(RAICHU, 1, 30)]); s.finalize();
  assert.strictEqual(new E.Save(s.b).getParty().length, 1);
});

t('pokedb checksum matches the game algorithm (independent implementation)', function () {
  var s = blankSave();
  for (var k = 0; k < 40; k++) {
    var m = mkMon(1 + (k * 7) % 250, 1, 2 + k);
    m.nick = E.strToBytes('Mon' + k, 10); m.dvs = [k % 16, (k * 3) % 16, 5, 6, 7, 8]; m.pokerus = k;
    m.shiny = k & 1; m.nature = k % 25;
    var buf = new Uint8Array(49); // encode into a scratch buffer
    E.encodeBoxMon(buf, 0, m);
    assert.strictEqual(E.dbChecksum(buf, 0), refChecksum(buf), 'checksum #' + k);
    assert(E.dbChecksumOk(buf, 0));
    // MSB layout: 16 checksum bits big-endian then a zero bit
    var sum = refChecksum(buf);
    for (var i = 0; i < 16; i++) assert.strictEqual(buf[32 + i] >> 7, (sum >> (15 - i)) & 1);
    assert.strictEqual(buf[48] >> 7, 0);
    buf[5] ^= 1; assert(!E.dbChecksumOk(buf, 0), 'corruption must be detected');
  }
  assert.strictEqual(new Uint8Array(49).every(function (x) { return x === 0; }) && E.dbChecksumOk(new Uint8Array(49), 0), false, 'all-zero entry is invalid');
});

t('7-bit name encoding round trip (space, terminator, start)', function () {
  [0x7f, 0x53, 0x00, 0x80, 0xa0, 0xbf, 0xf6].forEach(function (c) { assert.strictEqual(E.unSevenBit(E.sevenBit(c)), c); });
});

t('box mon write/read, allocation across banks, both metadata copies', function () {
  var s = blankSave();
  var m = mkMon(RAICHU, 2, 44); m.nature = 17; m.female = 1; m.nick = E.strToBytes('Zap Zap', 10);
  m.moves = [85, 0, 0, 0]; m.ppUps = [3, 0, 0, 0];
  assert(s.setBoxMon(2, 5, m));
  var boxes = new E.Save(s.finalize()).getBoxes();
  var q = boxes[2].slots[5];
  assert(q && q.checksumOk);
  assert.strictEqual(q.species, RAICHU); assert.strictEqual(q.form, 2); assert.strictEqual(q.nature, 17);
  assert.strictEqual(E.bytesToStr(q.nick), 'Zap Zap'); assert.strictEqual(q.ppUps[0], 3);
  assert.strictEqual(q.level, 44); assert.strictEqual(q.exp, m.exp);
  // both metadata copies agree
  var o1 = L.sNewBox1 + 2 * 33, o2 = L.sBackupNewBox1 + 2 * 33;
  for (var i = 0; i < 33; i++) assert.strictEqual(s.b[o1 + i], s.b[o2 + i]);
  // fill everything -> allocation spans both DB banks, then reports full
  var s3 = blankSave(), n = 0, total = K.MONDB_ENTRIES_A + K.MONDB_ENTRIES_B + K.MONDB_ENTRIES_C;
  outer: for (var bx = 0; bx < K.NUM_BOXES; bx++) for (var sl = 0; sl < K.MONS_PER_BOX; sl++) {
    if (!s3.setBoxMon(bx, sl, mkMon(1 + n % 250, 1, 5 + (n % 90)))) break outer;
    n++;
  }
  assert.strictEqual(n, total * 2 - 10 >= K.NUM_BOXES * K.MONS_PER_BOX ? K.NUM_BOXES * K.MONS_PER_BOX : total * 2);
  var b3 = new E.Save(s3.finalize()).getBoxes(), seen = {};
  b3.forEach(function (bo, bi) { bo.slots.forEach(function (sm, si) {
    if (!sm) return;
    assert(sm.checksumOk, 'box ' + bi + ' slot ' + si);
    var key = sm._db.bank + ':' + sm._db.entry; assert(!seen[key], 'entry reused ' + key); seen[key] = 1;
  }); });
  // spot check: the 200th mon decodes to what was written
  assert.strictEqual(b3[10].slots[0].species, 1 + (200 % 250));
  // removal frees the entry
  s3.setBoxMon(0, 0, null);
  assert(s3.allocEntry());
});

t('every DB section offset stays inside its 8 KiB SRAM bank', function () {
  var s = blankSave(), total = K.MONDB_ENTRIES_A + K.MONDB_ENTRIES_B + K.MONDB_ENTRIES_C;
  var seen = {};
  for (var bank = 1; bank <= 2; bank++) for (var e = 1; e <= total; e++) {
    var o = s.dbOffset(bank, e);
    assert(o >= 0 && o + 49 <= 0x8000);
    assert.strictEqual(Math.floor(o / 0x2000), Math.floor((o + 48) / 0x2000), 'entry straddles banks: ' + bank + ':' + e);
    assert(!seen[o]); seen[o] = 1;
  }
});

t('bag round trip (pockets, key items, TM/HM flags, terminators)', function () {
  var s = blankSave();
  var bag = s.getBag();
  assert.deepStrictEqual(bag.pockets.items, []);
  var find = function (n) { return D.items.filter(function (i) { return i.name === n; })[0].id; };
  bag.pockets.items = [{ id: find('Leftovers'), qty: 1 }, { id: find('Repel'), qty: 99 }];
  bag.pockets.balls = [{ id: find('Master Ball'), qty: 5 }];
  bag.pockets.pc = [{ id: find('Max Potion'), qty: 12 }];
  bag.key = [1, 2, 36]; bag.tmhm[0] = 1; bag.tmhm[24] = 1; bag.tmhm[K.NUM_TMS + 2] = 1;
  s.setBag(bag); s.finalize();
  var b2 = new E.Save(s.b).getBag();
  assert.deepStrictEqual(b2.pockets.items, bag.pockets.items);
  assert.deepStrictEqual(b2.pockets.balls, bag.pockets.balls);
  assert.deepStrictEqual(b2.pockets.pc, bag.pockets.pc);
  assert.deepStrictEqual(b2.key, [1, 2, 36]);
  assert.deepStrictEqual(b2.tmhm, bag.tmhm);
  var c = s.copies[0], o = s.wOff(c, L.wNumItems);
  assert.strictEqual(s.b[o + 1 + 2 * 2], 0xff); // terminator after the 2 entries
  var ko = s.wOff(c, L.wKeyItems);
  assert.strictEqual(s.b[ko + 3], 0); // 0-terminated key item list
  assert(s.status().mainOk && s.status().backupOk);
});

t('money round trip', function () {
  var s = blankSave(); s.setMoney(1234567); s.finalize();
  assert.strictEqual(new E.Save(s.b).money(), 1234567);
  s.setMoney(99999999); assert.strictEqual(s.money(), K.MAX_MONEY);
});

t('data sanity: species, moves, items and TM table', function () {
  assert.strictEqual(D.species.length, 289);
  assert.strictEqual(D.tmhm.length, K.NUM_TM_HM_TUTOR);
  assert.strictEqual(E.speciesById[25].name, 'Pikachu');
  assert(E.itemById[D.items.filter(function (i) { return i.name === 'Leftovers'; })[0].id]);
  D.base.forEach(function (b, i) { assert.strictEqual(b.stats.length, 6); assert(b.growth < 4, 'growth @' + i); });
});

t('game descriptions: every ability and move has its text, effects are spelled out', function () {
  assert.strictEqual(D.abilityDesc.length, K.NUM_ABILITIES);
  D.abilityDesc.forEach(function (d, i) { assert(d && d.length > 5, 'ability ' + i); assert(!/[#<>@]/.test(d), 'raw token in ability ' + i + ': ' + d); });
  var abil = function (name) { return D.abilityDesc[D.abilities.indexOf(name)]; };
  assert.strictEqual(abil('Speed Boost'), 'Its Speed stat is gradually boosted.');
  assert.strictEqual(abil('Compound Eyes'), "Boosts the Pok\u00e9mon's accuracy.");        // `#mon` + hyphenated line break joined
  assert.strictEqual(abil('Damp'), 'Prevents self-destructing moves.');   // real hyphen kept
  assert.strictEqual(abil('Magic Bounce'), 'Reflects status-changing moves.');
  D.moves.forEach(function (m) {
    assert(m.desc && m.desc.length > 3, 'move ' + m.name + ' lacks a description');
    assert(!/[#<>@]/.test(m.desc), 'raw token in ' + m.name + ': ' + m.desc);
  });
  var mv = function (name) { return D.moves.filter(function (x) { return x.name === name; })[0]; };
  assert.strictEqual(mv('Thunderbolt').desc, 'An attack that may cause paralysis.');
  assert(/10%/.test(mv('Fire Punch').eff) && /Peluang/.test(mv('Fire Punch').eff));
  assert(!/%/.test(mv('Zap Cannon').eff) && /Melumpuhkan/.test(mv('Zap Cannon').eff), 'a 100% effect is stated outright');
  assert(!/%/.test(mv('Low Kick').eff), 'the unused effect chance of Low Kick is not shown');
  assert(/3\/4/.test(mv('DrainingKiss').eff), 'per-move override');
  assert(mv('Quick Attack').flags.indexOf('Prioritas +1') >= 0 && mv('Counter').flags.indexOf('Prioritas -5') >= 0);
  assert(mv('Stone Edge').flags.indexOf('Critical hit tinggi') >= 0 && mv('Stone Edge').flags.indexOf('Kontak') < 0);
  assert(mv('Fire Punch').flags.indexOf('Pukulan') >= 0 && mv('Fire Punch').flags.indexOf('Kontak') >= 0);
  assert(!mv('Swords Dance').flags, 'plain status move has no flags');
  assert(mv('Tackle').eff === undefined, 'a plain attack has no effect text');
  assert.strictEqual(D.moves.filter(function (m) { return m.eff; }).length > 150, true);
});

t('species names are complete (fixed-width table, apostrophes)', function () {
  assert.strictEqual(E.speciesById[157].name, 'Typhlosion');
  assert.strictEqual(E.speciesById[83].name, "Farfetch'd");
  assert.strictEqual(E.speciesById[291].name, 'Annihilape');
  D.species.forEach(function (sp) { assert(/^[A-Za-z0-9 .'\-:\u2642\u2640\u00e9]+$/.test(sp.name), 'bad name: ' + sp.id + ' ' + sp.name); assert(sp.name.length <= 10); });
});

t('crc32 and the stored zip writer', function () {
  assert.strictEqual(E.crc32(new Uint8Array([49, 50, 51, 52, 53, 54, 55, 56, 57])), 0xCBF43926);
  var data = new Uint8Array(300); for (var i = 0; i < data.length; i++) data[i] = (i * 7) & 255;
  var z = E.zipStore([{ name: 'a.sav', data: data }]);
  var dv = new DataView(z.buffer);
  assert.strictEqual(dv.getUint32(0, true), 0x04034b50);
  assert.strictEqual(dv.getUint32(14, true), E.crc32(data));
  assert.strictEqual(dv.getUint32(18, true), 300);
  assert.strictEqual(dv.getUint32(z.length - 22, true), 0x06054b50);
  var cd = dv.getUint32(z.length - 6, true);                      // offset of the central directory
  assert.strictEqual(dv.getUint32(cd, true), 0x02014b50);
  assert.deepStrictEqual(Array.prototype.slice.call(z.subarray(30 + 5, 30 + 5 + 300)), Array.prototype.slice.call(data));
});

t('demo save is a valid save with party, boxes and bag', function () {
  var s = new E.Save(E.demoSave()), st = s.status();
  assert(st.checkValues && st.mainOk && st.backupOk);
  assert.strictEqual(s.getParty().length, 3);
  assert.strictEqual(s.getBoxes()[0].slots.filter(Boolean).length, 2);
  assert.strictEqual(s.money(), 123456);
  assert(s.getParty().every(function (m) { return m.moves[0] !== 0; }));
});

// ---- new-game options, type chart, move coverage ----------------------------------------
function mid(name) { return D.moves.filter(function (m) { return m.name === name; })[0].id; }
function tid(name) { return D.types.indexOf(name); }

t('new-game options: decode/encode round trip, unknown bits survive, exp priority, EV mode clamped', function () {
  var d = E.defaultOptions;
  assert.deepStrictEqual(D.defaultOptions, [135, 26]);                // DefaultOptions in the ROM
  assert.strictEqual(d.natures && d.abilities && d.pss && d.colorVary, true);
  assert.strictEqual(d.perfectIVs || d.tradedObey || d.affection, false);
  assert.strictEqual(d.evMode, K.EVS_OPT_MODERN); assert.strictEqual(d.rtc, true); assert.strictEqual(d.evolveInBattle, true);
  assert.strictEqual(d.exp, 'old'); assert.strictEqual(d.resetPrompt, false);
  for (var o1 = 0; o1 < 256; o1 += 5) for (var o2 = 0; o2 < 256; o2 += 3) {
    var o = E.decodeOptions(o1, o2), enc = E.encodeOptions(o, o1, o2);
    // exp 'none' wins over 'scaled' (both bits can be set), which is the one value that does not round-trip bit for bit
    var again = E.decodeOptions(enc[0], enc[1]);
    ['natures', 'abilities', 'colorVary', 'perfectIVs', 'tradedObey', 'affection', 'pss', 'rtc', 'evolveInBattle', 'resetPrompt', 'exp'].forEach(function (k) { assert.strictEqual(again[k], o[k], k); });
    // EV mode 3 does not exist in the game; writing it back clamps it to "modern"
    assert.strictEqual(again.evMode, Math.min(o.evMode, K.EVS_OPT_MODERN));
    if (!((o1 >> K.SCALED_EXP_OPT) & 1 && (o2 >> K.NO_EXP_OPT) & 1) && o.evMode <= K.EVS_OPT_MODERN) assert.deepStrictEqual(enc, [o1, o2]);
  }
  var x = E.decodeOptions(0, 0); x.perfectIVs = true; x.exp = 'new'; x.evMode = 9;
  var e = E.encodeOptions(x, 0x00, 0x60);                              // 0x60: two bits that are not options we know
  assert.strictEqual(e[0], (1 << K.PERFECT_IVS_OPT) | (1 << K.SCALED_EXP_OPT));
  assert.strictEqual(e[1], 0x60 | K.EVS_OPT_MODERN);
  x.exp = 'none'; e = E.encodeOptions(x, e[0], e[1]);
  assert.strictEqual((e[0] >> K.SCALED_EXP_OPT) & 1, 0); assert.strictEqual((e[1] >> K.NO_EXP_OPT) & 1, 1);
});

t('setOptions writes both copies, touches only the option bytes and keeps checksums valid', function () {
  var s = new E.Save(E.demoSave()), before = Array.prototype.slice.call(s.b);
  var o = s.options();
  o.perfectIVs = true; o.natures = false; o.evMode = K.EVS_OPT_CLASSIC; o.exp = 'none'; o.resetPrompt = true;
  s.setOptions(o); s.finalize();
  var changed = [];
  for (var i = 0; i < before.length; i++) if (before[i] !== s.b[i]) changed.push(i);
  var d1 = L.wInitialOptions - L.wOptions, d2 = L.wInitialOptions2 - L.wOptions;
  var allowed = [L.sOptions + d1, L.sOptions + d2, L.sBackupOptions + d1, L.sBackupOptions + d2];
  changed.forEach(function (i) { assert(allowed.indexOf(i) >= 0, 'unexpected change at ' + i); });
  assert(changed.length >= 2);
  var back = new E.Save(Uint8Array.from(s.b)), st = back.status(), r = back.options();
  assert(st.mainOk && st.backupOk);
  assert.strictEqual(r.perfectIVs, true); assert.strictEqual(r.natures, false); assert.strictEqual(r.evMode, K.EVS_OPT_CLASSIC);
  assert.strictEqual(r.exp, 'none'); assert.strictEqual(r.resetPrompt, true); assert.strictEqual(r.abilities, o.abilities);
  [L.sOptions, L.sBackupOptions].forEach(function (base) {                // the copy the game falls back to says the same
    assert.deepStrictEqual([s.b[base + d1], s.b[base + d2]], [s.b[L.sOptions + d1], s.b[L.sOptions + d2]]);
  });
  var s2 = new E.Save(E.demoSave()); s2.finalize();                       // nothing set: identical to a plain finalize
  assert.deepStrictEqual(Array.from(new E.Save(E.demoSave()).finalize()), Array.from(s2.b));
});

t('type chart comes from the ROM: classic matchups and the Fairy additions', function () {
  var T = E.typeMult;
  assert.strictEqual(D.typeChart.length, 120);                  // the table + Ground vs Flying (decided by being airborne in the game)
  assert.strictEqual(T(tid('Fire'), tid('Grass')), 2); assert.strictEqual(T(tid('Fire'), tid('Water')), 0.5);
  assert.strictEqual(T(tid('Electric'), tid('Ground')), 0); assert.strictEqual(T(tid('Normal'), tid('Ghost')), 0);
  assert.strictEqual(T(tid('Ground'), tid('Flying')), 0); assert.strictEqual(T(tid('Normal'), tid('Normal')), 1);
  assert.strictEqual(T(tid('Fairy'), tid('Dragon')), 2); assert.strictEqual(T(tid('Dragon'), tid('Fairy')), 0);
  assert.strictEqual(T(tid('Steel'), tid('Fairy')), 2); assert.strictEqual(T(tid('Poison'), tid('Steel')), 0);
  assert.strictEqual(E.NTYPES, 18);
});

t('Hidden Power type from the IV low bits (GetHiddenPowerType)', function () {
  assert.strictEqual(E.hiddenPowerType([15, 15, 15, 15, 15, 15]), tid('Fairy'));   // all six bits set
  assert.strictEqual(E.hiddenPowerType([0, 0, 0, 0, 0, 0]), tid('Fighting'));
  assert.strictEqual(E.hiddenPowerType([1, 0, 0, 0, 0, 0]), tid('Fighting'));       // HP bit is below the divide-by-4
  assert.strictEqual(E.hiddenPowerType([0, 0, 1, 0, 0, 0]), tid('Flying'));         // bit 2 -> index 1 -> +1
  var hp = D.moves.filter(function (x) { return x.vtype; });
  assert.deepStrictEqual(hp.map(function (x) { return x.name; }), ['Hidden Power']);
  var m = { dvs: [0, 0, 0, 0, 0, 0] };
  assert.strictEqual(E.moveType(hp[0], m), tid('Fighting'));
  m.dvs = [15, 15, 15, 15, 15, 15]; assert.strictEqual(E.moveType(hp[0], m), tid('Fairy'));
  assert.strictEqual(E.moveType(D.moves[0], m), D.moves[0].type);
});

t('move category: the Physical/Special split option, otherwise decided by the type', function () {
  var fl = E.moveById[mid('Flamethrower')], eq = E.moveById[mid('Earthquake')], sb = E.moveById[mid('Shadow Ball')], ts = E.moveById[mid('Toxic')];
  assert.strictEqual(E.moveCategory(fl, { pss: true }), 1); assert.strictEqual(E.moveCategory(sb, { pss: true }), 1);
  assert.strictEqual(E.moveCategory(fl, { pss: false }), 1);                          // Fire >= SPECIAL_TYPES
  assert.strictEqual(E.moveCategory(eq, { pss: false }), 0);
  assert.strictEqual(E.moveCategory(sb, { pss: false }), 0);                          // Ghost is a physical type without the split
  assert.strictEqual(E.moveCategory(ts, { pss: false }), 2);                          // status stays status
  var hpm = E.moveById[mid('Hidden Power')];
  assert.strictEqual(E.moveCategory(hpm, { pss: false }, { dvs: [0, 0, 0, 0, 0, 0] }), 0);   // Fighting -> physical
  assert.strictEqual(E.moveCategory(hpm, { pss: false }, { dvs: [15, 15, 15, 15, 15, 15] }), 1); // Fairy -> special
});

t('coverage groups the best move per defending type and skips status and fixed-damage moves', function () {
  var m = mkMon(PIKACHU, 0, 50);
  m.moves = [mid('Flamethrower'), mid('Earthquake'), mid('Toxic'), mid('Seismic Toss')];
  var c = E.coverage(m), name = function (i) { return D.types[i]; };
  assert.deepStrictEqual(c.moves.map(function (u) { return u.name; }), ['Flamethrower', 'Earthquake']);
  assert.deepStrictEqual(c.skipped.map(function (u) { return u.name + ':' + u.why; }), ['Toxic:status', 'Seismic Toss:fixed']);
  var sup = c.groups['super'].map(name).sort();
  assert.deepStrictEqual(sup, ['Bug', 'Electric', 'Fire', 'Grass', 'Ice', 'Poison', 'Rock', 'Steel'].sort());
  assert.strictEqual(c.groups.neutral.concat(c.groups.resisted, c.groups.immune, c.groups['super']).length, 18);
  assert(c.groups.resisted.indexOf(tid('Dragon')) >= 0 || c.groups.neutral.indexOf(tid('Dragon')) >= 0);
  // best-of: Water is resisted by Fire but Earthquake hits it for 1x
  assert.strictEqual(c.groups.neutral.indexOf(tid('Water')) >= 0, true);
  // a single Ground move: Flying is immune
  m.moves = [mid('Earthquake'), 0, 0, 0]; c = E.coverage(m);
  assert.deepStrictEqual(c.groups.immune.map(name), ['Flying']);
  assert.deepStrictEqual(c.moves[0].mults.length, 18);
  m.moves = [mid('Toxic'), 0, 0, 0]; c = E.coverage(m);
  assert.strictEqual(c.moves.length, 0); assert.strictEqual(c.groups['super'].length, 0);
  // Hidden Power follows the IVs
  m.moves = [mid('Hidden Power'), 0, 0, 0]; m.dvs = [0, 0, 0, 0, 0, 0];
  assert.strictEqual(E.coverage(m).moves[0].type, tid('Fighting'));
  m.dvs = [15, 15, 15, 15, 15, 15];
  assert.strictEqual(E.coverage(m).moves[0].type, tid('Fairy'));
});

console.log('\n' + pass + ' tests passed');
