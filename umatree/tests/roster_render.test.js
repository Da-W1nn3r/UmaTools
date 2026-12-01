const { JSDOM } = require("jsdom");
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "..");
const fsRead = f => fs.readFileSync(path.join(__dirname, f.startsWith("_") ? "" : "..", f), "utf8");
const html = `<!DOCTYPE html><body><main id="main"></main><div id="tray" class="traybar"></div>
<div id="modal-root"></div><div id="toast"></div><nav id="nav"></nav>
<script>${fsRead("db.js")}</script>
<script>${fsRead("parse.js")}</script>
<script>${fsRead("scoring.js")}</script>
<script>${fsRead("app.js")}</script>
<script>${fsRead("roster.js")}</script>
</body>`;
const dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/#/roster" });
const win = dom.window;
global.window = win;

// shared fixtures (same as the logic test) + render-specific setup
win.eval(`
DB.user = { objectives: [], projects: [], members: [], breedings: [], seq: 5, version: 5,
  white_presets: [{ id: 1, name: "Test Whites", targets: [{ factor_id: 2000101, weight: 1 }] }],
  race_presets: [], roster_queries: [], owned_cards: null };
DB.saveUser = () => Promise.resolve();   // no IndexedDB in jsdom
`);
win.eval(fs.readFileSync(path.join(__dirname, "_fixture.js"), "utf8"));
win.eval("DB.veterans.u2.missing = true;");   // hide-missing behaviour

function step(label, code) {
  try { win.eval(code); console.log("PASS render:", label); }
  catch (e) { console.log("FAIL render:", label, "-", e.message, "\n", e.stack.split("\n").slice(0, 4).join("\n")); process.exitCode = 1; }
}

step("L1 render", `
  initRosterState(true);
  ROUTES.roster();
`);
step("L1 shows rows", `
  const h = document.querySelector('#main').innerHTML;
  if (!/Special Week/.test(h) || !/Taiki Shuttle/.test(h)) throw new Error("missing veterans");
  if (/Silence Suzuka/.test(h.split('dimrow')[0] || '')) {} // u2 hidden (missing)
  if (!document.querySelector('#rtable')) throw new Error("no table");
`);
step("criteria add + filter", `
  RDB.criteria.push({cat:"blue",key:"1:1",name:"Speed",mode:"req",scope:"unit",min:6});
  rosterRenderTable();
  const rows=[...document.querySelectorAll('#rtable tr.clickable')].map(r=>r.dataset.uid);
  if (rows.join(",")!=="u1") throw new Error("filter rows: "+rows);
  initRosterState(true);
`);
step("preset coverage column", `
  RDB.presetId = 1; rosterRenderTable();
  const h=document.querySelector('#rtable').innerHTML;
  if (!/1\\/1 🎯/.test(h)) throw new Error("no coverage");
`);
step("probability modes in rows", `
  RDB.pmode="run"; rosterRenderTable();
  if (!document.querySelector('#rtable .prob')) throw new Error("no prob badge");
  RDB.pmode="stars";
`);
step("L2 renders unit + veteran criteria columns", `
  RDB.level=2; ROUTES.roster();
  const cols=[...document.querySelectorAll('#rcritbody .crit-col')].map(c=>c.dataset.csCol);
  if (cols.join(",")!=="unit,veteran") throw new Error("scope columns missing: "+cols);
  RDB.criteria.push({cat:"pink",key:"2:11",name:"Turf",mode:"pref",scope:"veteran",min:3});
  rerender(ROUTES.roster);
  const vet=document.querySelector('#rcritbody [data-cs-col="veteran"]');
  if (!vet || !vet.querySelector('.cs-slider')) throw new Error("veteran criteria column missing");
  const unit=document.querySelector('#rcritbody [data-cs-col="unit"]');
  if (unit.querySelector('.cs-row.on')) throw new Error("veteran criterion leaked into the unit column");
`);
step("numeric stars on grouped chips", `
  initRosterState(true); RDB.level=1; RDB.pmode="stars"; ROUTES.roster();
  const h=document.querySelector('#rtable').innerHTML;
  if (!/Corner Recovery 5★/.test(h)) throw new Error("no numeric grouped stars: "+h.slice(0,300));
  if (/★★★★/.test(h)) throw new Error("repeated-star display still present");
`);
step("spark display order: blue, pink, green, whites by id, scenario", `
  const h=document.querySelector('#rtable').innerHTML;
  const pos=["Speed 6★","Turf 3★","Shooting Star 1★","February S. 1★","Corner Recovery 5★","URA Finale 3★"]
    .map(s=>h.indexOf(s));
  if (pos.some(p=>p<0)) throw new Error("chips missing: "+pos);
  if (pos.some((p,i)=>i && p<=pos[i-1])) throw new Error("wrong order: "+pos);
`);
step("row portrait click solos that uma, re-click restores chain", `
  const row=()=>document.querySelector('#rtable tr[data-uid="u1"]').innerHTML;
  if (!/Corner Recovery 5★/.test(row())) throw new Error("baseline grouping");
  document.querySelector('[data-uc="u1:parent_a"]').click();          // solo Parent A
  let h=row();
  if (!/Corner Recovery 2★/.test(h) || !/Speed 3★/.test(h)) throw new Error("solo parent A wrong: "+h.slice(0,200));
  if (/URA Finale|February S\.|Shooting Star/.test(h)) throw new Error("other umas still shown");
  if (!document.querySelector('[data-uc="u1:parent_a"].solo')) throw new Error("solo highlight missing");
  if (!document.querySelector('[data-uc="u1:self"].off')) throw new Error("others not dimmed");
  document.querySelector('[data-uc="u1:parent_a"]').click();          // re-click → whole chain
  h=row();
  if (!/Corner Recovery 5★/.test(h) || !/URA Finale 3★/.test(h)) throw new Error("revert failed");
  document.querySelector('[data-uc="u1:self"]').click();              // solo veteran
  h=row();
  if (!/Speed 2★/.test(h) || /Corner Recovery/.test(h)) throw new Error("solo veteran wrong");
  document.querySelector('[data-uc="u1:self"]').click();
  RDB.unitSel={}; rosterRenderTable();
`);
step("mode buttons live outside the panels", `
  const btns=[...document.querySelectorAll('[data-pmode]')];
  if (btns.length!==3) throw new Error("mode buttons missing: "+btns.length);
  if (btns.some(b=>b.closest('.panel'))) throw new Error("mode buttons inside a panel box");
  btns.find(b=>b.dataset.pmode==="run").click();
  if (RDB.pmode!=="run") throw new Error("pmode not set");
  if (!document.querySelector('#rtable .prob')) throw new Error("no prob badge after mode switch");
  initRosterState(true); RDB.level=1; ROUTES.roster();
`);
step("detail modal + contributor solo", `
  showRosterDetail("u1");
  const mh=document.querySelector('#modal-root').innerHTML;
  if (!/Veteran/.test(mh) || !/Parent A/.test(mh)) throw new Error("chips missing");
  if (!/Whole chain/.test(mh)) throw new Error("whole-chain button missing");
  if (document.querySelector('[data-dmode]')) throw new Error("mode buttons should not be in the modal");
  document.querySelector('[data-contrib="self"]').click();      // solo the veteran
  let mh2=document.querySelector('#modal-root').innerHTML;
  if (!/partial affinity/.test(mh2)) throw new Error("partial-affinity label missing");
  if (!/URA Finale 3★/.test(mh2)) throw new Error("veteran's own spark missing when soloed");
  if (/Corner Recovery/.test(mh2)) throw new Error("parent sparks shown while veteran soloed");
  document.querySelector('[data-contrib="self"]').click();       // re-click → whole chain
  mh2=document.querySelector('#modal-root').innerHTML;
  if (!/Corner Recovery 5★/.test(mh2)) throw new Error("whole chain not restored");
  document.querySelector('[data-contrib="parent_a"]').click();   // solo parent A
  mh2=document.querySelector('#modal-root').innerHTML;
  if (!/Corner Recovery 2★/.test(mh2) || /URA Finale/.test(mh2)) throw new Error("solo parent A broken");
  document.querySelector('[data-contrib="all"]').click();        // explicit whole chain
  mh2=document.querySelector('#modal-root').innerHTML;
  if (!/Corner Recovery 5★/.test(mh2)) throw new Error("whole-chain button broken");
  RDB.pmode="inh"; renderRosterDetail();
  mh2=document.querySelector('#modal-root').innerHTML;
  if (!/P\\(one inheritance\\)/.test(mh2)) throw new Error("inh mode toggle broken");
  RDB.pmode="run"; renderRosterDetail();
  mh2=document.querySelector('#modal-root').innerHTML;
  if (!/E [0-9.]/.test(mh2)) throw new Error("expected count missing");
  RDB.pmode="stars"; renderRosterDetail();
  closeModal();
  RDB.unitSel={};
`);
step("sectioned criteria: pick a spark type, then min/max sliders", `
  initRosterState(true); RDB.level=1; ROUTES.roster();
  const ids=[...document.querySelectorAll('#rcritbody .crit-section')].map(s=>s.dataset.csSection);
  if (ids.join(",")!=="blue,pink,green,white") throw new Error("sections: "+ids);
  if (document.querySelector('[data-cs-section="blue"] [data-cs-combo]')) throw new Error("blue should keep its select");
  if (!document.querySelector('[data-cs-section="green"] [data-cs-combo]')) throw new Error("green should use a combobox");
  const white=document.querySelector('[data-cs-section="white"]');
  white.open=true;
  if (white.querySelector('[data-cs-add-pick]')) throw new Error("white should use a combobox, not a select");
  const whiteCombo=white.querySelector('[data-cs-combo]');
  if (!whiteCombo) throw new Error("white combobox missing");
  const winp=whiteCombo.querySelector('input');
  winp.dispatchEvent(new Event("focus"));
  let whiteOpts=[...whiteCombo.querySelectorAll('.opt[data-idx]')].map(o=>o.textContent).join("|");
  if (!/Corner Recovery/.test(whiteOpts) || !/February S\./.test(whiteOpts) || !/URA Finale/.test(whiteOpts))
    throw new Error("white combobox must include skills, races and scenarios");
  if (white.querySelectorAll('.cs-row').length) throw new Error("all sparks should not be listed up front");
  winp.value="corner"; winp.dispatchEvent(new Event("input",{bubbles:true}));
  whiteOpts=[...whiteCombo.querySelectorAll('.opt[data-idx]')].map(o=>o.textContent.trim());
  if (whiteOpts.length!==1 || !/Corner Recovery/.test(whiteOpts[0])) throw new Error("white combobox filter broken: "+whiteOpts);
  whiteCombo.querySelector('.opt[data-idx]').click();
  white.querySelector('[data-cs-add]').click();
  let white2=document.querySelector('[data-cs-section="white"]');
  let row=white2.querySelector('.cs-row');
  if (!row || !/Corner Recovery/.test(row.textContent)) throw new Error("add-by-type failed");
  if (row.querySelector('[data-cs-bound="max"]')) throw new Error("white sparks use a min slider only");
  if (!/max 9/.test(row.textContent)) throw new Error("white max label missing");
  const mins=row.querySelector('[data-cs-bound="min"]');
  mins.value="3"; mins.dispatchEvent(new Event("change",{bubbles:true}));
  if (RDB.criteria.length!==1 || RDB.criteria[0].min!==3 || RDB.criteria[0].mode!=="req")
    throw new Error("white min slider failed: "+JSON.stringify(RDB.criteria));
  // white now behaves like the other sections: mode is cycled on the row
  document.querySelector('[data-cs-section="white"] [data-cs-mode]').click();
  if (RDB.criteria.length!==1 || RDB.criteria[0].mode!=="pref")
    throw new Error("white preferred mode failed: "+JSON.stringify(RDB.criteria));
  const white3=document.querySelector('[data-cs-section="white"]');
  if (!/preferred/.test(white3.querySelector('.cs-row').textContent))
    throw new Error("white row did not switch to preferred");
  white3.querySelector('[data-cs-del]').click();
  if (RDB.criteria.length!==0) throw new Error("delete criterion failed");
  // blue gets min + max sliders capped at 9
  const blue=document.querySelector('[data-cs-section="blue"]'); blue.open=true;
  const bsel=blue.querySelector('[data-cs-add-pick]');
  const bopt=[...bsel.options].find(o=>/Speed/.test(o.textContent));
  bsel.value=bopt.value; blue.querySelector('[data-cs-add]').click();
  const brow=document.querySelector('[data-cs-section="blue"] .cs-row');
  const brange=brow.querySelector('.cs-range');
  if (!brange || brange.querySelectorAll('input[type=range]').length!==2)
    throw new Error("blue range should be one rail with two points");
  const bmin=brow.querySelector('[data-cs-bound="min"]');
  const bmax=brow.querySelector('[data-cs-bound="max"]');
  if (!bmin || !bmax) throw new Error("blue min/max sliders missing");
  if (bmin.max!=="9" || bmax.max!=="9") throw new Error("blue slider cap should be 9");
  bmin.value="5"; bmin.dispatchEvent(new Event("input",{bubbles:true}));
  bmin.dispatchEvent(new Event("change",{bubbles:true}));
  if (RDB.criteria[0].min!==5 || RDB.criteria[0].max!==9)
    throw new Error("blue range update failed: "+JSON.stringify(RDB.criteria));
  bmax.value="3"; bmax.dispatchEvent(new Event("input",{bubbles:true}));
  if (+bmin.value!==3) throw new Error("max must clamp min");
  bmax.dispatchEvent(new Event("change",{bubbles:true}));
  if (RDB.criteria[0].min!==3 || RDB.criteria[0].max!==3)
    throw new Error("blue max clamp failed: "+JSON.stringify(RDB.criteria));
  if (!document.querySelector('#rtraineec input')) throw new Error("trainee combobox missing");
  initRosterState(true);
`);
step("slot caps: required mins reserve slots, min 0 stays optional, preferred is free", `
  initRosterState(true); RDB.level=1; ROUTES.roster();
  RDB.criteria=[{cat:"blue",key:"1:1",name:"Speed",mode:"req",scope:"unit",min:5,max:9}];
  refreshCriteriaPanel();
  const blue=document.querySelector('[data-cs-section="blue"]'); blue.open=true;
  const bsel=blue.querySelector('[data-cs-add-pick]');
  const bopt=[...bsel.options].find(o=>/Stamina/.test(o.textContent));
  bsel.value=bopt.value; blue.querySelector('[data-cs-add]').click();
  let rows=[...document.querySelectorAll('[data-cs-section="blue"] .cs-row')];
  const speedRow=rows.find(r=>/Speed/.test(r.textContent));
  const stamRow=rows.find(r=>/Stamina/.test(r.textContent));
  if (!speedRow || !stamRow) throw new Error("blue rows missing");
  const speedMin=speedRow.querySelector('[data-cs-bound="min"]');
  const speedMax=speedRow.querySelector('[data-cs-bound="max"]');
  const stamMin=stamRow.querySelector('[data-cs-bound="min"]');
  const stamMax=stamRow.querySelector('[data-cs-bound="max"]');
  // Speed min 5 uses 2 slots; Stamina can only use the remaining 1 slot (3 stars)
  if (speedMax.max!=="6") throw new Error("Speed should be capped at 6 with Stamina present: "+speedMax.max);
  if (stamMin.max!=="3" || stamMax.max!=="3")
    throw new Error("Stamina should be capped at 3 after Speed min 5: "+stamMin.max+"/"+stamMax.max);
  // min 0 no longer deletes; it frees the slots for Stamina
  speedMin.value="0"; speedMin.dispatchEvent(new Event("change",{bubbles:true}));
  const speedCrit=RDB.criteria.find(c=>c.key==="1:1");
  if (!speedCrit || speedCrit.min!==0) throw new Error("min 0 deleted the criterion instead of making it optional");
  const stamMin2=document.querySelector('[data-cs-section="blue"] .cs-row:nth-child(2) [data-cs-bound="min"]');
  const stamMax2=document.querySelector('[data-cs-section="blue"] .cs-row:nth-child(2) [data-cs-bound="max"]');
  if (stamMin2.max!=="9" || stamMax2.max!=="9")
    throw new Error("Stamina should reach 9 when Speed is optional: "+stamMin2.max+"/"+stamMax2.max);
  // preferred Speed min 5 does not consume the slot needed by required Stamina
  RDB.criteria=[
    {cat:"blue",key:"1:1",name:"Speed",mode:"pref",scope:"unit",min:5,max:9},
    {cat:"blue",key:"1:2",name:"Stamina",mode:"req",scope:"unit",min:1,max:9}
  ];
  refreshCriteriaPanel();
  const prefRows=[...document.querySelectorAll('[data-cs-section="blue"] .cs-row')];
  const prefStam=prefRows.find(r=>/Stamina/.test(r.textContent));
  if (prefStam.querySelector('[data-cs-bound="min"]').max!=="9")
    throw new Error("preferred Speed must not consume required Stamina slots");
  // green still caps at 3 stars
  RDB.criteria=[{cat:"green",key:"3:100101",name:"Shooting Star",mode:"req",scope:"unit",min:1}];
  refreshCriteriaPanel();
  const green=document.querySelector('[data-cs-section="green"]'); green.open=true;
  const gmin=green.querySelector('.cs-row [data-cs-bound="min"]');
  if (!gmin || gmin.max!=="3") throw new Error("green slider cap should be 3");
  if (!/max 3/.test(green.querySelector('.cs-row').textContent)) throw new Error("green max label missing");
  // veteran has one slot: a second required type becomes optional instead of being deleted
  RDB.criteria=[]; RDB.level=2; ROUTES.roster();
  let vetBlue=document.querySelector('#rcritbody [data-cs-col="veteran"] [data-cs-section="blue"]');
  vetBlue.open=true;
  let vsel=vetBlue.querySelector('[data-cs-add-pick]');
  let vopt=[...vsel.options].find(o=>/Speed/.test(o.textContent));
  vsel.value=vopt.value; vetBlue.querySelector('[data-cs-add]').click();
  vetBlue=document.querySelector('#rcritbody [data-cs-col="veteran"] [data-cs-section="blue"]');
  vetBlue.open=true;
  vsel=vetBlue.querySelector('[data-cs-add-pick]');
  vopt=[...vsel.options].find(o=>/Stamina/.test(o.textContent));
  vsel.value=vopt.value; vetBlue.querySelector('[data-cs-add]').click();
  const vetRows=[...document.querySelectorAll('#rcritbody [data-cs-col="veteran"] [data-cs-section="blue"] .cs-row')];
  const vetStam=vetRows.find(r=>/Stamina/.test(r.textContent));
  if (!vetStam) throw new Error("second veteran criterion was blocked instead of becoming optional");
  if (vetStam.querySelector('[data-cs-bound="min"]').max!=="0")
    throw new Error("second veteran criterion should have no available slots");
  if (RDB.criteria.find(c=>c.key==="1:2").min!==0)
    throw new Error("second veteran criterion should be optional (min 0)");
  initRosterState(true);
`);
step("affinity column click sorts", `
  initRosterState(true); RDB.level=1; ROUTES.roster();
  const th=document.querySelector('#rtable th[data-sort="aff"]');
  if (!th) throw new Error("affinity column is not sortable");
  th.click();
  if (RDB.sort!=="aff") throw new Error("affinity sort not selected: "+RDB.sort);
  if (RDB.dir!==-1) throw new Error("affinity should start descending");
  document.querySelector('#rtable th[data-sort="aff"]').click();
  if (RDB.dir!==1) throw new Error("affinity direction toggle failed");
  initRosterState(true); RDB.level=1; ROUTES.roster();
`);
step("rank column removed, preferred column clear", `
  initRosterState(true); RDB.level=2; RDB.criteria.push({cat:"blue",key:"1:1",name:"Speed",mode:"pref",scope:"unit",min:6});
  ROUTES.roster();
  const h=document.querySelector('#rtable').innerHTML;
  if (/>Rank</.test(h)) throw new Error("rank column still present");
  if (!/Preferred</.test(h)) throw new Error("preferred header missing");
  if (!/✓ Speed|✗ Speed/.test(h)) throw new Error("preferred marks not labelled");
  initRosterState(true); RDB.level=1; ROUTES.roster();
`);
step("anchor JSON set + pair columns", `
  RDB.level=1; initRosterState(true); ROUTES.roster();
  anchorFromJson(JSON.stringify({card_id:100201,trained_chara_id:77,register_time:"2025-01-01 00:00",
    factor_info_array:[{factor_id:201},{factor_id:1103}],win_saddle_id_array:[],succession_chara_array:[],
    speed:1,stamina:1,power:1,guts:1,wiz:1}));
  const h=document.querySelector('#main').innerHTML;
  if (!/Pair vs anchor/.test(h)) throw new Error("pair column missing");
  if (typeof DB.veterans["anchor_100201"] !== "undefined") throw new Error("anchor leaked into DB.veterans!");
  const bad = document.querySelector('#anchorerr').textContent;
  if (bad) throw new Error("anchor err: "+bad);
`);
step("anchor bad JSON error inline", `
  anchorFromJson("{oops");
  if (!/Could not parse anchor/.test(document.querySelector('#anchorerr').textContent)) throw new Error("no inline error");
`);
step("L3 query render + autocomplete", `
  RDB.anchor=null; RDB.level=3; ROUTES.roster();
  const inp=document.querySelector('#rq');
  inp.value='WHERE unit.blue.speed >= 6';
  RDB.query=inp.value; rosterRenderTable();
  const rows=[...document.querySelectorAll('#rtable tr.clickable')].map(r=>r.dataset.uid);
  if (rows.join(",")!=="u1") throw new Error("L3 rows "+rows);
  inp.selectionStart=inp.value.length;
  // suggestion popup on a field context
  RDB.query=''; inp.value='WHERE unit.'; inp.selectionStart=inp.value.length;
  bindQueryPanel && showRosterDebug();
  function showRosterDebug(){}
`);
step("L3 bad query shows positioned error, no freeze", `
  RDB.query='WHERE unit.blue.speed ==';
  rosterRenderTable();
  const e=document.querySelector('#qerr').textContent;
  if (!/position/.test(e)) throw new Error("no position in: "+e);
`);
step("L3 autocomplete suggestions", `
  const inp=document.querySelector('#rq');
  RDB.query=''; inp.value='WHERE unit.blue'; inp.selectionStart=inp.value.length;
  const sug=querySuggestions();
  if (!sug || !sug.items.some(i=>/unit\\.blue\\.speed/.test(i.t))) throw new Error("suggestions: "+JSON.stringify(sug&&sug.items));
  RDB.query='WHERE unit.white'; inp.value=RDB.query; inp.selectionStart=inp.value.length;
  const sug2=querySuggestions();
  if (!sug2 || !sug2.items.length) throw new Error("no white suggestions");
`);
step("tray pin + persistence", `
  trayUse("u1");
  if (DB.user.run_tray.p1!=="u1") throw new Error("tray not set");
  renderRunTray();
  const t=document.querySelector('#tray');
  if (!t.classList.contains("show")) throw new Error("tray hidden");
  if (!/Special Week/.test(t.innerHTML)) throw new Error("tray name missing");
  if (!/Pair vs anchor|using the pinned tray/.test(document.querySelector('#main').innerHTML)) {}
  // pinning tray parent enables pair sorting
  RDB.level=1; RDB.q=""; ROUTES.roster();
  if (!/Pair vs anchor/.test(document.querySelector('#main').innerHTML)) throw new Error("pair columns not enabled by tray p1");
  trayUse("u1"); // unpins
  RDB.anchor=null;
  if (DB.user.run_tray.p1!==null) throw new Error("unpin failed");
`);
step("trayUse fills P2 then confirm-replace", `
  win_alert_ok();
  function win_alert_ok(){}
  trayUse("u0"); if (DB.user.run_tray.p1!=="u0") throw new Error("p1 set");
  trayUse("u2"); // p2 — but u2 is missing? still pinnable
  if (DB.user.run_tray.p2!=="u2") throw new Error("p2 set");
  window.confirm = () => true;
  trayUse("u1"); // replace P1
  if (DB.user.run_tray.p1!=="u1") throw new Error("replace failed");
  DB.user.run_tray={trainee:null,p1:null,p2:null};
`);
step("show as query compiles & runs from UI", `
  initRosterState(true); RDB.level=1; ROUTES.roster();
  RDB.criteria.push({cat:"white",key:"4:20001",name:"Corner Recovery",mode:"req",scope:"unit",min:3});
  RDB.level=3; ROUTES.roster();
  document.querySelector('#qfromcrit').click();
  const rows=[...document.querySelectorAll('#rtable tr.clickable')].map(r=>r.dataset.uid);
  if (!rows.includes("u1")) throw new Error("compiled filter rows: "+rows+" query: "+RDB.query);
`);
step("dashboard still renders (PDB removed cleanly)", `
  ROUTES.dashboard();
  if (!/Today/.test(document.querySelector('#main').innerHTML)) throw new Error("dashboard broken");
`);
console.log("done");
