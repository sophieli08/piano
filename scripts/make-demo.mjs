// Writes the "Ode to Joy" demo (Beethoven, public domain) as both MusicXML and MIDI
// into public/songs/. Run: node scripts/make-demo.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import midiPkg from "@tonejs/midi";
const { Midi } = midiPkg;

// [note, beats]
const RH = [
  ["E4", 1], ["E4", 1], ["F4", 1], ["G4", 1],  ["G4", 1], ["F4", 1], ["E4", 1], ["D4", 1],
  ["C4", 1], ["C4", 1], ["D4", 1], ["E4", 1],  ["E4", 1.5], ["D4", 0.5], ["D4", 2],
  ["E4", 1], ["E4", 1], ["F4", 1], ["G4", 1],  ["G4", 1], ["F4", 1], ["E4", 1], ["D4", 1],
  ["C4", 1], ["C4", 1], ["D4", 1], ["E4", 1],  ["D4", 1.5], ["C4", 0.5], ["C4", 2],
];
const LH = [
  ["C3", 4], ["G2", 4], ["C3", 4], ["G2", 4],
  ["C3", 4], ["G2", 4], ["C3", 4], ["G2", 2], ["C3", 2],
];
const BPM = 100;

// ---------- MusicXML ----------
const DIV = 2; // divisions per quarter (eighth note = 1)
const TYPES = { 0.5: "eighth", 1: "quarter", 1.5: "quarter", 2: "half", 4: "whole" };

function measures(notes) {
  const out = [];
  let cur = [], sum = 0;
  for (const n of notes) {
    cur.push(n);
    sum += n[1];
    if (sum >= 4) { out.push(cur); cur = []; sum = 0; }
  }
  return out;
}
function noteXml([name, beats], staff) {
  const [, step, octave] = name.match(/^([A-G])(\d)$/);
  return `      <note><pitch><step>${step}</step><octave>${octave}</octave></pitch>` +
    `<duration>${beats * DIV}</duration><voice>${staff}</voice><type>${TYPES[beats]}</type>` +
    `${beats === 1.5 ? "<dot/>" : ""}<staff>${staff}</staff></note>`;
}
const rm = measures(RH), lm = measures(LH);
const body = rm.map((rNotes, i) => {
  const attrs = i === 0 ? `
      <attributes><divisions>${DIV}</divisions><key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${BPM}</per-minute></metronome></direction-type><sound tempo="${BPM}"/></direction>` : "";
  return `    <measure number="${i + 1}">${attrs}
${rNotes.map((n) => noteXml(n, 1)).join("\n")}
      <backup><duration>${4 * DIV}</duration></backup>
${lm[i].map((n) => noteXml(n, 2)).join("\n")}
    </measure>`;
}).join("\n");

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>Ode to Joy</work-title></work>
  <identification><creator type="composer">Ludwig van Beethoven</creator></identification>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
${body}
  </part>
</score-partwise>
`;

// ---------- MIDI ----------
const midi = new Midi();
midi.name = "Ode to Joy";
midi.header.setTempo(BPM);
const ppq = midi.header.ppq;
for (const [name, line] of [["Right hand", RH], ["Left hand", LH]]) {
  const track = midi.addTrack();
  track.name = name;
  let t = 0;
  for (const [note, beats] of line) {
    track.addNote({ name: note, ticks: t * ppq, durationTicks: beats * ppq, velocity: 0.75 });
    t += beats;
  }
}

mkdirSync("public/songs", { recursive: true });
writeFileSync("public/songs/ode-to-joy.musicxml", xml);
writeFileSync("public/songs/ode-to-joy.mid", Buffer.from(midi.toArray()));
console.log("wrote public/songs/ode-to-joy.{musicxml,mid}");
