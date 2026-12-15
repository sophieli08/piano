import { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import type { Note } from "opensheetmusicdisplay";
import { Midi } from "@tonejs/midi";
import { midiSong, midiTimeline, pairPerformance } from "./midi";
import { notation } from "./notation";
import type { Hand, NoteEvent, Song } from "../types";

/**
 * Renders a MusicXML / .mxl file into `container` with OSMD, then walks the
 * parsed score to build the note list. OSMD expands repeats for us
 * (CurrentEnrolledTimestamp counts through them).
 */
export async function parseMusicXml(file: File, container: HTMLElement) {
  container.replaceChildren();
  const osmd = new OpenSheetMusicDisplay(container, {
    autoResize: true,
    backend: "svg",
    drawTitle: false, // the page already shows the title
    drawSubtitle: false,
    drawComposer: false,
    drawCredits: false,
    drawPartNames: false,
    followCursor: false,
    defaultColorMusic: "#293455",
    cursorsOptions: [{ type: 0, color: "#9aa6ff", alpha: 0.48, follow: true }],
    autoBeam: true, // beam eighths together when a file leaves beams out
  });
  try {
    return await readScore(osmd, file, container);
  } catch (error) {
    osmd.dispose();
    throw error;
  }
}

async function readScore(osmd: OpenSheetMusicDisplay, file: File, container: HTMLElement) {
  // OSMD reads .mxl (zipped) from a Blob and plain XML from a string.
  const isZip = /\.mxl$/i.test(file.name);
  const text = isZip ? "" : await file.text();
  await osmd.load(isZip ? file : text, file.name);
  osmd.EngravingRules.PageTopMargin = 1;
  osmd.EngravingRules.PageTopMarginNarrow = 1;
  osmd.Zoom = container.clientWidth < 600 ? 0.74 : 0.84;
  osmd.render();

  const sheet = osmd.Sheet;
  const it = sheet.MusicPartManager.getIterator();
  const notes: NoteEvent[] = [];
  const cursorBeats: number[] = [];
  const noteBeats = new Map<Note, number[]>();

  while (!it.EndReached) {
    const beat = it.CurrentEnrolledTimestamp.RealValue * 4; // whole note = 1 -> quarter beats
    cursorBeats.push(beat);
    for (const ve of it.CurrentVoiceEntries) {
      if (ve.IsGrace) continue;
      // Grace notes share a timestamp with their principal note. Borrow a
      // short slice of that voice's beat so the other hand stays in time.
      const grace = ve.ParentSourceStaffEntry.VoiceEntries.filter(
        entry => entry.IsGrace && !entry.GraceAfterMainNote && entry.ParentVoice === ve.ParentVoice,
      );
      const lead = grace.length ? Math.min(grace.length / 8, (ve.Notes[0]?.Length.RealValue ?? 0) * 4 * 0.4) : 0;
      grace.forEach((entry, i) => {
        const duration = lead / grace.length;
        for (const note of entry.Notes) {
          const ev = toEvent(note, beat + i * duration);
          if (ev && duration > 0) notes.push({ ...ev, duration });
        }
      });
      for (const note of ve.Notes) {
        // Keep every printed position, including rests and the continuation of a tie.
        // The same symbol can occur more than once in the playback timeline.
        const beats = noteBeats.get(note);
        if (beats) beats.push(beat);
        else noteBeats.set(note, [beat]);
        const ev = toEvent(note, beat + lead);
        if (ev) {
          ev.duration -= lead;
          notes.push(ev);
        }
      }
    }
    it.moveToNext();
  }
  notes.sort((a, b) => a.start - b.start || a.midi - b.midi);

  const song: Song = {
    title: sheet.TitleString || file.name.replace(/\.(musicxml|xml|mxl)$/i, ""),
    bpm: Math.round(sheet.DefaultStartTempoInBpm || sheet.userStartTempoInBPM || 100),
    notes,
    length: Math.max(cursorBeats.at(-1) ?? 0, ...notes.map((n) => n.start + n.duration)),
    cursorBeats,
    swing: /<swing>|<words[^>]*>\s*swing/i.test(text),
  };
  return { song, osmd, noteBeats };
}

function toEvent(note: Note, beat: number): NoteEvent | undefined {
  if (note.isRest() || !note.Pitch) return;
  let duration = note.Length.RealValue * 4;
  const tie = note.NoteTie;
  if (tie) {
    // Tied notes sound once, held for the combined length.
    if (tie.StartNote !== note) return;
    duration = tie.Notes.reduce((sum, n) => sum + n.Length.RealValue * 4, 0);
  }
  const staff = note.ParentStaff;
  const staffIndex = staff.ParentInstrument.Staves.indexOf(staff);
  const hand: Hand = staffIndex >= 1 ? "left" : "right";
  return { midi: note.halfTone + 12, start: beat, duration, velocity: 0.7, hand };
}

// Keep the original performance playable even when a score is too large to draw.
export async function renderScore(file: File, container: HTMLElement, signal: AbortSignal, audio?: File) {
  if (!/\.midi?$/i.test(file.name)) {
    const result = await parseMusicXml(file, container);
    const performance = audio && await pairPerformance(result.song, audio).catch(() => undefined);
    return { result, song: performance?.song ?? result.song, toTime: performance?.toTime, generated: false };
  }

  const midi = new Midi(await file.arrayBuffer());
  signal.throwIfAborted();
  try {
    const { xml, originalBeat } = notation(midiSong(midi, file.name, true).notes, midi.header);
    const result = await parseMusicXml(new File([xml], "notation.musicxml"), container);
    return { result, generated: true, ...midiTimeline(midi, file.name, result.song, originalBeat) };
  } catch (error) {
    signal.throwIfAborted();
    console.warn("Could not generate sheet music", error);
    return { song: midiSong(midi, file.name), result: undefined, toTime: undefined, generated: false };
  }
}
