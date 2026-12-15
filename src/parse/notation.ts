import type { Header } from "@tonejs/midi";
import type { NoteEvent } from "../types";

// A reading aid for performances without a score. Round only the printed
// rhythm. Audio, velocity, sustain and practice still use the original MIDI.
const divisions = 8; // 32nd notes
const lengths: [number, string][] = [
  [32, "whole"], [24, "half"], [16, "half"], [12, "quarter"],
  [8, "quarter"], [6, "eighth"], [4, "eighth"], [3, "16th"], [2, "16th"], [1, "32nd"],
];
const sharps = "C C# D D# E F F# G G# A A# B".split(" ");
const flats = "C Db D Eb E F Gb G Ab A Bb B".split(" ");
const keys = "Cb Gb Db Ab Eb Bb F C G D A E B F# C#".split(" ");

function pitch(midi: number, fifths: number) {
  const spelling = (fifths < 0 ? flats : sharps)[midi % 12];
  const alter = spelling.length === 1 ? "" : "<alter>" + (fifths < 0 ? -1 : 1) + "</alter>";
  return "<pitch><step>" + spelling[0] + "</step>" + alter +
    "<octave>" + (Math.floor(midi / 12) - 1) + "</octave></pitch>";
}

interface Chord { at: number; end: number; pitches: number[] }

function staffXml(chords: Chord[], staff: number, start: number, end: number, fifths: number) {
  let xml = "";
  function write(from: number, to: number, chord?: Chord) {
    const values = chord?.pitches.map(n => pitch(n, fifths)) ?? ["<rest/>"];
    while (from < to) {
      const [size, type] = lengths.find(([n]) => n <= to - from)!;
      const dot = [24, 12, 6, 3].includes(size) ? "<dot/>" : "";
      const stop = chord && from > chord.at;
      const tie = chord && from + size < chord.end;
      const ties = (stop ? '<tie type="stop"/>' : "") + (tie ? '<tie type="start"/>' : "");
      const markings = ties ? "<notations>" + ties.replaceAll("<tie ", "<tied ") + "</notations>" : "";
      values.forEach((value, i) => {
        xml += "<note>" + (i ? "<chord/>" : "") + value + "<duration>" + size + "</duration>" +
          ties + "<voice>" + staff + "</voice><type>" + type + "</type>" + dot +
          "<staff>" + staff + "</staff>" + markings + "</note>";
      });
      from += size;
    }
  }
  if (!chords.length) return '<note><rest measure="yes"/><duration>' + (end - start) +
    "</duration><voice>" + staff + "</voice><staff>" + staff + "</staff></note>";
  let pos = start;
  for (const chord of chords) {
    write(pos, chord.at);
    pos = Math.min(end, chord.end);
    write(Math.max(chord.at, start), pos, chord);
  }
  write(pos, end);
  return xml;
}

// Some exports omit the meter. Look for repeated accents on the downbeat
// before choosing triple time over the usual common-time fallback.
function inferMeter(hands: Chord[][]) {
  let triple = 0, common = 0;
  for (const hand of hands) {
    for (const { at, end } of hand) {
      if (at % divisions) continue;
      const weight = Math.min(end - at, 3 * divisions);
      if (at % (3 * divisions) === 0) triple += weight;
      if (at % (4 * divisions) === 0) common += weight;
    }
  }
  return triple > 6 * divisions && triple * 3 > common * 5 ? 3 : 4;
}

export function notation(notes: NoteEvent[], header: Pick<Header, "ppq" | "timeSignatures" | "keySignatures">) {
  if (notes.length > 25000) throw new Error("too many notes to display");
  const hands: Chord[][] = [[], []];
  const starts = new Map<number, number>();
  for (const note of notes) {
    const at = Math.round(note.start * divisions);
    const end = Math.max(at + 1, Math.round((note.start + note.duration) * divisions));
    if (!starts.has(at)) starts.set(at, note.start);
    const hand = hands[note.hand === "right" ? 0 : 1];
    const prev = hand.at(-1);
    if (prev?.at === at) {
      if (!prev.pitches.includes(note.midi)) prev.pitches.push(note.midi);
      prev.end = Math.max(prev.end, end);
    } else {
      // One readable voice per staff. Bridge small articulation gaps.
      if (prev && prev.end >= at - 1) prev.end = at;
      hand.push({ at, end, pitches: [note.midi] });
    }
  }
  const last = Math.max(...hands.map(hand => hand.at(-1)?.end ?? 0));

  const meters = [...header.timeSignatures];
  const signatures = [...header.keySignatures];
  const unit = (tick: number) => Math.round(tick * divisions / header.ppq);
  let beats = meters.length ? 4 : inferMeter(hands), denominator = 4, fifths = 0;
  let xml = '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1">' +
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">';
  const indices = [0, 0];
  for (let start = 0, bar = 1; start < last; bar++) {
    if (bar > 1500) throw new Error("too many measures to display");
    let change = bar === 1;
    while (meters.length && unit(meters[0].ticks) <= start) {
      const [n, d] = meters.shift()!.timeSignature;
      if (n >= 1 && n <= 32 && [1,2,4,8,16,32].includes(d)) {
        beats = n;
        denominator = d;
        change = true;
      }
    }
    while (signatures.length && unit(signatures[0].ticks) <= start) {
      const key = keys.indexOf(signatures.shift()!.key);
      if (key >= 0) { fifths = key - 7; change = true; }
    }
    const end = Math.min(start + beats * 4 * divisions / denominator,
      meters.length ? unit(meters[0].ticks) : Infinity);
    xml += '<measure number="' + bar + '">';
    if (change) {
      xml += "<attributes><divisions>" + divisions + "</divisions><key><fifths>" + fifths +
        "</fifths></key><time><beats>" + beats + "</beats><beat-type>" + denominator +
        '</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>' +
        '<clef number="2"><sign>F</sign><line>4</line></clef></attributes>';
    }
    hands.forEach((hand, i) => {
      if (i) xml += "<backup><duration>" + (end - start) + "</duration></backup>";
      while (hand[indices[i]]?.end <= start) indices[i]++;
      let j = indices[i];
      while (hand[j]?.at < end) j++;
      xml += staffXml(hand.slice(indices[i], j), i + 1, start, end, fifths);
    });
    xml += "</measure>";
    start = end;
  }
  return {
    xml: xml + "</part></score-partwise>",
    originalBeat: (beat: number) => starts.get(Math.round(beat * divisions)) ?? beat,
  };
}
