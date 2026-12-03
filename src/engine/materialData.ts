/** Физические данные материалов (без привязки к three) */
export interface MatData {
  id: string;
  name: string;
  density: number; // г/см³
  group: string;
}

export const MAT_DATA: Record<string, MatData> = {
  steel_zinc: { id: "steel_zinc", name: "Сталь, цинк белый (Fe/Zn8)", density: 7.85, group: "Сталь" },
  steel_yzinc: { id: "steel_yzinc", name: "Сталь, цинк жёлтый (хроматирование)", density: 7.85, group: "Сталь" },
  steel_black: { id: "steel_black", name: "Сталь, оксидирование (чёрная)", density: 7.85, group: "Сталь" },
  steel_plain: { id: "steel_plain", name: "Сталь без покрытия", density: 7.85, group: "Сталь" },
  stainless_a2: { id: "stainless_a2", name: "Нержавеющая сталь A2 (AISI 304)", density: 7.93, group: "Сталь" },
  stainless_a4: { id: "stainless_a4", name: "Нержавеющая сталь A4 (AISI 316)", density: 8.0, group: "Сталь" },
  bearing_steel: { id: "bearing_steel", name: "Подшипниковая сталь 100Cr6 (ШХ15)", density: 7.83, group: "Сталь" },
  spring_steel: { id: "spring_steel", name: "Пружинная сталь (проволока класса C)", density: 7.85, group: "Сталь" },
  brass: { id: "brass", name: "Латунь CuZn39Pb3 (ЛС59-1)", density: 8.47, group: "Цветные" },
  bronze: { id: "bronze", name: "Бронза CuSn8", density: 8.8, group: "Цветные" },
  aluminium: { id: "aluminium", name: "Алюминий EN AW-6061", density: 2.7, group: "Цветные" },
  ceramic: { id: "ceramic", name: "Керамика Si₃N₄", density: 3.2, group: "Прочие" },
  nbr: { id: "nbr", name: "NBR 70 Shore A", density: 1.25, group: "Эластомеры" },
  fkm: { id: "fkm", name: "FKM 75 Shore A", density: 1.85, group: "Эластомеры" },
  epdm: { id: "epdm", name: "EPDM 70 Shore A", density: 1.15, group: "Эластомеры" },
  silicone: { id: "silicone", name: "Силикон VMQ 60 Shore A", density: 1.15, group: "Эластомеры" },
  rubber: { id: "rubber", name: "NBR 70 Shore A", density: 1.25, group: "Эластомеры" },
  nylon: { id: "nylon", name: "Полиамид PA66-GF25", density: 1.32, group: "Прочие" },
};
