import assert from "node:assert/strict";
import test from "node:test";
import { compareNotes } from "../src/parse/compare.ts";

const note = (midi, start, duration = 1) => ({ midi, start, duration });
const score = [note(48, 0), note(60, 0), note(60, 1), note(60, 2)];

test("accepts a count-in, reordered chords and small articulation differences", () => {
  const file = [note(60, 4), note(48, 4), note(60, 5.02, 0.95), note(60, 6)];
  assert.equal(compareNotes(score, file).agrees, true);
});

test("a repeated note cannot consume the same MIDI event twice", () => {
  const repeated = [note(60, 0), note(60, 0.05)];
  assert.equal(compareNotes(repeated, [note(60, 0)]).matched, 1);
  assert.equal(compareNotes(repeated, [note(60, 0), note(61, 0)]).agrees, false);
});

test("flags missing, extra, transposed and displaced notes", () => {
  assert.equal(compareNotes(score, score.slice(0, 3)).agrees, false);
  assert.equal(compareNotes(score.slice(0, 3), score).agrees, false);
  assert.equal(compareNotes(score, score.map(n => ({ ...n, midi: n.midi + 12 }))).matched, 1);
  assert.equal(compareNotes(score, [score[0], score[1], note(60, 1.5), score[3]]).matched, 3);
});

test("rejects empty scores and distinguishes wrong lengths from wrong attacks", () => {
  assert.equal(compareNotes([], []).agrees, false);
  const result = compareNotes(score, [...score.slice(0, 3), note(60, 2, 2)]);
  assert.equal(result.matched, 4);
  assert.equal(result.lengths, 3);
  assert.equal(result.agrees, false);
});

import { pedalRelease } from "../src/parse/pedal.ts";

test("sustain extends key-up to the next release, respecting repeated and partial controls", () => {
  const damp = pedalRelease([
    {ticks: 0, value: 0}, {ticks: 10, value: 64/127}, {ticks: 15, value: 1},
    {ticks: 25, value: 63/127}, {ticks: 40, value: 1},
  ], 80);
  assert.deepEqual([5,10,14,20,25,35,42,80].map(damp), [5,10,25,25,25,35,80,80]);
  assert.equal(pedalRelease([], 10)(7), 7);
});
