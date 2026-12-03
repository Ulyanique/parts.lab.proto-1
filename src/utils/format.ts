/** Число без лишних нулей: 12.500 → «12.5» */
export const fmt = (v: number, d = 3) => {
  if (!isFinite(v)) return "—";
  const s = v.toFixed(d);
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
};
