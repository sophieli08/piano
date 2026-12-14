import * as Tone from "tone";
import { noteName } from "./noteNames";

// Salamander Grand Piano samples hosted by Tone.js. One sample every minor third;
// the Sampler pitch-shifts the rest.
const urls: Record<string, string> = {};
for (let octave = 0; octave <= 7; octave++) {
  for (const [note, file] of [["C", "C"], ["D#", "Ds"], ["F#", "Fs"], ["A", "A"]]) {
    if (octave === 0 && note !== "A") continue;
    urls[`${note}${octave}`] = `${file}${octave}.mp3`;
  }
}
urls["C8"] = "C8.mp3";

export const sampler = new Tone.Sampler({
  urls,
  release: 0.22,
  volume: -5,
  baseUrl: "https://tonejs.github.io/audio/salamander/",
}).toDestination();

export const samplesLoaded = Tone.loaded();

let unlocked = false;
/** Browsers block audio until a user gesture; call this from a click or keypress. */
export async function unlockAudio() {
  if (unlocked) return;
  await Tone.start();
  unlocked = true;
  document.body.classList.add("audio-on");
}

// Before the samples finish downloading, Tone throws on any trigger, so stay silent until then.
export const noteOn = (midi: number, velocity = 0.8, time?: number) => {
  if (sampler.loaded) sampler.triggerAttack(noteName(midi), time ?? Tone.immediate(), velocity);
};

export const noteOff = (midi: number, time?: number) => {
  if (sampler.loaded) sampler.triggerRelease(noteName(midi), time ?? Tone.immediate());
};

export const stopAll = () => sampler.releaseAll();
