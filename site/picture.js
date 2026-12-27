// Draws one chart as a 1920 by 1080 picture, the size of a slide.
import { path, across, spread } from "./chart.js";
const BG = "#1B1A19", INK = "#F4F1ED", SOFT = "#B8B2AB", MUTE = "#A39C94", GRID = "#33302D", ZERO = "#6B655E", W = 1920, H = 1080, PAD = 96;
/** c: { title, more, when, note, lines: [{ name, color, dashed, values, text }], scale, axis, marks: [{ at, name }], bars, now, source } */
export async function picture(c) {
  const face = '"IBM Plex Sans","Helvetica Neue",Arial,sans-serif'; try { await Promise.all(["400", "500", "600"].map((w) => document.fonts.load(`${w} 40px ${face}`))); } catch {}
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = canvas.getContext("2d"), font = (px, w = 400) => (g.font = `${w} ${px}px ${face}`);
  const write = (t, x, y, px, o = {}) => { font(px, o.w); g.fillStyle = o.color ?? INK; g.textAlign = o.align ?? "left"; g.textBaseline = o.base ?? "alphabetic"; let s = t; if (o.fit) while (s.length > 2 && g.measureText(s).width > o.fit) s = s.slice(0, -2).trimEnd() + "…"; g.fillText(s, x, y); return g.measureText(s).width; };
  g.fillStyle = BG; g.fillRect(0, 0, W, H);
  const t = write(c.title, PAD, 128, 60, { w: 600 }); if (c.more) write(c.more, PAD + t + 20, 128, 36, { color: SOFT }); write(c.when, W - PAD, 120, 44, { w: 500, align: "right" }); write(c.note, W - PAD, 164, 26, { color: SOFT, align: "right", fit: 1000 });
  const n = c.lines.length, wide = (W - 2 * PAD) / Math.max(3, n);
  c.lines.forEach((l, i) => { const x = PAD + i * wide; g.strokeStyle = l.color; g.lineWidth = 7; g.setLineDash(l.dashed && !c.bars ? [14, 8] : []); g.beginPath(); g.moveTo(x, 236); g.lineTo(x + 36, 236); g.stroke(); write(l.name, x + 48, 246, n > 4 ? 24 : 28, { color: SOFT, fit: wide - 64 }); write(l.text, x, 308, n > 4 ? 44 : 54, { w: 500 }); });
  g.setLineDash([]); const box = { x: PAD + 116, y: 380, w: W - 2 * PAD - 116 - (c.bars ? 0 : 270), h: 540 }, X = (p) => box.x + (p / 100) * box.w, Y = (p) => box.y + (p / 100) * box.h, m = c.marks.count;
  for (const v of c.scale.ticks) { const y = Y(c.scale.y(v)); g.fillStyle = v === 0 ? ZERO : GRID; g.fillRect(box.x, y - 1, box.w, 2); write(c.axis(v), box.x - 20, y, 26, { color: MUTE, align: "right", base: "middle" }); }
  if (c.bars) c.lines.forEach((l, i) => l.values.forEach((v, j) => { if (v == null) return; const group = box.w / m, bar = (group * 0.76) / n, x = box.x + j * group + group * 0.12 + i * bar, a = Y(c.scale.y(Math.max(v, 0))), b = Y(c.scale.y(Math.min(v, 0))); g.fillStyle = l.color; g.beginPath(); g.roundRect(x, a, Math.max(1, bar - (bar > 5 ? 2 : 0)), Math.max(2, b - a), bar > 8 ? (v < 0 ? [0, 0, 5, 5] : [5, 5, 0, 0]) : 0); g.fill(); }));
  else {
    for (const l of c.lines) { g.save(); g.translate(box.x, box.y); g.strokeStyle = l.color; g.lineWidth = 6; g.lineJoin = g.lineCap = "round"; if (l.dashed) g.setLineDash([20, 15]); const p = new Path2D(); p.addPath(new Path2D(path(l.values, c.scale.y)), new DOMMatrix([box.w / 100, 0, 0, box.h / 100, 0, 0])); g.stroke(p); g.restore(); }
    const ends = c.lines.map((l) => { const j = l.values.findLastIndex((v) => v != null); return j < 0 ? null : { l, y: Y(c.scale.y(l.values[j])), x: X(across(j, m)) }; }).filter(Boolean), at = spread(ends.map((e) => e.y - box.y), 40, box.h);
    ends.forEach((e, i) => { g.fillStyle = BG; g.beginPath(); g.arc(e.x, e.y, 14, 0, 7); g.fill(); g.fillStyle = e.l.color; g.beginPath(); g.arc(e.x, e.y, 9, 0, 7); g.fill(); write(e.l.name, box.x + box.w + 34, box.y + at[i], 28, { base: "middle", fit: 236 }); });
  }
  for (const k of c.marks.list) write(k.name, X(k.at), box.y + box.h + 48, 26, { color: MUTE, align: "center" }); write(c.source, PAD, H - 44, 22, { color: MUTE }); return canvas;
}
