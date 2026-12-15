import assert from "node:assert/strict";
import test from "node:test";
import { notation } from "../src/parse/notation.ts";

const header = { ppq: 480, timeSignatures: [], keySignatures: [] };
const note = (midi, start, duration, hand = "right") => ({ midi, start, duration, hand });

test("MIDI chords share a staff and retain the performance onset when clicked", () => {
  const { xml, originalBeat } = notation([note(48, 0, 2, "left"), note(64, 0.48, 1), note(67, 0.49, 1)], header);
  assert.equal(originalBeat(0.5), 0.48);
  assert.equal(originalBeat(2), 2);
  assert.match(xml, /<staves>2<\/staves>/);
  assert.match(xml, /<chord\/><pitch><step>G/);
  assert.match(xml, /<octave>3<\/octave><\/pitch><duration>16<\/duration><voice>2/);
  assert.equal((xml.match(/<pitch>/g) ?? []).length, 3);
});

test("the score carries ties and key signatures through a meter change", () => {
  const { xml } = notation([note(70, 2, 2)], {
    ...header, keySignatures: [{ticks: 0, key: "F"}],
    timeSignatures: [{ticks: 0, timeSignature: [3,4]}, {ticks: 1440, timeSignature: [2,4]}],
  });
  assert.match(xml, /<fifths>-1<\/fifths>/);
  assert.match(xml, /<step>B<\/step><alter>-1/);
  assert.match(xml, /<beats>3<\/beats>.*<tie type="start"\/>.*<beats>2<\/beats>.*<tie type="stop"\/>/);
  assert.equal(xml.match(/<rest measure="yes"\/>/g).length, 2);
});

test("repeated downbeats suggest triple time only when the meter is missing", () => {
  const notes = Array.from({length: 10}, (_, i) => note(60, i * 3, 3));
  assert.match(notation(notes, header).xml, /<beats>3<\/beats>/);
  const timeSignatures = [{ticks: 0, timeSignature: [4,4]}];
  assert.match(notation(notes, {...header, timeSignatures}).xml, /<beats>4<\/beats>/);
});

test("unbounded MIDI timelines are rejected before rendering", () => {
  assert.throws(() => notation([note(60, 1e8, 1)], header), /too many measures/);
});
