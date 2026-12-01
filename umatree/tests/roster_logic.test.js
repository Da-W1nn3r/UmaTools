/* Node smoke test for roster.js pure logic (query engine, grouping, probabilities).
   Runs parse.js + scoring.js + roster.js + assertions in one vm context
   (mimics browser classic-script shared lexical scope). */
const fs = require("fs");
const vm = require("vm");

const stubs = `
const S = { cat: null };
const ROUTES = {};
const $ = () => null, $$ = () => [], esc = s => String(s);
const stars = n => "\\u2605".repeat(n);
const portrait = () => "";
const missingBadge = () => "";
const toast = m => console.log("toast:", m);
const rerender = fn => fn && fn();
const location = { hash: "#/roster" };
const document = { getElementById: () => null };
const DB = { user: {}, veterans: {} };
const Store = { whitePresets: () => [], whitePreset: () => null };
const indexedDB = null;
const confirm = () => true;
const prompt = () => "";
const formModal = () => {};
const showModal = () => {};
const closeModal = () => {};
`;

const catalog = `
const factors = {};
const add = (id, group, stars, type, name) => factors[id] = { id, group, stars, type, name };
for (let s = 1; s <= 3; s++) {
  add(100 + s, 1, s, 1, "Speed"); add(200 + s, 2, s, 1, "Stamina");
  add(1100 + s, 11, s, 2, "Turf");
  add(2000100 + s, 20001, s, 4, "Corner Recovery");
  add(1000100 + s, 10001, s, 5, "February S.");
  add(10010100 + s, 100101, s, 3, "Shooting Star");
  add(3000100 + s, 30001, s, 6, "URA Finale");
}
S.cat = {
  factors,
  races: [{ id: 1005, name: "Satsuki Sho", grade: "G1" }],
  relation_points: { 101: 2, 202: 3 },
  chara_relations: { 1001: [101], 1002: [101, 202], 1003: [202] },
  saddle_g1: { 1: [{ race_id: 1005, name: "Satsuki Sho" }] },
  program_g1: {},
  card_chara: { 100101: 1001, 100201: 1002, 100301: 1003 },
  card_aptitudes: { 100101: {}, 100201: {}, 100301: {} },
  chara_names: { 1001: "Special Week", 1002: "Silence Suzuka", 1003: "Taiki Shuttle" },
  card_titles: { 100101: "T1", 100201: "T2", 100301: "T3" },
  skill_names: {},
};
`;

const fixtures = `
const rawP = {
  card_id: 100301, trained_chara_id: 5, register_time: "2024-01-01 00:00",
  factor_info_array: [{ factor_id: 103 }, { factor_id: 2000102 }, { factor_id: 1103 }],
  succession_chara_array: [], win_saddle_id_array: [1], speed: 1000, stamina: 900, power: 800, guts: 700, wiz: 600,
  fans: 10, wins: 3, succession_num: 1, race_result_list: [], skill_array: [],
};
const rawV1 = {
  card_id: 100101, trained_chara_id: 1, register_time: "2024-06-01 00:00",
  factor_info_array: [{ factor_id: 102 }, { factor_id: 1000101 }, { factor_id: 10010101 }, { factor_id: 3000103 }],
  succession_chara_array: [
    { position_id: 10, card_id: 100301, factor_info_array: rawP.factor_info_array, win_saddle_id_array: [1], owner_viewer_id: 0, succession_chara_id: 5 },
    { position_id: 20, card_id: 100201, factor_info_array: [{ factor_id: 101 }, { factor_id: 2000103 }], win_saddle_id_array: [], owner_viewer_id: 42, succession_chara_id: 6 }
  ],
  win_saddle_id_array: [1], speed: 1100, stamina: 950, power: 850, guts: 750, wiz: 650,
  fans: 20, wins: 5, succession_num: 2, race_result_list: [], skill_array: [],
};
const rawV2 = {
  card_id: 100201, trained_chara_id: 2, register_time: "2024-07-01 00:00",
  factor_info_array: [{ factor_id: 203 }, { factor_id: 1101 }],
  succession_chara_array: [], win_saddle_id_array: [], speed: 900, stamina: 900, power: 800, guts: 700, wiz: 600,
  fans: 5, wins: 1, succession_num: 0, race_result_list: [], skill_array: [],
};
Engine.init(S.cat);
Engine.setRoster([parseVeteran(rawV1, S.cat, "u1"), parseVeteran(rawP, S.cat, "u0"), parseVeteran(rawV2, S.cat, "u2")]);
Object.values(DB.veterans).forEach(v => { Engine.veterans = null; });
`;

const asserts = `
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log((ok ? "PASS " : "FAIL ") + label + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want)));
  if (!ok) process.exitCode = 1;
}
const u1 = findUnit("u1");
// A1: one grouped entry per spark with summed stars across self+parents
check("grouped speed = 2+3+1 = 6\\u2605", u1.maps.unit.get("1:1").stars, 6);
check("grouped speed has 3 parts", u1.maps.unit.get("1:1").parts.length, 3);
check("corner recovery grouped = 2+3 = 5", u1.maps.unit.get("4:20001").stars, 5);
check("scenario grouped = 3", u1.maps.unit.get("6:30001").stars, 3);
check("unit_total", u1.unit_total, 6 + 5 + 1 + 1 + 3 + 3 /*turf*/);
// A3/A6: per-run = 1-(1-p)^2 for a single contributor
const single = findUnit("u2");
const e = single.maps.unit.get("1:2");
const pr = entryProb(single, e);
check("per-run formula (single contributor)", +pr.perRun.toFixed(8), +(1 - (1 - pr.perInh) ** 2).toFixed(8));
check("PARTIAL affinity label when no target set", pr.partial, true);
// A2: contributors = veteran only matches veteran's own summary totals
check("self map == own sparks (blue total)", [...u1.maps.self.values()].filter(x => x.cat === "blue").reduce((a, b) => a + b.stars, 0), u1.v.summary.blue_total);

// ---- query engine ----
initRosterState(true);
function qrows(text) {
  const q = parseQuery(text);
  const rows = Engine.roster.map(v => findUnit(v.uid));
  return (q.where ? rows.filter(u => evalCond(q.where, u)) : rows).map(u => u.uid).sort();
}
check("WHERE unit.blue.speed >= 6", qrows("WHERE unit.blue.speed >= 6"), ["u1"]);
check('WHERE unit.white HAS "Corner Recovery"', qrows('WHERE unit.white HAS "Corner Recovery"'), ["u0", "u1"]);
check("WHERE self.pink.turf >= 3", qrows("WHERE self.pink.turf >= 3"), ["u0"]);
check("WHERE parents.pink.turf >= 3", qrows("WHERE parents.pink.turf >= 3"), ["u1"]);
check("WHERE g1_wins >= 1 AND wins = 5", qrows("WHERE g1_wins >= 1 AND wins = 5"), ["u1"]);
check('WHERE unit.white["February S."] >= 1', qrows('WHERE unit.white["February S."] >= 1'), ["u1"]);
check("NOT (...)", qrows('WHERE NOT unit.white["Corner Recovery"] >= 6'), ["u0", "u1", "u2"]);
check("IN list", qrows("WHERE card_id IN (100101, 999)"), ["u1"]);
check("bool literal", qrows("WHERE keep = false"), ["u0", "u1", "u2"]);
check("SELECT/FROM implied", parseQuery("SELECT * FROM roster WHERE missing = false ORDER BY name ASC LIMIT 3").limit, 3);
check("keywords case-insensitive", qrows("where unit.blue.stamina >= 3 Order By Name asc"), ["u2"]);
check("parents. scope total", qrows("WHERE parents.total_sparks >= 9"), ["u1"]);
check("p_inherit/p_run funcs", qrows('WHERE p_run("Stamina") > 0.5'), ["u2"]);
check("scenario scope", qrows('WHERE unit.scenario HAS "URA Finale"'), ["u1"]);
check("chara/green scope", qrows('WHERE unit.green HAS "Special Week" OR unit.green HAS "Shooting Star"'), ["u1"]);
check("OR + parens", qrows("WHERE (g1_wins >= 1 OR keep) AND missing = false"), ["u0", "u1"]);
// ORDER BY evaluation
{
  const q = parseQuery("ORDER BY unit.total_sparks DESC");
  const acc = u => { const v = fieldVal(q.order[0].f, u); return v.num; };
  const sorted = Engine.roster.map(v => findUnit(v.uid)).sort((a, b) => (acc(b) - acc(a)));
  check("ORDER BY unit.total_sparks", sorted.map(u => u.uid), ["u1", "u0", "u2"]);
}
// parse errors carry positions and are catchable (never thrown to console)
for (const bad of ["WHERE unit.blue.speed ==", "WHERE ? = 1", "WHERE unit.blue 7", "WHEREE x", "ORDER BY ,", 'WHERE unit.white HAS "x']) {
  try { parseQuery(bad); console.log("FAIL no error for: " + bad); process.exitCode = 1; }
  catch (err) { console.log("PASS err:", err.constructor.name, "|" + err.message + "| pos", err.qpos); }
}
// criteria → query round trip
RDB.criteria = [{ cat: "blue", key: "1:1", name: "Speed", mode: "req", scope: "unit", min: 6 },
  { cat: "white", key: "4:20001", name: "Corner Recovery", mode: "pref", scope: "veteran", min: 1 },
  { cat: "pink", key: "2:11", name: "Turf", mode: "excl", scope: "unit", min: 1 }];
const compiled = criteriaToQuery();
console.log("compiled query:", compiled);
try { parseQuery(compiled); console.log("PASS compiled query parses"); }
catch (err) { console.log("FAIL compiled parse:", err.message, err.qpos); process.exitCode = 1; }
// L1 filter pipeline honors Required
RDB.level = 1; RDB.criteria = [{ cat: "blue", key: "1:1", name: "Speed", mode: "req", scope: "unit", min: 6 }];
{
  const res = filterSortUnits();
  check("L1 required filter", res.rows.map(u => u.uid), ["u1"]);
}
// min/max range criteria
RDB.criteria = [{ cat: "blue", key: "1:1", name: "Speed", mode: "req", scope: "unit", min: 7, max: 9 }];
check("L1 required range excludes too few", filterSortUnits().rows.map(u => u.uid), []);
RDB.criteria = [{ cat: "blue", key: "1:1", name: "Speed", mode: "req", scope: "unit", min: 0, max: 3 }];
check("L1 max-only range", filterSortUnits().rows.map(u => u.uid), ["u0", "u2"]);
RDB.criteria = [];
// anchor (§4): parse does not touch DB.veterans; pair affinity works
const anchorRaw = { card_id: 100301, trained_chara_id: 9, register_time: "2024-02-02 00:00",
  factor_info_array: [{ factor_id: 103 }], succession_chara_array: [], win_saddle_id_array: [], speed: 1, race_result_list: [], skill_array: [] };
const av = parseVeteran(anchorRaw, S.cat, "anchor_100301");
check("anchor not in DB.veterans", !!DB.veterans["anchor_100301"], false);
RDB.anchor = av; RDB.anchorKeys = null;
{
  const res = filterSortUnits();   // pair columns computed
  const u = res.rows.find(x => x.uid === "u1");
  check("pair info vs anchor", typeof u._pairTotal, "number");
  check("complementarity string", u._comp.startsWith("+") && u._comp.includes("/") && /[0-9]$/.test(u._comp), true);
  const pr2 = entryProb(u, u.maps.unit.get("1:1"));
  check("no longer PARTIAL with anchor", pr2.partial, false);
}
RDB.anchor = null;
// tray persistence shape
const t = tray();
check("tray defaults", [t.trainee, t.p1, t.p2], [null, null, null]);
`;

const ctx = vm.createContext({ console, process, JSON, Math, Object, Array, String, Number, Boolean, Set, Map, Error, RegExp, isNaN, parseInt, parseFloat, fs });
const run = f => vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..",f),"utf8"), ctx, { filename: f });
vm.runInContext(stubs + catalog, ctx);
["parse.js", "scoring.js", "roster.js"].forEach(run);
vm.runInContext(fixtures, ctx);
vm.runInContext(asserts, ctx);
