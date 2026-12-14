const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export const noteName = (midi: number) => NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
export const pitchClass = (midi: number) => NAMES[midi % 12];
export const isBlack = (midi: number) => NAMES[midi % 12].includes("#");
