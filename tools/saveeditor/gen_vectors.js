#!/usr/bin/env node
/* Emit random test vectors (box-format entries made by core.js plus the values the
 * editor expects the *game* to decode from them) as JSON on stdout.
 * Consumed by verify_in_emulator.py.  Usage: node gen_vectors.js [count] [seed]
 */
'use strict';
var fs = require('fs'), path = require('path');
var D = JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8'));
var E = require('./core.js').create(D);
var K = D.consts;

var count = +process.argv[2] || 80, seed = +process.argv[3] || 12345;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function ri(n) { return Math.floor(rnd() * n); }
function pick(a) { return a[ri(a.length)]; }

var chars = E.validNameChars().split('').filter(function (c) { return c.length === 1; });
function rname(max) { var n = ri(max + 1), s = ''; for (var i = 0; i < n; i++) s += pick(chars); return s; }

var OPTS = { natures: true, evMode: 2, perfectIVs: false };
var out = [];
for (var i = 0; i < count; i++) {
  var sp = pick(D.species), f = pick(sp.forms);
  var m = E.baseMon();
  m.species = sp.id; m.form = f.form; m.level = 2 + ri(99);
  m.nature = ri(25); m.shiny = ri(2); m.female = ri(2); m.ability = 1 + ri(3);
  m.isEgg = 0;
  m.dvs = [ri(16), ri(16), ri(16), ri(16), ri(16), ri(16)];
  m.evs = [ri(253), ri(253), ri(253), ri(253), ri(253), ri(253)];
  m.hyper = ri(64) << 2;
  m.item = pick(D.items).id;
  m.moves = [pick(D.moves).id, ri(3) ? pick(D.moves).id : 0, 0, 0];
  if (!m.moves[1]) m.moves = [m.moves[0], 0, 0, 0]; else if (ri(2)) m.moves[2] = pick(D.moves).id;
  m.ppUps = [ri(4), ri(4), ri(4), ri(4)];
  m.id = [ri(256), ri(256)];
  m.exp = E.expAtLevel(E.monBase(m).growth, m.level);
  m.happiness = ri(256); m.pokerus = ri(256);
  m.caughtTime = ri(4); m.caughtBall = ri(32); m.caughtLevel = ri(100); m.caughtLocation = ri(256);
  m.nick = E.strToBytes(rname(10), 10); m.ot = E.strToBytes(rname(7), 7);
  var buf = new Uint8Array(K.SAVEMON_STRUCT_LENGTH);
  E.encodeBoxMon(buf, 0, m);
  var dec = E.decodeBoxMon(buf, 0);   // what we think we wrote
  var stats = E.calcStats(dec, OPTS);
  out.push({
    encoded: Array.prototype.slice.call(buf),
    expect: {
      species: m.species & 0xff, personality: E.packPersonality(m), level: m.level, id: m.id,
      evs: m.evs, dvs: [(m.dvs[0] << 4) | m.dvs[1], (m.dvs[2] << 4) | m.dvs[3], (m.dvs[4] << 4) | m.dvs[5]],
      item: m.item, moves: m.moves,
      pp: m.moves.map(function (mv, k) { return (m.ppUps[k] << 6) | (mv ? E.maxPP(mv, m.ppUps[k]) : 0); }),
      stats: stats, hyper: m.hyper,
      nick: E.strToBytes(E.bytesToStr(m.nick), 10), ot: E.strToBytes(E.bytesToStr(m.ot), 7),
      exp: m.exp, happiness: m.happiness, pokerus: m.pokerus
    },
    label: sp.name + ' ' + f.label + ' L' + m.level
  });
}
process.stdout.write(JSON.stringify({ opts: { natures: 1, evMode: 2 }, vectors: out }));
