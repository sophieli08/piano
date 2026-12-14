// Opus uses ordinary text characters for musical symbols. Decode only the
// font containing both clefs, with positions in units of one staff space.
const heads = new Map([
  ["œ", 24],
  ["˙", 48],
  ["w", 96],
]);
const rests = new Map([
  ["Œ", 24],
  ["‰", 12],
  ["∑", 96],
  ["Ó", 48],
]);
const accidentals = new Map([
  ["#", 1],
  ["n", 0],
  ["b", -1],
]);
const near = (a, b, t = 0.08) => Math.abs(a - b) < t;
const byX = (a, b) => a.x - b.x;

function readVoice(symbols, staff, drawing, octave) {
  const changes = new Map(),
    events = [];
  for (const g of symbols.sort(byX)) {
    const { x, y, char, size } = g;
    if (rests.has(char)) {
      events.push({ x, y, notes: [], duration: rests.get(char) });
      continue;
    }
    const pitch = staff.base + Math.round(2 * (y - staff.y));
    if (accidentals.has(char)) {
      if (!symbols.some((h) => heads.has(h.char) && near(h.y, y) && h.x > x && h.x - x < 3.6))
        throw Error("unsupported key signature");
      changes.set(pitch, accidentals.get(char));
      continue;
    }
    if (!heads.has(char)) continue;
    if (!near(y, staff.y + (pitch - staff.base) / 2)) throw Error("off-grid note");
    const grace = size < 3;
    const shift = octave && x >= octave.x && x < octave.end ? 7 : 0;
    const n = { x, y, pitch: pitch + shift, alter: changes.get(pitch) ?? 0 };
    const last = events.at(-1);
    if (last?.notes.length && last.grace === grace && (near(last.x, x) || near(x - last.x, 1.3, 0.06)))
      last.notes.push(n);
    else events.push({ x, y, notes: [n], grace, duration: heads.get(char) });
  }
  for (const e of events) {
    if (e.grace) {
      e.duration = 6;
      continue;
    }
    if (e.notes.length && e.duration === 24) {
      const stem = drawing.lines.find(
        (s) =>
          near(s.x, s.end) &&
          Math.abs(s.top - s.y) > 2 &&
          e.notes.some((n) => near(n.x + (s.top > s.y ? 1.34 : 0.03), s.x) && near(n.y, s.y, 0.25)),
      );
      if (!stem) throw Error("missing stem");
      const beams = drawing.beams.filter((b) => {
        if (stem.x < b.x - 0.08 || stem.x > b.end + 0.08) return false;
        const y = b.y + ((b.top - b.y) * (stem.x - b.x)) / (b.end - b.x);
        return near(y, stem.top, 1.4);
      });
      e.duration /= 2 ** beams.length;
    }
    e.dot = symbols.some((s) => s.char === "™" && s.x - e.x > 1.35 && s.x - e.x < 2.4 && near(e.y, s.y, 0.55));
    if (e.dot) e.duration *= 1.5;
  }
  for (const g of symbols.filter((g) => near(g.size, 2.03, 0.045) && /^[35]$/.test(g.char))) {
    const count = Number(g.char);
    const first = events.findIndex((e) => near(g.x, e.x, 1.2)) - Math.floor(count / 2);
    const group = events.slice(first, first + count);
    if (first < 0 || group.length !== count || group.some((e) => e.duration !== group[0].duration))
      throw Error("invalid tuplet");
    group.forEach((e, i) => {
      e.tuplet = { actual: count, normal: count - 1, index: i + 1 };
      e.duration = (e.duration * (count - 1)) / count;
    });
  }
  for (const g of symbols.filter((g) => g.char === "m" || g.char === "Ÿ")) {
    const note = events.find((e) => near(e.x, g.x, 1.3));
    if (note) note.ornament = g.char === "m" ? "inverted-mordent" : "trill-mark";
  }
  return events;
}

export function opusPage({ text, ops }, paths) {
  const clef = text.find((g) => g.str === "&" && text.some((t) => t.fontName === g.fontName && t.str === "?"));
  if (!clef) throw Error("missing grand staff");
  const space = clef.transform[3] / 4;
  const drawing = paths(ops, space);
  const glyphs = text
    .filter((t) => t.str?.trim())
    .map((t) => ({
      char: t.str,
      x: t.transform[4] / space,
      y: t.transform[5] / space,
      size: t.transform[3] / space,
      music: t.fontName === clef.fontName,
    }));
  const staves = glyphs.filter((g) => g.music && ["&", "?"].includes(g.char)).sort((a, b) => b.y - a.y);
  if (staves.length % 2 || staves.some((s, i) => !near(s.size, 4) || s.char !== (i % 2 ? "?" : "&")))
    throw Error("unsupported clefs");
  for (const s of staves) {
    s.base = s.char === "&" ? 32 : 24;
    s.symbols = [];
  }
  const symbols = glyphs.filter(
    (g) => g.music || ["™", "“", "”"].includes(g.char) || (near(g.size, 2.03, 0.045) && /^[35]$/.test(g.char)),
  );
  for (const g of symbols) {
    if (
      g.music &&
      !heads.has(g.char) &&
      !rests.has(g.char) &&
      !accidentals.has(g.char) &&
      !/^[&?0-9mŸ~™“”]$/.test(g.char)
    )
      throw Error("unknown Opus music symbol");
    const staff = staves.reduce((a, b) => (Math.abs(a.y - g.y) < Math.abs(b.y - g.y) ? a : b));
    staff.symbols.push(g);
  }
  const measures = [];
  for (let i = 0; i < staves.length; i += 2) {
    const pair = staves.slice(i, i + 2);
    const [upper, lower] = pair;
    const bars = drawing.lines
      .filter((l) => near(l.x, l.end) && near(l.y, upper.y + 3, 0.2) && near(l.top, lower.y - 3, 0.2))
      .sort(byX);
    const oct = upper.symbols.find((g) => g.char === "“");
    const octave =
      oct &&
      drawing.lines.find((l) => near(l.y, l.top) && near(l.y, oct.y + 1.25, 0.3) && near(l.x, oct.x + 3, 0.5));
    if (oct && !octave) throw Error("missing octave line");
    for (let j = 1; j < bars.length; j++) {
      const left = bars[j - 1].x,
        right = bars[j].x;
      const inside = (g) => g.x >= left && g.x < right;
      const symbols = pair.map((s) => s.symbols.filter(inside));
      if (!symbols.flat().some((g) => heads.has(g.char) || rests.has(g.char))) continue;
      const dots = symbols[0].filter((g) => g.char === "™");
      const repeatAt = (x) => dots.filter((g) => near(g.x, x, 1.5)).length === 2;
      const parts = pair.map((s, k) =>
        readVoice(symbols[k], s, drawing, k === 0 && octave ? { x: oct.x, end: octave.end } : null),
      );
      measures.push({
        voices: parts.map((events) => [events]),
        forward: repeatAt(left),
        backward: repeatAt(right),
      });
    }
  }
  const count = measures.flatMap((m) => m.voices.flat(2)).reduce((n, e) => n + e.notes.length, 0);
  if (!count || count !== symbols.filter((g) => heads.has(g.char)).length) throw Error("incomplete note coverage");
  const digits = symbols
    .filter((g) => g.music && near(g.size, 4, 0.1) && /^\d$/.test(g.char))
    .sort((a, b) => b.y - a.y)
    .map((g) => g.char)
    .join("");
  return { measures, digits };
}
