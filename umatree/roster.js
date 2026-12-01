/* Roster (UmaTree) — improved #/roster per todo.md.
   Three filter levels sharing one result list and row component:
     L1 unit totals · L2 unit + veteran (scoped criteria, dual sort) · L3 SQL-like query.
   Plus: spark grouping across contributors (§5), per-contributor-affinity probabilities (§6),
   anchor-parent JSON (§4), white-preset coverage (§2 Shared), and a persistent Next-run tray (§7).
   Reuses Engine.parentAffinity / pairAffinity / basePoints, SPARK_TABLE, Store.whitePresets,
   gotoSimPair — nothing here reimplements affinity, proc rates or spark parsing.
   No eval/new Function/SQL engine; everything stays client-side. */

let RDB = null;                       // == S.roster (persists while navigating between views)
const ROSTER_LEVELS = [[1, "1 · Unit totals"], [2, "2 · Unit + Veteran"], [3, "3 · Query"]];
const STAT_TO_BGRP = Object.fromEntries(Object.entries(BLUE_STAT).map(([g, s]) => [s, +g]));
const APT_TO_PGRP = Object.fromEntries(Object.entries(PINK_GROUP_TO_APT).map(([g, a]) => [a, +g]));
const fmtPct = x => (x * 100).toFixed(x < 0.1 ? 1 : 0) + "%";
const isWhiteCat = c => c === "skill" || c === "race";

function initRosterState(reset = false) {
  const defaults = () => ({
    level: 1, q: "", query: "", criteria: [],
    sort: "unit_total", dir: -1, sort2: null, dir2: -1,
    hideMissing: true, pmode: "stars", anchor: null, anchorKeys: null,
    presetId: null, rowsShown: 100, detail: null, unitSel: {},
  });
  if (reset || !S.roster) S.roster = defaults();
  else for (const [k, v] of Object.entries(defaults())) S.roster[k] ??= v;
  RDB = S.roster;
  /* pre-merge saves could contain both a required and a preferred entry for the
     same white spark; the merged section keeps one row per spark. */
  const seen = new Map();
  RDB.criteria = (RDB.criteria || []).filter(c => {
    const k = (c.scope || "unit") + ":" + c.key;
    const prev = seen.get(k);
    if (!prev) { seen.set(k, c); return true; }
    if (c.mode === "req" && prev.mode !== "req") {
      prev.mode = "req"; prev.min = c.min;
      if (c.max != null) prev.max = c.max;
    } else if (prev.max == null && c.max != null) prev.max = c.max;
    return false;
  });
}

/* ============================================================
   Unit model (§1): a unit = veteran + parent_a + parent_b.
   gp_* ancestors are shown elsewhere but never counted here.
   ============================================================ */
function sparkKeyOf(sp) { const m = S.cat.factors[sp.id]; return m ? m.type + ":" + m.group : "x:" + sp.id; }
function sparkCatOf(sp) {
  const m = S.cat.factors[sp.id];
  if (!m) return "other";
  return { 1: "blue", 2: "pink", 3: "green", 4: "skill", 5: "race", 6: "scenario" }[m.type] || "other";
}
function unitMembers(v) {
  const out = [{ key: "self", label: "Veteran", sparks: v.sparks, card_id: v.card_id, chara_id: v.chara_id,
    name: v.name, g1: v.g1_wins || [], uid: v.uid }];
  for (const role of ["parent_a", "parent_b"]) {
    const a = (v.ancestors || []).find(x => x.role === role);
    out.push(a ? { key: role, label: role === "parent_a" ? "Parent A" : "Parent B", sparks: a.sparks,
      card_id: a.card_id, chara_id: a.chara_id, name: a.name, g1: a.g1_wins || [], uid: a.matched_uid || null }
      : { key: role, label: role === "parent_a" ? "Parent A" : "Parent B", sparks: null, g1: [], uid: null, chara_id: null });
  }
  return out;
}
/* §5 grouping: same spark group across contributors → ONE entry with summed stars. */
function groupSparkMap(members) {
  const map = new Map();
  for (const mem of members) {
    if (!mem.sparks) continue;
    for (const cat of ["blue", "pink", "green", "white", "scenario", "other"])
      for (const sp of mem.sparks[cat] || []) {
        const k = sparkKeyOf(sp);
        let e = map.get(k);
        if (!e) { e = { key: k, cat: sparkCatOf(sp), name: sp.name, id: sp.id, stars: 0, parts: [] }; map.set(k, e); }
        else if (sp.id < e.id) e.id = sp.id;   // stable sort key: lowest factor id of the group
        e.stars += sp.stars;
        e.parts.push({ member: mem.key, label: mem.label, stars: sp.stars, uid: mem.uid,
          chara_id: mem.chara_id, g1: mem.g1 });
      }
  }
  return map;
}
function buildUnit(v) {
  const ms = unitMembers(v);
  const g = keys => groupSparkMap(ms.filter(m => keys.includes(m.key)));
  const maps = { self: g(["self"]), parent_a: g(["parent_a"]), parent_b: g(["parent_b"]),
    parents: g(["parent_a", "parent_b"]), unit: g(["self", "parent_a", "parent_b"]) };
  const tot = (m, f) => { let t = 0; for (const e of m.values()) if (!f || f(e)) t += e.stars; return t; };
  return { v, uid: v.uid, members: ms, maps,
    unit_total: tot(maps.unit), self_total: tot(maps.self), parents_total: tot(maps.parents),
    unit_blue: tot(maps.unit, e => e.cat === "blue"), unit_pink: tot(maps.unit, e => e.cat === "pink"),
    unit_white: tot(maps.unit, isWhiteCat), unit_green: tot(maps.unit, e => e.cat === "green"),
    unit_scenario: tot(maps.unit, e => e.cat === "scenario") };
}
/* precomputed once per import/change (§8): Engine._rosterSeq bumps in setRoster */
const _UC = { seq: -1, units: null, byName: null, obsEntries: null, fields: null };
function getUnits() {
  const seq = Engine._rosterSeq || 0;
  if (_UC.seq === seq && _UC.units) return _UC;
  const units = Engine.roster.map(buildUnit);
  const cats = ["all", "blue", "pink", "white", "skill", "race", "green", "scenario", "other", "chara"];
  const byName = {}; for (const c of cats) byName[c] = {};
  const put = (cat, nm, key) => { if (!nm) return; const k = nm.toLowerCase();
    byName[cat][k] ||= key; byName.all[k] ||= key; };
  const obs = new Map();
  for (const u of units) for (const e of u.maps.unit.values()) {
    if (!obs.has(e.key)) obs.set(e.key, { key: e.key, cat: e.cat, name: e.name, id: e.id });
    put(e.cat, e.name, e.key);
    if (isWhiteCat(e.cat)) put("white", e.name, e.key);
    if (e.cat === "green") {
      const cid = +e.key.split(":")[1];
      put("green", S.cat.card_titles?.[cid], e.key);
      const cn = S.cat.chara_names[S.cat.card_chara[cid]];
      if (cn) { put("green", cn, e.key); put("chara", cn, "3:" + cid); }
    }
  }
  for (const [s, grp] of Object.entries(STAT_TO_BGRP)) put("blue", s, "1:" + grp);
  for (const [a, grp] of Object.entries(APT_TO_PGRP)) put("pink", a, "2:" + grp);
  Object.assign(_UC, { seq, units, byName, obsEntries: obs, fields: null });
  return _UC;
}
function findUnit(uid) { return getUnits().units.find(u => u.uid === uid); }
/* spark name → group key (used by criteria, presets and the query HAS/[] syntax) */
function resolveSparkKey(cat, name) {
  const { byName } = getUnits();
  const nm = String(name).toLowerCase();
  const order = cat === "spark" ? ["white", "green", "blue", "pink", "scenario", "chara", "all"]
    : cat === "chara" ? ["chara", "green", "all"] : [cat, "all"];
  for (const c of order) if (byName[c]?.[nm]) return byName[c][nm];
  return null;
}

/* ============================================================
   Affinity context & probabilities (§6)
   ============================================================ */
function tray() { if (!DB.user.run_tray) DB.user.run_tray = { trainee: null, p1: null, p2: null }; return DB.user.run_tray; }
function traineeChara() { return +tray().trainee || null; }
function rosterAnchor() {
  if (RDB?.anchor) return RDB.anchor;
  const t = tray();
  if (t.p1 && Engine.chars[t.p1]) return Engine.chars[t.p1];   // pinned tray parent acts as anchor (§7)
  return null;
}
const rankOfAffinity = pts => pts <= 50 ? "△" : pts <= 150 ? "〇" : "◎";

/* Per-contributor affinity (§6: "affinity differs per contributor").
   Falls back to parentAffinity when no trainee/anchor is set → labelled PARTIAL. */
function contribAffinity(u, part) {
  let base = 0, known = true;
  if (part.member === "self") base = Engine.parentAffinity(u.v).total;
  else {
    const pv = part.uid && Engine.chars[part.uid];
    if (pv) base = Engine.parentAffinity(pv).total; else { base = 0; known = false; }
  }
  const tr = traineeChara(), an = rosterAnchor();
  let t = base;
  if (tr) t += Engine.basePoints(tr, part.chara_id);
  if (an && an.uid !== part.uid)
    t += Engine.basePoints(an.chara_id, part.chara_id) + 3 * Engine.sharedG1Count(part.g1 || [], an.g1_wins || []);
  return { points: Math.round(t), partial: !tr && !an, known };
}
function procForEntry(cat, stars) {
  const s = Math.min(stars, 3), T = SPARK_TABLE;
  if (cat === "blue") return T.blue.proc[s] || 0;
  if (cat === "pink") return T.pink.proc[s] || 0;
  if (cat === "green") return T.green.proc[s] || 0;
  if (cat === "race") return T.white_race.proc[s] || 0;
  if (cat === "skill" || cat === "scenario") return T.white_skill.proc[s] || 0;
  return 0;
}
/* p = min(1, base_proc[stars] × (1 + aff/100)) PER CONTRIBUTOR, then
   P = 1 − Π(1 − pᵢ). Never computed from pooled stars (§6). */
function entryProb(u, e) {
  let q = 1, partial = true, affSum = 0;
  for (const pt of e.parts) {
    const a = contribAffinity(u, pt);
    partial = partial && a.partial;
    affSum += a.points;
    q *= 1 - Math.min(1, procForEntry(e.cat, pt.stars) * (1 + a.points / 100));
  }
  const perInh = 1 - q;
  return { perInh, perRun: 1 - (1 - perInh) ** 2, expect: 2 * perInh, partial,
    affAvg: e.parts.length ? Math.round(affSum / e.parts.length) : 0 };
}

/* ============================================================
   Criteria (§2 L1/L2) — Required / Preferred / Excluded + scope
   ============================================================ */
function critStars(u, c) {
  const m = u.maps[c.scope === "veteran" ? "self" : c.scope === "parents" ? "parents" : "unit"];
  const e = m.get(c.key);
  return e ? e.stars : 0;
}
function presetTargets() {
  if (!RDB?.presetId) return null;
  const p = Store.whitePreset(RDB.presetId);
  if (!p) return null;
  return p.targets.map(t => {
    const grp = t.factor_id > 1000 ? Math.floor(t.factor_id / 100) : t.factor_id;  // same group resolution as Engine.factorGroup
    const f = S.cat.factors[t.factor_id];
    return { key: (f ? f.type : 4) + ":" + grp, name: f?.name || String(t.factor_id),
      cat: isWhiteCat(sparkTypeCat(f?.type)) ? "white" : sparkTypeCat(f?.type) };
  });
}
function sparkTypeCat(t) { return { 1: "blue", 2: "pink", 3: "green", 4: "skill", 5: "race", 6: "scenario" }[t] || "other"; }

/* ============================================================
   Filtering & sorting (shared pipeline)
   ============================================================ */
const RSORTS = {
  unit_total: { label: "Unit total ★", get: u => u.unit_total },
  self_total: { label: "Veteran total ★", get: u => u.self_total },
  blue: { label: "Blue ★ (unit)", get: u => u.unit_blue },
  pink: { label: "Pink ★ (unit)", get: u => u.unit_pink },
  white: { label: "White ★ (unit)", get: u => u.unit_white },
  green: { label: "Green ★ (unit)", get: u => u.unit_green },
  pref: { label: "Preferred ✓ count", get: u => u._pref || 0 },
  pair: { label: "Pair score (vs anchor)", get: u => u._pairTotal ?? -1 },
  aff: { label: "Parent affinity", get: u => Engine.parentAffinity(u.v).total },
  rank: { label: "Rank score", get: u => u.v.rank_score || 0 },
  g1: { label: "G1 wins", get: u => u.v.g1_wins.length },
  reg: { label: "Registered", get: u => u.v.register_time || "", str: true },
  name: { label: "Name", get: u => u.v.name, str: true },
};

function computePairInfo(u, anchor) {
  if (!anchor || anchor.uid === u.uid) { u._pairTotal = null; u._pair = null; return; }
  const pa = Engine.pairAffinity(u.v, anchor, traineeChara());
  const myKeys = new Set(u.maps.unit.keys());
  if (!RDB.anchorKeys || RDB.anchorKeysFor !== anchor.uid) {
    RDB.anchorKeys = new Set(groupSparkMap(unitMembers(anchor)).keys());
    RDB.anchorKeysFor = anchor.uid;
  }
  const mine = [...myKeys].filter(k => !RDB.anchorKeys.has(k)).length;
  const theirs = [...RDB.anchorKeys].filter(k => !myKeys.has(k)).length;
  u._comp = `+${mine}/−${theirs}`;
  u._pairTotal = pa.total; u._pair = pa;
}

/* returns {rows, order:[{k,dir,str}], limit} or throws QErr (level 3) */
function filterSortUnits() {
  const { units } = getUnits();
  const anchor = rosterAnchor();
  for (const u of units) computePairInfo(u, anchor);
  let rows = units;
  const q = RDB.q.toLowerCase().trim();
  if (q) rows = rows.filter(u => u.v.name.toLowerCase().includes(q) || (u.v.memo || "").toLowerCase().includes(q) || String(u.v.id) === q);
  if (RDB.hideMissing) rows = rows.filter(u => !u.v.missing);

  if (RDB.level === 3 && RDB.query.trim()) {
    const compiled = parseQuery(RDB.query);
    if (compiled.where) rows = rows.filter(u => evalCond(compiled.where, u));
    const order = compiled.order?.length
      ? compiled.order.map(o => ({ get: u => { const v = fieldVal(o.f, u); return v.num ?? v.str ?? (v.bool ? 1 : 0); },
          dir: o.dir, str: isStrField(o.f) }))
      : [{ get: u => u._pairTotal ?? u.unit_total, dir: -1 }];
    return { rows, order, limit: compiled.limit };
  }
  const prefs = RDB.criteria.filter(c => c.mode === "pref");
  rows = rows.filter(u => {
    let pref = 0; u._marks = {};
    for (const c of RDB.criteria) {
      const s = critStars(u, c);
      const min = Math.max(0, +c.min || 0);
      const max = c.max == null ? Infinity : +c.max;
      if (c.mode === "req" && (s < min || s > max)) return false;
      if (c.mode === "excl" && s >= Math.max(1, min) && s <= max) return false;
      if (c.mode === "pref") {
        const hit = s >= Math.max(1, min) && s <= max;
        if (hit) pref++; u._marks[c.key] = hit;
      }
    }
    u._pref = pref; u._prefTot = prefs.length;
    return true;
  });
  const so = RSORTS[RDB.sort] || RSORTS.unit_total;
  const order = [{ get: so.get, dir: RDB.dir, str: so.str }];
  if (RDB.level === 2 && RSORTS[RDB.sort2])
    order.push({ get: RSORTS[RDB.sort2].get, dir: RDB.dir2, str: RSORTS[RDB.sort2].str });
  order.push({ get: RSORTS.rank.get, dir: -1 });   // rank_score as final tiebreaker
  return { rows, order, limit: null };
}
function isStrField(f) {
  const p = f.v.split(".");
  return p.length === 1 && ["name", "memo", "register_time", "registered"].includes(p[0]);
}

/* ============================================================
   LEVEL 3 — query language (§2.3). Tokenizer + recursive-descent
   parser + evaluator; no eval, no new Function, no SQL engine.
   ============================================================ */
class QErr extends Error { constructor(msg, pos) { super(msg); this.qpos = pos ?? 0; } }
const Q_KW = new Set(["where", "order", "by", "limit", "select", "from", "asc", "desc", "and", "or", "not", "in", "has"]);
const Q_SCOPES = { unit: "unit", self: "self", veteran: "self", parents: "parents", parent_a: "parent_a", parent_b: "parent_b" };
const Q_CATS = { blue: "blue", pink: "pink", white: "white", skill: "white", race: "white", green: "green", chara: "green", scenario: "scenario", other: "other" };

function lexQuery(src) {
  const toks = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1; while (j < src.length && src[j] !== c) j++;
      if (j >= src.length) throw new QErr("Unterminated string", i);
      toks.push({ t: "str", v: src.slice(i + 1, j), p: i }); i = j + 1; continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i; while (j < src.length && /[0-9.]/.test(src[j])) j++;
      const v = src.slice(i, j);
      if (!/^[\d.]+$/.test(v) || (v.match(/\./g) || []).length > 1) throw new QErr(`Bad number “${v}”`, i);
      toks.push({ t: "num", v: +v, p: i }); i = j; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i; while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++;
      let name = src.slice(i, j).toLowerCase().replace(/^\.+|\.+$/g, "");
      if (!name) throw new QErr("Empty field name", i);
      const parts = [];
      while (src[j] === "[") {                       // field["spark name"]
        const close = src.indexOf("]", j);
        if (close < 0) throw new QErr("Unclosed [", j);
        const inner = src.slice(j + 1, close).trim();
        const m = inner.match(/^["'](.*)["']$/);
        parts.push(m ? m[1] : inner);
        j = close + 1;
      }
      if (!parts.length && src[j] === "(") {         // p_inherit("spark") / p_run("spark")
        const close = src.indexOf(")", j);
        if (close < 0) throw new QErr("Unclosed (", j);
        if (!["p_inherit", "p_run"].includes(name)) throw new QErr(`Unknown function “${name}”`, i);
        const inner = src.slice(j + 1, close).trim();
        const m = inner.match(/^["'](.*)["']$/);
        toks.push({ t: "func", v: name, arg: m ? m[1] : inner, p: i }); i = close + 1; continue;
      }
      if (!parts.length && Q_KW.has(name)) toks.push({ t: "kw", v: name, p: i });
      else if (!parts.length && (name === "true" || name === "false")) toks.push({ t: "bool", v: name === "true", p: i });
      else toks.push({ t: "field", v: name, parts, p: i });
      i = j; continue;
    }
    if (src.startsWith("!=", i) || src.startsWith("<>", i)) { toks.push({ t: "op", v: "!=", p: i }); i += 2; continue; }
    if (src.startsWith(">=", i) || src.startsWith("<=", i)) { toks.push({ t: "op", v: src.slice(i, i + 2), p: i }); i += 2; continue; }
    if (src.startsWith("==", i)) { toks.push({ t: "op", v: "=", p: i }); i += 2; continue; }
    if ("=><".includes(c)) { toks.push({ t: "op", v: c, p: i }); i++; continue; }
    if (c === "(") { toks.push({ t: "lp", p: i }); i++; continue; }
    if (c === ")") { toks.push({ t: "rp", p: i }); i++; continue; }
    if (c === ",") { toks.push({ t: "comma", p: i }); i++; continue; }
    if (c === "*") { toks.push({ t: "star", p: i }); i++; continue; }   // only valid in SELECT
    throw new QErr(`Unexpected character “${c}”`, i);
  }
  return toks;
}

function parseQuery(src) {
  const toks = lexQuery(src); let i = 0;
  const peek = () => toks[i];
  const isKW = w => peek() && peek().t === "kw" && peek().v === w;
  const eatKW = w => { if (isKW(w)) { i++; return true; } return false; };
  const endPos = () => peek() ? peek().p : src.length;
  const skipTable = () => { while (peek() && (peek().t === "field" || peek().t === "star")) i++; };
  if (isKW("select")) { while (i < toks.length && !isKW("from")) i++; if (!isKW("from")) throw new QErr("Expected FROM after SELECT", endPos()); i++; skipTable(); }
  else if (isKW("from")) { i++; skipTable(); }
  const nextTok = () => toks[i++];
  const parseOperand = () => {
    const tk = nextTok();
    if (!tk) throw new QErr("Expected a field", src.length);
    if (tk.t === "field") return { t: "field", v: tk.v, parts: tk.parts, p: tk.p };
    if (tk.t === "func") return { t: "func", v: tk.v, arg: tk.arg, p: tk.p };
    throw new QErr(`Expected a field, got “${tk.v ?? tk.t}”`, tk.p);
  };
  const parseValue = () => {
    const tk = nextTok();
    if (!tk) throw new QErr("Missing value", src.length);
    if (tk.t === "num") return { t: "num", v: tk.v };
    if (tk.t === "str") return { t: "str", v: tk.v };
    if (tk.t === "bool") return { t: "bool", v: tk.v };
    if (tk.t === "field") return { t: "field", v: tk.v, parts: tk.parts, p: tk.p };
    if (tk.t === "func") return { t: "func", v: tk.v, arg: tk.arg };
    throw new QErr(`Expected a value, got “${tk.v ?? tk.t}”`, tk.p);
  };
  const parsePrimary = () => {
    if (eatKW("not")) return { op: "not", l: parsePrimary() };
    if (peek()?.t === "lp") {
      i++; const e = parseOr();
      if (!peek() || peek().t !== "rp") throw new QErr("Expected )", endPos());
      i++; return e;
    }
    const left = parseOperand();
    const tk = peek();
    if (tk && tk.t === "op") { i++; return { op: "cmp", l: left, o: tk.v, r: parseValue() }; }
    if (isKW("has")) { i++; return { op: "has", l: left, r: parseValue() }; }
    if (isKW("in")) {
      i++;
      if (!peek() || peek().t !== "lp") throw new QErr("Expected ( after IN", endPos());
      i++; const list = [];
      while (peek() && peek().t !== "rp") { list.push(parseValue()); if (peek()?.t === "comma") i++; }
      if (!peek() || peek().t !== "rp") throw new QErr("Expected ) after IN list", endPos());
      i++;
      return { op: "in", l: left, list };
    }
    return { op: "truthy", l: left };
  };
  const parseAnd = () => { let l = parsePrimary(); while (eatKW("and")) l = { op: "and", l, r: parsePrimary() }; return l; };
  const parseOr = () => { let l = parseAnd(); while (eatKW("or")) l = { op: "or", l, r: parseAnd() }; return l; };

  let where = null, order = null, limit = null;
  if (eatKW("where")) where = parseOr();
  if (eatKW("order")) {
    if (!isKW("by")) throw new QErr("Expected BY after ORDER", endPos());
    i++; order = [];
    for (;;) {
      const f = parseOperand();
      let dir = -1;
      if (isKW("desc")) { i++; dir = -1; } else if (isKW("asc")) { i++; dir = 1; }
      order.push({ f, dir });
      if (peek()?.t === "comma") { i++; continue; }
      break;
    }
  }
  if (eatKW("limit")) {
    const tk = nextTok();
    if (!tk || tk.t !== "num") throw new QErr("Expected a number after LIMIT", tk ? tk.p : src.length);
    limit = tk.v;
  }
  if (i < toks.length) throw new QErr(`Unexpected “${toks[i].v ?? toks[i].t}”`, toks[i].p);
  return { where, order, limit };
}

/* field node → value {num?, str?, bool?, key?, scope?, cat?} for one unit row */
function fieldVal(node, u) {
  if (node.t === "func") {
    const key = resolveSparkKey("spark", node.arg);
    if (!key) throw new QErr(`Unknown spark “${node.arg}”`, node.p ?? 0);   // unknown name = error
    const e = u.maps.unit.get(key);                                          // absent in this unit = p 0
    if (!e) return { num: 0 };
    const p = entryProb(u, e);
    return { num: node.v === "p_inherit" ? p.perInh : p.perRun };
  }
  const path = node.v.split(".");
  if (path.length === 1) {
    const f = path[0], v = u.v;
    switch (f) {
      case "name": return { str: (v.name || "").toLowerCase() };
      case "memo": return { str: (v.memo || "").toLowerCase() };
      case "card_id": case "card": return { num: v.card_id };
      case "id": case "import_id": return { num: v.id };
      case "scenario": return { num: v.scenario_id || 0 };
      case "rank_score": case "rank": return { num: v.rank_score || 0 };
      case "fans": return { num: v.fans || 0 };
      case "wins": return { num: v.wins || 0 };
      case "g1_wins": case "g1": return { num: (v.g1_wins || []).length };
      case "register_time": case "registered": return { str: (v.register_time || "").toLowerCase() };
      case "missing": return { bool: !!v.missing };
      case "keep": return { bool: !!v.keep };
      case "affinity": return { num: Engine.parentAffinity(v).total };
      case "pair": case "pair_affinity": return { num: u._pairTotal ?? -1 };
      case "total_sparks": case "sparks": case "stars": return { num: u.unit_total };
      case "blue": return { num: u.unit_blue };
      case "pink": return { num: u.unit_pink };
      case "white": return { num: u.unit_white };
      case "green": return { num: u.unit_green };
      case "unit": case "self": case "parents": case "veteran": case "parent_a": case "parent_b":
        return { scope: Q_SCOPES[f], cat: "spark" };
    }
    throw new QErr(`Unknown field “${node.v}”`, node.p ?? 0);
  }
  const scopeKey = Q_SCOPES[path[0]];
  if (!scopeKey) throw new QErr(`Unknown scope/field “${path[0]}”`, node.p ?? 0);
  if (path.length === 2 && ["total_sparks", "sparks", "stars", "total"].includes(path[1]))
    return { num: u[scopeKey === "self" ? "self_total" : scopeKey === "parents" ? "parents_total" : "unit_total"] };
  const cat = Q_CATS[path[1]];
  if (!cat) throw new QErr(`Unknown category “${path[1]}” in “${node.v}”`, node.p ?? 0);
  const name = node.parts[0] ?? (path.length >= 3 ? path.slice(2).join(".") : null);
  if (name == null) {                              // unit.white alone → category total
    let t = 0;
    for (const e of u.maps[scopeKey].values()) if (cat === "white" ? isWhiteCat(e.cat) : e.cat === cat) t += e.stars;
    return { num: t, scope: scopeKey, cat };
  }
  const key = resolveSparkKey(cat, name);
  if (!key) throw new QErr(`Unknown spark “${name}”`, node.p ?? 0);
  const e = u.maps[scopeKey].get(key);
  return { num: e ? e.stars : 0, key, scope: scopeKey, cat };
}
function truthyVal(v) {
  if (v.bool != null) return v.bool;
  if (v.num != null) return v.num > 0;
  if (v.str != null) return !!v.str;
  return false;
}
/* top-level condition: boolean from logical nodes, truthiness for bare fields */
function evalCond(node, u) {
  const r = evalNode(node, u);
  return typeof r === "boolean" ? r : truthyVal(r);
}
function litOf(n) {   // value node → comparable
  if (n.t === "num") return { num: n.v };
  if (n.t === "str") return { str: String(n.v).toLowerCase() };
  if (n.t === "bool") return { bool: n.v };
  return null;
}
function cmpVals(l, r, op) {
  let a, b;
  if (l.str != null && r.str != null) { a = l.str; b = r.str; }
  else if (l.bool != null && r.bool != null) { a = l.bool; b = r.bool; }
  else if (l.num != null && r.num != null) { a = l.num; b = r.num; }
  else if (l.num != null && r.str != null && r.str !== "" && !isNaN(+r.str)) { a = l.num; b = +r.str; }
  else if (l.str != null && r.num != null) { a = +l.str; b = r.num; if (isNaN(a)) return op === "!="; }
  else return op === "!=" || op === "<";      // mismatched types: never equal
  const num = typeof a === "number" && typeof b === "number";
  if (!num) { a = String(a).toLowerCase(); b = String(b).toLowerCase(); }
  switch (op) {
    case "=": return num ? a === b : a === b;
    case "!=": return a !== b;
    case ">": return a > b; case ">=": return a >= b;
    case "<": return a < b; case "<=": return a <= b;
  }
  return false;
}
function evalNode(n, u) {
  switch (n.op) {
    case "and": return evalNode(n.l, u) && evalNode(n.r, u);
    case "or": return evalNode(n.l, u) || evalNode(n.r, u);
    case "not": return !evalCond(n.l, u);
    case "truthy": return truthyVal(fieldVal(n.l, u));
    case "cmp": {
      const l = fieldVal(n.l, u);
      const r = n.r.t === "field" || n.r.t === "func" ? fieldVal(n.r, u) : litOf(n.r);
      return cmpVals(l, r, n.o);
    }
    case "has": {
      const l = fieldVal(n.l, u);
      const name = String(litOf(n.r)?.str ?? n.r.v ?? "").toLowerCase();
      const scope = l.scope || "unit";
      for (const e of u.maps[scope].values()) {
        const catOk = !l.cat || l.cat === "spark" ? true : l.cat === "white" ? isWhiteCat(e.cat) : e.cat === l.cat;
        if (catOk && e.name.toLowerCase() === name) return e.stars > 0;
      }
      return false;
    }
    case "in": {
      const l = fieldVal(n.l, u);
      return n.list.some(item => cmpVals(l, item.t === "field" ? fieldVal(item, u) : litOf(item), "="));
    }
  }
  return false;
}

/* ---------- criteria → query text ("Show as query", §2) ---------- */
function critFieldText(c) {
  const scope = c.scope === "veteran" ? "self" : c.scope;
  const [ty] = c.key.split(":");
  if (ty === "1") return `${scope}.blue.${c.name.toLowerCase()}`;
  if (ty === "2") return `${scope}.pink.${c.name.toLowerCase()}`;
  const cat = isWhiteCat(c.cat) ? "white" : c.cat === "chara" ? "green" : c.cat;
  return `${scope}.${cat}["${c.name}"]`;
}
function criteriaToQuery() {
  const req = [], ord = [];
  const rangeTxt = c => {
    const min = Math.max(0, +c.min || 0);
    const bits = [];
    if (min > 0) bits.push(`>= ${min}`);
    if (c.max != null) bits.push(`<= ${c.max}`);
    return bits;
  };
  for (const c of RDB.criteria) {
    const f = critFieldText(c);
    const bits = rangeTxt(c);
    if (c.mode === "req") {
      if (!bits.length) continue;
      req.push(bits.length === 1 ? `${f} ${bits[0]}` : `(${bits.map(b => `${f} ${b}`).join(" AND ")})`);
    } else if (c.mode === "excl") {
      const min = Math.max(1, +c.min || 0);
      const max = c.max != null ? ` AND ${f} <= ${c.max}` : "";
      req.push(`NOT (${f} >= ${min}${max})`);
    } else ord.push(`${f} DESC`);
  }
  const map = { blue: "unit.blue", pink: "unit.pink", white: "unit.white", green: "unit.green",
    aff: "affinity", rank: "rank_score", g1: "g1_wins", name: "name", reg: "register_time" };
  const dirTxt = RDB.dir < 0 ? "DESC" : "ASC";
  if (RDB.sort === "pair") ord.unshift("pair DESC");
  else if (RDB.sort === "self_total") ord.unshift(`self.total_sparks ${dirTxt}`);
  else if (map[RDB.sort]) ord.unshift(`${map[RDB.sort]} ${dirTxt}`);
  else ord.unshift(`unit.total_sparks ${dirTxt}`);
  let q = req.length ? `WHERE ${req.join(" AND ")}` : "WHERE 1 = 1";
  if (ord.length) q += ` ORDER BY ${ord.join(", ")}`;
  return q;
}

/* ============================================================
   RENDER
   ============================================================ */
function sparkChipHtml(u, e, mode) {
  const cls = { blue: "blue", pink: "pink", green: "green", skill: "white", race: "white", scenario: "scenario", other: "" }[e.cat] || "";
  const breakdown = e.parts.map(pt => {
    const a = contribAffinity(u, pt);
    const p = Math.min(1, procForEntry(e.cat, pt.stars) * (1 + a.points / 100));
    return `${pt.label}: ${pt.stars}★ · assumed aff ${a.points}${a.partial ? " (partial)" : a.known ? "" : " (unknown ancestor)"} · p ${fmtPct(p)}`;
  }).join(" · ");
  let probTxt = "";
  if (mode === "inh" || mode === "run") {
    const pr = entryProb(u, e);
    probTxt = ` <span class="prob">${fmtPct(mode === "inh" ? pr.perInh : pr.perRun)}</span>`;
  }
  return `<span class="sparkchip ${cls}${RDB.criteria.some(c => c.key === e.key && c.mode === "req") ? " target" : ""}" title="${esc(breakdown)}">${esc(e.name)} ${e.stars}★${probTxt}</span>`;
}
/* display order: blues, pinks, greens, whites, scenario, other — within each group sorted by spark id */
const SPARK_CAT_ORDER = ["blue", "pink", "green", "white", "scenario", "other"];
const sparkBucket = e => isWhiteCat(e.cat) ? "white" : e.cat;
function sparkSortCmp(a, b) {
  const ca = SPARK_CAT_ORDER.indexOf(sparkBucket(a)), cb = SPARK_CAT_ORDER.indexOf(sparkBucket(b));
  if (ca !== cb) return ca - cb;
  return (a.id || 0) - (b.id || 0) || a.name.localeCompare(b.name);
}
function groupedChipsHtml(u, map, mode) {
  const byCat = {};
  for (const e of map.values()) (byCat[sparkBucket(e)] ||= []).push(e);
  return SPARK_CAT_ORDER
    .filter(c => byCat[c])
    .map(c => byCat[c].sort(sparkSortCmp).map(e => sparkChipHtml(u, e, mode)).join("")).join("");
}

ROUTES.roster = function (arg) {
  initRosterState();
  if (arg && [1, 2, 3].includes(+arg)) RDB.level = +arg;
  const anchor = rosterAnchor();
  $("#main").innerHTML = `
    <div class="section-title"><h1>Roster</h1>
      <div class="row">
        ${ROSTER_LEVELS.map(([k, l]) => `<button class="${RDB.level === k ? "primary" : ""}" data-level="${k}">${l}</button>`).join("")}
        <button class="small" id="rreset" title="Clear filters, criteria and query in one click">↺ reset</button>
        <a href="#/objectives" class="small muted" title="advanced: objectives &amp; weights">⚙ objectives</a>
      </div></div>
    <div class="panel">
      <div class="row">
        ${RDB.level < 3 ? `<input id="rq" placeholder="Search name / memo / id…" value="${esc(RDB.q)}" style="width:220px">` : ""}
        ${RDB.level < 3 ? `<label class="row small" style="margin:0">sort
          <select id="rsort">${Object.entries(RSORTS)
            .filter(([k]) => k !== "pair" || anchor).map(([k, o]) =>
              `<option value="${k}" ${RDB.sort === k ? "selected" : ""}>${o.label}</option>`).join("")}</select></label>
        <button class="small" id="rdir" title="sort direction">${RDB.dir < 0 ? "▼ desc" : "▲ asc"}</button>` : ""}
        <label class="row small" style="margin:0">white preset
          <select id="rpreset"><option value="">none</option>
            ${Store.whitePresets().map(p => `<option value="${p.id}" ${RDB.presetId === p.id ? "selected" : ""}>${esc(p.name)} (${p.targets.length})</option>`).join("")}</select></label>
        <button class="small" id="rpresetload" title="Fill the white criteria from the preset (default Preferred)">load as criteria</button>
        <label class="row small" style="margin:0"><input type="checkbox" id="rmissing" ${RDB.hideMissing ? "checked" : ""}> hide missing (not in latest import)</label>
        <div id="rtraineec" style="width:190px" title="Target trainee — makes affinity/pair numbers trainee-aware"></div>
      </div>
      ${RDB.level < 3 ? `<div class="small muted" style="margin-top:6px">Grouped sparks = veteran + its two parents summed, shown as a number (e.g. 6★); gp_* shown but never counted. Click a veteran/parent portrait to show only that uma's sparks; click it again to return to the whole chain.
        Probabilities: ${traineeChara() || anchor ? "pair-aware affinity (trainee/anchor set)" : "<b style='color:var(--gold)'>PARTIAL affinity — no target set</b>"}.
        Criteria are grouped by spark type. Pick a spark type from a section picker and press add; blue/pink criteria get one two-point min/max slider, the rest get a min slider. Slider ceilings follow the unit limits: 9★ for blue/pink on the whole chain, 3★ for one uma, 3★ for green. Required mins reserve spark slots (ceil(min/3)); min 0 is optional, and preferred/excluded rows use no slots. Required = hard filter · Preferred = ✓ badge + sort · Excluded = must be absent. In Unit + Veteran, the left column filters the whole chain and the right column filters only the veteran.</div>` : ""}
    </div>
    ${RDB.level < 3 ? `<div class="panel" id="rcritpanel">${criteriaPanelHtml()}</div>` : queryPanelHtml()}
    ${anchorPanelHtml()}
    <div class="row small" style="margin:12px 2px 6px;gap:6px;justify-content:flex-end">
      <span class="muted">Grouped sparks:</span>
      ${[["stars", "★ stars"], ["inh", "per inheritance %"], ["run", "per run %"]].map(([k, l]) =>
        `<button class="small ${RDB.pmode === k ? "primary" : ""}" data-pmode="${k}">${l}</button>`).join("")}
    </div>
    <div class="panel" id="rtable"></div>`;
  $$("[data-level]").forEach(b => b.onclick = () => { RDB.level = +b.dataset.level; RDB.rowsShown = 100; rerender(ROUTES.roster); });
  $("#rreset").onclick = () => { initRosterState(true); rerender(ROUTES.roster); };
  if (RDB.level < 3) {
    let deb = null;
    $("#rq").addEventListener("input", e => { RDB.q = e.target.value; clearTimeout(deb); deb = setTimeout(rosterRenderTable, 200); });
    $("#rsort").onchange = e => { RDB.sort = e.target.value; RDB.sort2 = null; rosterRenderTable(); };
    $("#rdir").onclick = () => { RDB.dir *= -1; rosterRenderTable(); };
    bindCriteriaPanel();
  } else bindQueryPanel();
  $("#rpreset").onchange = e => { RDB.presetId = +e.target.value || null; rosterRenderTable(); };
  mountCombo($("#rtraineec"), {
    placeholder: "trainee…", clearLabel: "— no trainee —", value: traineeChara(),
    items: Object.entries(S.cat.chara_names).sort((a, b) => a[1].localeCompare(b[1]))
      .map(([id, n]) => ({ value: +id, label: n })),
    onPick: v => traySetSlot("trainee", +v || null),
  });
  $("#rpresetload").onclick = () => {
    const tg = presetTargets();
    if (!tg) { toast("Pick a white preset first"); return; }
    for (const t of tg) if (!RDB.criteria.some(c => c.key === t.key))
      RDB.criteria.push({ cat: t.cat || "white", key: t.key, name: t.name, mode: "pref", scope: "unit", min: 1 });
    rerender(ROUTES.roster);
  };
  $$("[data-pmode]").forEach(b => b.onclick = () => { RDB.pmode = b.dataset.pmode; rerender(ROUTES.roster); });
  $("#rmissing").onchange = e => { RDB.hideMissing = e.target.checked; rosterRenderTable(); };
  bindAnchorPanel();
  rosterRenderTable();
};

/* ---------- sectioned criteria panel ----------
   Four fixed areas per scope: blue / pink / green / white (all white kinds share one section).
   Only selected criteria are listed. Pick a spark type from the dropdown and add it;
   blue/pink rows get one two-point min/max slider, other rows get a min slider.
   Sliders are capped by the spark slots a unit can physically hold:
   unit = 3 slots (9★ max per spark), veteran = 1 slot (3★), green = 3★.
   Required mins reserve ceil(min/3) slots; min 0 / preferred / excluded reserve none. */
const CRIT_SECTIONS = [
  { id: "blue", title: "Blue sparks", cat: "blue", mode: "req", hint: "stat sparks" },
  { id: "pink", title: "Pink sparks", cat: "pink", mode: "req", hint: "aptitude sparks" },
  { id: "green", title: "Green sparks", cat: "green", mode: "req", hint: "character sparks" },
  { id: "white", title: "White sparks", white: true, mode: "req",
    hint: "skills · races · scenarios — required / preferred / excluded" },
];
const CRIT_SECTION_BY_ID = Object.fromEntries(CRIT_SECTIONS.map(s => [s.id, s]));
const CRIT_SECTION_NUM = ["①", "②", "③", "④"];

function critType(c) {
  const ty = String(c.key || "").split(":")[0];
  if (ty === "1") return "blue";
  if (ty === "2") return "pink";
  if (ty === "3") return "green";
  if (ty === "4" || ty === "5" || ty === "6" || isWhiteCat(c.cat) || c.cat === "white" || c.cat === "scenario") return "white";
  return c.cat || "other";
}
function critSectionId(c) {
  const t = critType(c);
  return CRIT_SECTION_BY_ID[t] ? t : CRIT_SECTIONS[0].id;
}
function critChipCat(c) {
  const ty = String(c.key || "").split(":")[0];
  return { 1: "blue", 2: "pink", 3: "green", 4: "white", 5: "white", 6: "scenario" }[ty] || (c.cat === "white" ? "white" : c.cat || "");
}
function critModeLabel(m) { return m === "req" ? "required" : m === "pref" ? "preferred" : "excluded"; }
function critSectionsForScope() {
  if (RDB.level !== 2) return [{ key: "all", title: "Whole unit", sub: "veteran + both parents (scope: unit)", defScope: "unit", scopes: ["unit", "parents", "veteran"] }];
  return [
    { key: "unit", title: "Whole unit", sub: "veteran + both parents (scope: unit)", defScope: "unit", scopes: ["unit", "parents"] },
    { key: "veteran", title: "Veteran only", sub: "the veteran's own sparks (scope: veteran)", defScope: "veteran", scopes: ["veteran"] },
  ];
}
function critEntriesFor(sec) {
  return [..._UC.obsEntries.values()].filter(e => sec.white ? (isWhiteCat(e.cat) || e.cat === "scenario") : e.cat === sec.cat);
}
function critOptionsFor(sec, col) {
  const seen = new Set();
  const out = [];
  for (const e of critEntriesFor(sec)) {
    seen.add(e.key);
    out.push({ key: e.key, name: e.name, cat: e.cat, id: e.id || 0 });
  }
  for (const c of RDB.criteria) {
    if (critSectionId(c) !== sec.id || seen.has(c.key)) continue;
    if (!col.scopes.includes(c.scope || "unit")) continue;
    seen.add(c.key);
    out.push({ key: c.key, name: c.name, cat: critChipCat(c), id: 0 });
  }
  return out.sort((a, b) => (a.id || 0) - (b.id || 0) || a.name.localeCompare(b.name));
}
const CRIT_COLOR_IDS = new Set(["blue", "pink", "green"]);
const CRIT_RANGE_IDS = new Set(["blue", "pink"]);

/* A spark can only appear on each contributor once, so star ceilings are:
   whole chain 9★, both parents 6★, one uma (veteran) 3★.
   Green sparks are one per uma in this model → 3★ maximum. */
function critStarLimit(sec, scope) {
  if (sec.id === "green") return 3;
  if (scope === "veteran") return 3;
  if (scope === "parents") return 6;
  return 9;
}
function critSlotsTotal(scope) {
  return scope === "veteran" ? 1 : scope === "parents" ? 2 : 3;
}
function critSlotsForMin(min) { return min > 0 ? Math.ceil(min / 3) : 0; }
/* Only Required criteria with min > 0 reserve spark slots. Preferred, excluded
   and optional (min 0) rows stay available without using capacity. */
function critRequiredSlots(sec, scope, exceptKey) {
  let used = 0;
  for (const c of RDB.criteria) {
    if (critSectionId(c) !== sec.id || (c.scope || "unit") !== scope) continue;
    if (exceptKey != null && c.key === exceptKey) continue;
    if (c.mode === "req") used += critSlotsForMin(Math.max(0, +c.min || 0));
  }
  return used;
}
function critRowStarLimit(sec, c, scope) {
  const base = critStarLimit(sec, scope);
  if (!CRIT_COLOR_IDS.has(sec.id)) return base;
  const left = critSlotsTotal(scope) - critRequiredSlots(sec, scope, c.key);
  return Math.min(base, Math.max(0, left * 3));
}
function critUsedSlots(sec, scope) {
  return Math.min(critSlotsTotal(scope), critRequiredSlots(sec, scope));
}
/* Clamp saved/legacy criteria into a legal slot layout whenever the panel redraws. */
function enforceSlotCaps() {
  const groups = new Map();
  for (const c of RDB.criteria) {
    const secId = critSectionId(c);
    if (!CRIT_COLOR_IDS.has(secId)) continue;
    const scope = c.scope || "unit";
    const k = secId + "|" + scope;
    if (!groups.has(k)) groups.set(k, { sec: CRIT_SECTION_BY_ID[secId], scope, list: [] });
    groups.get(k).list.push(c);
  }
  for (const { sec, scope, list } of groups.values()) {
    const total = critSlotsTotal(scope);
    const base = critStarLimit(sec, scope);
    let used = 0;
    for (const c of list) {
      if (c.mode !== "req") continue;
      const lim = Math.min(base, Math.max(0, total - used) * 3);
      c.min = Math.max(0, Math.min(+c.min || 0, lim));
      if (c.max != null) c.max = Math.max(c.min, Math.min(+c.max, lim));
      used += critSlotsForMin(c.min);
    }
    const left = Math.max(0, total - used);
    const lim = Math.min(base, left * 3);
    for (const c of list) {
      if (c.mode === "req" && (+c.min || 0) > 0) continue;
      c.min = Math.max(0, Math.min(+c.min || 0, lim));
      if (c.max != null) c.max = Math.max(c.min, Math.min(+c.max, lim));
    }
  }
}
function critIsRange(sec) { return CRIT_RANGE_IDS.has(sec.id); }
function critForSectionRow(key, sec, col) {
  return RDB.criteria.find(c => c.key === key && col.scopes.includes(c.scope || "unit") && critSectionId(c) === sec.id) || null;
}
function critOptLabel(o, sec) {
  if (!sec.white) return o.name;
  return o.name + (o.cat === "race" ? " · race" : o.cat === "scenario" ? " · scenario" : o.cat === "skill" ? " · skill" : "");
}
function critRowHtml(o, sec, col) {
  const c = critForSectionRow(o.key, sec, col);
  if (!c) return "";
  const scope = c.scope || col.defScope;
  const limit = critRowStarLimit(sec, c, scope);
  const min = Math.max(0, Math.min(limit, +c.min || 0));
  const max = Math.max(min, Math.min(limit, c.max == null ? limit : +c.max));
  const cat = critChipCat(c);
  const cls = { blue: "blue", pink: "pink", green: "green", skill: "white", race: "white", scenario: "scenario" }[cat] || "";
  const flag = (c.cat === "race" || o.cat === "race") ? " ⚑" : "";
  const scopeLabel = scope === "veteran" ? "veteran" : scope === "parents" ? "parents" : col.key === "all" ? "" : "unit";
  const common = `data-key="${esc(o.key)}" data-name="${esc(o.name)}" data-cat="${esc(o.cat || cat)}"
      data-scope="${esc(scope)}" data-section="${esc(sec.id)}" data-limit="${limit}"`;
  const loPct = limit ? (min / limit) * 100 : 0;
  const hiPct = limit ? (max / limit) * 100 : 100;
  return `<div class="cs-row on" data-name="${esc((o.name || "").toLowerCase())}">
    <span class="sparkchip ${cls}" title="${esc(o.name)} · ${esc(sec.title)}">${esc(o.name)}${flag}</span>
    <span class="cs-scope small muted">${scopeLabel}</span>
    <button class="cs-mode modecycle ${c.mode}" data-cs-mode title="Click: required → preferred → excluded">${critModeLabel(c.mode)}</button>
    <div class="cs-sliders">
      ${critIsRange(sec) ? `<div class="cs-range-box">
        <div class="cs-range" style="--lo:${loPct}%;--hi:${hiPct}%">
          <div class="cs-range-rail"></div>
          <div class="cs-range-fill"></div>
          <input class="cs-range-input cs-slider" type="range" min="0" max="${limit}" step="1" value="${min}"
            data-cs-slider data-cs-bound="min" ${common} title="Minimum stars (0 = no lower bound)">
          <input class="cs-range-input cs-slider" type="range" min="0" max="${limit}" step="1" value="${max}"
            data-cs-slider data-cs-bound="max" ${common} title="Maximum stars (${limit}★ = no upper bound)">
        </div>
        <output class="cs-range-out" data-cs-out="range">${min}–${max}★</output>
      </div>`
      : `<label class="cs-bound"><span>min</span>
        <input class="cs-slider" type="range" min="0" max="${limit}" step="1" value="${min}"
          data-cs-slider data-cs-bound="min" ${common} title="Minimum stars (0 = no lower bound)">
        <output class="cs-val" data-cs-out="min">${min}★</output></label>
        <span class="cs-cap small muted">max ${limit}★</span>`}
    </div>
    <button class="cs-del" data-cs-del title="remove criterion">✕</button>
  </div>`;
}
function criteriaSectionHtml(sec, col) {
  const opts = critOptionsFor(sec, col);
  const selected = opts.filter(o => critForSectionRow(o.key, sec, col));
  const selectedKeys = new Set(selected.map(o => o.key));
  const available = opts.filter(o => !selectedKeys.has(o.key));
  const sel = selected.length;
  const color = CRIT_COLOR_IDS.has(sec.id);
  const usedSlots = color ? critUsedSlots(sec, col.defScope) : null;
  const totalSlots = color ? critSlotsTotal(col.defScope) : null;
  const limitTxt = color ? `${usedSlots}/${totalSlots} slots` : "";
  const starLimit = color
    ? critRowStarLimit(sec, { key: "__new__", mode: "req" }, col.defScope)
    : critStarLimit(sec, col.defScope);
  const hintTxt = critIsRange(sec) ? `new row: min/max 0–${starLimit}★`
    : sec.id === "green" ? `new row: max ${starLimit}★ · one per uma` : `new row: max ${starLimit}★`;
  const slotsFull = color && usedSlots >= totalSlots;
  const useCombo = sec.id === "green" || sec.id === "white";
  const pickerHtml = useCombo
    ? `<div class="cs-combo" data-cs-combo data-cs-add-section="${sec.id}" data-cs-add-scope="${col.defScope}"></div>`
    : `<select data-cs-add-pick data-cs-add-section="${sec.id}" data-cs-add-scope="${col.defScope}" title="Choose a spark type, then add">
        <option value="">choose ${sec.title.replace(/ sparks?$/i, "").toLowerCase()} spark…</option>
        ${available.map(o => `<option value="${esc(o.key)}" data-cat="${esc(o.cat)}" data-name="${esc(o.name)}">${esc(critOptLabel(o, sec))}</option>`).join("")}
      </select>`;
  const addControls = available.length
    ? `${slotsFull ? `<span class="small muted">Slots full — new rows start optional (min 0).</span>` : ""}
        ${pickerHtml}
        <button class="small primary" data-cs-add data-cs-add-section="${sec.id}" data-cs-add-scope="${col.defScope}">＋ add</button>`
    : `<span class="small muted">All observed sparks in this category are already criteria.</span>`;
  return `<details class="crit-section" data-cs-section="${sec.id}" data-cs-scopes="${col.scopes.join(",")}" ${sel ? "open" : ""}>
    <summary><span class="cs-num">${CRIT_SECTION_NUM[CRIT_SECTIONS.indexOf(sec)]}</span>
      <span class="cs-title">${sec.title}</span>
      <span class="cs-hint small muted">${sec.hint}</span>
      <span class="cs-count ${sel ? "on" : ""}">${sel} selected${limitTxt ? ` · ${limitTxt}` : ""}</span></summary>
    <div class="cs-body">
      <div class="cs-selected">${selected.map(o => critRowHtml(o, sec, col)).join("")
        || `<div class="cs-empty small muted">No ${sec.title.toLowerCase()} criteria yet — choose a type below and add it.</div>`}</div>
      <div class="row cs-addrow">
        ${addControls}
        ${sel ? `<button class="small" data-cs-clear-section="${sec.id}" data-cs-clear-scopes="${col.scopes.join(",")}">clear</button>` : ""}
        <span class="cs-cap small muted">${hintTxt}</span>
      </div>
    </div></details>`;
}
function criteriaPanelHtml() {
  getUnits();
  enforceSlotCaps();
  const cols = critSectionsForScope();
  const body = cols.map(col => `<div class="crit-col" data-cs-col="${col.key}">
      <div class="crit-col-head"><b>${col.title}</b><span class="small muted">${col.sub}</span></div>
      ${CRIT_SECTIONS.map(sec => criteriaSectionHtml(sec, col)).join("")}
    </div>`).join("");
  return `<div class="crit-columns ${cols.length > 1 ? "two" : "one"}" id="rcritbody">${body}</div>`;
}
function refreshCriteriaPanel() {
  const host = $("#rcritpanel");
  if (host) { host.innerHTML = criteriaPanelHtml(); bindCriteriaPanel(); }
  rosterRenderTable();
}
function readCritRange(row, sec, scope) {
  const minEl = row.querySelector('[data-cs-bound="min"]');
  const maxEl = row.querySelector('[data-cs-bound="max"]');
  const limit = Math.max(0, +(minEl?.dataset.limit || critStarLimit(sec, scope)));
  let min = Math.max(0, Math.min(limit, +minEl?.value || 0));
  let max = maxEl ? Math.max(0, Math.min(limit, +maxEl.value || 0)) : limit;
  if (max < min) max = min;
  if (minEl) minEl.value = min;
  if (maxEl) maxEl.value = max;
  return { min, max, limit, maxEl };
}
function updateCritRowVals(row) {
  const minEl = row.querySelector('[data-cs-bound="min"]');
  const maxEl = row.querySelector('[data-cs-bound="max"]');
  if (!minEl) return;
  if (maxEl) {
    const limit = +maxEl.dataset.limit || 9;
    const range = row.querySelector(".cs-range");
    if (range) {
      range.style.setProperty("--lo", `${(+minEl.value / limit) * 100}%`);
      range.style.setProperty("--hi", `${(+maxEl.value / limit) * 100}%`);
    }
    const out = row.querySelector('[data-cs-out="range"]');
    if (out) out.textContent = `${minEl.value}–${maxEl.value}★`;
  } else {
    const out = row.querySelector('[data-cs-out="min"]');
    if (out) out.textContent = `${minEl.value}★`;
  }
}
/* After one slider moves, re-clamp every row in the same colour section/scope.
   Required mins reserve ceil(min/3) slots; preferred/optional rows reserve none.
   min = 0 is kept as an optional spark, never deleted. */
function recomputeSlotCaps(sectionEl, scope) {
  if (!sectionEl) return;
  const secId = sectionEl.dataset.csSection, sec = CRIT_SECTION_BY_ID[secId];
  if (!sec || !CRIT_COLOR_IDS.has(sec.id)) return;
  const rows = [...sectionEl.querySelectorAll(".cs-row")].map(row => {
    const minEl = row.querySelector('[data-cs-bound="min"]');
    const maxEl = row.querySelector('[data-cs-bound="max"]');
    if (!minEl || minEl.dataset.scope !== scope) return null;
    const key = minEl.dataset.key;
    const c = RDB.criteria.find(x => x.key === key && (x.scope || "unit") === scope && critSectionId(x) === secId);
    return { row, minEl, maxEl, c, min: Math.max(0, +minEl.value || 0) };
  }).filter(Boolean);
  const total = critSlotsTotal(scope);
  const base = critStarLimit(sec, scope);
  const requiredSlots = rows.reduce((n, it) => n + (it.c?.mode === "req" ? critSlotsForMin(it.min) : 0), 0);
  for (const it of rows) {
    if (!it.c) continue;
    const own = it.c.mode === "req" ? critSlotsForMin(it.min) : 0;
    const left = Math.max(0, total - (requiredSlots - own));
    const limit = Math.min(base, left * 3);
    let min = Math.min(it.min, limit);
    let max = it.maxEl ? Math.min(Math.max(0, +it.maxEl.value || 0), limit) : limit;
    if (max < min) max = min;
    it.minEl.max = limit; it.minEl.dataset.limit = limit; it.minEl.value = min;
    if (it.maxEl) {
      it.maxEl.max = limit; it.maxEl.dataset.limit = limit; it.maxEl.value = max;
      it.c.max = max;
    } else {
      delete it.c.max;
    }
    it.c.min = min;
    updateCritRowVals(it.row);
  }
}
function setCritFromSlider(inp) {
  const row = inp.closest(".cs-row");
  if (!row) return;
  const key = inp.dataset.key, scope = inp.dataset.scope;
  const secId = inp.dataset.section, sec = CRIT_SECTION_BY_ID[secId];
  const { min, max, maxEl } = readCritRange(row, sec, scope);
  const i = RDB.criteria.findIndex(c => c.key === key && (c.scope || "unit") === scope && critSectionId(c) === secId);
  if (i >= 0) {
    RDB.criteria[i].min = min;
    if (maxEl) RDB.criteria[i].max = max; else delete RDB.criteria[i].max;
  } else {
    RDB.criteria.push({ cat: inp.dataset.cat || "", key, name: inp.dataset.name || key,
      mode: sec.mode, scope, min, ...(maxEl ? { max } : {}) });
  }
  recomputeSlotCaps(row.closest(".crit-section"), scope);
  rosterRenderTable();
}
function mountSectionCombos(root) {
  root.querySelectorAll("[data-cs-combo]").forEach(el => {
    const sec = CRIT_SECTION_BY_ID[el.dataset.csAddSection];
    const scope = el.dataset.csAddScope || "unit";
    if (!sec) return;
    const col = { defScope: scope, scopes: [scope] };
    const selected = new Set(RDB.criteria
      .filter(c => critSectionId(c) === sec.id && (c.scope || "unit") === scope)
      .map(c => c.key));
    const opts = critOptionsFor(sec, col).filter(o => !selected.has(o.key));
    mountCombo(el, {
      placeholder: `Search ${sec.id === "white" ? "white" : "green"} spark…`,
      items: opts.map(o => ({ value: o.key, label: critOptLabel(o, sec) })),
      onPick: v => {
        const o = opts.find(x => x.key === v);
        if (o) { el.dataset.picked = o.key; el.dataset.name = o.name; el.dataset.cat = o.cat || ""; }
        else { delete el.dataset.picked; delete el.dataset.name; delete el.dataset.cat; }
      },
    });
    el.querySelector("input")?.addEventListener("input", () => {
      delete el.dataset.picked; delete el.dataset.name; delete el.dataset.cat;
    });
  });
}
function bindCriteriaPanel() {
  const root = $("#rcritbody");
  if (!root) return;
  mountSectionCombos(root);
  root.addEventListener("input", e => {
    if (!e.target.matches("[data-cs-slider]")) return;
    const row = e.target.closest(".cs-row");
    if (!row) return;
    const minEl = row.querySelector('[data-cs-bound="min"]');
    const maxEl = row.querySelector('[data-cs-bound="max"]');
    if (minEl && maxEl) {
      if (e.target.dataset.csBound === "min" && +minEl.value > +maxEl.value) maxEl.value = minEl.value;
      if (e.target.dataset.csBound === "max" && +maxEl.value < +minEl.value) minEl.value = maxEl.value;
    }
    updateCritRowVals(row);
  });
  root.addEventListener("change", e => {
    if (e.target.matches("[data-cs-slider]")) setCritFromSlider(e.target);
  });
  root.addEventListener("click", e => {
    const addBtn = e.target.closest("[data-cs-add]");
    if (addBtn) {
      const secId = addBtn.dataset.csAddSection, scope = addBtn.dataset.csAddScope;
      const sec = CRIT_SECTION_BY_ID[secId];
      const addRow = addBtn.closest(".cs-addrow");
      const sel = addRow?.querySelector("[data-cs-add-pick]");
      const combo = addRow?.querySelector("[data-cs-combo]");
      let value = "", name = "", cat = "";
      if (combo) {
        value = combo.dataset.picked || "";
        name = combo.dataset.name || "";
        cat = combo.dataset.cat || "";
        if (!value) { toast("Choose a spark type first"); return; }
      } else {
        const opt = sel?.selectedOptions?.[0];
        value = sel?.value || "";
        name = opt?.dataset.name || opt?.textContent || "";
        cat = opt?.dataset.cat || "";
        if (!value || !opt) { toast("Choose a spark type first"); return; }
      }
      const existing = RDB.criteria.find(c => c.key === value && (c.scope || "unit") === scope);
      if (existing) {
        existing.mode = sec.mode;
        refreshCriteriaPanel();
        toast(`${existing.name} moved to ${critModeLabel(sec.mode)}`);
        return;
      }
      const color = CRIT_COLOR_IDS.has(sec.id);
      const limit = color
        ? critRowStarLimit(sec, { key: value, mode: "req" }, scope)
        : critStarLimit(sec, scope);
      const min = color && limit <= 0 ? 0 : 1;
      RDB.criteria.push({ cat, key: value, name,
        mode: sec.mode, scope, min, ...(critIsRange(sec) ? { max: limit } : {}) });
      refreshCriteriaPanel();
      return;
    }
    const modeBtn = e.target.closest("[data-cs-mode]");
    if (modeBtn) {
      const row = modeBtn.closest(".cs-row");
      const key = row?.querySelector("[data-cs-slider]")?.dataset.key;
      const scope = row?.querySelector("[data-cs-slider]")?.dataset.scope;
      const c = RDB.criteria.find(x => x.key === key && (x.scope || "unit") === scope);
      if (!c) return;
      c.mode = c.mode === "req" ? "pref" : c.mode === "pref" ? "excl" : "req";
      refreshCriteriaPanel();
      return;
    }
    const del = e.target.closest("[data-cs-del]");
    if (del) {
      const row = del.closest(".cs-row");
      const slider = row?.querySelector("[data-cs-slider]");
      if (!slider) return;
      const key = slider.dataset.key, scope = slider.dataset.scope;
      const i = RDB.criteria.findIndex(x => x.key === key && (x.scope || "unit") === scope);
      if (i >= 0) RDB.criteria.splice(i, 1);
      refreshCriteriaPanel();
      return;
    }
    const clr = e.target.closest("[data-cs-clear-section]");
    if (clr) {
      const scopes = (clr.dataset.csClearScopes || "unit").split(",");
      const secId = clr.dataset.csClearSection;
      RDB.criteria = RDB.criteria.filter(c => !(critSectionId(c) === secId && scopes.includes(c.scope || "unit")));
      refreshCriteriaPanel();
    }
  });
}

/* ---------- query panel (level 3) ---------- */
function queryPanelHtml() {
  const saved = DB.user.roster_queries || [];
  return `<div class="panel">
    <div class="row" style="margin-bottom:6px"><b class="small">Query</b>
      <span class="small muted"><code>WHERE &lt;expr&gt; [ORDER BY &lt;field&gt; [ASC|DESC], …] [LIMIT n]</code> — SELECT…FROM optional, keywords case-insensitive, no eval.</span></div>
    <div class="qbox">
      <input id="rq" class="qinput" spellcheck="false" style="width:100%"
        placeholder='WHERE unit.blue.speed >= 6 AND unit.white HAS "Corner Recovery" ORDER BY unit.total_sparks DESC'
        value="${esc(RDB.query)}">
      <div class="qsug" id="qsug" style="display:none"></div>
    </div>
    <div class="qerr small" id="qerr"></div>
    <div class="row" style="margin-top:8px">
      <button class="small primary" id="qrun">▶ Run</button>
      <button class="small" id="qsave">💾 Save as…</button>
      <select id="qsaved"><option value="">saved queries…</option>${saved.map((s, i) =>
        `<option value="${i}">${esc(s.name)}</option>`).join("")}</select>
      <button class="small" id="qsave-del" title="delete selected saved query">🗑</button>
      ${RDB.criteria.length ? `<button class="small" id="qfromcrit" title="compile the L1/L2 criteria into query text">⤓ show as query</button>` : ""}
      <span class="small muted">fields: <code>name g1_wins rank_score missing keep</code> ·
        <code>unit.blue.speed self.pink.turf parents.white["Corner Recovery"] unit.total_sparks</code> ·
        computed: <code>affinity pair p_inherit("…") p_run("…")</code></span>
    </div></div>`;
}
function fieldSuggestList() {
  if (_UC.fields) return _UC.fields;
  const f = [];
  for (const m of ["name", "memo", "card_id", "id", "scenario", "rank_score", "fans", "wins", "g1_wins", "register_time", "missing", "keep", "affinity", "pair"])
    f.push({ t: m, badge: "meta" });
  for (const sc of ["unit", "self", "parents"]) {
    f.push({ t: `${sc}.total_sparks`, badge: "meta" });
    for (const s of STATS) f.push({ t: `${sc}.blue.${s}`, badge: "blue" });
    for (const a of APTS) f.push({ t: `${sc}.pink.${a}`, badge: "pink" });
    for (const c of ["white", "green", "scenario"]) f.push({ t: `${sc}.${c}`, badge: c });
  }
  const sparkObs = () => [..._UC.obsEntries.values()].sort((a, b) => (a.id || 0) - (b.id || 0) || a.name.localeCompare(b.name));
  for (const e of sparkObs())
    if (isWhiteCat(e.cat) || e.cat === "green" || e.cat === "scenario")
      f.push({ t: `unit.${isWhiteCat(e.cat) ? "white" : e.cat}["${e.name}"]`, badge: e.cat });
  f.push({ t: 'p_inherit("', badge: "p" }, { t: 'p_run("', badge: "p" });
  _UC.fields = f;
  return f;
}
function querySuggestions() {
  const inp = $("#rq"); if (!inp) return null;
  const caret = inp.selectionStart;
  const before = inp.value.slice(0, caret);
  const word = (before.match(/[A-Za-z0-9_."'\[\]]*$/) || [""])[0];
  let toks; try { toks = lexQuery(before.slice(0, before.length - word.length)); } catch (e) { toks = []; }
  const last = toks[toks.length - 1];
  const lw = word.toLowerCase();
  const items = [];
  const afterKW = w => last && last.t === "kw" && last.v === w;
  if (!last || last.t === "lp" || last.t === "comma" || afterKW("where") || afterKW("and") || afterKW("or") || afterKW("not") || afterKW("by")) {
    for (const it of fieldSuggestList()) if (!lw || it.t.toLowerCase().includes(lw)) items.push(it);
  } else if (last.t === "field") {
    const cat = (last.v.split(".").pop() || "").toLowerCase();
    if (["blue", "pink", "white", "green", "scenario", "chara"].includes(cat) && !last.parts.length) {
      const base = word.slice(0, word.lastIndexOf(".") + 1);
      const names = cat === "blue" ? STATS : cat === "pink" ? APTS :
        [...new Set(sparkObs().filter(e => cat === "white" ? isWhiteCat(e.cat) : e.cat === cat).map(e => e.name))];
      for (const n of names) if (!lw || (base + n).toLowerCase().includes(lw))
        items.push({ t: (cat === "blue" || cat === "pink") ? base + n : base + `["${n}"]`, badge: cat });
    } else if (!last.parts.length) {
      for (const op of [">=", ">", "<=", "<", "!=", "=", "HAS", "IN"]) items.push({ t: op, badge: "op" });
    }
  } else if (last.t === "op") {
    for (const n of [9, 6, 3, 2, 1, 0]) items.push({ t: String(n), badge: "num" });
  } else if (afterKW("has")) {
    for (const e of sparkObs())
      if (!lw || e.name.toLowerCase().includes(lw)) items.push({ t: `"${e.name}"`, badge: e.cat });
  }
  return { items: items.slice(0, 30), word, wordStart: caret - word.length };
}
function bindQueryPanel() {
  const inp = $("#rq"); if (!inp) return;
  let sug = null, active = -1;
  const showSug = () => {
    try { sug = querySuggestions(); } catch (e) { sug = null; }
    const el = $("#qsug");
    if (!sug || !sug.items.length) { el.style.display = "none"; return; }
    el.innerHTML = sug.items.map((it, i) =>
      `<div class="qi${i === active ? " active" : ""}" data-i="${i}">${it.badge ? `<span class="sparkchip ${["blue", "pink", "green", "white", "scenario"].includes(it.badge) ? it.badge : ""} qbadge">${esc(it.badge)}</span>` : ""}<code>${esc(it.t)}</code></div>`).join("");
    el.style.display = "block";
    $$(".qi", el).forEach(d => d.onmousedown = e => { e.preventDefault(); accept(+d.dataset.i); });
  };
  const hideSug = () => { $("#qsug").style.display = "none"; active = -1; sug = null; };
  const accept = idx => {
    if (!sug || !sug.items[idx]) return;
    const it = sug.items[idx].t;
    const after = inp.value.slice(inp.selectionStart);
    inp.value = inp.value.slice(0, sug.wordStart) + it + (/[("]$/.test(it) ? "" : " ") + after.trimStart();
    const pos = sug.wordStart + it.length + (/[("]$/.test(it) ? 0 : 1);
    inp.setSelectionRange(pos, pos);
    hideSug(); inp.focus(); runQueryLive();
  };
  const runQueryLive = () => { RDB.query = inp.value; rosterRenderTable(); };
  let deb = null;
  inp.addEventListener("input", () => { clearTimeout(deb); active = -1; showSug(); deb = setTimeout(runQueryLive, 250); });
  inp.addEventListener("focus", showSug);
  inp.addEventListener("click", () => { active = -1; showSug(); });
  inp.addEventListener("keydown", e => {
    if (e.key === "Escape") { hideSug(); return; }
    if (sug && sug.items.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + sug.items.length) % sug.items.length;
      showSug(); return;
    }
    if ((e.key === "Tab" || e.key === "Enter") && sug && sug.items.length && active >= 0) { e.preventDefault(); accept(active); return; }
    if (e.key === "Enter") { e.preventDefault(); runQueryLive(); }
  });
  inp.addEventListener("blur", () => setTimeout(hideSug, 180));
  $("#qrun").onclick = runQueryLive;
  $("#qfromcrit")?.addEventListener("click", () => {
    inp.value = RDB.query = criteriaToQuery();
    rosterRenderTable();
  });
  $("#qsave").onclick = () => {
    if (!RDB.query.trim()) { toast("Query is empty"); return; }
    formModal("Save query", `<div class="field"><label>Name</label>
      <input id="sqname" style="width:240px" value=""></div>`, "💾 Save", async () => {
      const name = $("#sqname").value.trim();
      if (!name) { toast("Enter a name"); return false; }
      (DB.user.roster_queries ||= []).push({ name, text: RDB.query });
      await DB.saveUser(); rerender(ROUTES.roster);
    });
  };
  $("#qsaved").onchange = e => {
    const s = (DB.user.roster_queries || [])[+e.target.value];
    if (s) { RDB.query = s.text; $("#rq").value = s.text; rosterRenderTable(); }
  };
  $("#qsave-del").onclick = async () => {
    const v = $("#qsaved").value;
    if (v === "") { toast("Pick a saved query first"); return; }
    DB.user.roster_queries.splice(+v, 1);
    await DB.saveUser(); rerender(ROUTES.roster);
  };
  showSug();
}

/* ---------- anchor parent (§4) ---------- */
function anchorPanelHtml() {
  const a = RDB.anchor;
  return `<div class="panel">
    <div class="section-title"><h3 style="margin:0">Anchor parent <span class="small muted">fixed external uma (borrow) — pair-aware columns; never saved into DB.veterans</span></h3>
      <span class="small muted">${a ? "session-only" : rosterAnchor() ? "using the pinned tray parent" : "drop a JSON (or pin a tray parent) to enable pair columns"}</span></div>
    ${a ? `
      <div class="row" style="margin-top:6px;gap:10px">${portrait(a.card_id, "sm")}
        <div><b>${esc(a.name)}</b> <span class="badge borrow">anchor</span>
          <div class="small muted">#${a.id} · ${(a.g1_wins || []).length} G1</div></div>
        <div class="small" style="flex:1">${groupedChipsHtml({ v: a, maps: {} }, groupSparkMap(unitMembers(a)), "stars")}</div>
        <div class="row">
          <button class="small" id="anchorsave">🤝 to Borrows</button>
          <button class="small danger" id="anchorclear">✕ clear</button></div></div>`
    : `
      <div class="row" style="margin-top:6px;align-items:stretch">
        <div class="dropzone" id="anchordrop" style="flex:1;padding:12px">
          <input type="file" id="anchorfile" accept=".json,application/json" style="display:none">
          <button class="small" onclick="document.getElementById('anchorfile').click()">📥 JSON…</button>
          <span class="muted small">or drop raw trained-chara / ancestor JSON</span></div>
        <div style="flex:1.4"><textarea id="anchorpaste" rows="3" style="width:100%;font-family:monospace;font-size:11px"
          placeholder='{"card_id":200101,"factor_info_array":[…],"succession_chara_array":[…],"win_saddle_id_array":[…]}'></textarea>
          <button class="small primary" id="anchorapply">set anchor</button></div>
      </div>`}
    <div class="qerr small" id="anchorerr"></div></div>`;
}
function anchorFromJson(text) {
  const err = $("#anchorerr");
  try {
    let obj = JSON.parse(text);
    if (Array.isArray(obj)) obj = obj[0];
    if (!obj || typeof obj !== "object" || !obj.card_id || !obj.factor_info_array)
      throw new Error("need an object with card_id + factor_info_array (raw trained-chara or ancestor-slot format)");
    const v = parseVeteran(obj, S.cat, "anchor_" + obj.card_id);
    v.borrowed = true;
    if (DB.veterans[v.uid]) throw new Error("uid collides with your roster");
    RDB.anchor = v; RDB.anchorKeys = null; RDB.anchorKeysFor = null;
    rerender(ROUTES.roster);
    toast(`Anchor set: ${v.name} — roster now shows pair columns`);
  } catch (e) {
    if (err) err.textContent = "⚠ Could not parse anchor JSON: " + e.message;
    else toast("Bad anchor JSON: " + e.message);
  }
}
function bindAnchorPanel() {
  $("#anchorclear")?.addEventListener("click", () => { RDB.anchor = null; RDB.anchorKeys = null; rerender(ROUTES.roster); });
  $("#anchorsave")?.addEventListener("click", async () => {
    if (!RDB.anchor) return;
    DB.user.borrow_cards = [...new Set([...(DB.user.borrow_cards || []), RDB.anchor.card_id])];
    await DB.saveUser();
    toast("Anchor card added to the borrow list (the JSON itself stays session-only)");
  });
  $("#anchorapply")?.addEventListener("click", () => anchorFromJson($("#anchorpaste").value));
  const dz = $("#anchordrop");
  if (dz) {
    dz.ondragover = e => { e.preventDefault(); dz.classList.add("over"); };
    dz.ondragleave = () => dz.classList.remove("over");
    dz.ondrop = async e => {
      e.preventDefault(); dz.classList.remove("over");
      if (e.dataTransfer.files.length) anchorFromJson(await e.dataTransfer.files[0].text());
    };
  }
  $("#anchorfile")?.addEventListener("change", async e => { if (e.target.files.length) anchorFromJson(await e.target.files[0].text()); });
}

/* ---------- results table (one row component for all levels) ---------- */
function rosterRenderTable() {
  const el = $("#rtable"); if (!el || !RDB) return;
  const tg = presetTargets();
  let res = null, qerr = null;
  try { res = filterSortUnits(); }
  catch (e) {
    if (e instanceof QErr) { qerr = e; } else throw e;
  }
  const qerrEl = $("#qerr");
  if (qerrEl) qerrEl.textContent = qerr ? `⚠ ${qerr.message} — at character position ${qerr.qpos}` : "";
  if (qerr) { el.innerHTML = `<div class="muted small">Fix the query to see results.</div>`; return; }
  const cmp = (a, b) => {
    for (const o of res.order) {
      let va, vb;
      try { va = o.get(a); vb = o.get(b); } catch (e) { return 0; }
      const c = o.str ? String(va ?? "").localeCompare(String(vb ?? "")) : (va > vb ? 1 : va < vb ? -1 : 0);
      if (c) return c * o.dir;
    }
    return 0;
  };
  const rows = [...res.rows].sort(cmp);
  const cap = res.limit ?? RDB.rowsShown;
  const shown = rows.slice(0, Math.max(0, cap));
  const anchor = rosterAnchor();
  const l2 = RDB.level === 2;
  const mark = k => RDB.sort === k ? (RDB.dir < 0 ? " ▼" : " ▲") : (l2 && RDB.sort2 === k ? (RDB.dir2 < 0 ? " ▾" : " ▴") : "");
  el.innerHTML = `
    <div class="row spread" style="margin-bottom:6px">
      <span class="small muted">${rows.length} units${res.limit != null ? ` (query LIMIT)` : ""} ·
        ${RDB.pmode !== "stars" ? `probabilities ${anchor || traineeChara() ? "pair-aware" : "PARTIAL — no trainee/anchor set"}` : "grouped ★ (display/sort only — probabilities are never computed from pooled stars)"}
        ${l2 ? " · click ★ columns to sort, shift-click for the second key" : ""} · click a row for the detail panel · click a portrait to show only that uma's sparks, click it again for the whole chain</span>
      ${scoreLegend()}
    </div>
    <table class="cardtable"><tr>
      <th></th><th data-sort="name">Veteran ${mark("name")} × parents</th>
      ${RDB.level < 3 ? `<th class="th-sort" data-sort="unit_total">Unit ★${mark("unit_total")}</th>
      <th class="${l2 ? "th-sort" : ""}" data-sort="self_total">Vet ★${mark("self_total")}</th>` : ""}
      <th title="Same spark on the veteran + its parents is one entry with the stars summed, shown as a number like 6★. Click a portrait to show only that uma's sparks; click it again to return to the whole chain.">Grouped sparks</th>
      ${RDB.criteria.some(c => c.mode === "pref") ? `<th title="Soft targets — ✓ present, ✗ missing">Preferred</th>` : ""}
      ${tg ? "<th>Preset</th>" : ""}
      ${anchor ? `<th ${RDB.level < 3 ? `class="th-sort" data-sort="pair"` : ""} title="Pair affinity vs the anchor — click to sort">Pair vs anchor${RDB.level < 3 ? mark("pair") : ""}</th>` : ""}
      <th ${RDB.level < 3 ? `class="th-sort" data-sort="aff"` : ""} title="Affinity of the veteran as a leaf parent — click to sort">Affinity${RDB.level < 3 ? mark("aff") : ""}</th><th></th></tr>
    ${shown.map(u => rosterRowHtml(u, tg, anchor)).join("")
      || `<tr><td colspan="10" class="muted">No matches.</td></tr>`}
    </table>
    ${rows.length > shown.length ? `<div class="row small muted" style="margin-top:6px">Showing ${shown.length} of ${rows.length}
      <button class="small" id="rmore">show ${Math.min(100, rows.length - shown.length)} more</button></div>` : ""}`;
  $$("#rtable th[data-sort]").forEach(h => h.onclick = e => {
    const k = h.dataset.sort;
    if (e.shiftKey && l2) {
      if (k === RDB.sort) return;
      if (RDB.sort2 === k) RDB.dir2 *= -1; else { RDB.sort2 = k; RDB.dir2 = -1; }
    } else if (RDB.sort === k) RDB.dir *= -1;
    else { RDB.sort = k; RDB.dir = -1; RDB.sort2 = null; }
    rosterRenderTable();
  });
  $("#rmore")?.addEventListener("click", () => { RDB.rowsShown += 100; rosterRenderTable(); });
  $$("#rtable tr.clickable").forEach(tr => tr.onclick = () => showRosterDetail(tr.dataset.uid));
  $$("[data-uc]").forEach(s => s.onclick = e => { e.stopPropagation(); const [uid, key] = s.dataset.uc.split(":"); soloContrib(uid, key); });
  $$("[data-useparent]").forEach(b => b.onclick = e => { e.stopPropagation(); trayUse(b.dataset.useparent); });
}
/* per-row contributor filter: clicking a veteran/parent solos that uma's sparks;
   clicking the same uma again returns to the whole chain (all contributors). */
function soloContrib(uid, key) {
  const u = findUnit(uid); if (!u) return;
  const all = u.members.filter(m => m.sparks).map(m => m.key);
  if (!all.includes(key)) return;
  const cur = RDB.unitSel[uid];
  if (cur && cur.length === 1 && cur[0] === key) delete RDB.unitSel[uid];   // re-click → whole chain
  else RDB.unitSel[uid] = [key];                                           // solo this uma
  if (RDB.detail?.uid === uid && $("#rdetail")) renderRosterDetail();
  rosterRenderTable();
}
function contribPortrait(u, key, selKeys, cls = "sm") {
  const m = u.members.find(x => x.key === key);
  if (!m || !m.sparks) return portrait(m?.card_id || 0, cls);
  const solo = selKeys.length === 1, on = selKeys.includes(key);
  return `<span class="contrib${on ? (solo ? " solo" : "") : " off"}" data-uc="${u.uid}:${key}"
    title="${esc(m.label)} — ${on && solo ? "showing only this uma's sparks, click to show the whole chain"
      : on ? "click to show only this uma's sparks" : "hidden — click to show only this uma's sparks"}">${portrait(m.card_id, cls)}</span>`;
}
function rosterRowHtml(u, tg, anchor) {
  const v = u.v;
  const pa = Engine.parentAffinity(v);
  const sparkMs = u.members.filter(m => m.sparks);
  const selKeys = RDB.unitSel[u.uid] || sparkMs.map(m => m.key);
  const gmap = selKeys.length === sparkMs.length ? u.maps.unit
    : groupSparkMap(sparkMs.filter(m => selKeys.includes(m.key)));
  const pref = RDB.criteria.filter(c => c.mode === "pref");
  const marks = pref.length ? pref.map(c =>
    `<span class="sparkchip ${u._marks?.[c.key] ? "leaf" : "missing"}" title="${esc(c.name)} · ${c.scope} scope · wants ≥${c.min}★ · ${u._marks?.[c.key] ? "found" : "not found"}">${u._marks?.[c.key] ? "✓" : "✗"} ${esc(c.name)}</span>`).join("") : "";
  let covHtml = "";
  if (tg) {
    const hit = tg.filter(t => u.maps.unit.has(t.key));
    const miss = tg.filter(t => !u.maps.unit.has(t.key));
    covHtml = `<td class="small" title="${miss.length ? "missing: " + miss.map(t => t.name).join(", ") : "all present"}">
      ${hit.length}/${tg.length} 🎯${miss.length ? `<div class="muted">${miss.slice(0, 3).map(t => esc(t.name)).join(", ")}${miss.length > 3 ? ` +${miss.length - 3}` : ""}</div>` : ""}</td>`;
  }
  const parents = u.members.slice(1).map(m => m.sparks
    ? `${contribPortrait(u, m.key, selKeys)}<span class="muted small">${esc(m.name)}</span>`
    : `<span class="muted small">—</span>`).join(" × ");
  return `<tr class="clickable ${v.missing ? "dimrow" : ""}" tabindex="0" data-uid="${u.uid}">
    <td>${contribPortrait(u, "self", selKeys)}</td>
    <td><a href="#/char/${v.uid}" onclick="event.stopPropagation()"><b>${esc(v.name)}</b></a> ${missingBadge(v)}${v.keep ? `<span class="badge core">keep</span>` : ""}
      <span class="muted small">#${v.id}</span>
      <div class="small muted">${esc(v.memo || "")} · ${(v.g1_wins || []).length} G1 · ${esc(v.register_time || "")}</div>
      <div class="small">${parents}</div></td>
    ${RDB.level < 3 ? `<td><b>${u.unit_total}★</b></td><td>${u.self_total}★</td>` : ""}
    <td>${groupedChipsHtml(u, gmap, RDB.pmode)}</td>
    ${pref.length ? `<td class="small">${marks}</td>` : ""}
    ${covHtml}
    ${anchor ? (u._pairTotal == null ? `<td class="muted small">anchor</td>`
      : `<td class="small" title="${esc(u._pair.note)}"><b>${u._pairTotal}</b> <span>${rankOfAffinity(u._pair.p1.points)}·${rankOfAffinity(u._pair.p2.points)}</span>
         · ${u._pair.shared_g1.length} shared G1 · comp ${u._comp}</td>`) : ""}
    <td class="small" title="${esc(pa.note)}">${pa.total} <span class="muted">${rankOfAffinity(pa.total)}</span></td>
    <td onclick="event.stopPropagation()"><button class="small" data-useparent="${u.uid}" title="pin into the Next-run tray (click again to unpin)">📌</button></td></tr>`;
}

/* ============================================================
   Detail panel (§3) with contributor toggle + probability modes
   ============================================================ */
function showRosterDetail(uid) {
  const u = findUnit(uid); if (!u) { toast("Veteran not found"); return; }
  if (!RDB.detail || RDB.detail.uid !== uid) RDB.detail = { uid };
  showModal(`<div id="rdetail"></div>`);
  renderRosterDetail();
}
function renderRosterDetail() {
  const d = RDB.detail, u = findUnit(d.uid);
  if (!u || !$("#rdetail")) return;
  const v = u.v;
  const members = u.members.filter(m => m.sparks);
  const selKeys = RDB.unitSel[d.uid] || members.map(m => m.key);
  const sel = members.filter(m => selKeys.includes(m.key));
  const map = sel.length === members.length ? u.maps.unit : groupSparkMap(sel);
  const mode = RDB.pmode;
  const anchor = rosterAnchor();
  const partial = !traineeChara() && !anchor;
  const modeLabels = {
    inh: "Per inheritance — chance ONE inheritance event transfers the spark (p = base_proc × (1 + aff/100), per contributor, combined as 1 − Π(1 − pᵢ))",
    run: "Per run — a run has 2 inheritance events: 1 − (1 − p)² for “at least once”; E = expected count 2p",
    stars: "Stars per spark — grouped total across selected contributors (display & sorting only)",
  };
  $("#rdetail").innerHTML = `
    <div class="row" style="gap:14px">
      ${contribPortrait(u, "self", selKeys, "lg")}
      <div style="flex:1"><h1 style="margin:0">${esc(v.name)} ${missingBadge(v)} ${v.keep ? `<span class="badge core">keep</span>` : ""}</h1>
        <div class="muted small">#${v.id} · ${esc(v.register_time)} · ${(v.g1_wins || []).length} G1 · memo ${esc(v.memo || "—")}</div>
        <div style="margin-top:4px">${groupedChipsHtml(u, map, mode)}</div></div>
      <div style="text-align:right">
        <div class="score-num">${u.unit_total}★ unit</div>
        <div class="small muted">${u.self_total}★ veteran · ${u.parents_total}★ parents</div>
        <div class="small muted">affinity (as leaf parent) ${Engine.parentAffinity(v).total} ${rankOfAffinity(Engine.parentAffinity(v).total)}</div></div>
    </div>
    <div class="row" style="margin:10px 0">
      <span class="small">Whole chain:</span>
      ${members.map(m => `<button class="small chipbtn ${selKeys.includes(m.key) ? "on" : ""}" data-contrib="${m.key}" title="show only ${m.label}'s sparks — click again for the whole chain">${m.label}</button>`).join("")
        || `<span class="muted small">no parent records</span>`}
      <button class="small chipbtn ${selKeys.length === members.length ? "on" : ""}" data-contrib="all" title="veteran + both parents">Whole chain</button>
      <span class="small muted" style="margin-left:auto">display mode is set above the roster list</span>
    </div>
    <div class="small muted" style="margin-bottom:6px">${modeLabels[mode]}
      ${partial ? ` · <b style="color:var(--gold)">partial affinity (no target set)</b> — set a trainee or anchor for pair-aware numbers. Never presented as final.`
      : ` · pair-aware affinity assumed (trainee${traineeChara() ? " ✓" : " ✗"} / anchor${anchor ? " ✓" : " ✗"})`}</div>
    <table class="small"><tr><th>Spark</th><th>Grouped ★</th><th>${mode === "stars" ? "Contributors" : mode === "inh" ? "P(one inheritance)" : "P(per run) · E"}</th></tr>
    ${[...map.values()].sort(sparkSortCmp).map(e => {
      const affs = e.parts.map(pt => {
        const a = contribAffinity(u, pt);
        const p = Math.min(1, procForEntry(e.cat, pt.stars) * (1 + a.points / 100));
        return `${pt.label} ${pt.stars}★@${a.points}${a.partial ? "*" : ""}→${fmtPct(p)}`;
      }).join(" · ");
      const pr = entryProb(u, e);
      const val = mode === "stars" ? `<span class="muted small">${esc(affs)}</span>`
        : mode === "inh" ? `<span class="score-num">${fmtPct(pr.perInh)}</span> <span class="muted small">${esc(affs)}</span>`
        : `<span class="score-num">${fmtPct(pr.perRun)}</span> <span class="muted small">E ${pr.expect.toFixed(2)} · ${esc(affs)}</span>`;
      return `<tr><td>${sparkChipHtml(u, e, "stars")}</td><td>${e.stars}★</td><td>${val}</td></tr>`;
    }).join("") || `<tr><td colspan="3" class="muted">No contributors selected — tick at least one chip.</td></tr>`}</table>
    ${partial ? `<div class="small muted" style="margin-top:4px">* partial affinity per contributor (own parents only).</div>` : ""}
    <div class="row" style="margin-top:10px">
      <button class="small" onclick="showChar('${v.uid}')">📋 full evaluation</button>
      <button class="small" onclick="closeModal();location.hash='#/tree/${v.uid}'">🌳 lineage tree</button>
      <button class="small" onclick="trayUse('${v.uid}')">📌 use as parent</button>
      ${anchor && anchor.uid !== v.uid && DB.veterans[anchor.uid] ? `<button class="small primary" onclick="closeModal();gotoSimPair('${v.uid}','${anchor.uid}')">⚗ plan with ${esc(anchor.name)}</button>` : ""}
      ${anchor && anchor.uid !== v.uid && !DB.veterans[anchor.uid] ? `<button class="small" onclick="closeModal();gotoSim('${v.uid}')" title="session anchor cannot be preselected in the planner — pick it manually there">⚗ plan (anchor manual)</button>` : ""}
    </div>`;
  $$("[data-contrib]").forEach(b => b.onclick = () => {
    const k = b.dataset.contrib;
    if (k === "all") { delete RDB.unitSel[d.uid]; renderRosterDetail(); rosterRenderTable(); }
    else soloContrib(d.uid, k);
  });
}

/* ============================================================
   Next-run tray (§7) — persistent across routes, stored in DB.user
   ============================================================ */
function trayUse(uid) {
  const t = tray();
  const name = DB.veterans[uid]?.name || "veteran";
  if (t.p1 === uid) { t.p1 = null; toast(`${name} unpinned — roster returns to normal sorting`); }
  else if (t.p2 === uid) { t.p2 = null; toast(`${name} unpinned from Parent 2`); }
  else if (!t.p1) { t.p1 = uid; toast(`${name} pinned as Parent 1 — roster now acts as if it were the anchor`); }
  else if (!t.p2) { t.p2 = uid; toast(`${name} pinned as Parent 2`); }
  else {
    if (!confirm(`Tray is full (P1: ${DB.veterans[t.p1]?.name || "?"} · P2: ${t.p2 === "anchor" ? RDB.anchor?.name || "anchor" : DB.veterans[t.p2]?.name || "?"}).\nReplace Parent 1 with ${name}? OK = replace P1, Cancel = do nothing.`)) return;
    t.p1 = uid; toast(`${name} replaced Parent 1`);
  }
  DB.saveUser();
  renderRunTray();
  if (location.hash.startsWith("#/roster")) rerender(ROUTES.roster);
}
async function traySetSlot(slot, val) {
  const t = tray(); t[slot] = val;
  await DB.saveUser();
  renderRunTray();
  if (location.hash.startsWith("#/roster")) rerender(ROUTES.roster);
}
function trayPairSummary() {
  const t = tray();
  const a = t.p1 && Engine.chars[t.p1];
  const b = t.p2 === "anchor" ? RDB.anchor : (t.p2 && Engine.chars[t.p2]);
  if (!a || !b || a.uid === b.uid) return null;
  return Engine.pairAffinity(a, b, traineeChara());
}
function renderRunTray() {
  const el = document.getElementById("tray");
  if (!el || typeof DB === "undefined" || !DB.user) return;
  const t = tray();
  const any = t.trainee || t.p1 || t.p2;
  el.classList.toggle("show", !!any);
  if (!any) { el.innerHTML = ""; return; }
  const resolve = slotVal => slotVal === "anchor" ? RDB.anchor : (slotVal && DB.veterans[slotVal]);
  const p1 = resolve(t.p1), p2 = resolve(t.p2);
  const pair = trayPairSummary();
  el.innerHTML = `<div class="row" style="gap:8px">
    <b class="small">🎯 Next run</b>
    <span id="trainttc" style="width:150px" title="Target trainee"></span>
    <span class="slot" title="Parent 1">${p1 ? `${portrait(p1.card_id, "sm")}<b>${esc(p1.name)}</b>${t.p1 === "anchor" ? "" : `<button class="small" id="tp1x">✕</button>`}` : `<span class="muted small">P1 — 📌 a roster row</span>`}</span>
    <span class="slot" title="Parent 2">${p2 ? `${portrait(p2.card_id, "sm")}<b>${esc(p2.name)}</b>${t.p2 === "anchor" ? "" : `<button class="small" id="tp2x">✕</button>`}` : `<span class="muted small">P2 — roster or anchor JSON</span>`}</span>
    ${RDB?.anchor && t.p2 !== "anchor" ? `<button class="small" id="tanchor">use anchor as P2</button>` : ""}
    ${pair ? `<span class="small" title="${esc(pair.note)}">pair <b>${pair.total}</b> (${pair.p1.rank}·${pair.p2.rank}${pair.shared_g1.length ? ` · ${pair.shared_g1.length} shared G1` : ""})</span>` : ""}
    <button class="small primary" id="tplan" ${p1 && p2 ? "" : "disabled"} title="Open in Plan a Run (gotoSimPair)">⚗ Plan</button>
    <button class="small" id="tclear">clear</button></div>`;
  mountCombo($("#trainttc"), {
    placeholder: "trainee…", clearLabel: "no trainee", value: +t.trainee || null,
    items: Object.entries(S.cat.chara_names).sort((a, b) => a[1].localeCompare(b[1]))
      .map(([id, n]) => ({ value: +id, label: n })),
    onPick: v => traySetSlot("trainee", +v || null),
  });
  $("#tp1x")?.addEventListener("click", () => traySetSlot("p1", null));
  $("#tp2x")?.addEventListener("click", () => traySetSlot("p2", null));
  $("#tanchor")?.addEventListener("click", () => traySetSlot("p2", "anchor"));
  $("#tclear").onclick = async () => { DB.user.run_tray = { trainee: null, p1: null, p2: null }; await DB.saveUser(); renderRunTray(); if (location.hash.startsWith("#/roster")) rerender(ROUTES.roster); };
  $("#tplan").onclick = () => {
    if (t.p2 === "anchor") {
      toast("Session anchor can't be preselected in the planner — pick it as Parent B there, or use the roster row 📌");
      S.simPreselect = t.p1; location.hash = "#/simulator"; return;
    }
    gotoSimPair(t.p1, t.p2);
  };
}

/* legacy routes → consolidated roster */
ROUTES.parents = () => { location.hash = "#/roster/1"; };
ROUTES.branches = () => { location.hash = "#/roster/2"; };
ROUTES.leaves = () => { location.hash = "#/roster/1"; };
ROUTES.category = () => { location.hash = "#/roster/2"; };
