// Read a narrowly defined legacy engraving format. Coordinates are PDF points,
// positive upwards, with five points between staff lines. Path operators are
// pdf.js 4.x moveTo (13), lineTo (14), curveTo (15), close (18), rect (19).
function paths(ops) {
  let move;
  let m = [1, 0, 0, 1, 0, 0];
  const stack = [],
    lines = [],
    beams = [],
    ties = [],
    bars = [];
  for (const [op, args] of ops) {
    const [a, b, c, d, e, f] = m;
    const x = (u, v) => a * u + c * v + e,
      y = (u, v) => b * u + d * v + f;
    if (op === "save") stack.push(m);
    if (op === "restore") m = stack.pop();
    if (op === "transform") {
      const [g, h, i, j, k, l] = args;
      m = [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, x(k, l), y(k, l)];
    }
    if (op !== "constructPath") continue;
    const [codes, p] = args;
    const segment = (i) => ({
      x: x(p[0], p[1]),
      y: y(p[0], p[1]),
      end: x(p[i], p[i + 1]),
      top: y(p[i], p[i + 1]),
    });
    switch (codes.join()) {
      case "13":
        move = segment(0);
        break;
      case "14,14,14,14,18":
        if (move) beams.push({ ...move, end: segment(0).x, top: segment(0).y });
        break;
      case "13,14,13,14,13,14,13,14,13,14":
        bars.push(segment(2));
        break;
      case "19":
        if (near(p[3], 2.5)) beams.push({ x: p[0], y: p[1], end: p[0] + p[2], top: p[1] });
        break;
      case "13,14":
        lines.push(segment(2));
        break;
      case "13,14,14,14,14,18":
        beams.push(segment(2));
        break;
      case "13,15,15,18":
        ties.push(segment(6));
        break;
    }
  }
  return { bars, lines, beams, ties };
}

// Private-use character codes from the legacy music font.
const heads = new Map([
  [0xe12b, 96],
  [0xe12c, 48],
  [0xe12d, 24],
]);
const rests = new Map([
  [0xe100, 96],
  [0xe101, 48],
  [0xe107, 24],
  [0xe109, 12],
  [0xe10a, 6],
]);
const musicSymbols = new Set([
  ...heads.keys(),
  ...rests.keys(),
  0xe19e,
  0xe19c,
  0xe114,
  0xe10e,
  0xe127,
  0xe190,
  0xe194,
  0xeca5,
  0xe158,
  0xe17e,
  0xe181,
  0xe11d,
  0xe11e,
]);
const byX = (a, b) => a.x - b.x;
const near = (a, b, tolerance = 0.2) => Math.abs(a - b) < tolerance;

function rhythm(event, glyphs, drawing) {
  const { notes } = event;
  const x = Math.max(event.x, ...notes.map((n) => n.x));
  if (notes.length && event.duration === 24) {
    const stem = drawing.lines.find((s) => {
      if (!near(s.x, s.end) || Math.abs(s.y - s.top) < 8) return false;
      const up = s.top > s.y;
      return notes.some((n) => near(s.x, n.x + (up ? 6.25 : 0.3), 0.5) && near(s.y, n.y, 1.6));
    });
    if (!stem) throw new Error("missing stem");
    const beams = drawing.beams.filter((b) => {
      if (stem.x < b.x || stem.x > b.end) return false;
      const y = b.y + ((b.top - b.y) * (stem.x - b.x)) / (b.end - b.x);
      return near(y, stem.top, 10);
    });
    const flag = glyphs.some(
      (g) => (g.code === 0xe190 || g.code === 0xe194) && near(g.x, stem.x, 1) && near(g.y, stem.top, 3),
    );
    event.duration /= 2 ** Math.max(beams.length, Number(flag));
  }
  event.dot = glyphs.some(
    (g) =>
      g.code === 0xe127 &&
      g.x > x + 6 &&
      g.x < x + 11 &&
      (notes.length ? notes : [event]).some((n) => near(n.y, g.y, 2.6)),
  );
  if (event.dot) event.duration *= 1.5;
}

function staffEvents(glyphs, staff, drawing) {
  const events = [],
    chords = [];
  const altered = new Map();
  for (const g of glyphs.sort(byX)) {
    const { x, y, code } = g;
    if (rests.has(code)) {
      events.push({ x, y, notes: [], duration: rests.get(code) });
      continue;
    }
    const pitch = staff.base + Math.round((y - staff.y) / 2.5);
    if (code === 0xe114 || code === 0xe10e) {
      // This reader handles local accidentals, not key signatures.
      if (!glyphs.some((n) => heads.has(n.code) && near(n.y, y) && n.x > x && n.x - x < 14))
        throw new Error("unmatched accidental");
      altered.set(pitch, code === 0xe114 ? -1 : 1);
    }
    if (!heads.has(code)) continue;
    const note = { x, y, pitch, alter: altered.get(pitch) ?? 0 };
    // Seconds in a chord sit on opposite sides of the stem.
    const last = chords.at(-1);
    if (last?.code === code && (near(x, last.x) || near(x - last.x, code === 0xe12b ? 9.2 : 6.0, 0.5)))
      last.notes.push(note);
    else chords.push({ x, y, code, notes: [note], duration: heads.get(code) });
  }
  events.push(...chords);
  events.sort(byX);
  for (const e of events) rhythm(e, glyphs, drawing);
  for (const g of glyphs) {
    if (g.code === 0xe181) {
      const chord = chords.find((c) => c.notes.length > 1 && c.x > g.x && c.x - g.x < 15);
      if (chord) chord.arpeggio = true;
    }
    if (g.code === 0xe158) {
      const chord = chords.find((c) => near(c.x, g.x, 6));
      if (chord) chord.fermata = true;
    }
  }
  for (const g of glyphs.filter((g) => g.code === 51 && near(g.size, 10))) {
    const middle = events.findIndex((e) => near(e.x, g.x, 3));
    if (middle <= 0 || middle === events.length - 1) throw new Error("unmatched triplet");
    for (const e of events.slice(middle - 1, middle + 2)) {
      e.duration *= 2 / 3;
      e.triplet = events.indexOf(e) - middle + 2;
    }
  }
  return events;
}

function pageMeasures({ text, ops }) {
  const drawing = paths(ops);
  const glyphs = text
    .filter((t) => t.str.trim())
    .map((t) => ({ code: t.str.charCodeAt(0), x: t.transform[4], y: t.transform[5], size: t.transform[3] }));
  if (glyphs.some((g) => g.code >= 0xe000 && g.code <= 0xf8ff && !musicSymbols.has(g.code)))
    throw new Error("unknown music symbol");
  const staves = glyphs.filter((g) => g.code === 0xe19e || g.code === 0xe19c).sort((a, b) => b.y - a.y);
  if (
    !staves.length ||
    staves.length % 2 ||
    staves.some((g, i) => !near(g.size, 20) || g.code !== (i % 2 ? 0xe19c : 0xe19e))
  )
    throw new Error("unsupported clefs");
  for (const staff of staves) {
    staff.base = staff.code === 0xe19e ? 32 : 24;
    staff.glyphs = [];
  }
  for (const g of glyphs) {
    let staff = staves.reduce((a, b) => (Math.abs(g.y - a.y) < Math.abs(g.y - b.y) ? a : b));
    // A low treble ledger note can be nearer to the bass clef. Use
    // the stem reaching the upper staff to resolve this ambiguity.
    if (staff.base === 24 && g.y - staff.y >= 17 && heads.has(g.code)) {
      const upper = staves[staves.indexOf(staff) - 1];
      if (drawing.lines.some((l) => near(l.x, g.x + 6.25, 0.5) && near(l.y, g.y, 1.6) && l.top >= upper.y - 5))
        staff = upper;
    }
    staff.glyphs.push(g);
  }
  const measures = [];
  for (let i = 0; i < staves.length; i += 2) {
    const pair = staves.slice(i, i + 2);
    const bars = drawing.bars.filter((b) => near(b.y, pair[0].y + 15)).sort(byX);
    if (!bars.length) throw new Error("missing staff lines");
    for (const bar of bars) {
      if (!drawing.bars.some((b) => near(b.y, pair[1].y + 5) && near(b.x, bar.x) && near(b.end, bar.end)))
        throw new Error("unaligned staves");
      const parts = pair.map((staff) =>
        staffEvents(
          staff.glyphs.filter((g) => g.x >= bar.x && g.x < bar.end),
          staff,
          drawing,
        ),
      );
      measures.push({ parts, bar, pair, drawing });
    }
  }
  const count = measures.flatMap((m) => m.parts.flat(1)).reduce((n, e) => n + e.notes.length, 0);
  if (!count || count !== glyphs.filter((g) => heads.has(g.code)).length)
    throw new Error("incomplete note coverage");
  return measures;
}

// 24 divisions per quarter represent both triplets and 32nd notes exactly.
// Accept a second voice only when simultaneous columns agree with its clock.
function voices(events) {
  const total = events.reduce((sum, e) => sum + e.duration, 0);
  if (total === 96) return [events];
  if (total !== 192) throw new Error("incomplete measure");
  const parts = [[], []],
    clock = [0, 0];
  for (let i = 0; i < events.length; i++) {
    if (clock[0] === clock[1]) {
      const a = events[i],
        b = events[++i];
      if (!b || !near(a.x, b.x, 1)) throw new Error("ambiguous voices");
      const pair = a.notes.length && (!b.notes.length || a.y > b.y) ? [a, b] : [b, a];
      pair.forEach((e, j) => {
        parts[j].push(e);
        clock[j] += e.duration;
      });
    } else {
      const j = clock[0] < clock[1] ? 0 : 1;
      parts[j].push(events[i]);
      clock[j] += events[i].duration;
    }
  }
  if (clock.some((n) => n !== 96)) throw new Error("unequal voices");
  return parts;
}

// Connect equal pitches only when a drawn arc spans consecutive notes.
// Across a system break the outgoing half ends at the right barline.
function linkNotes(measures) {
  for (const hand of [0, 1]) {
    for (const voice of [0, 1]) {
      let prev;
      for (const m of measures) {
        const events = m.voices[hand][voice];
        if (!events) {
          prev = undefined;
          continue;
        }
        for (const event of events) {
          if (prev) {
            const { a, measure } = prev;
            const split = measure.pair[hand] !== m.pair[hand];
            const end = split ? measure.bar.end : event.x;
            const arcs = measure.drawing.ties.filter(
              (t) => t.x >= a.x - 0.5 && t.x < a.x + 21 && t.end <= end + (split ? 1 : 12) && t.end >= end - 10,
            );
            const matches = a.notes
              .map((n) => ({ n, next: event.notes.find((p) => p.pitch === n.pitch) }))
              .filter((p) => p.next);
            for (const arc of arcs) {
              matches.sort((a, b) => Math.abs(a.n.y - arc.y) - Math.abs(b.n.y - arc.y));
              if (!matches.length || !near(matches[0].n.y, arc.y, 6)) continue;
              const { n, next } = matches.shift();
              n.start = next.stop = true;
              next.alter = n.alter;
            }
          }
          prev = { a: event, measure: m };
        }
      }
    }
  }
}

const types = new Map([
  [96, "whole"],
  [48, "half"],
  [24, "quarter"],
  [12, "eighth"],
  [6, "16th"],
  [3, "32nd"],
]);
function writeEvent(e, staff, voice) {
  const type = types.get((e.duration * (e.triplet ? 1.5 : 1)) / (e.dot ? 1.5 : 1));
  if (!type) throw new Error("unsupported duration");
  return (e.notes.length ? e.notes : [null])
    .map((n, i) => {
      let pitch = "<rest/>";
      if (n) {
        const step = "CDEFGAB"[n.pitch % 7],
          octave = Math.floor(n.pitch / 7);
        if (!step || octave < 0 || octave > 8) throw new Error("unsupported pitch");
        const alter = n.alter ? `<alter>${n.alter}</alter>` : "";
        pitch = `<pitch><step>${step}</step>${alter}<octave>${octave}</octave></pitch>`;
      }
      const ties = (tag) => (n?.stop ? `<${tag} type="stop"/>` : "") + (n?.start ? `<${tag} type="start"/>` : "");
      let marks = ties("tied");
      if (!i && (e.triplet === 1 || e.triplet === 3))
        marks += `<tuplet type="${e.triplet === 1 ? "start" : "stop"}"/>`;
      if (!i && e.fermata) marks += "<fermata/>";
      if (e.arpeggio) marks += "<arpeggiate/>";
      const timing = e.triplet
        ? "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>"
        : "";
      return (
        `<note>${i ? "<chord/>" : ""}${pitch}<duration>${e.duration}</duration>${ties("tie")}` +
        `<voice>${voice}</voice><type>${type}</type>${e.dot ? "<dot/>" : ""}${timing}` +
        `<staff>${staff}</staff>${marks ? `<notations>${marks}</notations>` : ""}</note>`
      );
    })
    .join("");
}

export function readEngraved(pages) {
  if (!pages.length) return null;
  const text = pages[0].text;
  const meter = text
    .filter((t) => near(t.transform[3], 20) && /^[0-9]$/.test(t.str))
    .map((t) => t.str)
    .join("");
  // 4/4 in both staves, with no later changes of time signature.
  if (
    meter !== "4444" ||
    pages.slice(1).some((p) => p.text.some((t) => near(t.transform[3], 20) && /^[0-9]$/.test(t.str)))
  )
    return null;
  const labels = text
    .map((t) => t.str)
    .join("")
    .replace(/\s/g, "");
  const tempo = Number(labels.match(/\ueca5=(\d{2,3})/)?.[1]);
  const measures = pages.flatMap(pageMeasures);
  for (const m of measures) m.voices = m.parts.map(voices);
  linkNotes(measures);
  let header =
    "<attributes><divisions>24</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>" +
    '<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>';
  if (tempo)
    header +=
      '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>' +
      tempo +
      '</per-minute></metronome></direction-type><sound tempo="' +
      tempo +
      '"/></direction>';
  if (/swing/i.test(labels))
    header += '<direction placement="above"><direction-type><words>Swing</words></direction-type></direction>';
  const body = measures
    .map((m, i) => {
      const lines = m.voices.flatMap((parts, hand) =>
        parts.map((events, v) => events.map((e) => writeEvent(e, hand + 1, hand + 1 + 2 * v)).join("")),
      );
      const notes = lines.join("<backup><duration>96</duration></backup>");
      return `<measure number="${i + 1}">${i ? "" : header}${notes}</measure>`;
    })
    .join("");
  return (
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0">' +
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>' +
    `<part id="P1">${body}</part></score-partwise>`
  );
}
