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
