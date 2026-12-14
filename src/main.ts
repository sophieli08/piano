import "./style.css";
import { noteOff, noteOn, sampler, samplesLoaded, unlockAudio } from "./audio";
import { ComputerKeys } from "./computerKeys";
import { Keyboard } from "./keyboard";
import { type SavedSong, forgetSong, getSong, listSongs, saveSong } from "./library";
import { noteName } from "./noteNames";
import { parseMidi } from "./parse/midi";
import { PDF_READER_VERSION, recognizePdf } from "./parse/pdf";
import { Player } from "./player";
import { MicPractice } from "./practice";
import type { SheetCursor } from "./sheet";
import type { Hand, Song } from "./types";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  file: $<HTMLInputElement>("file"),
  songs: $<HTMLDetailsElement>("songs"),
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
  if (practice.active) return;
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

const practiceButton = $<HTMLButtonElement>("practice");
const practice = new MicPractice(practiceButton, $("practice-feedback"), beat => player.seek(beat));
practiceButton.addEventListener("click", () => {
  if (practice.active) return practice.stop();
  if (!song) return;
  player.pause();
  ui.play.textContent = "▶";
  const notes = song.notes.filter(note => player.sound[note.hand]);
  void practice.start(notes, player.position >= song.length ? 0 : player.position);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && practice.active) practice.stop();
});
window.addEventListener("pagehide", () => practice.stop());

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
let currentLoad: AbortController | undefined;
const pdfProgress = $("pdf-progress");
const pdfMessage = $("pdf-message");
const cancelPdf = $("cancel-pdf");
cancelPdf.addEventListener("click", () => {
  currentLoad?.abort();
  pdfProgress.hidden = true;
  ui.status.textContent = "PDF import canceled";
});

/** Load a file. Uploads (`save`) are also remembered under "your songs". */
async function loadFile(file: File, save = false, libraryName = file.name, pdfReader?: SavedSong["pdfReader"]) {
  practice.stop();
  currentLoad?.abort();
  const request = new AbortController();
  currentLoad = request;
  const isPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
  pdfProgress.hidden = !isPdf;
  cancelPdf.hidden = false;
  unlockAudio();
  ui.status.textContent = `reading ${file.name}…`;
  let scoreContainer: HTMLDivElement | undefined;
  try {
    player.stop();
    let playable = file;
    let pdfHash: string | undefined;
    if (isPdf) {
      pdfMessage.textContent = "checking saved scores…";
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      pdfHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      const cached = await getSong(libraryName);
      request.signal.throwIfAborted();
      if (cached?.pdfHash === pdfHash && cached.pdfVersion === PDF_READER_VERSION && cached.playbackName && cached.pdfReader) {
        pdfReader = cached.pdfReader;
        playable = new File([cached.file], cached.playbackName);
      } else {
        const result = await recognizePdf(file, request.signal, (message) => { pdfMessage.textContent = message; });
        playable = result.playable;
        pdfReader = result.optical ? "optical" : "engraved";
      }
    }
    let nextSong: Song;
    let nextCursor: SheetCursor | undefined;
    if (/\.midi?$/i.test(playable.name)) {
      nextSong = await parseMidi(playable);
    } else {
      // OSMD is ~1.3 MB, so it's only fetched once someone opens sheet music.
      const [{ parseMusicXml }, { SheetCursor }] = await Promise.all([import("./parse/musicxml"), import("./sheet")]);
      request.signal.throwIfAborted();
      ui.sheet.hidden = false;
      scoreContainer = document.createElement("div");
      ui.sheet.append(scoreContainer);
      const result = await parseMusicXml(playable, scoreContainer);
      nextSong = result.song;
      nextCursor = new SheetCursor(result.osmd, result.noteBeats, (beats) => {
        // On a repeated passage, return to the most recent pass.
        const position = player.position;
        const beat = beats.filter(b => b <= position + 1e-6).at(-1) ?? beats[0];
        practice.stop();
        if (loopFrom !== undefined && loopTo !== undefined && (beat < loopFrom || beat >= loopTo)) clearLoop();
        player.seek(beat);
      });
    }
    request.signal.throwIfAborted();
    if (!nextSong.notes.length) throw new Error("no notes found");
    const name = save || (await getSong(libraryName)) ? libraryName : undefined;
    request.signal.throwIfAborted();
    if (isPdf || /\.pdf$/i.test(libraryName)) nextSong.title = libraryName.replace(/\.pdf$/i, "");
    if (save) {
      await saveSong({
        name: libraryName, title: nextSong.title, file: playable, playbackName: playable.name,
        pdfHash, pdfReader, pdfVersion: isPdf ? PDF_READER_VERSION : undefined, added: Date.now(),
      });
      await refreshMine();
    }
    request.signal.throwIfAborted();
    practice.stop();
    ui.sheet.replaceChildren(...(scoreContainer ? [scoreContainer] : []));
    ui.sheet.hidden = !scoreContainer;
    scoreContainer = undefined;
    sheetCursor = nextCursor;
    song = nextSong;
    ui.swing.checked = !!song.swing;
    player.setSwing(ui.swing.checked);
    player.load(song);
    savedName = name;
    ui.forget.hidden = !savedName;
    clearLoop();
    fitKeyboard();
    ui.title.textContent = song.title;
    ui.title.hidden = false;
    ui.transport.hidden = false;
    ui.status.textContent = `${song.notes.length} notes · ${song.bpm} bpm`;
    if (/\.pdf$/i.test(libraryName) && pdfReader !== "engraved") {
      pdfMessage.textContent = pdfReader === "optical"
        ? "read from images - check the notes against the PDF before practicing."
        : "saved with the old reader - upload the original PDF again to update this score.";
      pdfProgress.hidden = false;
      cancelPdf.hidden = true;
    }
  } catch (err) {
    if (request.signal.aborted) return;
    console.error(err);
    const reason = err instanceof Error ? err.message : String(err);
    ui.status.textContent = `couldn't read ${file.name} (${reason})`;
    if (isPdf) {
      pdfMessage.textContent = ui.status.textContent;
      cancelPdf.hidden = true;
    }
  } finally {
    scoreContainer?.remove();
    if (ui.sheet.childElementCount === 0) ui.sheet.hidden = true;
    if (currentLoad === request && !cancelPdf.hidden) pdfProgress.hidden = true;
  }
}

ui.file.addEventListener("change", () => {
  const f = ui.file.files?.[0];
  if (f) loadFile(f, true);
  ui.file.value = "";
});

const songTrigger = ui.songs.querySelector("summary")!;
function dismissSongs() {
  ui.songs.open = false;
  songTrigger.focus({ preventScroll: true });
}

ui.songs.addEventListener("click", async (event) => {
  const choice = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!choice) return;
  dismissSongs();
  const { demo, saved } = choice.dataset;
  try {
    if (demo) {
      const res = await fetch(`${import.meta.env.BASE_URL}songs/${demo}`);
      if (!res.ok) throw new Error("demo unavailable");
      await loadFile(new File([await res.blob()], demo));
    } else if (saved) {
      const song = await getSong(saved);
      if (!song) throw new Error("saved song unavailable");
      const reader = song.pdfVersion === PDF_READER_VERSION ? song.pdfReader : undefined;
      await loadFile(new File([song.file], song.playbackName ?? song.name), false, song.name, reader);
    }
  } catch {
    ui.status.textContent = "couldn't open that song. try choosing it again.";
  }
});

function dismissOutsideSongs(event: Event) {
  if (!ui.songs.contains(event.target as Node)) ui.songs.open = false;
}
document.addEventListener("pointerdown", dismissOutsideSongs);
document.addEventListener("focusin", dismissOutsideSongs);
ui.songs.addEventListener("keydown", (event) => {
  if (ui.songs.open || event.key === " ") event.stopPropagation();
  if (event.key === "Escape" && ui.songs.open) dismissSongs();
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  ui.songs.open = true;
  const choices = [...ui.songs.querySelectorAll("button")];
  const index = choices.indexOf(document.activeElement as HTMLButtonElement);
  const next = event.key === "ArrowDown" ? (index + 1) % choices.length : Math.max(0, index) - 1;
  choices.at(next)?.focus();
});

async function refreshMine() {
  const songs = await listSongs().catch(() => []);
  ui.mine.replaceChildren(
    ...songs.map((s) => {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.dataset.saved = s.name;
      choice.textContent = s.title;
      return choice;
    }),
  );
  $("saved-songs").hidden = songs.length === 0;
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
  practice.stop();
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
ui.restart.addEventListener("click", () => { practice.stop(); player.seek(loopFrom ?? 0); });
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && !(e.target as HTMLElement).matches("input[type=text], input[type=checkbox], textarea, #practice")) {
    e.preventDefault();
    togglePlay();
  }
});

let scrubbing = false;
ui.seek.addEventListener("input", () => { practice.stop(); scrubbing = true; });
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
    practice.stop();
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
