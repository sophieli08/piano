import "./style.css";
import { noteOff, noteOn, sampler, samplesLoaded, unlockAudio } from "./audio";
import { ComputerKeys } from "./computerKeys";
import { Keyboard } from "./keyboard";
import { type SavedSong, forgetSong, getSong, listSongs, saveSong } from "./library";
import { noteName } from "./noteNames";
import { parseMidi } from "./parse/midi";
import { PDF_READER_VERSION } from "./parse/pdf";
import { renderEdition } from "./parse/edition";
import { importPdf, isPdf } from "./parse/importPdf";
import { compareMidi } from "./parse/references";
import { Player } from "./player";
import { MicPractice } from "./practice";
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
interface ScoreCursor {
  goTo(index: number): void;
  dispose?(): void;
}
let sheetCursor: ScoreCursor | undefined;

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
  stopped: () => setPlaying(false),
});

const practiceButton = $<HTMLButtonElement>("practice");
const practice = new MicPractice(practiceButton, $("practice-feedback"), beat => player.seek(beat));
practiceButton.addEventListener("click", () => {
  if (practice.active) return practice.stop();
  if (!song) return;
  player.pause();
  setPlaying(false);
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
// Keys capture drags for glissandos. Provide a separate way to pan by octave.
const scroller = ui.keyboard.parentElement!;
const lower = $<HTMLButtonElement>("lower");
const higher = $<HTMLButtonElement>("higher");
const whites = [...ui.keyboard.querySelectorAll<HTMLElement>(".white")];
function updateRange() {
  const step = ui.keyboard.offsetWidth / whites.length;
  const left = Math.max(0, Math.min(scroller.scrollLeft, scroller.scrollWidth - scroller.clientWidth));
  const first = Math.round(left / step);
  const last = Math.round((left + scroller.clientWidth) / step) - 1;
  $("range").textContent = [first, last].map(i => noteName(Number(whites[i].dataset.midi))).join(" - ");
  lower.disabled = scroller.scrollLeft < 1;
  higher.disabled = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1;
}
function shiftKeyboard(direction: number) {
  scroller.scrollBy({ left: direction * 7 * ui.keyboard.offsetWidth / whites.length });
}
lower.onclick = () => shiftKeyboard(-1);
higher.onclick = () => shiftKeyboard(1);
scroller.addEventListener("scroll", updateRange);
new ResizeObserver(() => {
  lower.parentElement!.hidden = scroller.scrollWidth <= scroller.clientWidth;
  scroller.scrollTo({ left: (scroller.scrollWidth - scroller.clientWidth) / 2, behavior: "instant" });
  updateRange();
}).observe(scroller);

let savedName: string | undefined; // set when the current song is one of "your songs"
let currentLoad: AbortController | undefined;
function beginLoad() {
  currentLoad?.abort();
  currentLoad = new AbortController();
  pdfProgress.hidden = addMidi.hidden = useMidi.hidden = true;
  useMidi.onclick = null;
  referenceInput.onchange = null;
  return currentLoad;
}
const pdfProgress = $("pdf-progress");
const pdfMessage = $("pdf-message");
const cancelPdf = $("cancel-pdf");
const addMidi = $("add-midi");
const useMidi = $("use-midi");
const referenceInput = $<HTMLInputElement>("reference");
function offerMidi(file: File) {
  useMidi.hidden = false;
  useMidi.onclick = () => void loadFile(file);
}
addMidi.onclick = () => referenceInput.click();

function enableComparison(score: Song, record: SavedSong | undefined, signal: AbortSignal) {
  addMidi.hidden = false;
  addMidi.textContent = record?.reference ? "change MIDI" : "add MIDI";
  referenceInput.onchange = async () => {
    const chosen = referenceInput.files?.[0];
    referenceInput.value = "";
    if (!chosen || signal.aborted) return;
    useMidi.hidden = true;
    try {
      const result = await compareMidi(score, [], chosen, signal);
      if (!result || signal.aborted) return;
      pdfMessage.textContent = chosen.name + " · " + result.message;
      addMidi.textContent = "change MIDI";
      if (!result.agrees) offerMidi(chosen);
      if (record && savedName) {
        const bytes = await chosen.arrayBuffer();
        if (signal.aborted || !savedName) return;
        record.reference = { name: chosen.name, file: bytes };
        await saveSong(record).catch(() => {
          if (!signal.aborted) pdfMessage.textContent += " · couldn’t save pairing";
        });
      }
    } catch {
      if (!signal.aborted) pdfMessage.textContent = "couldn’t read that MIDI · try another file";
    }
  };
}

function seekPrinted(beats: number[]) {
  const position = player.position;
  const beat = beats.filter(b => b <= position + 1e-6).at(-1) ?? beats[0];
  practice.stop();
  if (loopFrom !== undefined && loopTo !== undefined && (beat < loopFrom || beat >= loopTo)) clearLoop();
  player.seek(beat);
}

cancelPdf.addEventListener("click", () => {
  currentLoad?.abort();
  pdfProgress.hidden = true;
  ui.status.textContent = "PDF import canceled";
});

/** Load a file. Uploads (`save`) are also remembered under "your songs". */
async function loadFile(file: File, options: { reference?: File; save?: boolean; saved?: SavedSong; request?: AbortController } = {}) {
  const { save, saved, request = beginLoad() } = options;
  const libraryName = saved?.name ?? file.name;
  const pdfUpload = isPdf(file) || !!saved?.pdfHash || /\.pdf$/i.test(libraryName);
  practice.stop();
  pdfProgress.hidden = !pdfUpload;
  if (pdfUpload && options.reference) offerMidi(options.reference);
  cancelPdf.hidden = false;
  ui.status.textContent = `reading ${file.name}…`;
  let scoreContainer: HTMLDivElement | undefined;
  let nextCursor: ScoreCursor | undefined;
  try {
    player.stop();
    const pdf = pdfUpload ? await importPdf(file, saved, options.reference, request.signal,
      message => { pdfMessage.textContent = message; }) : undefined;
    request.signal.throwIfAborted();
    const playable = pdf?.playable ?? file;
    let nextSong: Song;
    if (pdf?.edition) {
      ui.sheet.hidden = false;
      scoreContainer = document.createElement("div");
      ui.sheet.append(scoreContainer);
      const result = renderEdition(pdf.edition.pages, pdf.edition.midi, scoreContainer, ui.sheet, seekPrinted);
      nextSong = result.song;
      nextCursor = result.cursor;
    } else if (/\.midi?$/i.test(playable.name)) {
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
      nextCursor = new SheetCursor(ui.sheet, result.osmd, result.noteBeats, seekPrinted);
    }
    request.signal.throwIfAborted();
    if (!nextSong.notes.length) throw new Error("no notes found");
    let name = saved?.name;
    let reference = pdf?.reference;
    let checkMessage = "";
    let alternative: File | undefined;
    if (pdf?.edition) {
      checkMessage = "original PDF · matching MIDI from mfiles";
    } else if (pdf) {
      nextSong.title = libraryName.replace(/\.pdf$/i, "");
      pdfMessage.textContent = "comparing notes with MIDI…";
      try {
        const result = await compareMidi(nextSong, pdf.library, reference, request.signal);
        if (result) {
          checkMessage = result.file.name + " · " + result.message;
          if (result.agrees) reference = result.file;
          else alternative = result.file;
        } else {
          checkMessage = "no matching MIDI found · playback unverified";
        }
      } catch {
        reference = undefined;
        checkMessage = "couldn’t read that MIDI · playback unverified";
      }
      if (pdf.reader === "optical") checkMessage = "read from images · " + checkMessage;
      if (saved && saved.pdfVersion !== PDF_READER_VERSION)
        checkMessage += " · upload the original PDF to update this score";
    }
    request.signal.throwIfAborted();
    let record = saved;
    if (save) {
      const bytes = await playable.arrayBuffer();
      request.signal.throwIfAborted();
      try {
        record = {
          name: libraryName, title: nextSong.title, file: bytes, playbackName: playable.name,
          pdfHash: pdf?.hash, pdfReader: pdf?.reader, pdfVersion: pdf ? PDF_READER_VERSION : undefined,
          reference: reference && { name: reference.name, file: await reference.arrayBuffer() },
          added: Date.now(),
        };
        request.signal.throwIfAborted();
        await saveSong(record);
        name = libraryName;
        await refreshMine();
      } catch {
        // The score can still play if storage is blocked or full.
        name = undefined;
      }
    }
    request.signal.throwIfAborted();
    practice.stop();
    sheetCursor?.dispose?.();
    ui.sheet.replaceChildren(...(scoreContainer ? [scoreContainer] : []));
    ui.sheet.hidden = !scoreContainer;
    scoreContainer = undefined;
    sheetCursor = nextCursor;
    song = nextSong;
    ui.swing.checked = !!song.swing;
    player.load(song, ui.swing.checked);
    savedName = name;
    ui.forget.hidden = !savedName;
    clearLoop();
    fitKeyboard();
    ui.title.textContent = song.title;
    ui.title.hidden = false;
    ui.transport.hidden = false;
    document.querySelector<HTMLElement>(".hands")!.hidden = false;
    ui.sheet.scrollTo(0, 0);
    ui.status.textContent = `${song.notes.length} notes · ${song.bpm} bpm`;
    if (save && !name) ui.status.textContent += " · couldn’t save in this browser";
    if (pdf) {
      pdfMessage.textContent = checkMessage;
      pdfProgress.hidden = false;
      cancelPdf.hidden = useMidi.hidden = true;
      if (alternative) offerMidi(alternative);
      if (pdf.edition) nextCursor?.goTo(0);
      else enableComparison(nextSong, record, request.signal);
    }
  } catch (err) {
    if (request.signal.aborted) return;
    console.error(err);
    const reason = err instanceof Error ? err.message : String(err);
    ui.status.textContent = `couldn't read ${file.name} (${reason})`;
    if (pdfUpload) {
      pdfMessage.textContent = ui.status.textContent;
      cancelPdf.hidden = true;
    }
  } finally {
    if (scoreContainer) nextCursor?.dispose?.();
    scoreContainer?.remove();
    if (ui.sheet.childElementCount === 0) ui.sheet.hidden = true;
    if (currentLoad === request && !cancelPdf.hidden) pdfProgress.hidden = true;
  }
}

function upload(files: FileList | null | undefined) {
  if (!files?.length) return;
  const items = Array.from(files);
  const pdf = items.find(isPdf);
  const reference = items.find(f => /\.midi?$/i.test(f.name));
  if (items.length === 1) void loadFile(items[0], { save: true });
  else if (items.length === 2 && pdf && reference && pdf !== reference)
    void loadFile(pdf, { save: true, reference });
  else ui.status.textContent = "choose one score, or a PDF together with its MIDI";
}

ui.file.addEventListener("change", () => {
  upload(ui.file.files);
  ui.file.value = "";
});

const songTrigger = ui.songs.querySelector("summary")!;
function dismissSongs() {
  ui.songs.open = false;
  songTrigger.focus({ preventScroll: true });
}

async function openSong({ demo, saved }: DOMStringMap) {
  const request = beginLoad();
  try {
    if (demo) {
      const res = await fetch(`${import.meta.env.BASE_URL}songs/${demo}`, { signal: request.signal });
      if (!res.ok) throw new Error("demo unavailable");
      const file = new File([await res.blob()], demo);
      request.signal.throwIfAborted();
      await loadFile(file, { request });
    } else if (saved) {
      const song = await getSong(saved);
      request.signal.throwIfAborted();
      if (!song) throw new Error("saved song unavailable");
      await loadFile(new File([song.file], song.playbackName ?? song.name), { saved: song, request });
    }
  } catch {
    if (!request.signal.aborted) ui.status.textContent = "couldn’t open that song. try choosing it again.";
  }
}

ui.songs.addEventListener("click", (event) => {
  const choice = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!choice) return;
  dismissSongs();
  void openSong(choice.dataset);
});

function dismissOutsideMenus(event: Event) {
  document.querySelectorAll<HTMLDetailsElement>("details[open]").forEach(menu => {
    if (!menu.contains(event.target as Node)) menu.open = false;
  });
}
document.addEventListener("pointerdown", dismissOutsideMenus);
document.addEventListener("focusin", dismissOutsideMenus);
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const menu = document.querySelector<HTMLDetailsElement>("details[open]");
  if (!menu) return;
  menu.open = false;
  menu.querySelector("summary")?.focus({ preventScroll: true });
});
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
  setPlaying(player.playing);
});

// drag a file anywhere onto the page
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  upload(e.dataTransfer?.files);
});

// ---- transport controls ----
function setPlaying(playing: boolean) {
  ui.play.setAttribute("aria-label", playing ? "pause" : "play");
}

function togglePlay() {
  if (!song) return;
  practice.stop();
  unlockAudio();
  if (player.playing) {
    player.pause();
    setPlaying(false);
  } else {
    player.play();
    setPlaying(true);
  }
}
ui.play.addEventListener("click", togglePlay);
ui.restart.addEventListener("click", () => { practice.stop(); player.seek(loopFrom ?? 0); });
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && !(e.target as HTMLElement).matches("input:not([type=range]), textarea, summary, button:not(#play)")) {
    e.preventDefault();
    togglePlay();
  }
});

function paintRange(control: HTMLInputElement) {
  const value = (control.valueAsNumber - Number(control.min)) / (Number(control.max) - Number(control.min));
  control.style.setProperty("--fill", `${value * 100}%`);
}
paintRange(ui.speed);
let scrubbing = false;
ui.seek.addEventListener("input", () => { practice.stop(); scrubbing = true; paintRange(ui.seek); });
ui.seek.addEventListener("change", () => {
  scrubbing = false;
  player.seek((Number(ui.seek.value) / 1000) * player.length);
});

ui.speed.addEventListener("input", () => {
  const f = Number(ui.speed.value);
  player.setSpeed(f);
  paintRange(ui.speed);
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
    const progress = Math.round((pos / player.length) * 1000);
    if (Number.isFinite(progress) && !scrubbing && ui.seek.valueAsNumber !== progress) {
      ui.seek.valueAsNumber = progress;
      paintRange(ui.seek);
    }
    const time = `${fmt(scrubbing ? ui.seek.valueAsNumber / 1000 * player.length : pos)} / ${fmt(player.length)}`;
    if (ui.time.textContent !== time) ui.time.textContent = time;
  }
  requestAnimationFrame(tick);
})();

// first gesture anywhere unlocks audio
for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, () => unlockAudio(), { once: true });

samplesLoaded.then(() => {
  if (ui.status.textContent === "loading piano sounds…") ui.status.textContent = "";
});

// Start with a readable score. Audio waits for a user gesture.
void openSong({ demo: "mia-and-sebastians-theme.musicxml" });
