const fs=require("fs"),vm=require("vm");
const stubs=`
const S={cat:null};const ROUTES={};const $=()=>null,$$=()=>[],esc=s=>String(s);
const stars=n=>"S".repeat(n);const portrait=()=>"",missingBadge=()=>"",toast=m=>console.log("toast:",m);
const rerender=fn=>fn&&fn();const location={hash:""};const document={getElementById:()=>null};
const DB={user:{},veterans:{}};const Store={whitePresets:()=>[],whitePreset:()=>null};`;
const ctx=vm.createContext({console,process,JSON,Math,Object,Array,String,Number,Boolean,Set,Map,Error,RegExp,isNaN});
vm.runInContext(stubs+fs.readFileSync("_catalog_snip.js","utf8"),ctx);
["parse.js","scoring.js","roster.js"].forEach(f=>vm.runInContext(fs.readFileSync(f,"utf8"),ctx,{filename:f}));
vm.runInContext(`
const raw={card_id:100101,trained_chara_id:1,register_time:"2024-06-01",factor_info_array:[{factor_id:102}],
 succession_chara_array:[],win_saddle_id_array:[],speed:1,stamina:1,power:1,guts:1,wiz:1,fans:1,wins:1,
 succession_num:0,race_result_list:[],skill_array:[]};
Engine.setRoster([parseVeteran(raw,S.cat,"u1")]);
initRosterState(true);
const q=parseQuery("WHERE unit.blue.speed >= 6");
console.log(JSON.stringify(q.where));
const u=findUnit("u1");
console.log("node.l",JSON.stringify(q.where.l));
try{console.log("fieldVal:",JSON.stringify(fieldVal(q.where.l,u)));}catch(e){console.log("fieldVal threw:",e.message,e.qpos);}
console.log("eval:",evalNode(q.where,u));
`,ctx);
