import assert from "node:assert/strict";
import test from "node:test";
import { readEngraved } from "./engraved-score.mjs";

// Synthetic pdf.js operations in page coordinates. No score files required.
const symbol = (code, x, y, size = 20) => ({
  str: String.fromCharCode(code),
  transform: [size, 0, 0, size, x, y],
});
const path = (codes, points) => ["constructPath", [codes, points]];
const staff = (y) => [
  ["save"],
  ["transform", [1, 0, 0, -1, 10, y]],
  path(
    Array(5).fill([13, 14]).flat(),
    [0, 5, 10, 15, 20].flatMap((d) => [0, d, 160, d]),
  ),
  ["restore"],
];
function page() {
  return {
    text: [
      symbol(0xe19e, 12, 100),
      symbol(0xe19c, 12, 50),
      ...[110, 100, 50, 40].map((y) => symbol(52, 30, y)),
      { str: "\ueca5 = 92 Swing", transform: [12, 0, 0, 12, 42, 125] },
      symbol(0xe114, 44, 105),
      symbol(0xe12d, 50, 105),
      symbol(0xe12d, 70, 105),
      symbol(0xe107, 90, 105),
      symbol(0xe12c, 110, 100),
      symbol(0xe12c, 110, 95),
      symbol(0xe12b, 50, 50),
    ],
    ops: [
      ...staff(115),
      ...staff(55),
      path([13, 14], [50.3, 104, 50.3, 86]),
      path([13, 14], [70.3, 104, 70.3, 86]),
      path([19], [50, 85, 21, 2.5]),
      path([13, 15, 15, 18], [57, 108, 60, 110, 68, 110, 71, 108, 68, 109, 60, 109, 57, 108]),
    ],
  };
}

test("reads both hands, accidentals, beams, ties, chords and tempo", () => {
  const xml = readEngraved([page()]);
  assert.match(xml, /tempo="92"/);
  assert.match(xml, /<words>Swing/);
  assert.equal(xml.match(/<step>B<\/step><alter>-1<\/alter><octave>4/g).length, 2);
  assert.equal(xml.match(/<duration>12<\/duration>/g).length, 2);
  assert.match(xml, /<tie type="start"/);
  assert.match(xml, /<tie type="stop"/);
  assert.match(xml, /<chord\/>/);
  assert.match(xml, /<step>F<\/step><octave>3<\/octave><\/pitch><duration>96/);
  assert.match(xml, /<staff>2<\/staff>/);
});

test("rejects missing beats, unknown symbols and mixed layouts", () => {
  const missing = page();
  missing.text = missing.text.filter((t) => t.str !== "\ue107");
  assert.equal(readEngraved([page(), missing]), null);
  assert.throws(() => readEngraved([missing]), /incomplete measure/);
  const unknown = page();
  unknown.text.push(symbol(0xe222, 77, 105));
  assert.throws(() => readEngraved([unknown]), /unknown music symbol/);
  assert.equal(readEngraved([{ text: [], ops: [] }]), null);
});

test("keeps a held note in its own voice over a moving line", () => {
  const score = page();
  score.text.push(symbol(0xe12b, 50, 115));
  const xml = readEngraved([score]);
  assert.equal(xml.match(/<backup>/g).length, 2);
  assert.match(xml, /<tie type="start"/);
  assert.match(xml, /<voice>3<\/voice>/);
  assert.match(xml, /<voice>2<\/voice>/);
});

function opus(scale = 1) {
  const mark = (str, x, y, fontName = "opus", size = 20) => ({
    ...symbol(str.charCodeAt(0), x * scale, y * scale, size * scale),
    fontName,
  });
  const line = (...coords) =>
    path(
      [13, 14],
      coords.map((v) => v * scale),
    );
  return {
    text: [
      mark("&", 12, 100),
      mark("?", 12, 50),
      mark("3", 20, 110),
      mark("4", 20, 100),
      mark("3", 20, 50),
      mark("4", 20, 40),
      mark("œ", 30, 95),
      mark("Œ", 30, 45),
      mark("™", 54, 102.5, "repeat"),
      mark("™", 54, 107.5, "repeat"),
      mark("#", 63, 100),
      mark("˙", 70, 100),
      mark("˙", 70, 105),
      mark("œ", 110, 110, "opus", 12),
      mark("œ", 120, 105),
      mark("˙", 70, 50),
      mark("™", 80, 50, "dot"),
      mark("™", 155, 102.5, "repeat"),
      mark("™", 155, 107.5, "repeat"),
    ],
    ops: [
      line(10, 115, 10, 35),
      line(50, 115, 50, 35),
      line(160, 115, 160, 35),
      line(36.7, 95.8, 36.7, 113.5),
      line(120.15, 104.2, 120.15, 87.5),
    ],
  };
}

test("Opus decodes a pickup, 3/4, chord, grace note, dotted bass and repeats at different scales", () => {
  const xml = readEngraved([opus()]);
  assert.equal(readEngraved([opus(0.8)]), xml);
  assert.match(xml, /<beats>3<\/beats><beat-type>4/);
  assert.match(xml, /<measure number="0" implicit="yes">/);
  assert.match(xml, /<step>E<\/step><octave>4/);
  assert.match(xml, /<backup><duration>24/);
  assert.match(xml, /<step>G<\/step><alter>1/);
  assert.match(xml, /<chord\/>/);
  assert.match(xml, /<grace\/>/);
  assert.match(xml, /<duration>72<\/duration><voice>2<\/voice><type>half<\/type><dot\/>/);
  assert.match(xml, /<repeat direction="forward"/);
  assert.match(xml, /<repeat direction="backward"/);
});
test("Opus refuses unrecognized music, mismatched staves and lost bars", () => {
  const unknown = opus();
  unknown.text.push({ ...unknown.text[0], str: "!" });
  assert.throws(() => readEngraved([unknown]), /unknown Opus/);
  const short = opus();
  short.text = short.text.filter((t) => t.fontName !== "dot");
  assert.throws(() => readEngraved([short]), /incomplete measure/);
  const missing = opus();
  missing.ops.splice(2, 1);
  assert.throws(() => readEngraved([missing]), /incomplete note coverage/);
});

test("Opus keeps the time of a beamed triplet and quintuplet across an octave change", () => {
  const score = opus();
  score.text = score.text.filter((t) => t.transform[4] < 60 || t.transform[5] <= 50);
  score.ops.pop();
  const mark = (str, x, y, size = 20) => ({
    ...symbol(str.charCodeAt(0), x, y, size),
    fontName: size === 20 ? "opus" : "extra",
  });
  const addBeamed = (xs, beams) => {
    for (const x of xs) {
      score.text.push(mark("œ", x, 105));
      score.ops.push(path([13, 14], [x + 0.15, 104.2, x + 0.15, 86]));
    }
    for (let j = 0; j < beams; j++) score.ops.push(path([19], [xs[0], 86 + 4 * j, xs.at(-1) - xs[0] + 1, 2.5]));
    score.text.push(mark(String(xs.length), xs[Math.floor(xs.length / 2)], 116, 10.15));
  };
  addBeamed([60, 70, 80], 1);
  addBeamed([90, 100, 110, 120, 130], 2);
  score.text.push(mark("“", 117, 125, 10), mark("œ", 145, 105));
  score.ops.push(path([13, 14], [132, 131.25, 159, 131.25]), path([13, 14], [145.15, 104.2, 145.15, 87.5]));
  const xml = readEngraved([score]);
  assert.match(xml, /<divisions>120/);
  assert.equal(xml.match(/<duration>40<\/duration>/g).length, 3);
  assert.equal(xml.match(/<duration>24<\/duration>/g).length, 5);
  assert.equal(xml.match(/<octave>5<\/octave>/g).length, 3);
});
