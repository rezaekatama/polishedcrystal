/* Polished Crystal save editor - core logic (no DOM; runs in browsers and Node).
 *
 * All offsets/sizes come from data.json (generated from the built ROM), so
 * nothing here hard-codes a memory address.  Formats are documented against
 * the game source:
 *   party_struct / savemon_struct ........ macros/ram.asm
 *   personality bit layout ............... constants/pokemon_data_constants.asm
 *   pokedb checksum / 7-bit names ........ engine/pc/bills_pc.asm
 *   stat formula ......................... engine/pokemon/mon_stats.asm
 *   save checksum / backup copy .......... engine/menus/save.asm
 */
(function (root) {
  'use strict';

  function create(D) {
    var L = D.layout, K = D.consts;
    var STATS = ['HP', 'Atk', 'Def', 'Spe', 'SpA', 'SpD']; // order used by the game's structs

    // ------------------------------------------------------------------
    // lookup tables
    // ------------------------------------------------------------------
    var speciesById = {}; D.species.forEach(function (s) { speciesById[s.id] = s; });
    var moveById = {}; D.moves.forEach(function (m) { moveById[m.id] = m; });
    var itemById = {}; D.items.forEach(function (i) { itemById[i.id] = i; });
    var keyById = {}; D.keyItems.forEach(function (i) { keyById[i.id] = i; });
    var charOf = {}, byteOf = {};
    Object.keys(D.chars).forEach(function (k) {
      charOf[+k] = D.chars[k];
      if (!(D.chars[k] in byteOf)) byteOf[D.chars[k]] = +k;
    });
    byteOf[' '] = 0x7f; charOf[0x7f] = ' ';
    var TERM = 0x53;
    // Box storage keeps names as 7-bit values (engine/pc/bills_pc.asm: EncodeTempMon), so only
    // space (0x7f) and 0x80-0xf9 survive a round trip; 0xfa-0xfc collide with the escape codes
    // for space/terminator/zero and bytes < 0x80 lose their top bit.
    function safeNameByte(b) { return b === 0x7f || (b >= 0x80 && b <= 0xf9); }
    Object.keys(byteOf).forEach(function (ch) { if (!safeNameByte(byteOf[ch])) delete byteOf[ch]; });

    function bytesToStr(arr) {
      var s = '';
      for (var i = 0; i < arr.length; i++) {
        if (arr[i] === TERM) break;
        s += (arr[i] in charOf) ? charOf[arr[i]] : '·';
      }
      return s;
    }
    function strToBytes(str, max) {
      var out = [];
      for (var i = 0; i < str.length && out.length < max; i++) {
        var b = byteOf[str[i]];
        if (b !== undefined && b !== TERM) out.push(b);
      }
      return out;
    }
    function validNameChars() { return Object.keys(byteOf).join(''); }

    // ------------------------------------------------------------------
    // species / form indexing (home/pokemon.asm: GetSpeciesAndFormIndex)
    // ------------------------------------------------------------------
    var variantIndex = {};
    D.variants.forEach(function (v, k) { variantIndex[v[0] + ':' + v[1]] = K.NUM_SPECIES + k; });
    function baseIndex(S, formByte) { // formByte = (ext << 5) | form
      var v = variantIndex[S + ':' + (formByte & 0x3f)];
      return v !== undefined ? v : S - 1;
    }
    function monIndex(m) { return baseIndex(m.species, m.form | ((m.species >> 8) << 5)); }
    function monBase(m) { return D.base[monIndex(m)]; }

    // ------------------------------------------------------------------
    // personality ("PID"): 2 bytes, see constants/pokemon_data_constants.asm
    //   byte0: shiny(7) ability(6-5) nature(4-0)
    //   byte1: gender(7, set=female) egg(6) extspecies(5) form(4-0)
    // ------------------------------------------------------------------
    function packPersonality(m) {
      var b0 = ((m.shiny ? 1 : 0) << 7) | ((m.ability & 3) << 5) | (m.nature & 0x1f);
      var b1 = ((m.female ? 1 : 0) << 7) | ((m.isEgg ? 1 : 0) << 6) | (((m.species >> 8) & 1) << 5) | (m.form & 0x1f);
      return [b0, b1];
    }
    function pidHex(m) {
      var p = packPersonality(m);
      return hex2(p[0]) + hex2(p[1]);
    }
    function hex2(n) { return ('0' + (n & 255).toString(16)).slice(-2).toUpperCase(); }
    /** Generate the PID for a combination of properties. */
    function generatePID(o) {
      return pidHex({ shiny: o.shiny, ability: o.ability, nature: o.nature, female: o.female,
                      isEgg: o.isEgg, species: o.species, form: o.form });
    }
    /** Parse a PID hex string into properties (returns null if not 4 hex digits). */
    function parsePID(str, species) {
      if (!/^[0-9a-fA-F]{4}$/.test(str)) return null;
      var b0 = parseInt(str.slice(0, 2), 16), b1 = parseInt(str.slice(2, 4), 16);
      return {
        shiny: (b0 >> 7) & 1, ability: (b0 >> 5) & 3, nature: b0 & 0x1f,
        female: (b1 >> 7) & 1, isEgg: (b1 >> 6) & 1,
        ext: (b1 >> 5) & 1, form: b1 & 0x1f,
        species: species
      };
    }

    // gender rules (engine/pokemon/mon_stats.asm: GetGender)
    // ratio: 0=always male, 8=always female, 15=genderless, else uses the bit
    function genderKind(m) {
      var r = monBase(m).gender;
      if (r === 15) return 'genderless';
      if (r === 0) return 'male';
      if (r === 8) return 'female';
      return 'either';
    }
    function effectiveGender(m) {
      var k = genderKind(m);
      if (k === 'genderless') return '-';
      if (k === 'male') return 'M';
      if (k === 'female') return 'F';
      return m.female ? 'F' : 'M';
    }
    /** Force the stored gender bit to agree with the species' gender ratio. */
    function normalizeGender(m) {
      var k = genderKind(m);
      if (k === 'female') m.female = 1;
      else if (k === 'male' || k === 'genderless') m.female = 0;
    }
    function abilityOf(m) { // GetAbility: slot 1, 2, else hidden
      var a = monBase(m).abilities;
      var idx = m.ability === 1 ? 0 : (m.ability === 2 ? 1 : 2);
      return D.abilities[a[idx]];
    }

    // ------------------------------------------------------------------
    // experience / stats
    // ------------------------------------------------------------------
    function expAtLevel(rate, n) {
      if (n <= 1) return 0;
      var g = D.growth[rate];
      var cubic = Math.floor(n * n * n * g.a / g.b);
      return cubic + g.c * n * n + g.d * n - g.e;
    }
    function levelFromExp(rate, exp) {
      var lv = 1;
      for (var n = 2; n <= K.MAX_LEVEL; n++) { if (expAtLevel(rate, n) <= exp) lv = n; else break; }
      return lv;
    }
    function natureMultiplier(nature, stat /* 1..5 = Atk..SpD index in STATS minus 1 */) {
      // GetNatureStatMultiplier: nature = 5*up + down over Atk,Def,Spe,SpA,SpD
      var up = Math.floor(nature / 5), down = nature % 5;
      if (up === down) return 10;
      var s = stat - 1; // Atk=0 ... SpD=4  (STATS index 1..5)
      if (s === up) return 11;
      if (s === down) return 9;
      return 10;
    }
    /** opts: {natures:bool, evMode:0|1|2, perfectIVs:bool} (read from the save's options) */
    function calcStats(m, opts) {
      opts = opts || { natures: true, evMode: 2, perfectIVs: false };
      var base = monBase(m).stats;
      var out = [];
      for (var i = 0; i < 6; i++) {
        var dv = m.dvs[i];
        if (opts.perfectIVs || ((m.hyper >> (7 - i)) & 1)) dv = 15;
        var ev = opts.evMode ? m.evs[i] : 0;
        var x = (base[i] + dv) * 2 + 1 + (ev >> 2);
        var v = Math.floor(x * m.level / 100);
        v += (i === 0) ? m.level + K.STAT_MIN_HP : K.STAT_MIN_NORMAL;
        if (v > 999) v = 999;
        if (i > 0 && opts.natures) v = Math.floor(v * natureMultiplier(m.nature, i) / 10);
        out.push(v);
      }
      return out;
    }

    // ------------------------------------------------------------------
    // moves: legality sources
    // ------------------------------------------------------------------
    var preEvoOf = null;
    function buildPreEvo() {
      preEvoOf = {};
      D.evo.forEach(function (list, i) {
        list.forEach(function (e) {
          var t = baseIndex(e[0], e[1]);
          (preEvoOf[t] = preEvoOf[t] || []).push(i);
        });
      });
    }
    function nameOfIndex(idx) {
      // species name for a base index (variant entries get a form suffix)
      if (idx < K.NUM_SPECIES) { var s = speciesById[idx + 1]; return s ? s.name : '?'; }
      var v = D.variants[idx - K.NUM_SPECIES];
      var sp = speciesById[v[0]];
      var f = sp && sp.forms.filter(function (x) { return x.form === (v[1] & 0x1f); })[0];
      return (sp ? sp.name : '?') + (f ? ' (' + f.label + ')' : '');
    }
    /** Returns {moveId: {id, src:[{t:'lvl'|'tm'|'hm'|'tutor'|'egg'|'pre', ...}]}} */
    function learnable(species, form) {
      if (!preEvoOf) buildPreEvo();
      var idx = baseIndex(species, form | ((species >> 8) << 5));
      var res = {};
      function add(id, src) { (res[id] = res[id] || { id: id, src: [] }).src.push(src); }
      D.learn[idx].forEach(function (p) { add(p[1], { t: 'lvl', lv: p[0] }); });
      var bits = D.base[idx].tmhm;
      D.tmhm.forEach(function (t) {
        var byte = parseInt(bits.substr((t.idx >> 3) * 2, 2), 16);
        if ((byte >> (t.idx & 7)) & 1) add(t.move, { t: t.kind === 'TM' ? 'tm' : (t.kind === 'HM' ? 'hm' : 'tutor'), label: t.label });
      });
      D.egg[idx].forEach(function (mv) { add(mv, { t: 'egg' }); });
      var seen = {}; var stack = (preEvoOf[idx] || []).slice();
      while (stack.length) {
        var p = stack.pop();
        if (seen[p]) continue; seen[p] = 1;
        D.learn[p].forEach(function (pr) { add(pr[1], { t: 'pre', lv: pr[0], from: nameOfIndex(p) }); });
        (preEvoOf[p] || []).forEach(function (q) { stack.push(q); });
      }
      return res;
    }
    function defaultMoves(species, form, level) {
      var idx = baseIndex(species, form | ((species >> 8) << 5));
      var list = D.learn[idx].filter(function (p) { return p[0] <= level; }).map(function (p) { return p[1]; });
      var out = [];
      list.forEach(function (m) { if (out.indexOf(m) < 0) out.push(m); });
      return out.slice(-K.NUM_MOVES);
    }
    function maxPP(moveId, ups) {
      var mv = moveById[moveId];
      if (!mv) return 0;
      return mv.pp + Math.min(Math.floor(mv.pp / 5), 7) * ups;
    }

    // ------------------------------------------------------------------
    // struct layouts
    // ------------------------------------------------------------------
    var PM = { species: 0, item: 1, moves: 2, id: 6, exp: 8, evs: 11, dvs: 17, pers: 20, pp: 22, happy: 26,
               pkrus: 27, caught: 28, level: 31, status: 32, unused: 33, hp: 34, maxhp: 36, stats: 38, len: 48 };
    var SM = { species: 0, item: 1, moves: 2, id: 6, exp: 8, evs: 11, dvs: 17, pers: 20, ppups: 22, happy: 23,
               pkrus: 24, caught: 25, level: 28, extra: 29, nick: 32, ot: 42, len: 49 };
    var NICK_LEN = K.MON_NAME_LENGTH, OT_LEN = K.PLAYER_NAME_LENGTH;

    function baseMon() {
      return { species: 1, form: 1, isEgg: 0, female: 0, shiny: 0, ability: 1, nature: 0, item: 0,
               moves: [0, 0, 0, 0], ppUps: [0, 0, 0, 0], pp: null, id: [0, 0], exp: 0,
               evs: [0, 0, 0, 0, 0, 0], dvs: [15, 15, 15, 15, 15, 15], happiness: K.BASE_HAPPINESS,
               pokerus: 0, caughtTime: 0, caughtBall: 1, caughtLevel: 5, caughtLocation: 0, level: 5,
               status: 0, hp: null, hyper: 0, extra: [0, 0], nick: [], ot: [], unused: 0, checksumOk: true };
    }
    function decodeCommon(b, o, m, S) { // fields identical in party_struct and savemon_struct
      var ext = (b[o + S.pers + 1] >> 5) & 1;
      m.species = b[o + S.species] | (ext << 8);
      m.item = b[o + S.item];
      m.moves = [b[o + 2], b[o + 3], b[o + 4], b[o + 5]];
      m.id = [b[o + S.id], b[o + S.id + 1]];
      m.exp = (b[o + 8] << 16) | (b[o + 9] << 8) | b[o + 10];
      m.evs = []; for (var i = 0; i < 6; i++) m.evs.push(b[o + S.evs + i]);
      var d0 = b[o + S.dvs], d1 = b[o + S.dvs + 1], d2 = b[o + S.dvs + 2];
      m.dvs = [d0 >> 4, d0 & 15, d1 >> 4, d1 & 15, d2 >> 4, d2 & 15];
      var p0 = b[o + S.pers], p1 = b[o + S.pers + 1];
      m.shiny = (p0 >> 7) & 1; m.ability = (p0 >> 5) & 3; m.nature = p0 & 0x1f;
      m.female = (p1 >> 7) & 1; m.isEgg = (p1 >> 6) & 1; m.form = p1 & 0x1f;
    }
    function encodeCommon(b, o, m, S) {
      b[o + S.species] = m.species & 0xff; b[o + S.item] = m.item & 0xff;
      for (var i = 0; i < 4; i++) b[o + 2 + i] = m.moves[i] & 0xff;
      b[o + S.id] = m.id[0]; b[o + S.id + 1] = m.id[1];
      b[o + 8] = (m.exp >> 16) & 0xff; b[o + 9] = (m.exp >> 8) & 0xff; b[o + 10] = m.exp & 0xff;
      for (i = 0; i < 6; i++) b[o + S.evs + i] = m.evs[i] & 0xff;
      b[o + S.dvs] = (m.dvs[0] << 4) | m.dvs[1];
      b[o + S.dvs + 1] = (m.dvs[2] << 4) | m.dvs[3];
      b[o + S.dvs + 2] = (m.dvs[4] << 4) | m.dvs[5];
      var p = packPersonality(m);
      b[o + S.pers] = p[0]; b[o + S.pers + 1] = p[1];
    }

    // ---- party struct --------------------------------------------------
    function decodePartyMon(b, o, otOff, nickOff) {
      var m = baseMon();
      decodeCommon(b, o, m, PM);
      m.pp = []; m.ppUps = [];
      for (var i = 0; i < 4; i++) { m.pp.push(b[o + PM.pp + i] & K.PP_MASK); m.ppUps.push(b[o + PM.pp + i] >> 6); }
      m.happiness = b[o + PM.happy]; m.pokerus = b[o + PM.pkrus];
      var cd = b[o + PM.caught];
      m.caughtTime = (cd >> 5) & 3; m.caughtBall = cd & 0x1f;
      m.caughtLevel = b[o + PM.caught + 1]; m.caughtLocation = b[o + PM.caught + 2];
      m.level = b[o + PM.level]; m.status = b[o + PM.status]; m.unused = b[o + PM.unused];
      m.hp = (b[o + PM.hp] << 8) | b[o + PM.hp + 1];
      m.hpMax = (b[o + PM.maxhp] << 8) | b[o + PM.maxhp + 1];
      m.ot = takeName(b, otOff, OT_LEN);
      m.hyper = b[otOff + OT_LEN]; m.extra = [b[otOff + OT_LEN + 1], b[otOff + OT_LEN + 2]];
      m.nick = takeName(b, nickOff, NICK_LEN);
      return m;
    }
    function takeName(b, o, n) {
      var out = [];
      for (var i = 0; i < n; i++) { if (b[o + i] === TERM) break; out.push(b[o + i]); }
      return out;
    }
    function putName(b, o, n, arr) {
      for (var i = 0; i < n; i++) b[o + i] = TERM;
      for (i = 0; i < arr.length && i < n - 1; i++) b[o + i] = arr[i];
    }
    function encodePartyMon(b, o, otOff, nickOff, m, opts, keepHP) {
      encodeCommon(b, o, m, PM);
      for (var i = 0; i < 4; i++) {
        var pp = (m.pp && m.pp[i] !== undefined) ? m.pp[i] : maxPP(m.moves[i], m.ppUps[i]);
        if (!m.moves[i]) pp = 0;
        pp = Math.min(pp, maxPP(m.moves[i], m.ppUps[i]));
        b[o + PM.pp + i] = (m.ppUps[i] << 6) | (pp & K.PP_MASK);
      }
      b[o + PM.happy] = m.happiness; b[o + PM.pkrus] = m.pokerus;
      b[o + PM.caught] = ((m.caughtTime & 3) << 5) | (m.caughtBall & 0x1f);
      b[o + PM.caught + 1] = m.caughtLevel; b[o + PM.caught + 2] = m.caughtLocation;
      b[o + PM.level] = m.level; b[o + PM.status] = m.status; b[o + PM.unused] = m.unused || 0;
      var st = calcStats(m, opts);
      var hp = m.hp;
      if (hp === null || hp === undefined || !keepHP || hp > st[0]) hp = st[0];
      if (m.isEgg) hp = 0;
      b[o + PM.hp] = hp >> 8; b[o + PM.hp + 1] = hp & 255;
      b[o + PM.maxhp] = st[0] >> 8; b[o + PM.maxhp + 1] = st[0] & 255;
      // stats stored as Atk, Def, Spe, SpA, SpD big endian
      for (i = 1; i < 6; i++) { b[o + PM.stats + (i - 1) * 2] = st[i] >> 8; b[o + PM.stats + (i - 1) * 2 + 1] = st[i] & 255; }
      putName(b, otOff, OT_LEN, m.ot);
      b[otOff + OT_LEN] = m.hyper & 0xfc; b[otOff + OT_LEN + 1] = m.extra[0]; b[otOff + OT_LEN + 2] = m.extra[1];
      putName(b, nickOff, NICK_LEN, m.nick);
    }

    // ---- pokedb (box) entry --------------------------------------------
    function sevenBit(c) { return c === 0x7f ? 0x7a : (c === TERM ? 0x7b : (c === 0 ? 0x7c : (c & 0x7f))); }
    function unSevenBit(v) {
      if (v === 0x7a) return 0x7f; if (v === 0x7b) return TERM; if (v === 0x7c) return 0;
      return v | 0x80;
    }
    /** engine/pc/bills_pc.asm: ChecksumTempMon. `b49` holds the *encoded* entry (7-bit names). */
    function dbChecksum(b, o) {
      var sum = 127, e = 0, i;
      for (i = 0; i < 32; i++) { e++; sum = (sum + b[o + i] * e) & 0xffff; }
      e++; // the double increase mentioned in the game source
      for (i = 32; i < SM.len; i++) { e++; sum = (sum + (b[o + i] & 0x7f) * e) & 0xffff; }
      return sum;
    }
    function dbChecksumOk(b, o) {
      var sum = dbChecksum(b, o);
      for (var i = 0; i < 17; i++) {
        var bit = i < 16 ? (sum >> (15 - i)) & 1 : 0;
        if (((b[o + 32 + i] >> 7) & 1) !== bit) return false;
      }
      return true;
    }
    function decodeBoxMon(b, o) {
      var m = baseMon();
      m.checksumOk = dbChecksumOk(b, o);
      decodeCommon(b, o, m, SM);
      m.ppUps = []; var pu = b[o + SM.ppups];
      for (var i = 0; i < 4; i++) m.ppUps.push((pu >> (i * 2)) & 3);
      m.pp = null;
      m.happiness = b[o + SM.happy]; m.pokerus = b[o + SM.pkrus];
      var cd = b[o + SM.caught];
      m.caughtTime = (cd >> 5) & 3; m.caughtBall = cd & 0x1f;
      m.caughtLevel = b[o + SM.caught + 1]; m.caughtLocation = b[o + SM.caught + 2];
      m.level = b[o + SM.level];
      m.hyper = b[o + SM.extra]; m.extra = [b[o + SM.extra + 1], b[o + SM.extra + 2]];
      var nick = [], ot = [];
      for (i = 0; i < NICK_LEN - 1; i++) nick.push(unSevenBit(b[o + SM.nick + i] & 0x7f));
      for (i = 0; i < OT_LEN - 1; i++) ot.push(unSevenBit(b[o + SM.ot + i] & 0x7f));
      m.nick = takeName(nick, 0, nick.length); m.ot = takeName(ot, 0, ot.length);
      return m;
    }
    function encodeBoxMon(b, o, m) {
      encodeCommon(b, o, m, SM);
      var pu = 0;
      for (var i = 0; i < 4; i++) pu |= (m.ppUps[i] & 3) << (i * 2);
      b[o + SM.ppups] = pu;
      b[o + SM.happy] = m.happiness; b[o + SM.pkrus] = m.pokerus;
      b[o + SM.caught] = ((m.caughtTime & 3) << 5) | (m.caughtBall & 0x1f);
      b[o + SM.caught + 1] = m.caughtLevel; b[o + SM.caught + 2] = m.caughtLocation;
      b[o + SM.level] = m.level;
      b[o + SM.extra] = m.hyper & 0xfc; b[o + SM.extra + 1] = m.extra[0]; b[o + SM.extra + 2] = m.extra[1];
      var nick = m.nick.concat([TERM, TERM, TERM, TERM, TERM, TERM, TERM, TERM, TERM, TERM, TERM]).slice(0, NICK_LEN - 1);
      var ot = m.ot.concat([TERM, TERM, TERM, TERM, TERM, TERM, TERM, TERM]).slice(0, OT_LEN - 1);
      for (i = 0; i < nick.length; i++) b[o + SM.nick + i] = sevenBit(nick[i]);
      for (i = 0; i < ot.length; i++) b[o + SM.ot + i] = sevenBit(ot[i]);
      var sum = dbChecksum(b, o);
      for (i = 0; i < 17; i++) {
        var bit = i < 16 ? (sum >> (15 - i)) & 1 : 0;
        b[o + 32 + i] = (b[o + 32 + i] & 0x7f) | (bit << 7);
      }
    }

    // ------------------------------------------------------------------
    // new-game options (wInitialOptions / wInitialOptions2, constants/ram_constants.asm)
    // ------------------------------------------------------------------
    var OPT1 = { natures: K.NATURES_OPT, abilities: K.ABILITIES_OPT, colorVary: K.COLOR_VARY_OPT, perfectIVs: K.PERFECT_IVS_OPT,
                 tradedObey: K.TRADED_AS_OT_OPT, affection: K.AFFECTION_OPT, pss: K.PSS_OPT };
    var OPT2 = { rtc: K.RTC_OPT, evolveInBattle: K.EVOLVE_IN_BATTLE_OPT, resetPrompt: K.RESET_INIT_OPTS };
    function decodeOptions(o1, o2) {
      var o = { raw: [o1, o2], evMode: o2 & K.EV_OPTMASK };
      Object.keys(OPT1).forEach(function (k) { o[k] = !!((o1 >> OPT1[k]) & 1); });
      Object.keys(OPT2).forEach(function (k) { o[k] = !!((o2 >> OPT2[k]) & 1); });
      // experience: "none" wins over "scaled" (InitialOptions_ExpScaling)
      o.exp = (o2 >> K.NO_EXP_OPT) & 1 ? 'none' : ((o1 >> K.SCALED_EXP_OPT) & 1 ? 'new' : 'old');
      return o;
    }
    /** The two option bytes for `o`, keeping every bit that is not an option we know (o1/o2 = the current bytes). */
    function encodeOptions(o, o1, o2) {
      function put(v, bit, on) { return on ? v | (1 << bit) : v & ~(1 << bit) & 0xff; }
      Object.keys(OPT1).forEach(function (k) { o1 = put(o1, OPT1[k], o[k]); });
      Object.keys(OPT2).forEach(function (k) { o2 = put(o2, OPT2[k], o[k]); });
      o1 = put(o1, K.SCALED_EXP_OPT, o.exp === 'new');
      o2 = put(o2, K.NO_EXP_OPT, o.exp === 'none');
      var ev = Math.max(0, Math.min(K.EVS_OPT_MODERN, o.evMode | 0));
      o2 = (o2 & ~K.EV_OPTMASK & 0xff) | ev;
      return [o1 & 0xff, o2 & 0xff];
    }
    var defaultOptions = decodeOptions(D.defaultOptions[0], D.defaultOptions[1]);

    // ------------------------------------------------------------------
    // type chart / move coverage
    // ------------------------------------------------------------------
    var NTYPES = D.types.indexOf('???');                    // real types are 0 .. NTYPES-1
    var chart = {};
    D.typeChart.forEach(function (r) { chart[r[0] * 32 + r[1]] = r[2]; });
    /** damage multiplier of attacking type `att` against the single defending type `def` (0, 0.5, 1 or 2) */
    function typeMult(att, def) { var v = chart[att * 32 + def]; return v === undefined ? 1 : v; }
    /** Hidden Power's type from the six IVs (hp atk def spe sat sdf), GetHiddenPowerType in engine/battle/hidden_power.asm */
    function hiddenPowerType(dvs) {
      var b = 0;
      for (var i = 0; i < 6; i++) b |= (dvs[i] & 1) << i;
      return b === 63 ? K.FAIRY : (b >> 2) + 1;
    }
    function moveType(mv, m) { return mv.vtype && m ? hiddenPowerType(m.dvs) : mv.type; }
    /** 0 physical, 1 special, 2 status. Without the physical/special split the type decides (GetFixedCategory). */
    function moveCategory(mv, opts, m) {
      if (mv.cat === 2) return 2;
      if (opts && opts.pss === false) return moveType(mv, m) >= K.SPECIAL_TYPES ? 1 : 0;
      return mv.cat;
    }
    /**
     * What a moveset can hit, by move type only (abilities, items and STAB are not considered).
     * Status moves and fixed-damage moves (Seismic Toss, Counter, ...) are skipped.
     * groups.* list the defending types for which the best damaging move is: super effective (2x),
     * neutral (1x), not very effective (0.5x) or without effect (0x).
     */
    function coverage(m) {
      var used = [], skipped = [];
      m.moves.forEach(function (id) {
        var mv = id ? moveById[id] : null;
        if (!mv) return;
        if (mv.cat === 2) skipped.push({ id: id, name: mv.name, why: 'status' });
        else if (mv.fixed) skipped.push({ id: id, name: mv.name, why: 'fixed' });
        else used.push({ id: id, name: mv.name, type: moveType(mv, m) });
      });
      var groups = { super: [], neutral: [], resisted: [], immune: [] };
      used.forEach(function (u) { u.mults = []; });
      for (var d = 0; d < NTYPES; d++) {
        var best = -1;
        used.forEach(function (u) { var x = typeMult(u.type, d); u.mults.push(x); if (x > best) best = x; });
        if (!used.length) continue;
        groups[best >= 2 ? 'super' : best === 1 ? 'neutral' : best === 0.5 ? 'resisted' : 'immune'].push(d);
      }
      return { moves: used, skipped: skipped, groups: groups, ntypes: NTYPES };
    }

    // ------------------------------------------------------------------
    // the save file
    // ------------------------------------------------------------------
    function Save(bytes) {
      if (bytes.length < L.saveSize) throw new Error('File terlalu kecil untuk save Polished Crystal (' + bytes.length + ' byte, butuh >= ' + L.saveSize + ').');
      this.b = new Uint8Array(bytes);
      this.copies = [
        { name: 'main', player: L.sPlayerData, pokemon: L.sPokemonData, start: L.sGameData, end: L.sGameDataEnd, sum: L.sChecksum },
        { name: 'backup', player: L.sBackupPlayerData, pokemon: L.sBackupPokemonData, start: L.sBackupGameData, end: L.sBackupGameDataEnd, sum: L.sBackupChecksum }
      ];
      this.touchedDB = false;
    }
    var P = Save.prototype;

    P.wOff = function (copy, w) {
      return w >= L.wPokemonData ? copy.pokemon + (w - L.wPokemonData) : copy.player + (w - L.wPlayerData);
    };
    P.checksumOf = function (copy) {
      var s = 0, b = this.b;
      for (var i = copy.start; i < copy.end; i++) s = (s + b[i]) & 0xffff;
      return s;
    };
    P.storedChecksum = function (copy) { return this.b[copy.sum] | (this.b[copy.sum + 1] << 8); };
    /** The save version is stored big endian (SaveCurrentVersion writes HIGH, then LOW): v10 = 00 0A, v11 = 00 0B. */
    function versionOf(b) { return (b[L.sSaveVersion] << 8) | b[L.sSaveVersion + 1]; }
    // Continue accepts either copy's marker pair; the first marker was 99 before save version 7 (constants/misc_constants.asm).
    function markerPairOk(b, at1, at2) {
      return (b[at1] === K.SAVE_CHECK_VALUE_1 || b[at1] === K.SAVE_CHECK_VALUE_1_OLD) && b[at2] === K.SAVE_CHECK_VALUE_2;
    }
    P.setVersion = function (v) { this.b[L.sSaveVersion] = v >> 8; this.b[L.sSaveVersion + 1] = v & 0xff; };
    P.status = function () {
      var self = this, b = this.b;
      return {
        checkValues: markerPairOk(b, L.sCheckValue1, L.sCheckValue2) || markerPairOk(b, L.sBackupCheckValue1, L.sBackupCheckValue2),
        version: versionOf(b),
        expectedVersion: K.SAVE_VERSION,
        mainOk: this.checksumOf(this.copies[0]) === this.storedChecksum(this.copies[0]),
        backupOk: this.checksumOf(this.copies[1]) === this.storedChecksum(this.copies[1]),
        raw: self
      };
    };
    /** Recalculate both checksums. Call before exporting. */
    P.finalize = function () {
      var b = this.b;
      this.copies.forEach(function (c) {
        var s = this.checksumOf(c);
        b[c.sum] = s & 0xff; b[c.sum + 1] = s >> 8;
      }, this);
      return b;
    };
    P.options = function () {
      var o1 = this.b[L.sOptions + (L.wInitialOptions - L.wOptions)];
      var o2 = this.b[L.sOptions + (L.wInitialOptions2 - L.wOptions)];
      return decodeOptions(o1, o2);
    };
    /** Write the new-game options to both copies (sOptions and sBackupOptions are outside the checksummed area). */
    P.setOptions = function (o) {
      var b = this.b, d1 = L.wInitialOptions - L.wOptions, d2 = L.wInitialOptions2 - L.wOptions;
      [L.sOptions, L.sBackupOptions].forEach(function (base) {
        if (base == null) return;
        var enc = encodeOptions(o, b[base + d1], b[base + d2]);
        b[base + d1] = enc[0]; b[base + d2] = enc[1];
      });
    };
    P.trainer = function () {
      var c = this.copies[0], b = this.b;
      var idOff = this.wOff(c, L.wPlayerID), nOff = this.wOff(c, L.wPlayerName);
      return { id: [b[idOff], b[idOff + 1]], name: takeName(b, nOff, OT_LEN) };
    };
    P.money = function () {
      var o = this.wOff(this.copies[0], L.wMoney);
      return (this.b[o] << 16) | (this.b[o + 1] << 8) | this.b[o + 2];
    };
    P.setMoney = function (v) {
      v = Math.max(0, Math.min(K.MAX_MONEY, v | 0));
      this.copies.forEach(function (c) {
        var o = this.wOff(c, L.wMoney);
        this.b[o] = (v >> 16) & 255; this.b[o + 1] = (v >> 8) & 255; this.b[o + 2] = v & 255;
      }, this);
    };

    // ---- party ---------------------------------------------------------
    P.getParty = function () {
      var c = this.copies[0], b = this.b;
      var n = Math.min(b[this.wOff(c, L.wPartyCount)], K.PARTY_LENGTH), out = [];
      for (var i = 0; i < n; i++) {
        out.push(decodePartyMon(b, this.wOff(c, L.wPartyMons) + i * PM.len,
          this.wOff(c, L.wPartyMonOTs) + i * (OT_LEN + 3), this.wOff(c, L.wPartyMonNicknames) + i * NICK_LEN));
      }
      return out;
    };
    /** mons: array (<=6). keepHP: keep current HP/status where possible. */
    P.setParty = function (mons, keepHP) {
      var opts = this.options();
      this.copies.forEach(function (c) {
        var b = this.b;
        b[this.wOff(c, L.wPartyCount)] = mons.length;
        for (var i = 0; i < K.PARTY_LENGTH; i++) {
          var o = this.wOff(c, L.wPartyMons) + i * PM.len;
          var ot = this.wOff(c, L.wPartyMonOTs) + i * (OT_LEN + 3);
          var nk = this.wOff(c, L.wPartyMonNicknames) + i * NICK_LEN;
          if (i < mons.length) encodePartyMon(b, o, ot, nk, mons[i], opts, keepHP);
          else { for (var j = 0; j < PM.len; j++) b[o + j] = 0; for (j = 0; j < OT_LEN + 3; j++) b[ot + j] = TERM; for (j = 0; j < NICK_LEN; j++) b[nk + j] = TERM; }
        }
      }, this);
    };

    // ---- PC boxes ------------------------------------------------------
    var BOX_LEN = K.MONS_PER_BOX + 3 + K.BOX_NAME_LENGTH + 1; // 0x21
    function boxOff(copyIdx, box) { return (copyIdx ? L.sBackupNewBox1 : L.sNewBox1) + box * BOX_LEN; }
    P.dbOffset = function (bank, e) {
      var i = e - 1, A = K.MONDB_ENTRIES_A, B = K.MONDB_ENTRIES_B, sec, idx;
      if (i < A) { sec = 'A'; idx = i; } else if (i < A + B) { sec = 'B'; idx = i - A; } else { sec = 'C'; idx = i - A - B; }
      return L.pokedb[bank + sec] + idx * SM.len;
    };
    P.readBoxMeta = function (box) {
      var o = boxOff(1, box), b = this.b, slots = [];
      for (var i = 0; i < K.MONS_PER_BOX; i++) {
        var e = b[o + i], bank2 = (b[o + K.MONS_PER_BOX + (i >> 3)] >> (i & 7)) & 1;
        slots.push(e ? { entry: e, bank: bank2 ? 2 : 1 } : null);
      }
      var nameOff = o + K.MONS_PER_BOX + 3;
      return { slots: slots, name: takeName(b, nameOff, K.BOX_NAME_LENGTH), theme: b[o + BOX_LEN - 1] };
    };
    P.numBoxes = function () { return K.NUM_BOXES; };
    P.getBoxes = function () {
      var out = [];
      for (var bx = 0; bx < K.NUM_BOXES; bx++) {
        var meta = this.readBoxMeta(bx);
        var slots = meta.slots.map(function (s) {
          if (!s || s.entry > K.MONDB_ENTRIES_A + K.MONDB_ENTRIES_B + K.MONDB_ENTRIES_C) return null;
          var m = decodeBoxMon(this.b, this.dbOffset(s.bank, s.entry));
          m._db = s;
          return m;
        }, this);
        out.push({ name: meta.name, theme: meta.theme, slots: slots });
      }
      return out;
    };
    P.usedEntries = function () {
      var used = {};
      for (var c = 0; c < 2; c++) for (var bx = 0; bx < K.NUM_BOXES; bx++) {
        var o = boxOff(c, bx);
        for (var i = 0; i < K.MONS_PER_BOX; i++) {
          var e = this.b[o + i];
          if (e) used[(((this.b[o + K.MONS_PER_BOX + (i >> 3)] >> (i & 7)) & 1) ? 2 : 1) + ':' + e] = 1;
        }
      }
      return used;
    };
    P.allocEntry = function () {
      var used = this.usedEntries(), total = K.MONDB_ENTRIES_A + K.MONDB_ENTRIES_B + K.MONDB_ENTRIES_C;
      for (var bank = 1; bank <= 2; bank++) for (var e = 1; e <= total; e++) if (!used[bank + ':' + e]) return { entry: e, bank: bank };
      return null;
    };
    P.setBoxPointer = function (box, slot, ptr) { // writes to both metadata copies
      for (var c = 0; c < 2; c++) {
        var o = boxOff(c, box), b = this.b, fo = o + K.MONS_PER_BOX + (slot >> 3), bit = 1 << (slot & 7);
        b[o + slot] = ptr ? ptr.entry : 0;
        if (ptr && ptr.bank === 2) b[fo] |= bit; else b[fo] &= ~bit;
      }
    };
    /** Write (or clear with null) a box mon.  Returns false if the database is full. */
    P.setBoxMon = function (box, slot, m) {
      var meta = this.readBoxMeta(box), cur = meta.slots[slot];
      if (!m) { this.setBoxPointer(box, slot, null); return true; }
      var ptr = cur;
      if (!ptr) { ptr = this.allocEntry(); if (!ptr) return false; this.setBoxPointer(box, slot, ptr); }
      var o = this.dbOffset(ptr.bank, ptr.entry);
      for (var i = 0; i < SM.len; i++) this.b[o + i] = 0;
      encodeBoxMon(this.b, o, m);
      return true;
    };
    P.setBoxName = function (box, arr) {
      for (var c = 0; c < 2; c++) {
        var o = boxOff(c, box) + K.MONS_PER_BOX + 3;
        putName(this.b, o, K.BOX_NAME_LENGTH, arr.slice(0, K.BOX_NAME_LENGTH - 1));
      }
    };

    // ---- bag -----------------------------------------------------------
    var POCKETS = [
      { key: 'items', label: 'Items', num: 'wNumItems', max: K.MAX_ITEMS, pocket: D.pocketIds.items },
      { key: 'medicine', label: 'Medicine', num: 'wNumMedicine', max: K.MAX_MEDICINE, pocket: D.pocketIds.medicine },
      { key: 'balls', label: 'Balls', num: 'wNumBalls', max: K.MAX_BALLS, pocket: D.pocketIds.balls },
      { key: 'berries', label: 'Berries', num: 'wNumBerries', max: K.MAX_BERRIES, pocket: D.pocketIds.berries },
      { key: 'pc', label: 'PC Items', num: 'wNumPCItems', max: K.MAX_PC_ITEMS, pocket: 0 }
    ];
    var NTMHM = K.NUM_TMS + K.NUM_HMS;
    P.getBag = function () {
      var c = this.copies[0], b = this.b, bag = { pockets: {}, key: [], tmhm: [] };
      POCKETS.forEach(function (p) {
        var o = this.wOff(c, L[p.num]), n = Math.min(b[o], p.max), list = [];
        for (var i = 0; i < n; i++) list.push({ id: b[o + 1 + i * 2], qty: b[o + 2 + i * 2] });
        bag.pockets[p.key] = list;
      }, this);
      var ko = this.wOff(c, L.wKeyItems);
      for (var i = 0; i < K.NUM_KEY_ITEMS && b[ko + i]; i++) bag.key.push(b[ko + i]);
      var to = this.wOff(c, L.wTMsHMs);
      for (i = 0; i < NTMHM; i++) bag.tmhm.push((b[to + (i >> 3)] >> (i & 7)) & 1);
      return bag;
    };
    P.setBag = function (bag) {
      this.copies.forEach(function (c) {
        var b = this.b;
        POCKETS.forEach(function (p) {
          var o = this.wOff(c, L[p.num]), list = bag.pockets[p.key].slice(0, p.max);
          b[o] = list.length;
          var i;
          for (i = 0; i < list.length; i++) { b[o + 1 + i * 2] = list[i].id; b[o + 2 + i * 2] = Math.max(1, Math.min(K.MAX_ITEM_STACK, list[i].qty)); }
          b[o + 1 + list.length * 2] = 0xff; // list terminator; bytes after it are never read
        }, this);
        var ko = this.wOff(c, L.wKeyItems), i;
        for (i = 0; i <= K.NUM_KEY_ITEMS; i++) b[ko + i] = i < bag.key.length ? bag.key[i] : 0;
        var to = this.wOff(c, L.wTMsHMs);
        for (i = 0; i < ((NTMHM + 7) >> 3); i++) b[to + i] = 0;
        for (i = 0; i < NTMHM; i++) if (bag.tmhm[i]) b[to + (i >> 3)] |= 1 << (i & 7);
      }, this);
    };

    // ------------------------------------------------------------------
    function newMon(species, form, level, trainer) {
      var m = baseMon();
      m.species = species; m.form = form || 1; m.level = level; m.caughtLevel = level;
      var base = D.base[baseIndex(species, m.form | ((species >> 8) << 5))];
      m.exp = expAtLevel(base.growth, level);
      m.moves = defaultMoves(species, m.form, level);
      while (m.moves.length < 4) m.moves.push(0);
      m.ability = 1; normalizeGender(m);
      if (trainer) { m.id = trainer.id.slice(); m.ot = trainer.name.slice(); }
      return m;
    }

    // ------------------------------------------------------------------
    // small helpers for the UI
    // ------------------------------------------------------------------
    var crcTable = null;
    function crc32(u8) {
      if (!crcTable) {
        crcTable = new Int32Array(256);
        for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); crcTable[n] = c; }
      }
      var crc = -1;
      for (var i = 0; i < u8.length; i++) crc = crcTable[(crc ^ u8[i]) & 255] ^ (crc >>> 8);
      return (crc ^ -1) >>> 0;
    }
    /** Minimal "stored" (no compression) zip archive.  files: [{name, data:Uint8Array}] */
    function zipStore(files) {
      var enc = function (s) { var o = []; for (var i = 0; i < s.length; i++) o.push(s.charCodeAt(i) & 0x7f); return o; };
      var parts = [], central = [], offset = 0;
      function u16(v) { return [v & 255, (v >> 8) & 255]; }
      function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
      files.forEach(function (f) {
        var name = enc(f.name), crc = crc32(f.data), size = f.data.length;
        var head = [].concat(u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0x21), u32(crc), u32(size), u32(size), u16(name.length), u16(0), name);
        central.push([].concat(u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0x21), u32(crc), u32(size), u32(size),
          u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name));
        parts.push(new Uint8Array(head), f.data);
        offset += head.length + size;
      });
      var cdSize = 0;
      central.forEach(function (c) { parts.push(new Uint8Array(c)); cdSize += c.length; });
      parts.push(new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(cdSize), u32(offset), u16(0))));
      var total = 0; parts.forEach(function (p) { total += p.length; });
      var out = new Uint8Array(total), pos = 0;
      parts.forEach(function (p) { out.set(p, pos); pos += p.length; });
      return out;
    }

    /** A small synthetic save (3 party mons, a few box mons, some items) so the UI has something to show. */
    function demoSave() {
      var b = new Uint8Array(L.saveSize);
      b[L.sCheckValue1] = K.SAVE_CHECK_VALUE_1; b[L.sCheckValue2] = K.SAVE_CHECK_VALUE_2;
      b[L.sSaveVersion] = K.SAVE_VERSION >> 8; b[L.sSaveVersion + 1] = K.SAVE_VERSION & 0xff;
      b[L.sOptions + (L.wInitialOptions - L.wOptions)] = 1;   // natures on
      b[L.sOptions + (L.wInitialOptions2 - L.wOptions)] = 2;  // modern EVs
      var s = new Save(b);
      var trainer = { id: [0x12, 0x34], name: strToBytes('Gold', 7) };
      s.copies.forEach(function (c) {
        POCKETS.forEach(function (p) { var o = s.wOff(c, L[p.num]); s.b[o] = 0; s.b[o + 1] = 0xff; });
        var io = s.wOff(c, L.wPlayerID); s.b[io] = trainer.id[0]; s.b[io + 1] = trainer.id[1];
        var no = s.wOff(c, L.wPlayerName);
        for (var i = 0; i < OT_LEN; i++) s.b[no + i] = i < trainer.name.length ? trainer.name[i] : TERM;
      });
      function sp(name) { return D.species.filter(function (x) { return x.name === name; })[0]; }
      function mv(name) { return D.moves.filter(function (x) { return x.name === name; })[0].id; }
      function it(name) { return D.items.filter(function (x) { return x.name === name; })[0].id; }
      function mk(name, level, o) {
        var sd = sp(name), m = newMon(sd.id, sd.forms[0].form, level, trainer);
        for (var k in o) m[k] = o[k];
        return m;
      }
      var party = [
        mk('Typhlosion', 52, { nature: 15, ability: 1, shiny: 0, dvs: [15, 15, 15, 15, 15, 15], evs: [4, 0, 0, 252, 252, 0],
          item: it('Leftovers'), moves: [mv('Flamethrower'), mv('Earthquake'), mv('ThunderPunch'), mv('Swift')], happiness: 255, nick: strToBytes('Blaze', 10) }),
        mk('Pikachu', 30, { nature: 13, ability: 1, shiny: 1, dvs: [12, 15, 14, 15, 13, 15], evs: [0, 0, 0, 0, 0, 252], item: it('Oran Berry'),
          moves: [mv('Thunderbolt'), mv('Quick Attack'), mv('Surf'), 0], pokerus: 0x3d }),
        mk('Gengar', 45, { nature: 3, ability: 3, female: 0, dvs: [10, 15, 9, 15, 15, 15], evs: [0, 0, 0, 0, 0, 0] })
      ];
      party[2].moves = defaultMoves(party[2].species, party[2].form, 45);
      while (party[2].moves.length < 4) party[2].moves.push(0);
      s.setParty(party);
      var bag = s.getBag();
      bag.pockets.items = [{ id: it('Leftovers'), qty: 1 }, { id: it('Repel'), qty: 12 }];
      bag.pockets.medicine = [{ id: it('Max Potion'), qty: 9 }, { id: it('Full Restore'), qty: 3 }];
      bag.pockets.balls = [{ id: it('Ultra Ball'), qty: 20 }, { id: it('Master Ball'), qty: 1 }];
      bag.pockets.berries = [{ id: it('Oran Berry'), qty: 5 }];
      bag.pockets.pc = [{ id: it('Rare Candy'), qty: 99 }];
      bag.key = [1, 2, 3, 36]; bag.tmhm[0] = 1; bag.tmhm[23] = 1; bag.tmhm[K.NUM_TMS] = 1;
      s.setBag(bag); s.setMoney(123456);
      [['Eevee', 5, 0, 0], ['Dragonite', 55, 0, 1], ['Magikarp', 15, 1, 4]].forEach(function (e) {
        s.setBoxMon(e[2], e[3], mk(e[0], e[1], { nature: (e[1] * 7) % 25 }));
      });
      s.setBoxName(0, strToBytes('Contoh', 8));
      s.finalize();
      return s.b;
    }

    return {
      crc32: crc32, zipStore: zipStore, demoSave: demoSave, versionOf: versionOf,
      D: D, K: K, L: L, STATS: STATS, POCKETS: POCKETS,
      Save: Save, speciesById: speciesById, moveById: moveById, itemById: itemById, keyById: keyById,
      bytesToStr: bytesToStr, strToBytes: strToBytes, validNameChars: validNameChars,
      baseIndex: baseIndex, monIndex: monIndex, monBase: monBase,
      packPersonality: packPersonality, pidHex: pidHex, generatePID: generatePID, parsePID: parsePID,
      genderKind: genderKind, effectiveGender: effectiveGender, normalizeGender: normalizeGender, abilityOf: abilityOf,
      expAtLevel: expAtLevel, levelFromExp: levelFromExp, calcStats: calcStats, natureMultiplier: natureMultiplier,
      learnable: learnable, defaultMoves: defaultMoves, maxPP: maxPP,
      decodePartyMon: decodePartyMon, encodePartyMon: encodePartyMon, decodeBoxMon: decodeBoxMon, encodeBoxMon: encodeBoxMon,
      dbChecksum: dbChecksum, dbChecksumOk: dbChecksumOk, newMon: newMon, baseMon: baseMon,
      sevenBit: sevenBit, unSevenBit: unSevenBit,
      decodeOptions: decodeOptions, encodeOptions: encodeOptions, defaultOptions: defaultOptions,
      typeMult: typeMult, hiddenPowerType: hiddenPowerType, moveType: moveType, moveCategory: moveCategory, coverage: coverage, NTYPES: NTYPES
    };
  }

  var api = { create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PCSaveEditor = api;
})(typeof window !== 'undefined' ? window : globalThis);
