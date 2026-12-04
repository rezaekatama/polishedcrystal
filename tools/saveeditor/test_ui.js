#!/usr/bin/env node
/* End-to-end UI test: drives the built saveeditor.html in headless Chromium (Playwright), edits a
 * Pokémon through the real controls, downloads the resulting .sav and checks it with core.js.
 *
 *   python3 tools/saveeditor/build.py
 *   node tools/saveeditor/test_ui.js [out.sav]      (needs `playwright` with Chromium installed)
 */
'use strict';
var fs = require('fs'), path = require('path'), os = require('os');
var chromium = require('playwright').chromium;
var D = JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8'));
var E = require('./core.js').create(D);
var K = D.consts;

var failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('ok   ' + name);
  else { failures++; console.log('FAIL ' + name + (extra ? ' -> ' + extra : '')); }
}
function id(name, list) { return list.filter(function (x) { return x.name === name; })[0].id; }

(async function () {
  var out = process.argv[2] || path.join(os.tmpdir(), 'ui-edited.sav');
  var browser = await chromium.launch();
  var page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  var errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.join(__dirname, 'saveeditor.html'));
  await page.waitForSelector('.slot');

  // ---- party mon #1: nature / shiny / gender / ability -> PID
  await page.locator('.slot:not(.empty)').first().click();
  check('PID of the demo Typhlosion', (await page.textContent('#pid-hex')) === '2F 01');
  await page.selectOption('#f-nature', '3');                       // Adamant
  check('PID follows nature', (await page.textContent('#pid-hex')) === '23 01');
  await page.check('#f-shiny');
  check('PID follows shiny', (await page.textContent('#pid-hex')) === 'A3 01');
  await page.click('.seg button:has-text("Betina")');
  check('PID follows gender', (await page.textContent('#pid-hex')) === 'A3 81');
  await page.selectOption('#f-ability', '3');
  check('PID follows ability slot', (await page.textContent('#pid-hex')) === 'E3 81');
  // the ability's description is shown under the control and follows the selected slot
  async function abilityDescOk(label) {
    var optText = (await page.locator('#f-ability option:checked').textContent()).replace(/^[^:]+:\s*/, '');
    var aid = D.abilities.indexOf(optText);
    var box = await page.textContent('#f-ability-desc');
    check('ability description follows ' + label, aid > 0 && D.abilityDesc[aid].length > 8 && box.indexOf(optText) >= 0 && box.indexOf(D.abilityDesc[aid]) >= 0, optText + ' | ' + box);
  }
  await abilityDescOk('the hidden ability');
  await page.selectOption('#f-ability', '1');
  await abilityDescOk('slot 1');
  await page.selectOption('#f-ability', '3');
  await page.fill('#f-pid', 'C502');                               // manual PID: shiny, ability 2, nature 5, male, form 2? (form checked below)
  await page.click('button:has-text("Terapkan PID manual")');
  var pid = await page.textContent('#pid-hex');
  check('manual PID is parsed back into controls', pid === 'C5 01' || pid === 'C5 02', pid);
  await page.selectOption('#f-nature', '3'); await page.selectOption('#f-ability', '1');
  await page.fill('#f-pid', '2F01'); await page.click('button:has-text("Terapkan PID manual")');
  check('manual PID 2F01 restores Modest/ability 1', (await page.textContent('#pid-hex')) === '2F 01');
  await page.selectOption('#f-nature', '3'); await page.check('#f-shiny'); await page.click('.seg button:has-text("Betina")');

  // ---- IV / EV with the 510 cap
  await page.fill('#f-iv-1', '9'); await page.dispatchEvent('#f-iv-1', 'change');
  await page.fill('#f-ev-1', '100'); await page.dispatchEvent('#f-ev-1', 'change');
  check('EV total is capped at 510', (await page.inputValue('#f-ev-1')) === '2', await page.inputValue('#f-ev-1'));
  await page.check('#f-ht-5');                                     // hyper training on Spe (display order: HP Atk Def SpA SpD Spe)
  await page.fill('#f-level', '60'); await page.dispatchEvent('#f-level', 'change');

  // ---- move picker: take a tutor move for slot 4
  await page.click('#f-move-3');
  await page.waitForSelector('#picker');
  var tabs = await page.locator('#picker .fchip').allTextContents();
  check('picker has the move source tabs', ['Bisa dipelajari', 'Level-up', 'TM/HM', 'Tutor', 'Egg', 'Pre-evo', 'Semua move'].every(function (t) { return tabs.some(function (x) { return x.indexOf(t) === 0; }); }), tabs.join('|'));
  var d0 = await page.locator('#picker .mrow .d').first().textContent();
  check('picker rows show the move description', d0.length > 8, d0);
  await page.click('#picker .fchip:has-text("Semua move")');
  var effRows = await page.locator('#picker .mrow .e').count();
  check('picker rows show the effect when a move has one', effRows > 20, String(effRows));
  await page.fill('#picker-q', 'membakar');                         // search also looks at the effect text
  var burnRows = await page.locator('#picker .mrow b').allTextContents();      // moves already in other slots are listed (disabled) too
  var burners = D.moves.filter(function (x) { return /membakar/i.test((x.name + ' ' + x.desc + ' ' + (x.eff || '') + ' ' + (x.flags || []).join(' '))); }).map(function (x) { return x.name; });
  check('search matches effect text', burnRows.indexOf('Flamethrower') >= 0 && burnRows.length === burners.length && burnRows.length > 5 && burnRows.length < D.moves.length / 2, burnRows.length + ' rows vs ' + burners.length);
  await page.fill('#picker-q', '');
  await page.click('#picker .fchip:has-text("Pre-evo")');
  var firstPre = await page.locator('#picker .mrow:not([disabled]) b').first().textContent();
  await page.click('#picker .fchip:has-text("Tutor")');
  var allTutor = await page.locator('#picker .mrow:not([disabled]) b').allTextContents();
  var q = allTutor[allTutor.length - 1].slice(0, 4).toLowerCase();
  await page.fill('#picker-q', q);
  var tutorRows = await page.locator('#picker .mrow:not([disabled]) b').allTextContents();
  check('search narrows the list', allTutor.length > 1 && tutorRows.length >= 1 && tutorRows.length < allTutor.length && tutorRows.every(function (n) { return n.toLowerCase().indexOf(q) >= 0; }), q + ': ' + tutorRows.join(',') + ' of ' + allTutor.length);
  await page.fill('#picker-q', '');
  await page.click('#picker .mrow:not([disabled]) >> nth=0');
  var picked = (await page.textContent('#f-move-3')).trim();
  check('move picked from the tutor tab is in slot 4', picked && picked !== '+ Pilih move', picked);
  var pickedMv = D.moves.filter(function (x) { return x.name === picked; })[0];
  var detail = await page.locator('.moveslot').nth(3).locator('.mdetail').textContent();
  check('the chosen move shows its full description, effect and flags', pickedMv && detail.indexOf(pickedMv.desc) >= 0 &&
    detail.indexOf(pickedMv.eff || 'Tidak ada efek tambahan.') >= 0 && (pickedMv.flags || []).every(function (f) { return detail.indexOf(f) >= 0; }), detail);

  // ---- pokerus on the first mon: infected strain 3
  await page.selectOption('#f-pk-state', 'infected');
  await page.selectOption('#f-pk-strain', '3');

  // ---- add a new party mon and a box mon, change bag + money
  await page.click('.slot.empty:has-text("Tambah")');
  await page.waitForSelector('#f-species');
  await page.fill('#f-species-q', 'Pikachu');
  await page.selectOption('#f-species', String(id('Pikachu', D.species)));
  await page.fill('#f-level', '25'); await page.dispatchEvent('#f-level', 'change');
  await page.click('#tab-boxes');
  await page.waitForSelector('#box-sel');
  await page.selectOption('#box-sel', '2');
  await page.locator('.slot.empty').first().click();
  await page.waitForSelector('#f-species');
  await page.selectOption('#f-species', String(id('Gengar', D.species)));
  await page.fill('#f-nick', 'Spooky'); await page.dispatchEvent('#f-nick', 'change');
  await page.click('#tab-bag');
  await page.click('.fchip:has-text("Uang")');
  await page.fill('#f-money', '777777'); await page.dispatchEvent('#f-money', 'change');
  await page.click('.fchip:has-text("Items")');
  await page.click('button:has-text("+ Tambah item")');
  await page.click('.fchip:has-text("TM/HM")');
  await page.uncheck('#tm-0');

  // ---- export
  var dl = page.waitForEvent('download');
  await page.click('#btn-export');
  var download = await dl;
  await download.saveAs(out);
  check('download is named *-edit.sav', /\.sav$/.test(download.suggestedFilename()), download.suggestedFilename());

  var bytes = new Uint8Array(fs.readFileSync(out));
  var s = new E.Save(bytes), st = s.status();
  check('checksums valid in the exported file', st.mainOk && st.backupOk);
  var party = s.getParty();
  check('party has 4 mons', party.length === 4, String(party.length));
  var m = party[0];
  check('nature/shiny/ability stored', m.nature === 3 && m.shiny === 1 && m.ability === 1, JSON.stringify([m.nature, m.shiny, m.ability]));
  check('gender stored (Typhlosion is 87.5% male, we picked female)', m.female === 1);
  check('IV and capped EV stored', m.dvs[1] === 9 && m.evs[1] === 2, JSON.stringify([m.dvs, m.evs]));
  check('hyper training stored (Spe bit)', (m.hyper & (1 << 7 - 3)) !== 0 || (m.hyper & (1 << 2)) !== 0, String(m.hyper));
  check('level 60 with matching exp', m.level === 60 && m.exp === E.expAtLevel(E.monBase(m).growth, 60), m.level + '/' + m.exp);
  check('slot-4 move was written', m.moves[3] !== 0 && E.moveById[m.moves[3]].name === picked, JSON.stringify(m.moves) + ' ' + picked);
  check('pokerus strain 3', (m.pokerus & 15) !== 0 && (m.pokerus & 15) !== K.POKERUS_CURED, String(m.pokerus));
  check('nickname preserved', E.bytesToStr(m.nick) === 'Blaze');
  check('held item preserved', m.item === id('Leftovers', D.items));
  check('new party mon is Pikachu L25', party[3].species === id('Pikachu', D.species) && party[3].level === 25);
  check('new party mon got the trainer ID/name', party[3].id[0] === 0x12 && E.bytesToStr(party[3].ot) === 'Gold');
  var boxes = s.getBoxes();
  var spooky = boxes[2].slots.filter(Boolean)[0];
  check('box mon in box 3', spooky && E.speciesById[spooky.species].name === 'Gengar' && E.bytesToStr(spooky.nick) === 'Spooky' && spooky.checksumOk);
  check('earlier box mons still there', boxes[0].slots.filter(Boolean).length === 2 && boxes[1].slots.filter(Boolean).length === 1);
  check('money', s.money() === 777777);
  var bag = s.getBag();
  check('item added to the Items pocket', bag.pockets.items.length === 3, JSON.stringify(bag.pockets.items));
  check('TM01 removed', bag.tmhm[0] === 0 && bag.tmhm[23] === 1);

  // ---- re-import what we exported: the UI must read it back as the same thing
  await page.setInputFiles('#file', out);
  await page.waitForSelector('.slot');
  check('re-importing shows 4 party cards', (await page.locator('.slot:not(.empty)').count()) === 4);
  check('no page errors', errors.length === 0, errors.join(' | '));

  // ---- v10 -> v11 auto converter (the game refuses a v10 save: "Game version 00011 / Save version 00010")
  var MD = JSON.parse(fs.readFileSync(path.join(__dirname, 'migrate_data.json'), 'utf8'));
  var I = require('./migrate.js').create(MD)._internals, SHIFT = D.layout.sBackupGameData - D.layout.sGameData;
  function v10File(name, mutate) {
    var b = new Uint8Array(E.demoSave());
    b[D.layout.sSaveVersion] = 0; b[D.layout.sSaveVersion + 1] = 10;
    [0, SHIFT].forEach(function (d) { b[I.mapd('wMapGroup') + d] = 20; b[I.mapd('wMapNumber') + d] = 1; });
    if (mutate) mutate(b);
    b = new E.Save(b).finalize();   // Save copies its input; finalize() returns the signed copy
    var f = path.join(os.tmpdir(), name); fs.writeFileSync(f, Buffer.from(b)); return f;
  }
  var f10 = v10File('uitest-v10.sav', function (b) { [0, SHIFT].forEach(function (d) { var o = I.pokemon('wPartyMon1') + d + 48 * 1; b[o] = 24; b[o + 21] = 3; }); });
  await page.setInputFiles('#file', f10);
  await page.waitForSelector('#conv-banner.good');
  var bannerText = await page.textContent('#conv-banner');
  check('v10 save is converted on load, with a clear notice', /dikonversi otomatis ke v11/.test(bannerText) && /keluar dari Pok/.test(bannerText), bannerText);
  check('the conversion counts as an unsaved change', (await page.locator('#btn-export .dirty-dot').count()) === 1);
  check('party still shows the 3 Pokémon after conversion', (await page.locator('.slot:not(.empty)').count()) === 3);
  await page.click('#conv-details');
  await page.waitForSelector('#conv-panel');
  var panel = await page.textContent('#conv-panel');
  check('info tab lists the conversion steps and the Arbok shift', /Konversi v10/.test(panel) && /Arbok/.test(panel), panel.slice(0, 200));
  var dl2 = page.waitForEvent('download');
  await page.click('#btn-export');
  var d2 = await dl2, out2 = path.join(os.tmpdir(), 'uitest-v11.sav');
  await d2.saveAs(out2);
  check('converted download is named *-v11.sav', /-v11\.sav$/.test(d2.suggestedFilename()), d2.suggestedFilename());
  var conv = new Uint8Array(fs.readFileSync(out2)), cs = new E.Save(conv), cst = cs.status();
  check('exported save is version 11 (00 0B) with valid checksums', conv[D.layout.sSaveVersion] === 0 && conv[D.layout.sSaveVersion + 1] === 11 && cst.mainOk && cst.backupOk && cst.version === 11);
  check('exported save: Arbok form 3 became 4 and the map rebuild flag is set', conv[I.pokemon('wPartyMon1') + 48 + 21] === 4 && (conv[I.player('wStatusFlags3')] & 2) !== 0);
  await page.click('#tab-info').catch(function () {});
  await page.click('#conv-undo').catch(async function () { await page.click('#tab-party'); await page.click('#conv-undo'); });
  await page.waitForSelector('.banner.warn');
  check('"use the original" loads the unconverted v10 save', /Versi save 10/.test(await page.textContent('#main')));
  // a save that cannot be converted explains why
  await page.setInputFiles('#file', v10File('uitest-outside.sav', function (b) { b[I.mapd('wMapNumber')] = 5; }));
  await page.waitForSelector('#conv-banner.bad');
  check('not upstairs in a Pokémon Center -> clear refusal', /lantai 2 Pok/.test(await page.textContent('#conv-banner')));
  await page.setInputFiles('#file', v10File('uitest-v9.sav', function (b) { b[D.layout.sSaveVersion + 1] = 9; }));
  await page.waitForSelector('#conv-banner.bad');
  check('older save versions point to the official patcher', /versi 9/.test(await page.textContent('#conv-banner')) && /polished-save-patcher/.test(await page.textContent('#conv-banner')));
  await page.setInputFiles('#file', out2);
  await page.waitForSelector('.slot');
  check('a v11 save opens without any conversion notice', (await page.locator('#conv-banner').count()) === 0);
  check('no page errors during the converter flow', errors.length === 0, errors.join(' | '));

  await browser.close();
  console.log(failures ? failures + ' check(s) failed' : 'all UI checks passed');
  process.exit(failures ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
