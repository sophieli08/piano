import "./style.css";
import { noteOff, noteOn, sampler, samplesLoaded, unlockAudio } from "./audio";
import { ComputerKeys } from "./computerKeys";
import { Keyboard } from "./keyboard";
import { type SavedSong, forgetSong, getSong, listSongs, saveSong } from "./library";
import { noteName } from "./noteNames";
import { finder } from "./finder";
import { downloadPiece, scanHint, type Piece } from "./search";
import { PDF_READER_VERSION } from "./parse/pdf";
import { sharedList, sharedFile, unlockPublishing, publish, removeShared } from "./shared";
import { renderEdition, pdfHash, publisherScore } from "./parse/edition";
import { importPdf, isPdf } from "./parse/importPdf";
import { checkMidi, compareMidi, describeMatch, savedReference } from "./parse/references";
import { Player } from "./player";
import { SheetCursor } from "./sheet";
import { Practice } from "./practice";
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
  if (practice.listening) return;
  unlockAudio();
  keyboard.press(midi, "you");
  noteOn(midi);
  practice.press(midi);
}
function userUp(midi: number) {
  keyboard.release(midi, "you");
  noteOff(midi);
}

const keys = new ComputerKeys(userDown, userUp, midi => {
  fitKeyboard();
  reveal(midi);
  practice.refresh();
});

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

const practiceButton = $("practice");
const lessonMenu = practiceButton.closest("details")!;
const practice = new Practice(practiceButton, $("practice-feedback"), beat => player.seek(beat), notes => {
  for (const key of ui.keyboard.querySelectorAll<HTMLElement>("[data-target]")) delete key.dataset.target;
  for (const [midi, hand] of notes) {
    const key = pianoKey(midi);
    if (key) key.dataset.target = hand;
  }
  if (notes.size) reveal(Math.min(...notes.keys()));
}, () => keys.hints());

practiceButton.addEventListener("click", event => {
  if (practice.active) {
    event.preventDefault();
    practice.stop();
  }
});
function learn(mode: "keys" | "mic") {
  if (!song) return;
  lessonMenu.open = false;
  player.pause();
  setPlaying(false);
  const hand = lessonMenu.querySelector<HTMLInputElement>("input:checked")!.value as Hand | "both";
  void practice.start(song.notes, player.position >= song.length ? 0 : player.position, hand, mode);
}
$("practice-keys").addEventListener("click", () => learn("keys"));
$("practice-mic").addEventListener("click", () => learn("mic"));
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
  ui.now.innerHTML = [l && `<span class="left">${l}</span>`, r && `<span class="right">${r}</span>`].filter(Boolean).join("  /  ");
}

const scroller = ui.keyboard.parentElement!;
const pianoKey = (midi: number) => ui.keyboard.querySelector<HTMLElement>('[data-midi="' + midi + '"]');
function reveal(midi: number) {
  const key = pianoKey(midi);
  if (!key) return;
  const x = key.offsetLeft;
  if (x < scroller.scrollLeft || x + key.offsetWidth > scroller.scrollLeft + scroller.clientWidth) {
    scroller.scrollTo({ left: x - scroller.clientWidth / 2, behavior: "instant" });
  }
}

const base = $<HTMLInputElement>("base");
const mapping = base.closest("details")!;
const baseDown = $<HTMLButtonElement>("base-down");
const baseUp = $<HTMLButtonElement>("base-up");
function fitKeyboard() {
  keyboard.setHints(keys.hints());
  const name = noteName(keys.octaveBase);
  ui.octave.textContent = name;
  $("base-label").textContent = name;
  base.valueAsNumber = keys.octaveBase;
  base.setAttribute("aria-valuetext", name);
  baseDown.disabled = base.value === base.min;
  baseUp.disabled = base.value === base.max;
  paintRange(base);
}
fitKeyboard();
base.addEventListener("input", () => keys.setBase(base.valueAsNumber));
baseDown.addEventListener("click", () => keys.setBase(keys.octaveBase - 1));
baseUp.addEventListener("click", () => keys.setBase(keys.octaveBase + 1));
$("base-reset").addEventListener("click", () => keys.setBase(60));
ui.keyboard.addEventListener("pointerdown", event => {
  if (!mapping.open) return;
  const key = (event.target as HTMLElement).closest<HTMLElement>(".key");
  if (!key) return;
  event.stopImmediatePropagation();
  event.preventDefault();
  mapping.open = false;
  keys.setBase(Number(key.dataset.midi));
}, true);

// Keys capture drags for glissandos. Provide a separate way to pan by octave.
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

let publisher = false;
let currentRecord: SavedSong | undefined;
let sharedId: string | undefined;
let canShare = false;
const editor = $<HTMLDialogElement>("song-editor");
const newTitle = $<HTMLInputElement>("new-title");
const reviewed = $<HTMLInputElement>("checked");
const confirmEdit = $<HTMLButtonElement>("confirm");

function updateActions() {
  ui.forget.hidden = $("rename").hidden = !currentRecord;
  $("share").hidden = !publisher || !currentRecord || currentRecord.pdfHash === pdfHash;
  $("unshare").hidden = !publisher || !sharedId;
}

async function refreshShared() {
  const result = await sharedList();
  publisher = result.publisher;
  const focused = document.activeElement instanceof HTMLButtonElement ? document.activeElement.dataset.shared : undefined;
  $("shared").replaceChildren(...result.songs.sort((a,b) => a.title.localeCompare(b.title)).map(s => {
    const choice = document.createElement("button");
    choice.type = "button";
    choice.dataset.shared = s.id;
    choice.textContent = s.title;
    return choice;
  }));
  if (focused) [...$("shared").querySelectorAll("button")].find(b => b.dataset.shared === focused)?.focus();
  $("shared-songs").hidden = !result.songs.length;
  updateActions();
}

async function activate(file: File) {
  try {
    await unlockPublishing(file);
    await refreshShared();
    ui.status.textContent = publisher ? "publisher enabled / choose a saved song to share" : "enable cookies to publish";
  } catch {
    ui.status.textContent = "couldn’t enable sharing / check your publisher key";
  }
}

function editSong(action: "rename" | "share" | "unpublish") {
  const record = currentRecord, id = sharedId;
  const sharing = action === "share";
  const blocked = sharing && !canShare;
  $("edit-heading").textContent = action === "rename" ? "rename song" :
    (sharing ? "share " : "unpublish ") + song?.title + "?";
  newTitle.hidden = newTitle.disabled = action !== "rename";
  newTitle.value = (record?.title ?? "").slice(0,90);
  reviewed.checked = false;
  $("review").hidden = reviewed.disabled = !sharing || blocked;
  reviewed.required = sharing && !blocked;
  $("edit-message").textContent = blocked ? "this transcription needs a confirmed match before it can be shared." :
    sharing ? "everyone will be able to open this score." + (record?.pdfHash ? " your original PDF stays in this browser." : "") :
    action === "unpublish" ? "this removes the shared copy for everyone." : "";
  confirmEdit.hidden = blocked;
  confirmEdit.disabled = false;
  confirmEdit.textContent = action === "rename" ? "save" : sharing ? "share with everyone" : action;
  $("edit-form").onsubmit = async event => {
    event.preventDefault();
    if (blocked || confirmEdit.disabled || currentRecord !== record || sharedId !== id) return;
    confirmEdit.disabled = true;
    try {
      if (action === "rename" && record) {
        const title = newTitle.value.trim();
        if (!title) throw new Error("enter a song title");
        await saveSong({ ...record, title });
        record.title = title;
        if (song && currentRecord === record) ui.title.textContent = song.title = title;
        await refreshMine();
      } else if (sharing && record && reviewed.checked && canShare) {
        await publish(record);
        await refreshShared();
        ui.status.textContent = "added to shared songs";
      } else if (action === "unpublish" && id) {
        await removeShared(id);
        sharedId = undefined;
        await refreshShared();
        ui.status.textContent = "removed from shared songs";
      }
      editor.close();
    } catch (e) {
      $("edit-message").textContent = e instanceof Error ? e.message : "couldn’t save changes";
    } finally {
      confirmEdit.disabled = false;
    }
  };
  editor.showModal();
  if (!newTitle.hidden) newTitle.select();
}
$("rename").onclick = () => editSong("rename");
$("share").onclick = () => editSong("share");
$("unshare").onclick = () => editSong("unpublish");
$("dismiss").onclick = () => editor.close();
void refreshShared().catch(() => {}); // local songs still work offline
ui.songs.addEventListener("toggle", () => {
  if (ui.songs.open) void refreshShared().catch(() => {});
});

let currentLoad: AbortController | undefined;
function beginLoad() {
  currentLoad?.abort();
  currentLoad = new AbortController();
  pdfProgress.hidden = addMidi.hidden = useMidi.hidden = midiSource.hidden = difference.hidden = true;
  findEdition.hidden = true;
  useMidi.onclick = null;
  referenceInput.onchange = null;
  return currentLoad;
}
const findEdition = $("find-edition");
const source = $<HTMLAnchorElement>("edition-source");
const pdfProgress = $("pdf-progress");
const pdfMessage = $("pdf-message");
const midiSource = $<HTMLAnchorElement>("midi-source");
const cancelPdf = $("cancel-pdf");
const addMidi = $("add-midi");
const useMidi = $("use-midi");
const difference = $("difference");
const referenceInput = $<HTMLInputElement>("reference");
function offerMidi(file: File, beat?: number) {
  difference.hidden = beat === undefined;
  difference.onclick = () => {
    if (beat === undefined || !song) return;
    player.pause();
    setPlaying(false);
    seekPrinted([Math.min(beat, song.length)]);
  };
  useMidi.hidden = false;
  useMidi.onclick = () => void loadFile(file);
}
addMidi.onclick = () => referenceInput.click();

function enableComparison(score: Song, record: SavedSong | undefined, signal: AbortSignal) {
  addMidi.hidden = false;
  addMidi.textContent = record?.reference ? "change MIDI" : "choose MIDI manually";
  referenceInput.onchange = async () => {
    const chosen = referenceInput.files?.[0];
    referenceInput.value = "";
    if (!chosen || signal.aborted) return;
    useMidi.hidden = midiSource.hidden = difference.hidden = true;
    canShare = false;
    try {
      const result = await checkMidi(score, chosen);
      if (!result || signal.aborted) return;
      pdfMessage.textContent = describeMatch(score, result);
      addMidi.textContent = "change MIDI";
      if (!result.agrees) offerMidi(chosen, result.firstDifference);
      canShare = !record?.pdfHash || result.agrees;
      if (record && currentRecord === record) {
        const bytes = await chosen.arrayBuffer();
        if (signal.aborted || currentRecord !== record) return;
        record.reference = { name: chosen.name, file: bytes };
        await saveSong(record).catch(() => {
          if (!signal.aborted) pdfMessage.textContent += " / couldn’t save pairing";
        });
      }
    } catch {
      if (!signal.aborted) pdfMessage.textContent = "couldn’t read that MIDI / try another file";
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
async function loadFile(file: File, options: {
  catalog?: { piece: Piece; page: string; audio?: File };
  title?: string; shared?: string; reference?: File; save?: boolean; saved?: SavedSong; request?: AbortController;
} = {}) {
  const { save, saved, request = beginLoad() } = options;
  const catalog = options.catalog;
  let format = "sheet playback";
  let isMidi = false;
  const libraryName = saved?.name ?? file.name;
  const pdfUpload = isPdf(file) || !!saved?.pdfHash || /\.pdf$/i.test(libraryName);
  practice.stop();
  pdfProgress.hidden = !pdfUpload;
  if (pdfUpload && options.reference) offerMidi(options.reference);
  cancelPdf.hidden = false;
  if (!stand.inert) ui.status.textContent = `reading ${file.name}…`;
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
    } else {
      const { renderScore } = await import("./parse/musicxml");
      request.signal.throwIfAborted();
      ui.sheet.hidden = false;
      scoreContainer = document.createElement("div");
      ui.sheet.append(scoreContainer);
      const { result, song, toTime, generated } = await renderScore(playable, scoreContainer, request.signal, catalog?.audio);
      nextSong = song;
      isMidi = generated || !result;
      if (result) {
        if (toTime) format = generated ? "sheet estimated from MIDI" : "MIDI playback";
        nextCursor = new SheetCursor(ui.sheet, result.osmd, result.noteBeats,
          beats => seekPrinted(toTime ? beats.map(toTime) : beats));
      } else {
        format = "MIDI / sheet unavailable";
        scoreContainer.remove();
        scoreContainer = undefined;
      }
    }
    request.signal.throwIfAborted();
    if (!nextSong.notes.length) throw new Error("no notes found");
    const checkUpload = !isMidi && !pdf?.edition && (pdfUpload || (!!nextCursor && !!(save || saved)));
    const reference = pdf?.reference ?? savedReference(saved);
    if (pdf && !pdf.edition) nextSong.title = libraryName.replace(/\.pdf$/i, "");
    const previous = pdf?.library.find(s => s.pdfHash === pdf.hash && s.name === libraryName);
    nextSong.title = options.title ?? saved?.title ?? previous?.title ?? nextSong.title;
    let record = saved;
    if (save) {
      const bytes = await playable.arrayBuffer();
      request.signal.throwIfAborted();
      try {
        record = {
          name: libraryName, title: nextSong.title, file: bytes, playbackName: playable.name,
          pdfHash: pdf?.hash, pdfTitle: pdf?.title, pdfReader: pdf?.reader, pdfVersion: pdf ? PDF_READER_VERSION : undefined,
          reference: reference && { name: reference.name, file: await reference.arrayBuffer() },
          added: Date.now(),
        };
        request.signal.throwIfAborted();
        await saveSong(record);
        await refreshMine();
      } catch {
        // The score can still play if storage is blocked or full.
        record = undefined;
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
    currentRecord = record;
    sharedId = options.shared;
    canShare = !pdfUpload || !!pdf?.edition;
    updateActions();
    clearLoop();
    fitKeyboard();
    ui.title.textContent = song.title;
    ui.title.hidden = false;
    ui.transport.hidden = false;
    document.querySelector<HTMLElement>(".hands")!.hidden = false;
    ui.sheet.scrollTo(0, 0);
    ui.status.textContent = `${song.notes.length} notes / ${song.bpm} bpm`;
    if (isMidi) ui.status.textContent += " / " + format;
    const currentUrl = new URL(location.href);
    if (catalog && libraryFinder.byId(catalog.piece.id)) currentUrl.searchParams.set("piece", catalog.piece.id);
    else currentUrl.searchParams.delete("piece");
    if (currentUrl.href !== location.href) history.replaceState(history.state, "", currentUrl);
    source.hidden = !catalog;
    if (catalog) {
      source.href = catalog.page;
      source.textContent = catalog.piece.source + " ↗";
      ui.status.textContent = [catalog.piece.composer, format, song.notes.length + " notes"].filter(Boolean).join(" / ");
    }
    if (save && !record) ui.status.textContent += " / couldn’t save in this browser";
    if (pdf?.edition) {
      pdfMessage.textContent = "original PDF / matching MIDI from mfiles";
      pdfProgress.hidden = false;
      cancelPdf.hidden = useMidi.hidden = true;
      nextCursor?.goTo(0);
    } else if (checkUpload) {
      // Make the sheet usable immediately. Late results may only affect the
      // same song, never a newer import or a forgotten browser entry.
      pdfProgress.hidden = false;
      cancelPdf.hidden = useMidi.hidden = true;
      pdfMessage.textContent = "checking free MIDI libraries…";
      const hints = [libraryName, pdf?.title ?? ""];
      const library = pdf?.library ?? await listSongs().catch(() => []);
      if (request.signal.aborted) return;
      const { match, unavailable } = await compareMidi(nextSong, library, reference, request.signal, hints);
      if (request.signal.aborted) return;
      canShare = !pdfUpload || !!match?.agrees;
      let message = match ? describeMatch(nextSong, match) :
        (unavailable ? "search incomplete" : "no matching MIDI found") + " / playback unverified";
      if (pdf?.reader === "optical") message = "read from images / " + message;
      if (saved?.pdfHash && saved.pdfVersion !== PDF_READER_VERSION)
        message += " / upload the original PDF to update this score";
      pdfMessage.textContent = message;
      if (match?.source && match.href) {
        midiSource.href = match.href;
        midiSource.textContent = match.source + " ↗";
        midiSource.hidden = false;
      } else if (match?.source) pdfMessage.textContent += " / " + match.source;
      if (match && !match.agrees) offerMidi(match.file, match.firstDifference);
      if (match?.agrees && record && currentRecord === record) {
        const bytes = await match.file.arrayBuffer();
        if (request.signal.aborted || currentRecord !== record) return;
        record.reference = { name: match.file.name, file: bytes, source: match.source, href: match.href };
        await saveSong(record).catch(() => {
          if (!request.signal.aborted) pdfMessage.textContent += " / couldn’t save pairing";
        });
      }
      if (!request.signal.aborted) enableComparison(nextSong, record, request.signal);
    }
  } catch (err) {
    if (request.signal.aborted) return;
    console.error(err);
    const reason = err instanceof Error ? err.message : String(err);
    ui.status.textContent = `couldn't read ${file.name} (${reason})`;
    if (pdfUpload) {
      ui.status.textContent = "";
      pdfMessage.textContent = /insufficient memory|allocat|outofmemory|scan too large|memory access/i.test(reason)
        ? "this scan is too large to read here." : "couldn’t read this PDF / " + reason;
      findEdition.hidden = false;
      findEdition.onclick = () => libraryFinder.suggest(scanHint(file.name));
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
  if (items.length === 1 && /\.pianokey$/i.test(items[0].name)) void activate(items[0]);
  else if (items.length === 1) void loadFile(items[0], { save: true });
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

async function openSong({ demo, saved, shared }: DOMStringMap) {
  const request = beginLoad();
  try {
    if (shared) {
      const { file, title } = await sharedFile(shared);
      request.signal.throwIfAborted();
      await loadFile(file, { title, shared, request });
    } else if (demo === "liszt") {
      ui.status.textContent = "opening Liebestraum No. 3…";
      const file = await publisherScore(request.signal);
      request.signal.throwIfAborted();
      await loadFile(file, { request });
    } else if (demo) {
      // Start the notation engine alongside the score. loadFile reuses the loaded module.
      const [res] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}songs/${demo}`, { signal: request.signal }),
        import("./parse/musicxml"),
      ]);
      if (!res.ok) throw new Error("demo unavailable");
      const file = new File([await res.blob()], demo);
      request.signal.throwIfAborted();
      await loadFile(file, { request });
    } else if (saved) {
      const song = await getSong(saved);
      request.signal.throwIfAborted();
      if (!song) throw new Error("saved song unavailable");
      // Replace older optical transcriptions of this edition on first open.
      const upgrade = song.pdfHash === pdfHash && !!song.pdfReader;
      const file = upgrade ? await publisherScore(request.signal) : new File([song.file], song.playbackName ?? song.name);
      request.signal.throwIfAborted();
      await loadFile(file, { saved: song, request, save: upgrade });
    }
  } catch {
    if (!request.signal.aborted) ui.status.textContent = "couldn’t open that song. try choosing it again.";
  }
}

async function openPiece(piece: Piece) {
  dismissSongs();
  if (piece.source === "library") return openSong({ demo: piece.id });
  const request = beginLoad();
  ui.status.textContent = "opening " + piece.title + "…";
  try {
    const { file, page, audio } = await downloadPiece(piece, request.signal);
    request.signal.throwIfAborted();
    await loadFile(file, { request, title: piece.title, catalog: { piece, page, audio } });
  } catch {
    if (!request.signal.aborted) ui.status.textContent = "couldn’t download this edition / try another result";
  }
}

const libraryFinder = finder(ui.songs, openPiece);
ui.songs.addEventListener("click", (event) => {
  const choice = (event.target as HTMLElement).closest<HTMLButtonElement>("#collections button");
  if (!choice) return;
  if (choice.dataset.piece) {
    const piece = libraryFinder.byId(choice.dataset.piece);
    if (piece) void openPiece(piece);
    return;
  }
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
  const choices = [...ui.songs.querySelectorAll<HTMLElement>("input, button:enabled")]
    .filter(item => item.getClientRects().length);
  const index = choices.indexOf(document.activeElement as HTMLElement);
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
  const record = currentRecord;
  if (!record) return;
  await forgetSong(record.name);
  if (record === currentRecord) currentRecord = undefined;
  updateActions();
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
  if (!song || ui.play.disabled) return;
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

ui.play.disabled = true;
samplesLoaded.then(() => {
  ui.play.disabled = false;
}).catch(() => { ui.status.textContent = "couldn’t load piano sounds / reload to retry"; });

// Keep the stand in its final position while the first score is being typeset.
const stand = document.querySelector<HTMLElement>(".stand")!;
const initial = libraryFinder.byId(new URLSearchParams(location.search).get("piece") ?? "");
ui.title.textContent = initial?.title ?? "City of Stars";
const opening = initial ? openPiece(initial) : openSong({ demo: "city-of-stars.musicxml" });
void opening.finally(() => {
  stand.inert = false;
  stand.removeAttribute("aria-busy");
  if (!song) {
    ui.title.hidden = ui.transport.hidden = document.querySelector<HTMLElement>(".hands")!.hidden = true;
    if (!ui.sheet.childElementCount) ui.sheet.hidden = true;
  }
});
