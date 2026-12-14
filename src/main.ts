import "./style.css";
import { noteOff, noteOn, sampler, samplesLoaded, unlockAudio } from "./audio";
import { ComputerKeys } from "./computerKeys";
import { Keyboard } from "./keyboard";
import { forgetSong, getSong, listSongs, saveSong } from "./library";
import { noteName } from "./noteNames";
import { parseMidi } from "./parse/midi";
import { Player } from "./player";
import type { SheetCursor } from "./sheet";
import type { Hand, Song } from "./types";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  file: $<HTMLInputElement>("file"),
  demo: $<HTMLSelectElement>("demo"),
  title: $("title"),
  forget: $<HTMLButtonElement>("forget"),
  mine: $("mine"),
  swing: $<HTMLInputElement>("swing"),
  transport: $("transport"),
  play: $<HTMLButtonElement>("play"),
  restart: $<HTMLButtonElement>("restart"),
  seek: $<HTMLInputElement>("seek"),
  time: $("time"),
  speed: $<HTMLInputElement>("speed"),
  speedLabel: $("speedLabel"),
  rh: $<HTMLButtonElement>("rh"),
  lh: $<HTMLButtonElement>("lh"),
  loopA: $<HTMLButtonElement>("loopA"),
  loopB: $<HTMLButtonElement>("loopB"),
  loopClear: $<HTMLButtonElement>("loopClear"),
  sheet: $("sheet"),
  now: $("now"),
  keyboard: $("keyboard"),
  showNames: $<HTMLInputElement>("showNames"),
  showHints: $<HTMLInputElement>("showHints"),
  octave: $("octave"),
  status: $("status"),
};

// ---- keyboard + playing it yourself ----
const sounding = new Set<string>(); // what the song is pressing now, for the note-name readout

const keyboard = new Keyboard(
  ui.keyboard,
  (m) => userDown(m),
  (m) => userUp(m),
);

function userDown(midi: number) {
  unlockAudio();
  keyboard.press(midi, "you");
  noteOn(midi);
}
function userUp(midi: number) {
  keyboard.release(midi, "you");
  noteOff(midi);
}

const keys = new ComputerKeys(userDown, userUp, () => fitKeyboard());

// ---- song playback ----
let song: Song | undefined;
let sheetCursor: SheetCursor | undefined;

const player = new Player(sampler, {
  press(midi, hand) {
    keyboard.press(midi, hand);
    sounding.add(`${hand}:${midi}`);
    showNow();
  },
  release(midi, hand) {
    keyboard.release(midi, hand);
    sounding.delete(`${hand}:${midi}`);
    showNow();
  },
  cursor: (i) => sheetCursor?.goTo(i),
  stopped: () => (ui.play.textContent = "▶"),
});

function showNow() {
  const byHand = (h: Hand) =>
    [...sounding]
      .filter((k) => k.startsWith(h))
      .map((k) => Number(k.split(":")[1]))
      .sort((a, b) => a - b)
      .map(noteName)
      .join(" ");
  const r = byHand("right");
  const l = byHand("left");
  ui.now.innerHTML = [l && `<span class="left">${l}</span>`, r && `<span class="right">${r}</span>`].filter(Boolean).join("  ·  ");
}

// The keyboard is always the full 88 keys; this just moves the letter hints with the octave.
function fitKeyboard() {
  keyboard.setHints(keys.hints());
  ui.octave.textContent = noteName(keys.octaveBase);
}
fitKeyboard();
// On narrow screens the keyboard scrolls sideways; start centred on middle C.
const scroller = ui.keyboard.parentElement!;
scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;

let savedName: string | undefined; // set when the current song is one of "your songs"

/** Load a file. Uploads (`save`) are also remembered under "your songs". */
async function loadFile(file: File, save = false) {
  unlockAudio();
  ui.status.textContent = `reading ${file.name}…`;
  try {
    player.stop();
    sheetCursor = undefined;
    if (/\.midi?$/i.test(file.name)) {
      song = await parseMidi(file);
      ui.sheet.hidden = true;
      ui.sheet.replaceChildren();
    } else {
      ui.sheet.hidden = false;
      // OSMD is ~1.3 MB, so it's only fetched once someone opens sheet music.
      const [{ parseMusicXml }, { SheetCursor }] = await Promise.all([import("./parse/musicxml"), import("./sheet")]);
      const { song: s, osmd } = await parseMusicXml(file, ui.sheet);
      song = s;
      sheetCursor = new SheetCursor(osmd);
    }
    if (!song.notes.length) throw new Error("no notes found");
    ui.swing.checked = !!song.swing;
    player.setSwing(ui.swing.checked);
    player.load(song);
    if (save) {
      await saveSong({ name: file.name, title: song.title, file, added: Date.now() });
      await refreshMine();
    }
    savedName = save || (await getSong(file.name)) ? file.name : undefined;
    ui.forget.hidden = !savedName;
    clearLoop();
    fitKeyboard();
    ui.title.textContent = song.title;
    ui.title.hidden = false;
    ui.transport.hidden = false;
    ui.status.textContent = `${song.notes.length} notes · ${song.bpm} bpm`;
  } catch (err) {
    console.error(err);
    ui.status.textContent = `couldn't read that file (${(err as Error).message}). try a .musicxml, .mxl or .mid`;
  }
}

ui.file.addEventListener("change", () => {
  const f = ui.file.files?.[0];
  if (f) loadFile(f, true);
  ui.file.value = "";
});

ui.demo.addEventListener("change", async () => {
  const [kind, name] = ui.demo.value.split(/:(.*)/s);
  ui.demo.value = "";
  if (kind === "demo") {
    const res = await fetch(`${import.meta.env.BASE_URL}songs/${name}`);
    loadFile(new File([await res.blob()], name));
  } else if (kind === "mine") {
    const saved = await getSong(name);
    if (saved) loadFile(new File([saved.file], saved.name));
  }
});

async function refreshMine() {
  const songs = await listSongs().catch(() => []);
  ui.mine.replaceChildren(
    ...songs.map((s) => {
      const o = document.createElement("option");
      o.value = `mine:${s.name}`;
      o.textContent = s.title;
      return o;
    }),
  );
  ui.mine.hidden = songs.length === 0;
}
refreshMine();

ui.forget.addEventListener("click", async () => {
  if (!savedName) return;
  await forgetSong(savedName);
  savedName = undefined;
  ui.forget.hidden = true;
  refreshMine();
});

ui.swing.addEventListener("change", () => {
  player.setSwing(ui.swing.checked);
  ui.play.textContent = player.playing ? "❚❚" : "▶";
});

// drag a file anywhere onto the page
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files[0];
  if (f) loadFile(f, true);
});

// ---- transport controls ----
function togglePlay() {
  if (!song) return;
  unlockAudio();
  if (player.playing) {
    player.pause();
    ui.play.textContent = "▶";
  } else {
    player.play();
    ui.play.textContent = "❚❚";
  }
}
ui.play.addEventListener("click", togglePlay);
ui.restart.addEventListener("click", () => player.seek(loopFrom ?? 0));
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && !(e.target as HTMLElement).matches("input[type=text], input[type=checkbox], textarea")) {
    e.preventDefault();
    togglePlay();
  }
});

let scrubbing = false;
ui.seek.addEventListener("input", () => (scrubbing = true));
ui.seek.addEventListener("change", () => {
  scrubbing = false;
  player.seek((Number(ui.seek.value) / 1000) * player.length);
});

ui.speed.addEventListener("input", () => {
  const f = Number(ui.speed.value);
  player.setSpeed(f);
  ui.speedLabel.textContent = `${Math.round(f * 100)}%`;
});

for (const [btn, hand] of [[ui.rh, "right"], [ui.lh, "left"]] as const) {
  btn.addEventListener("click", () => {
    player.sound[hand] = !player.sound[hand];
    btn.setAttribute("aria-pressed", String(player.sound[hand]));
  });
}

let loopFrom: number | undefined;
let loopTo: number | undefined;
function applyLoop() {
  player.setLoop(loopFrom, loopTo);
  ui.loopA.classList.toggle("set", loopFrom !== undefined);
  ui.loopB.classList.toggle("set", loopTo !== undefined);
  ui.loopClear.disabled = loopFrom === undefined && loopTo === undefined;
}
function clearLoop() {
  loopFrom = loopTo = undefined;
  applyLoop();
}
ui.loopA.addEventListener("click", () => {
  loopFrom = player.position;
  if (loopTo !== undefined && loopTo <= loopFrom) loopTo = undefined;
  applyLoop();
});
ui.loopB.addEventListener("click", () => {
  loopTo = player.position;
  loopFrom ??= 0;
  if (loopTo <= loopFrom) loopTo = undefined;
  applyLoop();
});
ui.loopClear.addEventListener("click", clearLoop);

ui.showNames.addEventListener("change", () => ui.keyboard.classList.toggle("show-names", ui.showNames.checked));
ui.showHints.addEventListener("change", () => ui.keyboard.classList.toggle("show-hints", ui.showHints.checked));

// progress bar + time readout
const fmt = (beats: number) => {
  const s = Math.max(0, (beats * 60) / ((song?.bpm ?? 120) * Number(ui.speed.value)));
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};
(function tick() {
  if (song) {
    const pos = Math.min(player.position, player.length);
    if (!scrubbing) ui.seek.value = String(Math.round((pos / player.length) * 1000));
    ui.time.textContent = `${fmt(pos)} / ${fmt(player.length)}`;
  }
  requestAnimationFrame(tick);
})();

// first gesture anywhere unlocks audio
for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, () => unlockAudio(), { once: true });

samplesLoaded.then(() => {
  if (ui.status.textContent === "loading piano sounds…") ui.status.textContent = "";
});
