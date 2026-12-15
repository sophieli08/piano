import test from "node:test";
import assert from "node:assert/strict";
import { Lesson } from "../src/steps.ts";

const notes = [
  { midi: 64, start: 1.02, hand: "right" },
  { midi: 48, start: 0, hand: "left" },
  { midi: 60, start: 1, hand: "right" },
  { midi: 48, start: 1, hand: "left" },
  { midi: 60, start: 1, hand: "right" },
  { midi: 60, start: 2, hand: "right" },
];

test("practice starts with the chosen hand at the playhead", () => {
  const left = new Lesson(notes, 0, "left");
  assert.equal(left.steps.length, 2);
  assert.equal(left.current.beat, 0);
  assert.equal(left.press(60), false);
  assert.equal(left.press(48), true);
  left.advance();
  assert.equal(left.current.beat, 1);
  assert.deepEqual([...left.remaining().keys()], [48]);
  assert.equal(new Lesson(notes, 1.5, "left").current, undefined);
  assert.equal(new Lesson(notes, 1.5, "right").current.beat, 2);
});

test("keyboard chords allow separate presses, reset on misses and require fresh repeats", () => {
  const right = new Lesson(notes, 0, "right");
  assert.equal(right.steps.length, 2);
  assert.equal(right.press(60), false);
  assert.deepEqual([...right.remaining().keys()], [64]);
  assert.equal(right.press(61), false);
  assert.equal(right.press(64), false);
  assert.equal(right.press(60), true);
  right.advance();
  assert.deepEqual([...right.remaining().keys()], [60]);
  assert.equal(right.press(60), true);
  right.advance();
  assert.equal(right.current, undefined);
});

test("microphone requires the exact pitches for the selected hands", () => {
  const both = new Lesson(notes, 1, "both");
  assert.equal(both.matches([48, 60]), false);
  assert.equal(both.matches([48, 60, 64, 67]), false);
  assert.equal(both.matches([64, 48, 60]), true);
  assert.equal(new Lesson(notes, 1, "right").matches([60, 64]), true);
});

test("a rolled chord waits for all pitches, including both notes of an octave", () => {
  const both = new Lesson(notes, 1, "both");
  assert.equal(both.press(48, 64), false);
  assert.deepEqual([...both.remaining().keys()], [60]);
  assert.equal(both.press(60), true);
  both.advance();
  assert.equal(both.press(60, 64), false);
  assert.equal(both.press(60), true);
});
