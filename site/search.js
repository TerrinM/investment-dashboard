// Finds companies by name, ticker or a well-known brand. The list comes sorted by size, so ties go to the larger company.
const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f’'`.]/g, "").replace(/[^a-z0-9]+/g, " ").trim(), tight = (s) => plain(s).replaceAll(" ", "");
export function search(companies, typed, most = 8) {
  const q = plain(typed), t = tight(typed); if (!t) return [];
  const rank = ([ticker, name, , words]) => {
    const n = plain(name), own = tight(ticker), extra = words ? words.split(" ") : []; if (own === t) return 0;
    if (n.startsWith(q) || extra.some((x) => tight(x) === t)) return 1; if (tight(name).startsWith(t) || plain(words).startsWith(q)) return 2;
    if (own.startsWith(t)) return 3; if (n.includes(" " + q) || plain(words).includes(" " + q)) return 4; return q.length > 2 && n.includes(q) ? 5 : 9;
  };
  const near = companies.map((c, i) => [rank(c), i, c]), good = near.filter((x) => x[0] < 5);
  return (good.length ? good : near.filter((x) => x[0] < 9)).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, most).map((x) => x[2]);
}
