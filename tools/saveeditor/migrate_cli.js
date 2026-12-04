#!/usr/bin/env node
/* Command line front end for migrate.js (version 10 -> 11 save converter).
 *
 *   node tools/saveeditor/migrate_cli.js old.sav new.sav
 *   node tools/saveeditor/migrate_cli.js --batch IN_DIR OUT_DIR     (used by verify_migrate_vs_cli.py)
 *
 * Exit status 0 when the save was converted, 1 otherwise.
 */
'use strict';
var fs = require('fs'), path = require('path');
var M = require('./migrate.js').create(JSON.parse(fs.readFileSync(path.join(__dirname, 'migrate_data.json'), 'utf8')));

function one(inp, out) {
  var r = M.convert10to11(new Uint8Array(fs.readFileSync(inp)));
  if (r.ok) fs.writeFileSync(out, Buffer.from(r.bytes));
  return r;
}

var a = process.argv.slice(2);
if (a[0] === '--batch' && a.length === 3) {
  fs.mkdirSync(a[2], { recursive: true });
  var results = {};
  fs.readdirSync(a[1]).filter(function (f) { return /\.sav$/.test(f); }).sort().forEach(function (f) {
    var r;
    try { r = one(path.join(a[1], f), path.join(a[2], f)); }
    catch (e) { r = { ok: false, error: 'EXC ' + e.message }; }
    results[f] = { ok: r.ok, error: r.error, arbok: r.stats && r.stats.arbok, counters: r.stats && r.stats.counters };
  });
  fs.writeFileSync(path.join(a[2], 'results.json'), JSON.stringify(results));
  console.log(Object.keys(results).length + ' file diproses');
} else if (a.length === 2) {
  var r = one(a[0], a[1]);
  r.log.forEach(function (l) { console.log((l.level === 'warn' ? 'peringatan: ' : '') + l.text); });
  if (!r.ok) { console.error('GAGAL: ' + r.error); process.exit(1); }
  console.log('Tersimpan: ' + a[1]);
} else {
  console.error('pemakaian: node migrate_cli.js lama.sav baru.sav');
  process.exit(2);
}
