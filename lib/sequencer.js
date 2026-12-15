import protobuf from "protobufjs";
import midi from "midi-file";

// Subset of Online Sequencer's public sequence format used for piano playback.
const Sequence = protobuf.parse(`
  syntax = "proto3";
  message Instrument { float volume = 1; float detune = 9; }
  message Settings { int32 bpm = 1; int32 meter = 2; map<int32, Instrument> instruments = 3; }
  message Note { int32 pitch = 1; float time = 2; float length = 3; int32 instrument = 4; float volume = 5; bytes annotation = 7; }
  message Marker { float time = 1; int32 setting = 2; int32 instrument = 3; float value = 4; }
  message Sequence { Settings settings = 1; repeated Note notes = 2; repeated Marker markers = 3; }
`).root.lookupType("Sequence");
export { Sequence };

function decodeText(text) {
  const entities = { amp: "+", quot: '"', "#039": "'", apos: "'", lt: "<", gt: ">" };
  return text.replace(/&(amp|quot|#039|apos|lt|gt);/g, (_, key) => entities[key])
    .replace(/[–—]/g, "-").replaceAll("&", "+").trim();
}

export function results(html) {
  const cards = html.split('<div class="sequence-card">').slice(1);
  if (!cards.length && !/no sequences|no results|nothing found/i.test(html))
    throw new Error("unrecognized search response");
  return cards.flatMap(card => {
    const match = /class="sequence-title" title="([^"]+)"><a href="\/(\d{1,8})">/.exec(card);
    const duration = /title="Duration"><i [^>]+><\/i> (\d+):(\d\d)</.exec(card);
    const count = Number(/title="Notes"><i [^>]+><\/i> ([\d,]+)</.exec(card)?.[1].replaceAll(",", ""));
    if (!match || !duration || !(count >= 20 && count <= 10000)) return [];
    const [, name, id] = match;
    const seconds = Number(duration[1]) * 60 + Number(duration[2]);
    // 3829854 is a mislabeled Smoke on the Water sequence.
    if (seconds < 15 || seconds > 600 || id === "3829854") return [];
    const title = decodeText(name);
    const author = /href="\/members\/\d+">([^<]+)</.exec(card)?.[1];
    const credit = author ? "by " + decodeText(author) : "";
    const detail = [credit, duration[1] + ":" + duration[2]].filter(Boolean).join(" / ");
    const rank = (/piano/i.test(title) ? 2 : 0) + (seconds >= 60 ? 1 : 0) -
      (/\b(wip|unfinished|incomplete)\b/i.test(title) ? 4 : 0);
    return [{ id: "os-" + id, title, detail, rank }];
  }).sort((a, b) => b.rank - a.rank).slice(0, 20);
}

// The editor stores time in sixteenth notes and C4 as 48, which its MIDI
// exporter maps to MIDI key 48. Reduce layered instruments to one keyboard.
const drums = new Set([2, 31, 36, 39, 40, 42, 53, 60, 64]);
const ticks = time => Math.round(time * 120);

export function pianoMidi(bytes) {
  const { settings, notes, markers } = Sequence.decode(bytes);
  if (!settings || notes.length > 10000 || markers.length > 10000) throw new Error("invalid sequence");
  const { bpm, meter, instruments } = settings;
  const events = [];
  function tempo(at, value) {
    if (!(value >= 10 && value <= 500)) throw new Error("invalid tempo");
    events.push({ at, type: "setTempo", microsecondsPerBeat: Math.round(60000000 / value) });
  }
  tempo(0, bpm);
  events.push({ at: 0, type: "timeSignature", numerator: meter > 0 && meter <= 16 ? meter : 4,
    denominator: 4, metronome: 24, thirtyseconds: 8 });
  for (const marker of markers) {
    if (marker.setting === 0 && marker.time >= 0 && marker.time <= 16000)
      tempo(ticks(marker.time), marker.value);
  }
  const previous = new Map();
  for (const note of notes.sort((a, b) => a.time - b.time)) {
    if (note.annotation.length || drums.has(note.instrument % 10000)) continue;
    const instrument = instruments[note.instrument];
    const pitch = note.pitch + Math.round((instrument?.detune ?? 0) / 100);
    const gain = note.volume * (instrument?.volume ?? 1);
    if (!(gain > 0 && pitch >= 21 && pitch <= 108 && note.time >= 0 &&
          note.length > 0 && note.time + note.length <= 16000)) continue;
    const at = ticks(note.time);
    const end = Math.max(at + 1, ticks(note.time + note.length));
    const velocity = Math.min(127, Math.max(1, Math.round(90 * gain)));
    const prior = previous.get(pitch);
    if (prior?.on.at === at) {
      prior.off.at = Math.max(prior.off.at, end);
      prior.on.velocity = Math.max(prior.on.velocity, velocity);
      continue;
    }
    if (prior) prior.off.at = Math.min(at, prior.off.at);
    const on = { at, type: "noteOn", channel: 0, noteNumber: pitch, velocity };
    const off = { at: end, type: "noteOff", channel: 0, noteNumber: pitch, velocity: 0 };
    previous.set(pitch, { on, off });
    events.push(on, off);
  }
  if (!previous.size) throw new Error("no piano notes");
  let last = 0;
  const track = events.sort((a,b) => a.at - b.at).map(({ at, ...event }) => {
    const deltaTime = at - last;
    last = at;
    return { ...event, deltaTime };
  });
  track.push({ type: "endOfTrack", deltaTime: 0 });
  return Buffer.from(midi.writeMidi({ header: { format: 0, ticksPerBeat: 480 }, tracks: [track] }));
}
