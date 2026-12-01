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
DB.veterans = { u1: parseVeteran(rawV1, S.cat, "u1"), u0: parseVeteran(rawP, S.cat, "u0"), u2: parseVeteran(rawV2, S.cat, "u2") };
Engine.init(S.cat);   // = Engine.setRoster(Object.values(DB.veterans)), like the real app
