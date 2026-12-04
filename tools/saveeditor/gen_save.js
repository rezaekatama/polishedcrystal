#!/usr/bin/env node
/* Build a synthetic .sav with core.js (party + bag + 400 box mons spread over every pokedb
 * section/bank) and print the expected values as JSON.  Used by verify_save_in_emulator.py.
 * Usage: node gen_save.js out.sav [seed]
 */
'use strict';
var fs = require('fs'), path = require('path');
var D = JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8'));
var E = require('./core.js').create(D);
var K = D.consts, L = D.layout;
var seed = +process.argv[3] || 777;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function ri(n) { return Math.floor(rnd() * n); }
function pick(a) { return a[ri(a.length)]; }

var b = new Uint8Array(0x8000);
b[L.sCheckValue1] = K.SAVE_CHECK_VALUE_1; b[L.sCheckValue2] = K.SAVE_CHECK_VALUE_2;
b[L.sSaveVersion] = K.SAVE_VERSION >> 8; b[L.sSaveVersion + 1] = K.SAVE_VERSION & 255; // big endian
// game options the editor reads from the save: natures on, modern EVs (same as the emulator harness)
b[L.sOptions + (L.wInitialOptions - L.wOptions)] = 1;
b[L.sOptions + (L.wInitialOptions2 - L.wOptions)] = 2;
var s = new E.Save(b);
s.copies.forEach(function (c) {
  E.POCKETS.forEach(function (p) { var o = s.wOff(c, L[p.num]); s.b[o] = 0; s.b[o + 1] = 0xff; });
});

function randMon() {
  var sp = pick(D.species), f = pick(sp.forms);
  var m = E.baseMon();
  m.species = sp.id; m.form = f.form; m.level = 2 + ri(99);
  m.nature = ri(25); m.shiny = ri(2); m.female = ri(2); m.ability = 1 + ri(3);
  m.dvs = [ri(16), ri(16), ri(16), ri(16), ri(16), ri(16)];
  m.evs = [ri(100), ri(100), ri(100), ri(100), ri(10), 0];
  m.hyper = ri(64) << 2; m.item = pick(D.items).id;
  m.moves = [pick(D.moves).id, pick(D.moves).id, 0, 0]; m.ppUps = [ri(4), ri(4), 0, 0];
  m.id = [ri(256), ri(256)]; m.exp = E.expAtLevel(E.monBase(m).growth, m.level);
  m.nick = E.strToBytes('N' + ri(1000), 10); m.ot = E.strToBytes('OT' + ri(100), 7);
  m.happiness = ri(256); m.pokerus = 0x20 | pick([0, 1, 2, 4, 8, 13]);
  return m;
}
var party = []; for (var i = 0; i < 6; i++) party.push(randMon());
s.setParty(party);

var bag = s.getBag(), item = function (n) { return D.items.filter(function (x) { return x.name === n; })[0].id; };
bag.pockets.items = [{ id: item('Leftovers'), qty: 1 }, { id: item('Repel'), qty: 77 }];
bag.pockets.medicine = [{ id: item('Max Potion'), qty: 12 }, { id: item('Full Restore'), qty: 3 }];
bag.pockets.balls = [{ id: item('Master Ball'), qty: 5 }];
bag.pockets.berries = [{ id: item('Oran Berry'), qty: 9 }];
bag.pockets.pc = [{ id: item('Rare Candy'), qty: 99 }];
bag.key = [1, 2, 36]; bag.tmhm[0] = 1; bag.tmhm[24] = 1; bag.tmhm[K.NUM_TMS + 2] = 1;
s.setBag(bag);
s.setMoney(424242);

var boxMons = [];
for (var bx = 0; bx < K.NUM_BOXES; bx++) for (var sl = 0; sl < K.MONS_PER_BOX; sl++) {
  var m = randMon();
  if (!s.setBoxMon(bx, sl, m)) throw new Error('database full');
  boxMons.push({ box: bx + 1, slot: sl + 1 });
}
s.finalize();
fs.writeFileSync(process.argv[2], Buffer.from(s.b));

// expectations come from re-reading the file we just wrote
var s2 = new E.Save(s.b), P = s2.getParty(), B = s2.getBoxes(), opts = s2.options();
function exp(m) {
  var st = E.calcStats(m, { natures: true, evMode: 2, perfectIVs: false });
  return { species: m.species & 0xff, personality: E.packPersonality(m), level: m.level, id: m.id, item: m.item,
           moves: m.moves, stats: st, nick: m.nick, ot: m.ot, hyper: m.hyper & 0xfc, exp: m.exp };
}
// the game's initial options in this synthetic save are zero; tests set them in the emulator
console.log(JSON.stringify({
  party: P.map(exp), bag: s2.getBag(), money: s2.money(),
  boxes: boxMons.map(function (p) { return { box: p.box, slot: p.slot, e: exp(B[p.box - 1].slots[p.slot - 1]), db: B[p.box - 1].slots[p.slot - 1]._db }; })
}));
