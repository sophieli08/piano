import assert from "node:assert/strict";
import test from "node:test";
import midi from "midi-file";
import { Sequence, results, pianoMidi } from "../lib/sequencer.js";
import { searchOnline, downloadPiece, featured, findPieces } from "../src/search.ts";

function encode(notes) {
  return Sequence.encode(Sequence.create({
    settings: { bpm: 90, meter: 3 },
    notes: notes.map(n => ({ pitch: 60, time: 0, length: 4, instrument: 41, volume: 1, ...n })),
    markers: [{ time: 4, setting: 0, value: 100 }],
  })).finish();
}

test("preserve timing, merge layers and omit drums in piano playback", () => {
  const data = pianoMidi(encode([{}, { length: 8 }, { instrument: 2, pitch: 50 },
    { instrument: 10002, pitch: 54 }, { time: 6 }, { volume: 0, pitch: 55 }]));
  const { header, tracks: [track] } = midi.parseMidi(data);
  assert.equal(header.ticksPerBeat, 480);
  assert.equal(track.find(e => e.type === "timeSignature").numerator, 3);
  let time = 0;
  const timeline = track.map(e => [time += e.deltaTime, e.type, e.noteNumber ?? e.microsecondsPerBeat]);
  assert.deepEqual(timeline.filter(([, type]) => ["noteOn","noteOff","setTempo"].includes(type)), [
    [0, "setTempo", 666667], [0, "noteOn", 60], [480, "setTempo", 600000],
    [720, "noteOff", 60], [720, "noteOn", 60], [1200, "noteOff", 60],
  ]);
  assert.throws(() => pianoMidi(encode([])), /no piano notes/);
});

test("parse sequence cards, skip clips and distinguish failure from no matches", () => {
  const card = '<div class="sequence-card"><div class="sequence-title" title="one &amp; two"><a href="/123">one &amp; two</a></div>' +
    '<div title="Duration"><i class="a"></i> 2:08</div><div title="Notes"><i class="b"></i> 1,123</div></div>';
  assert.deepEqual(results(card + card.replace("2:08", "0:12")), [
    { id: "os-123", title: "one + two", detail: "2:08", rank: 1 },
  ]);
  assert.deepEqual(results("No sequences found"), []);
  assert.throws(() => results("Service unavailable"));
});

test("community scores can still load when BitMidi fails", async t => {
  t.mock.method(globalThis, "fetch", async url => {
    if (url.includes("bitmidi")) return new Response(null, { status: 503 });
    if (url === "/piano/api/sequences?q=golden%20hour")
      return Response.json([{ id: "os-123", title: "Golden Hour", detail: "2:00" }]);
    assert.equal(url, "/piano/api/sequences?id=123");
    return new Response(pianoMidi(encode([{}])));
  });
  const { signal } = new AbortController();
  const { tracks, unavailable } = await searchOnline("golden hour", signal);
  assert.deepEqual(unavailable, ["BitMidi"]);
  const { file, page } = await downloadPiece(tracks[0], signal);
  assert.equal(file.name, "os-123.mid");
  assert.equal(page, "https://onlinesequencer.net/123");
});

test("featured tracks are searchable and the chord exercise is labeled", () => {
  assert.equal(findPieces(featured, "interstellar zimmer")[0].id, "os-4315430");
  assert.equal(findPieces(featured, "bags by clairo")[0].id, "os-5489854");
  assert.match(findPieces(featured, "honeymoon avenue by ariana grande")[0].title, /intro only/);
  assert.match(findPieces(featured, "cigarette smoke")[0].title, /chords only/);
});
