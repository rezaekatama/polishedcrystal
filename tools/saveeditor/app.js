/* Polished Crystal save editor - UI.  Depends on core.js (PCSaveEditor) and the data.json blob.
 * All text that comes from a save file (nicknames, OT names) is set with textContent only. */
(function () {
  'use strict';

  var D, E, K, L, M;
  var S = {
    sav: null, name: '', demo: false, size: 0, status: null, opts: null, trainer: null, conv: null, orig: null,
    party: [], boxes: [], bag: null, money: 0,
    tab: 'party', box: 0, sel: null, clip: null, bagTab: 'items', dirty: false, bagDirty: false, partyLen: 0,
    optsOpen: false, optsKey: '', optsOrig: null, optsDirty: false
  };
  var DL = null; // `downloads` capability when the page runs inside the Claude viewer
  var STAT_ORDER = [0, 1, 2, 4, 5, 3];            // HP Atk Def SpA SpD Spe (core order is HP Atk Def Spe SpA SpD)
  var STAT_NAME = ['HP', 'Atk', 'Def', 'Spe', 'SpA', 'SpD'];
  var NATURE_STATS = ['Atk', 'Def', 'Spe', 'SpA', 'SpD'];
  var CAT_SHORT = ['Fisik', 'Spesial', 'Status'];

  // ------------------------------------------------------------------ dom helpers
  function $(s, r) { return (r || document).querySelector(s); }
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    (function add(list) {
      list.forEach(function (c) {
        if (c == null || c === false) return;
        if (Array.isArray(c)) add(c); else el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
      });
    })(Array.prototype.slice.call(arguments, 2));
    return el;
  }
  function clamp(v, lo, hi) { v = Math.round(+v); if (isNaN(v)) v = lo; return Math.max(lo, Math.min(hi, v)); }
  function pad3(n) { return ('00' + n).slice(-3); }
  function hex2(n) { return ('0' + (n & 255).toString(16)).slice(-2).toUpperCase(); }
  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 4200);
  }
  function typeChip(i) {
    var c = h('span', { class: 'type', text: D.types[i] || '?' });
    c.style.background = 'var(--ty' + (D.types[i] ? i : 18) + ')';
    return c;
  }

  // ------------------------------------------------------------------ names / info about a mon
  function speciesOf(m) { return E.speciesById[m.species]; }
  function speciesName(m) { var s = speciesOf(m); return s ? s.name : 'Spesies #' + m.species; }
  function formLabelOf(m) {
    var s = speciesOf(m); if (!s || s.forms.length < 2) return '';
    var f = s.forms.filter(function (x) { return x.form === m.form; })[0];
    return f ? f.label : 'Form ' + m.form;
  }
  function nickOf(m) { return E.bytesToStr(m.nick); }
  function displayName(m) {
    if (m.isEgg) return 'Egg';
    var n = nickOf(m); return n || speciesName(m);
  }
  function genderSymbol(m) {
    var g = E.effectiveGender(m); return g === 'M' ? '♂' : g === 'F' ? '♀' : '';
  }
  function markDirty(m) {
    if (m) m._dirty = true;
    S.dirty = true; syncHeader();
  }

  // pokérus: lower nibble = state (constants/pokemon_data_constants.asm POKERUS_CURED, engine/events/pokerus)
  function pkrsDecode(v) {
    var n = v & 15;
    if (n === 0) return { state: 'none' };
    if (n === K.POKERUS_CURED) return { state: 'cured' };
    for (var s = 1; s <= 4; s++) for (var d = 1; d <= s; d++) {
      if ((((1 << (5 - s)) - 1) << (s - d)) === n) return { state: 'infected', strain: s, days: d };
    }
    return { state: 'raw', n: n };
  }
  function pkrsNibble(state, strain, days) {
    if (state === 'none') return 0;
    if (state === 'cured') return K.POKERUS_CURED;
    return ((1 << (5 - strain)) - 1) << (strain - days);
  }

  // ------------------------------------------------------------------ loading
  /** Save version 10 cannot Continue on a version 11 ROM; convert it on load (the original bytes are kept in S.orig). */
  function maybeConvert(bytes, noConvert) {
    var det = M.detect(bytes), out = { bytes: bytes, conv: null, orig: null };
    if (noConvert || det.kind === 'current' || det.kind === 'invalid') return out;
    if (det.kind === 'convertible') {
      var r;
      try { r = M.convert10to11(bytes); } catch (e) { r = { ok: false, error: 'Kesalahan internal: ' + e.message, log: [] }; }
      if (r.ok) { out.bytes = r.bytes; out.orig = bytes; out.conv = { ok: true, from: det.version, log: r.log, stats: r.stats }; }
      else out.conv = { ok: false, from: det.version, error: r.error, log: r.log };
    } else if (det.kind === 'older') out.conv = { ok: false, older: true, from: det.version };
    return out;
  }
  function loadSave(rawBytes, name, demo, noConvert) {
    var sav, prep = maybeConvert(rawBytes, noConvert), bytes = prep.bytes;
    try { sav = new E.Save(bytes); } catch (e) { toast(e.message); return false; }
    var st = sav.status();
    if (!st.checkValues) { toast('Ini bukan save Polished Crystal (penanda save tidak cocok).'); return false; }
    S.conv = prep.conv; S.orig = prep.orig; S.rawName = name;
    S.sav = sav; S.name = name; S.demo = !!demo; S.size = bytes.length; S.status = st;
    S.opts = sav.options(); optsSnapshot(); S.trainer = sav.trainer(); S.party = sav.getParty();
    S.boxes = sav.getBoxes().map(function (bx) {
      return { name: bx.name, theme: bx.theme, slots: bx.slots, orig: bx.slots.map(Boolean), origName: bx.name.slice() };
    });
    S.bag = sav.getBag(); S.money = sav.money();
    S.sel = null; S.clip = null; S.dirty = !!(S.conv && S.conv.ok); S.bagDirty = false; S.partyLen = S.party.length; S.box = 0;
    S.tab = 'party';
    renderAll();
    return true;
  }
  function readFile(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var ok = loadSave(new Uint8Array(fr.result), file.name, false);
      if (ok) toast('Save dimuat: ' + file.name);
    };
    fr.onerror = function () { toast('File tidak bisa dibaca.'); };
    fr.readAsArrayBuffer(file);
  }

  // ------------------------------------------------------------------ export
  function applyToSave() {
    var sav = S.sav, full = false;
    // only rewrite what was edited: untouched party mons and bag stay byte-identical to the original save
    if (S.party.length !== S.partyLen || S.party.some(function (m) { return m._dirty; })) {
      S.party.forEach(function (m) { if (m._dirty) { m.hp = null; m.pp = null; } });
      sav.setParty(S.party, true);
    }
    S.boxes.forEach(function (bx, bi) {
      bx.slots.forEach(function (m, si) {
        if (m) { if (m._dirty && !sav.setBoxMon(bi, si, m)) full = true; }
        else if (bx.orig[si]) sav.setBoxMon(bi, si, null);
      });
      if (E.bytesToStr(bx.name) !== E.bytesToStr(bx.origName)) sav.setBoxName(bi, bx.name);
    });
    if (full) throw new Error('Database PC penuh, tidak ada tempat untuk Pokémon baru.');
    if (S.bagDirty) sav.setBag(S.bag);
    sav.setMoney(S.money);
    if (S.optsDirty) sav.setOptions(S.opts);       // both copies; untouched options leave the save byte-identical
    return sav.finalize();
  }
  function markClean() {
    optsSnapshot();
    S.party.forEach(function (m) { m._dirty = false; });
    S.boxes.forEach(function (bx) {
      bx.orig = bx.slots.map(Boolean); bx.origName = bx.name.slice();
      bx.slots.forEach(function (m) { if (m) m._dirty = false; });
    });
    S.dirty = false; S.bagDirty = false; S.partyLen = S.party.length; syncHeader(); syncOptsView();
  }
  function outName() {
    var base = (S.name || 'polished-crystal.sav').replace(/\.(zip)$/i, '');
    if (S.demo) return 'contoh-polished-crystal.sav';
    var suffix = S.conv && S.conv.ok ? '-v11' : '-edit';
    return /\.(sav|srm|ram)$/i.test(base) ? base.replace(/(\.[a-z]+)$/i, suffix + '$1') : base + suffix + '.sav';
  }
  function anchorDownload(bytes, filename) {
    var url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    var a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function doExport() {
    var bytes;
    try { bytes = applyToSave(); } catch (e) { toast(e.message); return; }
    var name = outName();
    if (DL) {
      var zip = E.zipStore([{ name: name, data: bytes }]);
      DL.save({ filename: name + '.zip', data: zip }).then(function () {
        markClean(); toast('Tersimpan sebagai ' + name + '.zip. Ekstrak dulu untuk mendapat file .sav.');
      }, function (err) {
        if (err && err.code === 'declined') toast('Unduhan dibatalkan.');
        else toast('Unduhan gagal (' + ((err && err.code) || 'tidak diketahui') + '). Coba tombol salin base64 di tab Info.');
      });
    } else {
      anchorDownload(bytes, name); markClean(); toast('Mengunduh ' + name);
    }
  }

  // ------------------------------------------------------------------ small widgets
  function field(id, label, control, cls) {
    return h('div', { class: 'field' + (cls ? ' ' + cls : '') }, h('label', { for: id, text: label }), control);
  }
  /** searchable select: a filter box shrinking a native <select> */
  function combo(id, items, value, onChange, label) {
    var q = h('input', { type: 'text', id: id + '-q', placeholder: 'Cari ' + label + '…', 'aria-label': 'Cari ' + label, autocomplete: 'off' });
    var sel = h('select', { id: id });
    function fill(text) {
      text = (text || '').toLowerCase(); sel.textContent = '';
      var shown = 0;
      items.forEach(function (it) {
        if (text && it.label.toLowerCase().indexOf(text) < 0 && it.v !== value) return;
        sel.appendChild(h('option', { value: it.v, selected: it.v === value }, it.label)); shown++;
      });
      if (text) sel.setAttribute('size', String(Math.max(2, Math.min(shown, 6)))); else sel.removeAttribute('size');
    }
    fill('');
    q.addEventListener('input', function () { fill(q.value); });
    sel.addEventListener('change', function () { value = +sel.value; q.value = ''; fill(''); onChange(value); });
    return h('div', { class: 'combo' }, q, sel);
  }
  function numInput(id, value, min, max, set) {
    var inp = h('input', { type: 'number', id: id, inputmode: 'numeric', min: min, max: max, value: value });
    inp.addEventListener('input', function () { if (inp.value !== '') set(clamp(inp.value, min, max), inp, false); });
    inp.addEventListener('change', function () { var v = clamp(inp.value, min, max); inp.value = v; set(v, inp, true); });
    return inp;
  }
  function selectInput(id, options, value, set) {
    var sel = h('select', { id: id });
    options.forEach(function (o) { sel.appendChild(h('option', { value: o[0], selected: String(o[0]) === String(value) }, o[1])); });
    sel.addEventListener('change', function () { set(sel.value); });
    return sel;
  }
  function seg(buttons) { return h('div', { class: 'seg', role: 'group' }, buttons); }

  // ------------------------------------------------------------------ new-game options
  // The screen shown at New Game (engine/menus/initial_options_menu.asm), in the game's own order.
  // `en` is the name the game shows; the text of each hint follows data/options/initial_options_descriptions.asm.
  var OPT_KEYS = ['natures', 'abilities', 'colorVary', 'perfectIVs', 'tradedObey', 'affection', 'pss', 'rtc', 'evolveInBattle', 'resetPrompt', 'evMode', 'exp'];
  function evText(n) { return n === K.EVS_OPT_MODERN ? 'Maks ' + K.MODERN_MAX_EV + ' EV per stat, total ' + K.MODERN_EV_LIMIT + '.' : 'Tiap stat bisa sampai 255 EV, seperti stat exp zaman Gen 1–2.'; }
  var OPT_DEFS = [];
  function buildOptDefs() {      // needs the game constants, so it runs once the data is loaded
  OPT_DEFS = [
    { k: 'natures', kind: 'switch', label: 'Nature', en: 'Natures', hint: 'Nature menaikkan satu stat dan menurunkan stat lain sebesar 10%. Mati: semua nature netral.' },
    { k: 'abilities', kind: 'switch', label: 'Ability', en: 'Abilities', hint: 'Ability bisa berefek di dalam maupun di luar pertarungan. Mati: ability tidak berlaku.' },
    { k: 'pss', kind: 'switch', label: 'Split fisik/spesial', en: 'Phys/Spcl split', hint: 'Aktif: tiap move fisik atau spesial sendiri-sendiri (gaya Gen 4). Mati: ditentukan tipe move (gaya Gen 1–3).' },
    { k: 'evMode', kind: 'seg', label: 'Perolehan EV', en: 'EV gain', choices: [
      [K.EVS_OPT_DISABLED, 'Mati', 'EV tidak didapat dan tidak memengaruhi stat.'],
      [K.EVS_OPT_CLASSIC, 'Klasik', evText(K.EVS_OPT_CLASSIC)],
      [K.EVS_OPT_MODERN, 'Modern', evText(K.EVS_OPT_MODERN)]] },
    { k: 'exp', kind: 'seg', label: 'Perolehan Exp', en: 'Experience gain', choices: [
      ['old', 'Lama', 'Rumus Gen 1–4: Exp tidak diskalakan oleh level lawan.'],
      ['new', 'Baru', 'Rumus Gen 5/7: Exp lebih besar dari lawan berlevel tinggi, lebih kecil dari lawan berlevel rendah.'],
      ['none', 'Mati', 'Tidak ada Exp dari battle (tantangan). Exp. Candy dan Rare Candy tetap bekerja.']] },
    { k: 'affection', kind: 'switch', label: 'Bonus keakraban', en: 'Affection bonus', hint: 'Pokémon yang akrab dengan Anda mendapat keuntungan di pertarungan (gaya Gen 6).' },
    { k: 'rtc', kind: 'switch', label: 'Real-time clock', en: 'Real-time clock', hint: 'Aktif: waktu dilacak lewat RTC. Matikan jika cartridge atau emulator tanpa RTC; satu hari di game lalu berlangsung ' + (24 / K.NO_RTC_SPEEDUP) + ' jam.' },
    { k: 'perfectIVs', kind: 'switch', label: 'IV sempurna', en: 'Perfect stats', hint: 'Stat dihitung seolah IV 15 untuk Pokémon Anda dan lawan. Nilai IV yang tersimpan tidak berubah.' },
    { k: 'tradedObey', kind: 'switch', label: 'Pokémon tukaran patuh', en: 'Traded mon obey', hint: 'Pokémon hasil tukar patuh dan bisa diberi nickname, tapi Exp. Point-nya tidak mendapat bonus.' },
    { k: 'evolveInBattle', kind: 'switch', label: 'Evolusi saat battle', en: 'Evolve in battle', hint: 'Pokémon bisa berevolusi di tengah battle trainer (terinspirasi anime).' },
    { k: 'colorVary', kind: 'switch', label: 'Variasi warna', en: 'Color variation', hint: 'Warna tiap Pokémon, biasa maupun shiny, sedikit bervariasi. Acak semu dan tidak terkait kualitas stat.' }
  ];
  }
  var EV_SHORT = ['EV mati', 'EV klasik', 'EV modern'];
  var EXP_SHORT = { old: 'Exp lama', 'new': 'Exp baru', none: 'tanpa Exp' };
  var OV = null; // widgets of the options panel currently on screen
  function optsKey(o) { return OPT_KEYS.map(function (k) { return String(o[k]); }).join('|'); }
  function optsSnapshot() {
    S.optsKey = optsKey(S.opts); S.optsDirty = false;
    S.optsOrig = {}; OPT_KEYS.forEach(function (k) { S.optsOrig[k] = S.opts[k]; });
  }
  function optSummary(o) {
    var on = OPT_DEFS.filter(function (d) { return d.kind === 'switch' && o[d.k]; }).map(function (d) { return d.label; });
    return 'Aktif: ' + (on.length ? on.join(', ') : 'tidak ada') + ' · ' + (EV_SHORT[o.evMode] || 'EV ?') + ' · ' + (EXP_SHORT[o.exp] || 'Exp ?');
  }
  /** push S.opts into the widgets, header and Info tab (never re-creates the panel, so keyboard focus stays put) */
  function syncOptsView() {
    var o = S.opts;
    if (OV) {
      OPT_DEFS.forEach(function (d) {
        if (d.kind === 'seg') {
          var cur = null;
          d.choices.forEach(function (c) {
            var on = o[d.k] === c[0]; if (on) cur = c;
            OV.seg[d.k][c[0]].setAttribute('aria-pressed', on ? 'true' : 'false');
          });
          OV.segHint[d.k].textContent = cur ? cur[2] : 'Nilai di save (' + o[d.k] + ') tidak dikenal. Pilih salah satu untuk menggantinya.';
        } else OV.sw[d.k].checked = !!o[d.k];
      });
      OV.reset.checked = !!o.resetPrompt;
      OV.changed.hidden = !S.optsDirty;
      OV.sum.textContent = optSummary(o);
    }
    var info = $('#info-opts'); if (info) info.textContent = optSummary(o);
  }
  function onOptsChange() {
    S.optsDirty = optsKey(S.opts) !== S.optsKey;
    if (S.optsDirty) S.dirty = true;
    syncOptsView(); syncHeader();
    // stat, EV limits, ability and move categories all depend on these options
    if (S.tab === 'party' || S.tab === 'boxes') rebuildEditor();
  }
  function renderOptions() {
    OV = { sw: {}, seg: {}, segHint: {} };
    var det = h('details', { class: 'panel opts', id: 'opts', open: S.optsOpen });
    det.addEventListener('toggle', function () { S.optsOpen = det.open; });
    OV.changed = h('span', { class: 'chip warn', id: 'opts-changed', text: 'diubah', hidden: !S.optsDirty });
    OV.sum = h('span', { class: 'optsum small muted', id: 'opts-sum' });
    det.appendChild(h('summary', null, h('span', { class: 'ttl', text: 'Opsi gameplay (seperti saat New Game)' }), OV.changed, OV.sum));
    var body = h('div', { class: 'optbody' });
    body.appendChild(h('p', { class: 'small muted', style: 'margin:10px 0 6px', text: 'Sama dengan layar opsi saat memulai game baru, tapi bisa diubah kapan saja untuk save ini. Berlaku untuk seluruh save; Pokémon yang sudah ada tidak diubah (IV dan EV tersimpan tetap, hanya cara game menghitungnya yang berbeda). Ditulis ke salinan utama dan cadangan saat Anda menekan “Unduh”.' }));
    var grid = h('div', { class: 'optgrid' });
    OPT_DEFS.forEach(function (d) {
      var id = 'opt-' + d.k, title = h('span', null, h('b', { text: d.label }), h('span', { class: 'en', text: d.en }));
      if (d.kind === 'switch') {
        var cb = h('input', { type: 'checkbox', id: id, checked: !!S.opts[d.k] });
        cb.addEventListener('change', function () { S.opts[d.k] = cb.checked; onOptsChange(); });
        OV.sw[d.k] = cb;
        grid.appendChild(h('label', { class: 'optrow', for: id }, cb, h('span', { class: 'ot' }, title, h('span', { class: 'od', text: d.hint }))));
        return;
      }
      OV.seg[d.k] = {}; OV.segHint[d.k] = h('span', { class: 'od', id: id + '-hint' });
      var group = h('div', { class: 'seg', role: 'group', 'aria-label': d.label + ' (' + d.en + ')', 'aria-describedby': id + '-hint' });
      d.choices.forEach(function (c) {
        var b = h('button', { type: 'button', id: id + '-' + c[0], 'aria-pressed': 'false' }, c[1]);
        b.addEventListener('click', function () { S.opts[d.k] = c[0]; onOptsChange(); });
        OV.seg[d.k][c[0]] = b; group.appendChild(b);
      });
      grid.appendChild(h('div', { class: 'optrow segrow' }, h('span', { class: 'ot' }, title, group, OV.segHint[d.k])));
    });
    body.appendChild(grid);
    OV.reset = h('input', { type: 'checkbox', id: 'opt-resetPrompt', checked: !!S.opts.resetPrompt });
    OV.reset.addEventListener('change', function () { S.opts.resetPrompt = OV.reset.checked; onOptsChange(); });
    body.appendChild(h('label', { class: 'optrow', for: 'opt-resetPrompt', style: 'margin-top:6px; border-top: 1px solid var(--line)' }, OV.reset,
      h('span', { class: 'ot' }, h('span', null, h('b', { text: 'Tampilkan layar opsi awal saat Continue' })),
        h('span', { class: 'od', text: 'Saat Anda memilih Continue, game membuka layar opsi awal yang sama seperti di New Game, lalu mematikan penanda ini sendiri. Cara resmi untuk mengubah opsi dari dalam game.' }))));
    body.appendChild(h('div', { class: 'row', style: 'margin-top:8px' },
      h('button', { class: 'btn sm', type: 'button', id: 'opt-default', onclick: function () {
        var d = E.defaultOptions; OPT_KEYS.forEach(function (k) { if (k !== 'resetPrompt') S.opts[k] = d[k]; });
        onOptsChange(); toast('Opsi diatur ke bawaan game baru.');
      } }, 'Bawaan game baru'),
      h('button', { class: 'btn sm ghost', type: 'button', id: 'opt-revert', onclick: function () {
        OPT_KEYS.forEach(function (k) { S.opts[k] = S.optsOrig[k]; });
        onOptsChange(); toast('Opsi dikembalikan ke isi save.');
      } }, 'Kembalikan ke isi save')));
    det.appendChild(body);
    syncOptsView();
    return det;
  }

  // ------------------------------------------------------------------ header / tabs
  function syncHeader() {
    var chip = $('#filechip');
    if (!S.sav) { chip.textContent = ''; return; }
    var parts = [S.demo ? 'Save contoh (bukan save Anda)' : S.name, Math.round(S.size / 1024) + ' KB'];
    chip.textContent = parts.join(' · ');
    var b = $('#btn-export'); b.textContent = '';
    b.appendChild(document.createTextNode(DL ? 'Unduh (.zip)' : 'Unduh save'));
    if (S.dirty) { b.appendChild(h('span', { class: 'dirty-dot', title: 'Ada perubahan yang belum diunduh', style: 'background: var(--accent-fg)' })); }
    $('#ver').textContent = 'untuk Polished Crystal ' + D.version;
    document.documentElement.style.setProperty('--hh', $('#top').offsetHeight + 'px');
  }
  function boxMonCount() { var n = 0; S.boxes.forEach(function (b) { b.slots.forEach(function (m) { if (m) n++; }); }); return n; }
  function renderTabs() {
    var defs = [['party', 'Party', S.party.length + '/' + K.PARTY_LENGTH], ['boxes', 'PC Box', String(boxMonCount())], ['bag', 'Tas', ''], ['info', 'Info save', '']];
    var nav = $('#tabs'); nav.textContent = '';
    defs.forEach(function (d) {
      var t = h('button', { class: 'tab', role: 'tab', type: 'button', 'aria-selected': S.tab === d[0] ? 'true' : 'false', id: 'tab-' + d[0] },
        d[1], d[2] ? h('span', { class: 'cnt', text: d[2] }) : null);
      t.addEventListener('click', function () { S.tab = d[0]; S.sel = null; renderAll(); window.scrollTo(0, 0); });
      nav.appendChild(t);
    });
  }
  function renderAll() {
    renderTabs(); syncHeader();
    var main = $('#main'); main.textContent = '';
    main.appendChild(renderBanners());
    main.appendChild(renderOptions());
    if (S.tab === 'party' || S.tab === 'boxes') main.appendChild(renderMonTab());
    else if (S.tab === 'bag') main.appendChild(renderBag());
    else main.appendChild(renderInfo());
  }
  function renderBanners() {
    var wrap = h('div');
    var st = S.status;
    if (S.demo) wrap.appendChild(h('div', { class: 'banner info' },
      h('b', { text: 'Ini save contoh. ' }), 'Tekan “Buka save (.sav)” untuk memuat save Anda sendiri. Semua pengeditan terjadi di perangkat ini; file tidak dikirim ke mana pun.'));
    var c = S.conv;
    if (c && c.ok) wrap.appendChild(h('div', { class: 'banner good', id: 'conv-banner' },
      h('b', { text: 'Save v' + c.from + ' sudah dikonversi otomatis ke v' + st.version + '. ' }),
      'Game Anda berversi ' + st.expectedVersion + ', jadi save v' + c.from + ' tidak bisa Continue sebelum dikonversi. Konversi berjalan di perangkat ini memakai logika Polished Save Patcher resmi. File asli Anda tidak diubah; hasilnya baru tersimpan saat Anda menekan “Unduh save”. ',
      h('b', { text: 'Setelah Continue, keluar dari Pokémon Center lantai 2 dulu sebelum berinteraksi dengan apa pun.' }),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', type: 'button', id: 'conv-details', onclick: function () { S.tab = 'info'; S.sel = null; renderAll(); window.scrollTo(0, 0); } }, 'Rincian konversi'),
        h('button', { class: 'btn sm ghost', type: 'button', id: 'conv-undo', onclick: function () { loadSave(S.orig, S.rawName, false, true); toast('Memakai save asli tanpa konversi.'); } }, 'Pakai save asli (tanpa konversi)'))));
    else if (c && c.older) wrap.appendChild(h('div', { class: 'banner bad', id: 'conv-banner' },
      h('b', { text: 'Save ini versi ' + c.from + '. ' }),
      'Konverter di editor ini hanya untuk v10 ke v11. Naikkan dulu ke v10 dengan Polished Save Patcher resmi (',
      h('a', { href: 'https://fellowship-of-the-roms.github.io/polished-save-patcher/', target: '_blank', rel: 'noopener noreferrer', text: 'fellowship-of-the-roms.github.io/polished-save-patcher' }),
      ', pilih target versi 10), lalu buka hasilnya di sini.'));
    else if (c && !c.ok) wrap.appendChild(h('div', { class: 'banner bad', id: 'conv-banner' },
      h('b', { text: 'Save v10 ini belum bisa dikonversi. ' }), c.error + ' ',
      'Selama masih v10, game versi ' + st.expectedVersion + ' tidak bisa Continue dengan save ini.'));
    if (!st.mainOk || !st.backupOk) wrap.appendChild(h('div', { class: 'banner warn' },
      'Checksum save ini tidak cocok (' + (!st.mainOk ? 'salinan utama' : '') + (!st.mainOk && !st.backupOk ? ' dan ' : '') + (!st.backupOk ? 'salinan cadangan' : '') + '). Save mungkin rusak atau sudah diedit tool lain. Checksum dihitung ulang saat Anda mengunduh.'));
    if (st.version !== st.expectedVersion) wrap.appendChild(h('div', { class: 'banner warn' },
      'Versi save ' + st.version + ', editor ini dibuat untuk versi ' + st.expectedVersion + ' (Polished Crystal ' + D.version + '). Backup dulu sebelum menimpa save asli.'));
    return wrap;
  }

  // ------------------------------------------------------------------ party / box list
  function selected() {
    var s = S.sel; if (!s) return null;
    var m = s.kind === 'party' ? S.party[s.slot] : S.boxes[s.box].slots[s.slot];
    return m ? { mon: m, kind: s.kind, box: s.box, slot: s.slot } : null;
  }
  function isSel(kind, box, slot) { var s = S.sel; return !!s && s.kind === kind && s.slot === slot && (kind === 'party' || s.box === box); }
  function monCard(m, kind, box, slot) {
    var tags = h('div', { class: 'tags' });
    if (m.shiny) tags.appendChild(h('span', { class: 'chip warn', text: '✦ Shiny' }));
    var g = genderSymbol(m); if (g) tags.appendChild(h('span', { class: 'chip', text: g }));
    if (m.isEgg) tags.appendChild(h('span', { class: 'chip accent', text: 'Egg' }));
    if (m.item) tags.appendChild(h('span', { class: 'chip', text: (E.itemById[m.item] || { name: 'Item ' + m.item }).name }));
    if ((m.pokerus & 15) !== 0) tags.appendChild(h('span', { class: 'chip ' + ((m.pokerus & 15) === K.POKERUS_CURED ? 'good' : 'bad'), text: (m.pokerus & 15) === K.POKERUS_CURED ? 'PKRS ✓' : 'PKRS' }));
    var sub = speciesName(m) + (formLabelOf(m) && formLabelOf(m) !== 'Normal' ? ' (' + formLabelOf(m) + ')' : '');
    var b = h('button', { class: 'slot', type: 'button', 'aria-pressed': isSel(kind, box, slot) ? 'true' : 'false' },
      h('span', { class: 'no', text: '#' + pad3(m.species) + ' · Lv ' + m.level + (m._dirty ? ' · diubah' : '') }),
      h('span', { class: 'nm', text: displayName(m) }),
      h('span', { class: 'sub', text: m.isEgg ? 'Isi: ' + sub : (nickOf(m) && nickOf(m) !== speciesName(m) ? sub : ' ') }),
      tags);
    b.addEventListener('click', function () { selectSlot(kind, box, slot); });
    return b;
  }
  function emptyCard(kind, box, slot, enabled) {
    var b = h('button', { class: 'slot empty', type: 'button', disabled: !enabled }, enabled ? '+ Tambah Pokémon' : 'Kosong');
    if (enabled) b.addEventListener('click', function () { addMon(kind, box, slot); });
    return b;
  }
  function selectSlot(kind, box, slot) {
    S.sel = { kind: kind, box: box, slot: slot };
    refreshMonTab(); if (window.matchMedia('(max-width: 979px)').matches) window.scrollTo(0, 0);
  }
  function addMon(kind, box, slot) {
    var sd = E.speciesById[1] || D.species[0];
    var m = E.newMon(sd.id, sd.forms[0].form, 5, S.trainer);
    m._dirty = true;
    if (kind === 'party') S.party[slot] = m; else S.boxes[box].slots[slot] = m;
    S.dirty = true; renderTabs(); syncHeader(); selectSlot(kind, box, slot);
  }
  function renderMonTab() {
    var wrap = h('div', { class: 'layout two' + (S.sel ? ' sel' : ''), id: 'layout' });
    wrap.appendChild(h('div', { class: 'panel list-pane', id: 'listpane' }));
    wrap.appendChild(h('div', { class: 'panel editor-pane', id: 'editor' }));
    fillList(wrap); fillEditor(wrap);
    return wrap;
  }
  function refreshMonTab() {
    var wrap = $('#layout'); if (!wrap) return;
    wrap.className = 'layout two' + (S.sel ? ' sel' : '');
    fillList(wrap); fillEditor(wrap); renderTabs(); syncHeader();
  }
  function fillList(wrap) {
    var pane = $('#listpane', wrap); pane.textContent = '';
    if (S.tab === 'party') {
      pane.appendChild(h('header', null, h('h3', { text: 'Party' }), h('span', { class: 'muted small', text: S.party.length + ' / ' + K.PARTY_LENGTH })));
      var grid = h('div', { class: 'slots party' });
      for (var i = 0; i < K.PARTY_LENGTH; i++) {
        grid.appendChild(S.party[i] ? monCard(S.party[i], 'party', 0, i) : emptyCard('party', 0, i, i === S.party.length));
      }
      pane.appendChild(grid);
      if (S.clip) pane.appendChild(pasteBar());
      return;
    }
    var bx = S.boxes[S.box];
    var sel = selectInput('box-sel', S.boxes.map(function (b, i) { return [i, (i + 1) + '. ' + (E.bytesToStr(b.name) || 'Box ' + (i + 1)) + ' (' + b.slots.filter(Boolean).length + '/' + K.MONS_PER_BOX + ')']; }), S.box,
      function (v) { S.box = +v; S.sel = null; refreshMonTab(); });
    var nameInput = h('input', { type: 'text', id: 'box-name', value: E.bytesToStr(bx.name), maxlength: K.BOX_NAME_LENGTH - 1, autocomplete: 'off' });
    nameInput.addEventListener('change', function () {
      bx.name = E.strToBytes(nameInput.value, K.BOX_NAME_LENGTH - 1); nameInput.value = E.bytesToStr(bx.name);
      S.dirty = true; syncHeader(); refreshMonTab();
    });
    pane.appendChild(h('div', { class: 'boxbar' },
      h('button', { class: 'btn', type: 'button', 'aria-label': 'Box sebelumnya', onclick: function () { S.box = (S.box + K.NUM_BOXES - 1) % K.NUM_BOXES; S.sel = null; refreshMonTab(); } }, '‹'),
      field('box-sel', 'Box', sel),
      field('box-name', 'Nama box', nameInput),
      h('button', { class: 'btn', type: 'button', 'aria-label': 'Box berikutnya', onclick: function () { S.box = (S.box + 1) % K.NUM_BOXES; S.sel = null; refreshMonTab(); } }, '›')));
    var g = h('div', { class: 'slots' });
    for (var s = 0; s < K.MONS_PER_BOX; s++) {
      g.appendChild(bx.slots[s] ? monCard(bx.slots[s], 'box', S.box, s) : emptyCard('box', S.box, s, true));
    }
    pane.appendChild(g);
    if (S.clip) pane.appendChild(pasteBar());
  }
  function firstEmpty() {
    if (S.tab === 'party') return S.party.length < K.PARTY_LENGTH ? { kind: 'party', box: 0, slot: S.party.length } : null;
    var sl = S.boxes[S.box].slots;
    for (var i = 0; i < sl.length; i++) if (!sl[i]) return { kind: 'box', box: S.box, slot: i };
    return null;
  }
  function pasteBar() {
    var c = S.clip;
    return h('div', { class: 'row', style: 'margin-top:12px' },
      h('span', { class: 'small muted', text: 'Disalin: ' + displayName(c) + ' Lv ' + c.level }),
      h('button', { class: 'btn sm', type: 'button', onclick: function () {
        var dest = firstEmpty(); if (!dest) { toast('Tidak ada slot kosong di sini.'); return; }
        var m = cloneMon(c); m._dirty = true;
        if (dest.kind === 'party') S.party[dest.slot] = m; else S.boxes[dest.box].slots[dest.slot] = m;
        S.dirty = true; selectSlot(dest.kind, dest.box, dest.slot);
      } }, 'Tempel ke slot kosong'),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: function () { S.clip = null; refreshMonTab(); } }, 'Buang'));
  }
  function cloneMon(m) {
    var c = JSON.parse(JSON.stringify(m)); delete c._db; delete c._dirty; c.hp = null; c.pp = null; return c;
  }
  function removeMon(ref) {
    if (ref.kind === 'party') {
      if (S.party.length <= 1) { toast('Party harus berisi minimal satu Pokémon.'); return; }
      S.party.splice(ref.slot, 1);
    } else S.boxes[ref.box].slots[ref.slot] = null;
    S.sel = null; S.dirty = true; refreshMonTab();
  }

  // ------------------------------------------------------------------ editor
  function fillEditor(wrap) {
    var host = $('#editor', wrap); host.textContent = '';
    var ref = selected();
    if (!ref) {
      host.appendChild(h('div', { class: 'empty-editor' }, h('h2', { text: 'Pilih Pokémon' }),
        h('p', { text: 'Pilih satu slot di daftar untuk mengedit nature, gender, IV, EV, PID, move, item, shiny dan Pokérus.' })));
      return;
    }
    host.appendChild(buildEditor(ref));
  }
  function closeEditor() { S.sel = null; refreshMonTab(); }
  function rebuildEditor() { var w = $('#layout'); if (w) { fillEditor(w); fillList(w); } }

  function buildEditor(ref) {
    var m = ref.mon;
    var base = E.monBase(m);
    var root = h('div');
    var refs = {};
    function touch() { markDirty(m); }
    function relist() { var w = $('#layout'); if (w) fillList(w); }

    // ---- header
    var title = h('h2', { text: displayName(m) });
    root.appendChild(h('div', { class: 'edhead' },
      h('button', { class: 'btn sm back', type: 'button', onclick: closeEditor }, '← Daftar'),
      title,
      h('button', { class: 'btn sm', type: 'button', onclick: function () { S.clip = cloneMon(m); toast('Disalin. Buka slot kosong lalu tekan “Tempel”.'); refreshMonTab(); } }, 'Salin'),
      h('button', { class: 'btn sm danger', type: 'button', onclick: function () { removeMon(ref); } }, 'Hapus')));

    // ---- basics
    var sBasic = h('section', { class: 'sect' }, h('h3', { text: 'Dasar' }));
    var speciesItems = D.species.map(function (s) { return { v: s.id, label: '#' + pad3(s.id) + ' ' + s.name }; });
    var itemItems = [{ v: 0, label: '(tanpa item)' }].concat(D.items.map(function (i) { return { v: i.id, label: i.name }; }));
    var nick = h('input', { type: 'text', id: 'f-nick', value: nickOf(m), maxlength: K.MON_NAME_LENGTH - 1, autocomplete: 'off', placeholder: speciesName(m) });
    nick.addEventListener('change', function () { m.nick = E.strToBytes(nick.value, K.MON_NAME_LENGTH - 1); nick.value = nickOf(m); touch(); title.textContent = displayName(m); relist(); });
    var sp = speciesOf(m);
    var formSel = sp && sp.forms.length > 1 ? field('f-form', 'Form', selectInput('f-form', sp.forms.map(function (f) { return [f.form, f.label]; }), m.form, function (v) {
      m.form = +v; E.normalizeGender(m); touch(); rebuildEditor();
    })) : null;
    var lvlInput = numInput('f-level', m.level, 1, K.MAX_LEVEL, function (v, el, commit) {
      m.level = v; m.exp = E.expAtLevel(base.growth, v); touch();
      if (refs.exp) refs.exp.value = m.exp;
      refs.refreshStats(); if (commit) relist();
    });
    var expInput = numInput('f-exp', m.exp, 0, 0xffffff, function (v, el, commit) {
      m.exp = v; touch();
      if (commit) { m.level = Math.max(1, E.levelFromExp(base.growth, v)); lvlInput.value = m.level; refs.refreshStats(); relist(); }
    });
    refs.exp = expInput;
    var ot = h('input', { type: 'text', id: 'f-ot', value: E.bytesToStr(m.ot), maxlength: K.PLAYER_NAME_LENGTH - 1, autocomplete: 'off' });
    ot.addEventListener('change', function () { m.ot = E.strToBytes(ot.value, K.PLAYER_NAME_LENGTH - 1); ot.value = E.bytesToStr(m.ot); touch(); });
    var tid = numInput('f-tid', (m.id[0] << 8) | m.id[1], 0, 65535, function (v) { m.id = [v >> 8, v & 255]; touch(); });
    var eggBox = h('input', { type: 'checkbox', id: 'f-egg', checked: !!m.isEgg });
    eggBox.addEventListener('change', function () { m.isEgg = eggBox.checked ? 1 : 0; touch(); rebuildEditor(); });
    sBasic.appendChild(h('div', { class: 'grid g2' },
      field('f-species', 'Spesies', combo('f-species', speciesItems, m.species, function (v) {
        var ns = E.speciesById[v]; m.species = v; m.form = ns.forms[0].form;
        E.normalizeGender(m); m.exp = E.expAtLevel(E.monBase(m).growth, m.level);
        touch(); rebuildEditor();
      }, 'spesies')),
      field('f-item', 'Item yang dipegang', combo('f-item', itemItems, m.item, function (v) { m.item = v; touch(); relist(); }, 'item'))));
    sBasic.appendChild(h('div', { class: 'grid ' + (formSel ? 'g4' : 'g3'), style: 'margin-top:12px' },
      formSel,
      field('f-nick', 'Nickname', nick),
      field('f-level', 'Level', lvlInput),
      field('f-exp', 'Exp', expInput)));
    sBasic.appendChild(h('div', { class: 'grid g3', style: 'margin-top:12px' },
      field('f-ot', 'Nama OT', ot),
      field('f-tid', 'ID trainer', tid),
      h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Egg' }), h('label', { class: 'check' }, eggBox, 'Ini telur'))));
    root.appendChild(sBasic);

    // ---- personality / PID
    var sPers = h('section', { class: 'sect' }, h('h3', { text: 'Kepribadian & PID' }));
    var natureOpts = D.natures.map(function (n, i) {
      var up = Math.floor(i / 5), dn = i % 5;
      return [i, n + (up === dn ? ' (netral)' : ' (+' + NATURE_STATS[up] + ' −' + NATURE_STATS[dn] + ')')];
    });
    if (m.nature >= D.natures.length) natureOpts.push([m.nature, 'Tidak valid (' + m.nature + ')']);
    var natureSel = selectInput('f-nature', natureOpts, m.nature, function (v) { m.nature = +v; touch(); refs.refreshPID(); refs.refreshStats(); });
    var kind = E.genderKind(m), ratio = base.gender;
    var gM = h('button', { type: 'button', 'aria-pressed': 'false', disabled: kind === 'female' || kind === 'genderless' }, '♂ Jantan');
    var gF = h('button', { type: 'button', 'aria-pressed': 'false', disabled: kind === 'male' || kind === 'genderless' }, '♀ Betina');
    var gN = h('button', { type: 'button', 'aria-pressed': 'false', disabled: true }, 'Tanpa gender');
    function syncGender() {
      var g = E.effectiveGender(m);
      gM.setAttribute('aria-pressed', g === 'M' ? 'true' : 'false');
      gF.setAttribute('aria-pressed', g === 'F' ? 'true' : 'false');
      gN.setAttribute('aria-pressed', g === '-' ? 'true' : 'false');
    }
    gM.addEventListener('click', function () { m.female = 0; touch(); syncGender(); refs.refreshPID(); relist(); });
    gF.addEventListener('click', function () { m.female = 1; touch(); syncGender(); refs.refreshPID(); relist(); });
    syncGender();
    var genderNote = kind === 'genderless' ? 'Spesies ini tidak punya gender.' : kind === 'male' ? 'Selalu jantan.' : kind === 'female' ? 'Selalu betina.' : 'Rasio betina ' + Math.round(ratio * 12.5) + '%.';
    var abil = base.abilities.map(function (a, i) { return [i === 0 ? 1 : i === 1 ? 2 : 3, (i === 2 ? 'Hidden: ' : 'Slot ' + (i + 1) + ': ') + (D.abilities[a] || '?')]; });
    var abilSel = selectInput('f-ability', abil, m.ability === 1 ? 1 : m.ability === 2 ? 2 : 3, function (v) { m.ability = +v; touch(); refs.refreshPID(); });
    // what the selected ability does (the game's own description, data/abilities/descriptions.asm)
    var abilDesc = h('div', { class: 'abildesc', id: 'f-ability-desc', role: 'note' });
    abilSel.setAttribute('aria-describedby', 'f-ability-desc');
    function syncAbility() {
      var aid = base.abilities[m.ability === 1 ? 0 : m.ability === 2 ? 1 : 2];
      abilDesc.textContent = '';
      abilDesc.appendChild(h('span', { class: 'lbl', text: 'Fungsi ability' }));
      abilDesc.appendChild(h('b', { text: D.abilities[aid] || '?' }));
      abilDesc.appendChild(h('span', { text: ' \u2014 ' + ((D.abilityDesc || [])[aid] || 'Tidak ada deskripsi.') }));
      if (!S.opts.abilities) abilDesc.appendChild(h('div', { class: 'warnline', id: 'f-ability-off', text: 'Opsi “Ability” mati di save ini, jadi ability tidak berlaku saat bermain. Pilihan tetap tersimpan di PID.' }));
    }
    var shinyBox = h('input', { type: 'checkbox', id: 'f-shiny', checked: !!m.shiny });
    shinyBox.addEventListener('change', function () { m.shiny = shinyBox.checked ? 1 : 0; touch(); refs.refreshPID(); relist(); });
    var pidText = h('div', { class: 'pid', id: 'pid-hex', 'aria-label': 'PID' });
    var bits = h('div', { class: 'bits' });
    var pidIn = h('input', { type: 'text', id: 'f-pid', maxlength: 4, autocomplete: 'off', placeholder: 'mis. 8A01', 'aria-label': 'PID manual (4 digit hex)', class: 'mono' });
    function applyPid() {
      var p = E.parsePID(pidIn.value.trim(), m.species);
      if (!p) { toast('PID harus 4 digit hex, contoh 8A01.'); return; }
      if (p.nature >= D.natures.length) { toast('Nature di PID itu (' + p.nature + ') tidak valid; maksimum ' + (D.natures.length - 1) + '.'); return; }
      var s2 = speciesOf(m), warn = '';
      if (p.ext !== ((m.species >> 8) & 1)) warn = ' Bit spesies-ekstra di PID tidak cocok dan diabaikan.';
      if (s2.forms.some(function (f) { return f.form === p.form; })) m.form = p.form; else warn += ' Form ' + p.form + ' tidak ada untuk spesies ini, form lama dipertahankan.';
      m.shiny = p.shiny; m.ability = p.ability; m.nature = p.nature; m.female = p.female; m.isEgg = p.isEgg;
      E.normalizeGender(m); touch(); rebuildEditor(); toast('PID diterapkan.' + warn);
    }
    pidIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') applyPid(); });
    refs.refreshPID = function () {
      var p = E.pidHex(m);
      pidText.textContent = p.slice(0, 2) + ' ' + p.slice(2);
      if (document.activeElement !== pidIn) pidIn.value = p;
      syncAbility();
      bits.textContent = '';
      bits.appendChild(h('span', { class: 'chip' + (m.shiny ? ' warn' : ''), text: m.shiny ? 'Shiny' : 'Biasa' }));
      bits.appendChild(h('span', { class: 'chip', text: 'Ability ' + (m.ability === 1 ? '1' : m.ability === 2 ? '2' : 'Hidden') }));
      bits.appendChild(h('span', { class: 'chip', text: D.natures[m.nature] || ('Nature ' + m.nature) }));
      var g = E.effectiveGender(m);
      bits.appendChild(h('span', { class: 'chip', text: g === 'M' ? '♂' : g === 'F' ? '♀' : 'Tanpa gender' }));
      if (m.isEgg) bits.appendChild(h('span', { class: 'chip accent', text: 'Egg' }));
      bits.appendChild(h('span', { class: 'chip', text: 'Form ' + m.form }));
    };
    sPers.appendChild(h('div', { class: 'grid g3' },
      field('f-nature', 'Nature', natureSel),
      field('f-ability', 'Ability', abilSel),
      h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Shiny' }), h('label', { class: 'check' }, shinyBox, h('span', { text: '✦ Shiny' })))));
    sPers.appendChild(abilDesc);
    sPers.appendChild(h('div', { class: 'field', style: 'margin-top:12px' }, h('span', { class: 'lbl', text: 'Gender' }),
      h('div', { class: 'row' }, seg([gM, gF, gN]), h('span', { class: 'small muted', text: genderNote }))));
    sPers.appendChild(h('div', { class: 'pidbox', style: 'margin-top:12px' },
      h('div', null, h('div', { class: 'lbl', text: 'PID (dibuat otomatis dari kombinasi di atas)' }), pidText),
      h('div', { style: 'flex:1 1 220px; min-width:0' }, bits,
        h('div', { class: 'row', style: 'margin-top:8px' },
          h('div', { style: 'width:110px' }, pidIn),
          h('button', { class: 'btn sm', type: 'button', onclick: applyPid }, 'Terapkan PID manual'),
          h('button', { class: 'btn sm ghost', type: 'button', onclick: function () {
            var k = E.genderKind(m);
            m.nature = Math.floor(Math.random() * D.natures.length);
            m.ability = 1 + Math.floor(Math.random() * 3);
            if (k === 'either') m.female = Math.random() < ratio / 8 ? 1 : 0;
            touch(); rebuildEditor();
          } }, 'Acak kombinasi')))));
    sPers.appendChild(h('p', { class: 'small muted', style: 'margin:8px 0 0', text: 'PID di game ini adalah 2 byte kepribadian: shiny, ability, nature, gender, egg, dan form. Setiap perubahan di atas langsung mengubah PID, dan PID manual diurai kembali ke kombinasinya.' }));
    root.appendChild(sPers);

    // ---- stats
    var sStats = h('section', { class: 'sect' }, h('h3', { text: 'IV, EV & stat' }));
    var evMode = S.opts.evMode;
    var evCap = evMode === 2 ? K.MODERN_MAX_EV : 255, evTotalCap = evMode === 2 ? K.MODERN_EV_LIMIT : Infinity;
    var table = h('table', { class: 'stats' });
    table.appendChild(h('thead', null, h('tr', null, ['Stat', 'Base', 'IV', 'HT', 'EV', 'Hasil'].map(function (t) { return h('th', { text: t, scope: 'col' }); }))));
    var tbody = h('tbody'); table.appendChild(tbody);
    var finCells = {}, nameCells = {};
    var evTotalEl = h('span', { class: 'small', id: 'ev-total' });
    var dvInputs = {}, evInputs = {}, htBoxes = {};
    STAT_ORDER.forEach(function (i) {
      var dv = numInput('f-iv-' + i, m.dvs[i], 0, 15, function (v) { m.dvs[i] = v; touch(); refs.refreshStats(); });
      var ev = numInput('f-ev-' + i, m.evs[i], 0, evCap, function (v, el) {
        var others = 0; for (var j = 0; j < 6; j++) if (j !== i) others += m.evs[j];
        var allowed = Math.min(v, evTotalCap - others);
        m.evs[i] = Math.max(0, allowed);
        if (allowed !== v) { el.value = m.evs[i]; }
        touch(); refs.refreshStats();
      });
      if (evMode === 0) ev.disabled = true;
      var ht = h('input', { type: 'checkbox', id: 'f-ht-' + i, checked: !!((m.hyper >> (7 - i)) & 1), 'aria-label': 'Hyper training ' + STAT_NAME[i] });
      ht.addEventListener('change', function () { m.hyper = ht.checked ? (m.hyper | (1 << (7 - i))) : (m.hyper & ~(1 << (7 - i))); touch(); refs.refreshStats(); });
      dvInputs[i] = dv; evInputs[i] = ev; htBoxes[i] = ht;
      finCells[i] = h('td', { class: 'fin' });
      nameCells[i] = h('td', { class: 'sn', text: STAT_NAME[i] });
      tbody.appendChild(h('tr', null, nameCells[i], h('td', { class: 'num', text: String(base.stats[i]) }), h('td', null, dv), h('td', null, ht), h('td', null, ev), finCells[i]));
    });
    refs.refreshStats = function () {
      var st = E.calcStats(m, S.opts), tot = 0;
      STAT_ORDER.forEach(function (i) {
        var mult = i > 0 && S.opts.natures ? E.natureMultiplier(m.nature, i) : 10;   // no nature effect when the option is off
        finCells[i].textContent = String(st[i]) + (mult === 11 ? ' ▲' : mult === 9 ? ' ▼' : '');
        finCells[i].className = 'fin' + (mult === 11 ? ' up' : mult === 9 ? ' dn' : '');
        tot += m.evs[i];
      });
      evTotalEl.textContent = evMode === 0 ? 'EV dimatikan di opsi save (nilai tetap disimpan, tapi tidak memengaruhi stat).' :
        'Total EV ' + tot + (evTotalCap === Infinity ? '' : ' / ' + evTotalCap) + ' · maks ' + evCap + ' per stat';
      evTotalEl.className = 'small ' + (tot > evTotalCap ? 'badline' : 'muted');
      if (refs.refreshMoves) refs.refreshMoves();     // Hidden Power's type follows the IVs
    };
    function setAll(arr, key, fn) { for (var i = 0; i < 6; i++) arr[i] = fn(i); touch(); rebuildEditor(); }
    var evPresets = [['Atk + Spe', [1, 3, 0]], ['SpA + Spe', [4, 3, 0]], ['HP + Def', [0, 2, 5]], ['HP + SpD', [0, 5, 2]]];
    sStats.appendChild(h('div', { class: 'tablewrap' }, table));
    sStats.appendChild(h('div', { style: 'margin-top:6px' }, evTotalEl));
    sStats.appendChild(h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'lbl', text: 'IV:' }),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { setAll(m.dvs, 'dvs', function () { return 15; }); } }, 'Semua 15'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { setAll(m.dvs, 'dvs', function () { return 0; }); } }, 'Semua 0'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { setAll(m.dvs, 'dvs', function () { return Math.floor(Math.random() * 16); }); } }, 'Acak')));
    sStats.appendChild(h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'lbl', text: 'EV:' }),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { setAll(m.evs, 'evs', function () { return 0; }); } }, 'Kosongkan'),
      evPresets.map(function (p) {
        return h('button', { class: 'btn sm', type: 'button', disabled: evMode === 0, onclick: function () {
          var a = [0, 0, 0, 0, 0, 0]; a[p[1][0]] = evCap === 252 ? 252 : 255; a[p[1][1]] = evCap === 252 ? 252 : 255; a[p[1][2]] = evCap === 252 ? 6 : 0;
          setAll(m.evs, 'evs', function (i) { return a[i]; });
        } }, p[0]);
      })));
    sStats.appendChild(h('p', { class: 'small muted', style: 'margin:8px 0 0', text: 'HT = Hyper Training: stat itu dihitung seolah IV-nya 15 (di game hanya bisa dilatih mulai Lv ' + K.HYPER_LEVEL_REQ + '). ▲ ▼ menandai efek nature.' + (S.opts.perfectIVs ? ' Opsi “IV sempurna” aktif di save ini, jadi semua IV dihitung 15.' : '') + (S.opts.natures ? '' : ' Nature dimatikan di opsi save ini, jadi tidak memengaruhi stat.') }));
    root.appendChild(sStats);

    // ---- moves
    var coverage = buildCoverage(m);
    root.appendChild(buildMoves(m, base, touch, relist, refs));
    root.appendChild(coverage.el);
    var moveMeta = refs.refreshMoves;
    refs.refreshMoves = function () { if (moveMeta) moveMeta(); coverage.update(); };

    // ---- misc
    var sMisc = h('section', { class: 'sect' }, h('h3', { text: 'Lain-lain' }));
    var happy = numInput('f-happy', m.happiness, 0, 255, function (v) { m.happiness = v; touch(); });
    var pk = pkrsDecode(m.pokerus);
    var pkState = selectInput('f-pk-state', [['none', 'Tidak ada'], ['infected', 'Terinfeksi'], ['cured', 'Sembuh (tetap kebal)']].concat(pk.state === 'raw' ? [['raw', 'Nilai khusus 0x' + hex2(m.pokerus)]] : []), pk.state, function (v) {
      if (v === 'raw') return;
      var cur = pkrsDecode(m.pokerus), strain = cur.strain || 4, days = cur.days || strain;
      m.pokerus = (m.pokerus & 0xf0) | pkrsNibble(v, strain, days); touch(); rebuildEditor(); relist();
    });
    var pkStrain = selectInput('f-pk-strain', [[1, 'Strain 1 (1 hari)'], [2, 'Strain 2 (2 hari)'], [3, 'Strain 3 (3 hari)'], [4, 'Strain 4 (4 hari)']], pk.strain || 4, function (v) {
      var s = +v; m.pokerus = (m.pokerus & 0xf0) | pkrsNibble('infected', s, s); touch(); rebuildEditor();
    });
    var pkDays = pk.state === 'infected' ? selectInput('f-pk-days', Array.apply(null, Array(pk.strain)).map(function (_, i) { return [i + 1, (i + 1) + ' hari lagi']; }), pk.days, function (v) {
      m.pokerus = (m.pokerus & 0xf0) | pkrsNibble('infected', pk.strain, +v); touch(); relist();
    }) : null;
    sMisc.appendChild(h('div', { class: 'grid g3' },
      field('f-happy', m.isEgg ? 'Siklus telur' : 'Happiness', happy),
      field('f-pk-state', 'Pokérus', pkState),
      pk.state === 'infected' ? h('div', { class: 'grid g2' }, field('f-pk-strain', 'Strain', pkStrain), field('f-pk-days', 'Sisa', pkDays)) : null));
    sMisc.appendChild(h('div', { class: 'row', style: 'margin-top:8px' },
      h('button', { class: 'btn sm', type: 'button', onclick: function () { m.happiness = 255; touch(); rebuildEditor(); } }, 'Happiness 255'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { m.happiness = K.BASE_HAPPINESS; touch(); rebuildEditor(); } }, 'Reset ' + K.BASE_HAPPINESS)));
    var adv = h('details', { style: 'margin-top:12px' }, h('summary', { text: 'Data tangkapan (lanjutan)' }),
      h('div', { class: 'grid g3', style: 'margin-top:8px' },
        field('f-cl', 'Level saat ditangkap', numInput('f-cl', m.caughtLevel, 0, 255, function (v) { m.caughtLevel = v; touch(); })),
        field('f-ct', 'Waktu tangkap (0-3)', numInput('f-ct', m.caughtTime, 0, 3, function (v) { m.caughtTime = v; touch(); })),
        field('f-cb', 'Bola (indeks 0-31)', numInput('f-cb', m.caughtBall, 0, 31, function (v) { m.caughtBall = v; touch(); })),
        field('f-cloc', 'Lokasi (0-255)', numInput('f-cloc', m.caughtLocation, 0, 255, function (v) { m.caughtLocation = v; touch(); }))));
    sMisc.appendChild(adv);
    sMisc.appendChild(h('p', { class: 'small muted', style: 'margin:8px 0 0', text: ref.kind === 'party' ? 'Saat diunduh, Pokémon yang Anda ubah dipulihkan ke HP dan PP penuh.' : 'Pokémon di PC otomatis pulih penuh saat dimasukkan ke party.' }));
    root.appendChild(sMisc);

    refs.refreshPID(); refs.refreshStats();
    return root;
  }

  // ------------------------------------------------------------------ type coverage
  var COV_GROUPS = [
    ['super', 'Super effective', '2×', 'good'],
    ['neutral', 'Netral', '1×', ''],
    ['resisted', 'Not very effective', '½×', 'warn'],
    ['immune', 'Tidak berefek', '0×', 'bad']
  ];
  function multText(x) { return x === 2 ? '2×' : x === 1 ? '1×' : x === 0.5 ? '½×' : '0×'; }
  function multClass(x) { return x === 2 ? 'x2' : x === 1 ? 'x1' : x === 0.5 ? 'xh' : 'x0'; }
  /** "what can this moveset hit": the best damaging move against each defending type, grouped by effectiveness */
  function buildCoverage(m) {
    var sec = h('section', { class: 'sect cov', id: 'coverage', 'aria-label': 'Type coverage' }, h('h3', { text: 'Type coverage' }));
    var body = h('div', { id: 'coverage-body' });
    sec.appendChild(body);
    function update() {
      var c = E.coverage(m); body.textContent = '';
      if (!c.moves.length) {
        body.appendChild(h('p', { class: 'small muted', id: 'cov-empty', style: 'margin:6px 0 0', text: 'Belum ada move serangan di moveset ini, jadi belum ada yang bisa dihitung.' }));
      } else {
        body.appendChild(h('p', { class: 'small muted', style: 'margin:0 0 8px', text: 'Serangan terbaik dari moveset ini terhadap tiap tipe lawan (satu tipe). Untuk lawan dua tipe, kalikan kedua nilainya.' }));
        var wrap = h('div', { class: 'covgroups' });
        COV_GROUPS.forEach(function (g) {
          var list = c.groups[g[0]];
          if (!list.length && g[0] === 'immune') return;
          var items = list.map(function (d) {
            var best = Math.max.apply(null, c.moves.map(function (u) { return u.mults[d]; }));
            var via = c.moves.filter(function (u) { return u.mults[d] === best; }).map(function (u) { return u.name; }).join(', ');
            var chip = typeChip(d); chip.setAttribute('data-type', D.types[d]);
            var item = h('span', { class: 'covi', title: 'Lewat ' + via }, chip);
            if (g[0] !== 'neutral' && c.moves.length > 1) item.appendChild(h('span', { class: 'via small muted', text: via }));
            return item;
          });
          wrap.appendChild(h('div', { class: 'covg ' + g[0], id: 'cov-' + g[0] },
            h('div', { class: 'covh' }, h('b', { text: g[1] + ' (' + g[2] + ')' }), h('span', { class: 'chip ' + g[3], text: list.length + ' tipe' })),
            h('div', { class: 'covt' }, items.length ? items : h('span', { class: 'none', text: 'Tidak ada.' }))));
        });
        body.appendChild(wrap);
        // every move against every type
        var head = h('tr', null, h('th', { scope: 'col', text: 'Lawan' }));
        c.moves.forEach(function (u) { head.appendChild(h('th', { scope: 'col' }, h('span', { class: 'mn', text: u.name }), typeChip(u.type))); });
        if (c.moves.length > 1) head.appendChild(h('th', { scope: 'col', text: 'Terbaik' }));
        var tb = h('tbody');
        for (var d = 0; d < c.ntypes; d++) {
          var tr = h('tr', null, h('th', { scope: 'row' }, typeChip(d))), best = 0;
          c.moves.forEach(function (u) { var x = u.mults[d]; if (x > best) best = x; tr.appendChild(h('td', { class: multClass(x), text: multText(x) })); });
          if (c.moves.length > 1) tr.appendChild(h('td', { class: 'best ' + multClass(best), text: multText(best) }));
          tb.appendChild(tr);
        }
        body.appendChild(h('details', { class: 'covdet', id: 'cov-detail' }, h('summary', { text: 'Rincian per move' }),
          h('div', { class: 'tablewrap' }, h('table', { class: 'cmx' }, h('thead', null, head), tb))));
      }
      var notes = [];
      var hp = c.moves.some(function (u) { return E.moveById[u.id].vtype; });
      if (hp) notes.push('Hidden Power dihitung sebagai tipe ' + D.types[E.hiddenPowerType(m.dvs)] + ' (dari IV Pokémon ini; berubah kalau IV diubah).');
      if (c.skipped.length) notes.push('Tidak dihitung: ' + c.skipped.map(function (x) { return x.name + (x.why === 'status' ? ' (status)' : ' (damage tetap)'); }).join(', ') + '.');
      if (c.moves.length) notes.push('Hanya berdasarkan tipe move. Ability, item, dan STAB tidak diperhitungkan.');
      notes.forEach(function (t, i) { body.appendChild(h('p', { class: 'small muted covnote', style: 'margin:' + (i ? '2' : '8') + 'px 0 0', text: t })); });
    }
    update();
    return { el: sec, update: update };
  }

  // ------------------------------------------------------------------ moves
  function srcBadge(s) {
    if (s.t === 'lvl') return h('span', { class: 'src lvl', text: 'Lv ' + s.lv });
    if (s.t === 'tm') return h('span', { class: 'src tm', text: s.label });
    if (s.t === 'hm') return h('span', { class: 'src hm', text: s.label });
    if (s.t === 'tutor') return h('span', { class: 'src tutor', text: 'Tutor' });
    if (s.t === 'egg') return h('span', { class: 'src egg', text: 'Egg move' });
    return h('span', { class: 'src pre', text: 'Pre-evo: ' + s.from + ' Lv ' + s.lv });
  }
  function srcList(entry, limit) {
    if (!entry) return [];
    var seen = {}, list = entry.src.filter(function (s) {
      var k = s.t + (s.lv || '') + (s.label || '') + (s.from || ''); if (seen[k]) return false; seen[k] = 1; return true;
    });
    var pri = { lvl: 0, tm: 1, hm: 1, tutor: 2, egg: 3, pre: 4 };
    list.sort(function (a, b) { return pri[a.t] - pri[b.t] || (a.lv || 0) - (b.lv || 0); });
    var out = list.slice(0, limit).map(srcBadge);
    if (list.length > limit) out.push(h('span', { class: 'src', text: '+' + (list.length - limit) }));
    return out;
  }
  /** flag chips (priority, high crit, contact, punch/sound/...) of a move, from data/moves/*.asm */
  function flagChips(mv) {
    return (mv.flags || []).map(function (f) { return h('span', { class: 'src flag' + (/^Prioritas/.test(f) ? ' pri' : ''), text: f }); });
  }
  /** full description of a chosen move: the game's own text, what the effect really does, and its flags */
  function moveDetail(mv) {
    var box = h('div', { class: 'mdetail', 'aria-label': 'Detail ' + mv.name });
    box.appendChild(h('div', { class: 'd' }, h('span', { class: 'lbl', text: 'Deskripsi' }), h('span', { text: mv.desc || 'Tidak ada deskripsi.' })));
    box.appendChild(h('div', { class: 'e' + (mv.eff ? '' : ' none') }, h('span', { class: 'lbl', text: 'Efek' }), h('span', { text: mv.eff || 'Tidak ada efek tambahan.' })));
    var fl = flagChips(mv);
    if (fl.length) box.appendChild(h('div', { class: 'fl' }, fl));
    return box;
  }
  function buildMoves(m, base, touch, relist, refs) {
    var sec = h('section', { class: 'sect' });
    var legal = E.learnable(m.species, m.form);
    sec.appendChild(h('div', { class: 'row', style: 'justify-content:space-between; margin-bottom:6px' }, h('h3', { text: 'Move' }),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', type: 'button', onclick: function () {
          var d = E.defaultMoves(m.species, m.form, m.level); while (d.length < 4) d.push(0);
          m.moves = d; m.ppUps = [0, 0, 0, 0]; m.pp = null; touch(); rebuildEditor();
        } }, 'Moveset level-up'),
        h('button', { class: 'btn sm ghost', type: 'button', onclick: function () { m.moves = [0, 0, 0, 0]; m.ppUps = [0, 0, 0, 0]; m.pp = null; touch(); rebuildEditor(); } }, 'Kosongkan'))));
    var illegal = 0, metas = [];
    /** type chip + category + power/accuracy/PP of a chosen move; Hidden Power's type comes from the IVs, the category from the PSS option */
    function fillMeta(meta, id, i) {
      var mv = E.moveById[id]; meta.textContent = '';
      meta.appendChild(typeChip(E.moveType(mv, m)));
      meta.appendChild(h('span', { class: 'small muted', text: CAT_SHORT[E.moveCategory(mv, S.opts, m)] + ' · Pwr ' + (mv.power || '—') + ' · Acc ' + (mv.acc && mv.acc < 255 ? mv.acc : '—') }));
      meta.appendChild(h('span', { class: 'small muted', text: 'PP ' + E.maxPP(id, m.ppUps[i]) }));
      if (mv.vtype) meta.appendChild(h('span', { class: 'small muted', text: 'tipe dari IV' }));
    }
    if (refs) refs.refreshMoves = function () { metas.forEach(function (x) { fillMeta(x[0], x[1], x[2]); }); };
    for (var i = 0; i < 4; i++) (function (i) {
      var id = m.moves[i], mv = id ? E.moveById[id] : null;
      var btn = h('button', { class: 'mbtn' + (mv ? '' : ' empty'), type: 'button', id: 'f-move-' + i, 'aria-label': 'Move slot ' + (i + 1) + ': ' + (mv ? mv.name : 'kosong') + '. Ganti.',
        onclick: function () { openPicker(m, i, legal, function (nid) { m.moves[i] = nid; m.pp = null; touch(); rebuildEditor(); }); } },
        mv ? mv.name : '+ Pilih move');
      var meta = mv ? h('span', { class: 'row mmeta', style: 'gap:6px', 'data-slot': String(i) }) : null;
      if (meta) metas.push([meta, id, i]);
      var ups = selectInput('f-ppup-' + i, [[0, 'PP+0'], [1, 'PP+1'], [2, 'PP+2'], [3, 'PP+3']], m.ppUps[i], function (v) { m.ppUps[i] = +v; m.pp = null; touch(); rebuildEditor(); });
      ups.setAttribute('aria-label', 'PP Up slot ' + (i + 1)); if (!mv) ups.disabled = true;
      var clear = h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Kosongkan slot ' + (i + 1), disabled: !mv, onclick: function () {
        m.moves.splice(i, 1); m.moves.push(0); m.ppUps.splice(i, 1); m.ppUps.push(0); m.pp = null; touch(); rebuildEditor(); } }, '✕');
      var sub = h('div', { class: 'msub' });
      if (mv) {
        var entry = legal[id];
        if (entry) { sub.appendChild(h('span', { text: 'Legal lewat:' })); srcList(entry, 5).forEach(function (b) { sub.appendChild(b); }); }
        else { illegal++; sub.appendChild(h('span', { class: 'warnline', text: 'Spesies ini tidak bisa mempelajari move ini lewat level-up, TM/HM, tutor, egg atau pre-evolusi. Tetap bisa disimpan.' })); }
        var dup = m.moves.filter(function (x, k) { return x === id && k !== i; }).length;
        if (dup) sub.appendChild(h('span', { class: 'badline', text: 'Duplikat di slot lain.' }));
      }
      sec.appendChild(h('div', { class: 'moveslot' }, h('span', { class: 'n', text: String(i + 1) }), h('div', { class: 'mname' }, btn, meta), h('div', { class: 'ctl' }, ups, clear), sub, mv ? moveDetail(mv) : null));
    })(i);
    metas.forEach(function (x) { fillMeta(x[0], x[1], x[2]); });
    var nmoves = m.moves.filter(Boolean).length;
    if (!nmoves) sec.appendChild(h('p', { class: 'warnline', style: 'margin:6px 0 0', text: 'Pokémon tanpa move tidak bisa bertarung dengan benar. Pilih minimal satu.' }));
    return sec;
  }

  var pickerState = null;
  function closePicker() {
    var o = $('#picker'); if (o) o.remove();
    document.removeEventListener('keydown', pickerKeys);
    if (pickerState && pickerState.returnFocus && document.body.contains(pickerState.returnFocus)) pickerState.returnFocus.focus();
    pickerState = null;
  }
  function pickerKeys(e) { if (e.key === 'Escape') { e.preventDefault(); closePicker(); } }
  function openPicker(m, slot, legal, onPick) {
    closePicker();
    var tab = 'legal', query = '';
    pickerState = { returnFocus: document.activeElement };
    var title = 'Pilih move untuk slot ' + (slot + 1) + ' · ' + speciesName(m);
    var legalIds = Object.keys(legal).map(Number);
    function has(id, kinds) { return legal[id] && legal[id].src.some(function (s) { return kinds.indexOf(s.t) >= 0; }); }
    var tabs = [
      ['legal', 'Bisa dipelajari', function () { return legalIds; }],
      ['lvl', 'Level-up', function () { return legalIds.filter(function (id) { return has(id, ['lvl']); }); }],
      ['tm', 'TM/HM', function () { return legalIds.filter(function (id) { return has(id, ['tm', 'hm']); }); }],
      ['tutor', 'Tutor', function () { return legalIds.filter(function (id) { return has(id, ['tutor']); }); }],
      ['egg', 'Egg', function () { return legalIds.filter(function (id) { return has(id, ['egg']); }); }],
      ['pre', 'Pre-evo', function () { return legalIds.filter(function (id) { return has(id, ['pre']); }); }],
      ['all', 'Semua move', function () { return D.moves.map(function (x) { return x.id; }); }]
    ];
    function minLevel(id, kinds) {
      var v = 999; legal[id].src.forEach(function (s) { if (kinds.indexOf(s.t) >= 0 && s.lv < v) v = s.lv; }); return v;
    }
    function tmIndex(id) {
      var v = 999; legal[id].src.forEach(function (s) { if (s.t === 'tm' || s.t === 'hm') { var n = parseInt(String(s.label).replace(/\D/g, ''), 10) + (s.t === 'hm' ? 100 : 0); if (n < v) v = n; } }); return v;
    }
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Sumber move' });
    var list = h('div', { class: 'list', id: 'picker-list' });
    var search = h('input', { type: 'text', id: 'picker-q', placeholder: 'Cari nama, tipe, atau efek move…', autocomplete: 'off', 'aria-label': 'Cari move (nama, tipe, atau efek)' });
    function ids() {
      var def = tabs.filter(function (t) { return t[0] === tab; })[0];
      var out = def[2]();
      var q = query.trim().toLowerCase();
      if (q) out = out.filter(function (id) {
        var mv = E.moveById[id];
        return (mv.name + ' ' + D.types[E.moveType(mv, m)] + ' ' + CAT_SHORT[E.moveCategory(mv, S.opts, m)] + ' ' + (mv.desc || '') + ' ' + (mv.eff || '') + ' ' + (mv.flags || []).join(' ')).toLowerCase().indexOf(q) >= 0;
      });
      out = out.slice();
      var byName = function (a, b) { return E.moveById[a].name.localeCompare(E.moveById[b].name); };
      if (tab === 'lvl') out.sort(function (a, b) { return minLevel(a, ['lvl']) - minLevel(b, ['lvl']) || byName(a, b); });
      else if (tab === 'pre') out.sort(function (a, b) { return minLevel(a, ['pre']) - minLevel(b, ['pre']) || byName(a, b); });
      else if (tab === 'tm') out.sort(function (a, b) { return tmIndex(a) - tmIndex(b); });
      else out.sort(byName);
      return out;
    }
    function renderChips() {
      chips.textContent = '';
      tabs.forEach(function (t) {
        var n = t[2]().length;
        if (!n && t[0] !== 'legal' && t[0] !== 'all') return;
        var c = h('button', { class: 'fchip', type: 'button', 'aria-pressed': tab === t[0] ? 'true' : 'false' }, t[1] + ' (' + n + ')');
        c.addEventListener('click', function () { tab = t[0]; renderChips(); renderList(); list.scrollTop = 0; });
        chips.appendChild(c);
      });
    }
    function renderList() {
      list.textContent = '';
      var rows = ids();
      if (!rows.length) { list.appendChild(h('div', { class: 'emptymsg', text: query ? 'Tidak ada move yang cocok dengan pencarian.' : 'Tidak ada move di kategori ini.' })); return; }
      rows.forEach(function (id) {
        var mv = E.moveById[id], used = m.moves.indexOf(id), taken = used >= 0 && used !== slot;
        var entry = legal[id];
        var srcs = h('div', { class: 'srcs' });
        if (entry) srcList(entry, tab === 'all' || tab === 'legal' ? 4 : 6).forEach(function (b) { srcs.appendChild(b); });
        else srcs.appendChild(h('span', { class: 'src', text: 'Tidak legal untuk spesies ini' }));
        var fl = flagChips(mv);
        var r = h('button', { class: 'mrow', type: 'button', disabled: taken },
          h('div', { class: 't' }, h('b', { text: mv.name }), typeChip(E.moveType(mv, m)), h('span', { class: 'small muted', text: CAT_SHORT[E.moveCategory(mv, S.opts, m)] + (mv.vtype ? ' · tipe dari IV' : '') }), taken ? h('span', { class: 'chip', text: 'sudah di slot ' + (used + 1) }) : (used === slot ? h('span', { class: 'chip accent', text: 'dipakai' }) : null)),
          h('div', { class: 'st num', text: 'Pwr ' + (mv.power || '—') + ' · Acc ' + (mv.acc && mv.acc < 255 ? mv.acc : '—') + ' · PP ' + mv.pp }),
          h('div', { class: 'd', text: mv.desc || '' }),
          mv.eff ? h('div', { class: 'e' }, h('span', { class: 'lbl', text: 'Efek' }), h('span', { text: mv.eff })) : null,
          fl.length ? h('div', { class: 'fl' }, fl) : null,
          srcs);
        r.addEventListener('click', function () { closePicker(); onPick(id); });
        list.appendChild(r);
      });
    }
    search.addEventListener('input', function () { query = search.value; renderList(); });
    var overlay = h('div', { class: 'overlay', id: 'picker', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'sheet' },
        h('header', null,
          h('div', { class: 'titlebar' }, h('h2', { text: title }), h('button', { class: 'btn sm', type: 'button', onclick: closePicker }, 'Tutup')),
          search, chips),
        list));
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) closePicker(); });
    document.body.appendChild(overlay);
    document.addEventListener('keydown', pickerKeys);
    renderChips(); renderList();
    if (window.matchMedia('(hover: hover)').matches) search.focus();
  }

  // ------------------------------------------------------------------ bag
  function bagTouch() { S.bagDirty = true; S.dirty = true; syncHeader(); }
  var BAG_TABS = [['items', 'Items'], ['medicine', 'Medicine'], ['balls', 'Balls'], ['berries', 'Berries'], ['pc', 'PC Items'], ['tmhm', 'TM/HM'], ['key', 'Key Items'], ['money', 'Uang']];
  function renderBag() {
    var wrap = h('div');
    var sub = h('div', { class: 'subtabs', role: 'group', 'aria-label': 'Kantong' });
    BAG_TABS.forEach(function (t) {
      var b = h('button', { class: 'fchip', type: 'button', 'aria-pressed': S.bagTab === t[0] ? 'true' : 'false' }, t[1]);
      b.addEventListener('click', function () { S.bagTab = t[0]; renderAll(); });
      sub.appendChild(b);
    });
    wrap.appendChild(sub);
    var panel = h('div', { class: 'panel' });
    if (S.bagTab === 'tmhm') panel.appendChild(bagTMHM());
    else if (S.bagTab === 'key') panel.appendChild(bagKey());
    else if (S.bagTab === 'money') panel.appendChild(bagMoney());
    else panel.appendChild(bagPocket(S.bagTab));
    wrap.appendChild(panel);
    return wrap;
  }
  function bagPocket(key) {
    var def = E.POCKETS.filter(function (p) { return p.key === key; })[0];
    var list = S.bag.pockets[key];
    var allowed = D.items.filter(function (i) { return def.pocket === 0 || i.pocket === def.pocket; });
    var wrap = h('div');
    wrap.appendChild(h('header', null, h('h3', { text: def.label }), h('span', { class: 'small muted num', text: list.length + ' / ' + def.max + ' slot terpakai' }),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { list.forEach(function (e) { e.qty = K.MAX_ITEM_STACK; }); bagTouch(); renderAll(); } }, 'Semua jadi ' + K.MAX_ITEM_STACK)));
    var rows = h('div');
    list.forEach(function (entry, idx) {
      var used = {}; list.forEach(function (e2, k) { if (k !== idx) used[e2.id] = 1; });
      var items = allowed.filter(function (i) { return !used[i.id] || i.id === entry.id; }).map(function (i) { return { v: i.id, label: i.name }; });
      if (!allowed.some(function (i) { return i.id === entry.id; })) items.unshift({ v: entry.id, label: (E.itemById[entry.id] || { name: 'Item ' + entry.id }).name });
      rows.appendChild(h('div', { class: 'itemrow' },
        field('bag-' + key + '-' + idx, 'Item', combo('bag-' + key + '-' + idx, items, entry.id, function (v) { entry.id = v; bagTouch(); syncHeader(); }, 'item')),
        field('bag-q-' + key + idx, 'Jumlah', numInput('bag-q-' + key + idx, entry.qty, 1, K.MAX_ITEM_STACK, function (v) { entry.qty = v; bagTouch(); syncHeader(); })),
        h('button', { class: 'btn sm danger', type: 'button', 'aria-label': 'Hapus item', onclick: function () { list.splice(idx, 1); bagTouch(); renderAll(); } }, 'Hapus')));
    });
    if (!list.length) rows.appendChild(h('p', { class: 'muted', text: 'Kantong ini kosong.' }));
    wrap.appendChild(rows);
    var add = h('button', { class: 'btn', type: 'button', style: 'margin-top:12px', disabled: list.length >= def.max, onclick: function () {
      var used = {}; list.forEach(function (e) { used[e.id] = 1; });
      var free = allowed.filter(function (i) { return !used[i.id]; })[0];
      if (!free) { toast('Semua item untuk kantong ini sudah ada.'); return; }
      list.push({ id: free.id, qty: 1 }); bagTouch(); renderAll();
    } }, '+ Tambah item');
    wrap.appendChild(add);
    return wrap;
  }
  function bagTMHM() {
    var wrap = h('div');
    var all = D.tmhm.filter(function (t) { return t.kind !== 'Tutor'; });
    wrap.appendChild(h('header', null, h('h3', { text: 'TM & HM' }), h('span', { class: 'small muted num', text: S.bag.tmhm.reduce(function (a, b) { return a + b; }, 0) + ' / ' + all.length + ' dimiliki' }),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { all.forEach(function (t) { S.bag.tmhm[t.idx] = 1; }); bagTouch(); renderAll(); } }, 'Semua'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { all.forEach(function (t) { S.bag.tmhm[t.idx] = 0; }); bagTouch(); renderAll(); } }, 'Kosongkan')));
    var grid = h('div', { class: 'tmgrid' });
    all.forEach(function (t) {
      var cb = h('input', { type: 'checkbox', id: 'tm-' + t.idx, checked: !!S.bag.tmhm[t.idx] });
      cb.addEventListener('change', function () { S.bag.tmhm[t.idx] = cb.checked ? 1 : 0; bagTouch(); syncHeader(); });
      grid.appendChild(h('label', null, cb, h('span', null, h('b', { text: t.label + ' ' }), (E.moveById[t.move] || { name: '?' }).name)));
    });
    wrap.appendChild(grid);
    return wrap;
  }
  function bagKey() {
    var wrap = h('div');
    wrap.appendChild(h('header', null, h('h3', { text: 'Key Items' }), h('span', { class: 'small muted num', text: S.bag.key.length + ' / ' + D.keyItems.length + ' dimiliki' })));
    var grid = h('div', { class: 'tmgrid' });
    D.keyItems.forEach(function (k) {
      var cb = h('input', { type: 'checkbox', id: 'key-' + k.id, checked: S.bag.key.indexOf(k.id) >= 0 });
      cb.addEventListener('change', function () {
        var i = S.bag.key.indexOf(k.id);
        if (cb.checked && i < 0) S.bag.key.push(k.id); else if (!cb.checked && i >= 0) S.bag.key.splice(i, 1);
        bagTouch(); syncHeader();
      });
      grid.appendChild(h('label', null, cb, h('span', { text: k.name })));
    });
    wrap.appendChild(grid);
    return wrap;
  }
  function bagMoney() {
    var wrap = h('div');
    wrap.appendChild(h('header', null, h('h3', { text: 'Uang' })));
    wrap.appendChild(h('div', { style: 'max-width:260px' }, field('f-money', '¥ (maksimum ' + K.MAX_MONEY.toLocaleString('id-ID') + ')', numInput('f-money', S.money, 0, K.MAX_MONEY, function (v) { S.money = v; bagTouch(); syncHeader(); }))));
    return wrap;
  }

  // ------------------------------------------------------------------ info
  function bytesToBase64(u8) {
    var s = '', chunk = 0x8000;
    for (var i = 0; i < u8.length; i += chunk) s += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    return btoa(s);
  }
  function renderInfo() {
    var st = S.status, o = S.opts;
    var wrap = h('div', { class: 'layout' });
    var p1 = h('div', { class: 'panel' }, h('header', null, h('h3', { text: 'Save' })),
      h('dl', { class: 'kv' },
        h('dt', { text: 'File' }), h('dd', { text: S.demo ? 'Save contoh (dibuat di browser)' : S.name }),
        h('dt', { text: 'Ukuran' }), h('dd', { text: S.size + ' byte' }),
        h('dt', { text: 'Trainer' }), h('dd', { text: (E.bytesToStr(S.trainer.name) || '—') + ' · ID ' + ((S.trainer.id[0] << 8) | S.trainer.id[1]) }),
        h('dt', { text: 'Uang' }), h('dd', { text: '¥' + S.money.toLocaleString('id-ID') }),
        h('dt', { text: 'Versi save' }), h('dd', { text: st.version + (st.version === st.expectedVersion ? ' (cocok)' : ' (diharapkan ' + st.expectedVersion + ')') + (S.conv && S.conv.ok ? ', dikonversi dari ' + S.conv.from : '') }),
        h('dt', { text: 'Checksum utama' }), h('dd', null, h('span', { class: 'chip ' + (st.mainOk ? 'good' : 'bad'), text: st.mainOk ? 'OK' : 'Tidak cocok' })),
        h('dt', { text: 'Checksum cadangan' }), h('dd', null, h('span', { class: 'chip ' + (st.backupOk ? 'good' : 'bad'), text: st.backupOk ? 'OK' : 'Tidak cocok' })),
        h('dt', { text: 'Opsi gameplay' }), h('dd', { id: 'info-opts', text: optSummary(o) }),
        h('dt', { text: 'Pokémon' }), h('dd', { text: S.party.length + ' di party, ' + boxMonCount() + ' di PC' })));
    var b64 = h('textarea', { class: 'b64', id: 'b64', readonly: true, 'aria-label': 'Save dalam base64' });
    var p2 = h('div', { class: 'panel' }, h('header', null, h('h3', { text: 'Cara pakai' })),
      h('ol', { style: 'margin:0; padding-left:20px; display:grid; gap:6px' },
        h('li', { text: 'Backup save asli Anda terlebih dulu.' }),
        h('li', { text: 'Buka file .sav (32 KB, dari emulator atau flashcart). Footer RTC yang ikut tersimpan tidak diubah.' }),
        h('li', { text: 'Edit Party, PC Box, atau Tas.' }),
        h('li', { text: 'Tekan “Unduh”. Checksum utama dan cadangan dihitung ulang otomatis.' + (DL ? ' Di sini file dikirim sebagai .zip berisi .sav; ekstrak dulu.' : '') }),
        h('li', { text: 'Buka kembali save itu di emulator. Muat dari menu Continue.' })),
      h('details', { style: 'margin-top:14px' }, h('summary', { text: 'Jika unduhan tidak berhasil: salin base64' }),
        h('p', { class: 'small muted', text: 'Menyiapkan teks base64 dari save terkini, untuk didekode di komputer (mis. base64 -d save.b64 > polished.sav).' }),
        h('button', { class: 'btn sm', type: 'button', onclick: function () {
          try { b64.value = bytesToBase64(applyToSave()); b64.select(); toast('Base64 siap. Salin teks di bawah.'); } catch (e) { toast(e.message); }
        } }, 'Buat base64'), b64));
    var p3 = h('div', { class: 'panel' }, h('header', null, h('h3', { text: 'Batasan' })),
      h('ul', { style: 'margin:0; padding-left:20px; display:grid; gap:6px' },
        h('li', { text: 'Konverter otomatis hanya untuk save v10 yang disimpan di lantai 2 Pokémon Center (dekat tangga), memakai tata letak game 3.3.0 (versi save 11). Backup save asli dulu.' }),
        h('li', { text: 'Pokédex tidak ikut diperbarui saat Anda menambah atau mengganti spesies.' }),
        h('li', { text: 'Surat yang dibawa Pokémon dan data event/cerita tidak diedit.' }),
        h('li', { text: '“PID” di Polished Crystal adalah 2 byte kepribadian (shiny, ability, nature, gender, egg, form), bukan PID 32 bit seperti generasi 3.' }),
        h('li', { text: 'Move di luar daftar legal tetap bisa disimpan; ditandai peringatan saja.' }),
        h('li', { text: 'Nickname dan nama OT dibatasi ke karakter yang aman disimpan di PC (huruf, angka, tanda baca umum).' })));
    wrap.appendChild(p1);
    if (S.conv && S.conv.ok) wrap.appendChild(renderConversion());
    wrap.appendChild(p2); wrap.appendChild(p3);
    return wrap;
  }
  var COUNTER_LABEL = {
    arbok: 'Bentuk Arbok trainer digeser (form 3–5 menjadi 4–6)', boxRecords: 'Rekaman PC yang ditulis ulang (checksum dihitung ulang)',
    defaultNames: 'Nama bawaan lama diperluas (Silver, Prism, Nothing)', stars: 'Karakter bintang v7 diganti', mapIds: 'Referensi map diterjemahkan',
    facilitySets: 'Indeks set Battle Facility digeser', fallbackCenter: 'Tangga dialihkan ke Pokémon Center cadangan', relocatedReturn: 'Tujuan tangga baru diumumkan saat Continue'
  };
  function renderConversion() {
    var c = S.conv, items = [];
    c.log.forEach(function (l) { items.push(h('li', { class: l.level === 'warn' ? 'w' : null, text: l.text })); });
    var cnt = (c.stats && c.stats.counters) || {}, keys = Object.keys(COUNTER_LABEL).filter(function (k) { return k === 'arbok' ? (c.stats && c.stats.arbok) : cnt[k]; });
    var rows = keys.map(function (k) { return [h('dt', { text: COUNTER_LABEL[k] }), h('dd', { text: String(k === 'arbok' ? c.stats.arbok : cnt[k]) })]; });
    return h('div', { class: 'panel', id: 'conv-panel' }, h('header', null, h('h3', { text: 'Konversi v' + c.from + ' → v' + S.status.version })),
      h('ul', { class: 'convlog' }, items),
      rows.length ? h('dl', { class: 'kv', style: 'margin-top:12px' }, rows) : null,
      h('p', { class: 'small muted', style: 'margin-bottom:0' },
        'Yang diubah: indeks Pokédex dan titik Fly, bentuk Arbok, ID map, flag event, scene cerita, set Battle Facility, cuaca/palet, dan opsi. Semua pengaturan awal, tim, tas, dan kemajuan cerita dipertahankan. Dasar logika: ',
        h('a', { href: 'https://github.com/fellowship-of-the-roms/polished-save-patcher', target: '_blank', rel: 'noopener noreferrer', text: 'polished-save-patcher' }),
        ' (lisensi MIT).'));
  }

  // ------------------------------------------------------------------ boot
  function boot(data, migrateData) {
    D = data; E = window.PCSaveEditor.create(D); K = D.consts; L = D.layout; buildOptDefs();
    M = window.PCSaveMigrate.create(migrateData);
    $('#file').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; if (f) readFile(f); e.target.value = ''; });
    $('#btn-export').addEventListener('click', doExport);
    document.addEventListener('dragover', function (e) { e.preventDefault(); });
    document.addEventListener('drop', function (e) { e.preventDefault(); var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) readFile(f); });
    window.addEventListener('resize', syncHeader);
    loadSave(E.demoSave(), 'contoh', true);
    if (window.claude && typeof window.claude.use === 'function') {
      window.claude.use('downloads').then(function (d) { if (d) { DL = d; syncHeader(); if (S.tab === 'info') renderAll(); } }, function () {});
    }
    window.__pc = { S: S, E: E, D: D };   // handy for debugging in the console
  }
  var inline = document.getElementById('pc-data'), inlineMigrate = document.getElementById('pc-migrate');
  if (inline && inline.textContent.trim().length > 2 && inlineMigrate && inlineMigrate.textContent.trim().length > 2) {
    boot(JSON.parse(inline.textContent), JSON.parse(inlineMigrate.textContent));
  } else {
    Promise.all([fetch('data.json').then(function (r) { return r.json(); }), fetch('migrate_data.json').then(function (r) { return r.json(); })]).then(function (d) { boot(d[0], d[1]); }).catch(function (e) {
      document.getElementById('main').textContent = 'Data game tidak bisa dimuat: ' + e.message;
    });
  }
})();
