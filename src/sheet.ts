import type { Note, OpenSheetMusicDisplay, VexFlowGraphicalNote } from "opensheetmusicdisplay";

/** Keeps OSMD's cursor on cursor step `i` (index into Song.cursorBeats). */
export class SheetCursor {
  private at = 0;

  constructor(
    private osmd: OpenSheetMusicDisplay,
    noteBeats: Map<Note, number[]>,
    seek: (beats: number[]) => void,
  ) {
    // OSMD replaces the SVG when the sheet reflows. Bind to its new groups
    // rather than estimating beat positions from horizontal spacing.
    const bindNotes = () => {
      for (const [note, beats] of noteBeats) {
        const graphic = osmd.EngravingRules.GNote(note) as VexFlowGraphicalNote | undefined;
        const group = graphic?.getSVGGElement();
        if (!group) continue;
        group.classList.add("seek-note");
        group.onclick = () => seek(beats);
      }
    };
    osmd.OnRender = bindNotes;
    bindNotes();
    osmd.cursor.reset();
    osmd.cursor.show();
  }

  goTo(i: number) {
    const c = this.osmd.cursor;
    if (i < this.at) {
      c.resetIterator();
      this.at = 0;
    }
    while (this.at < i && !c.Iterator.EndReached) {
      c.Iterator.moveToNextVisibleVoiceEntry(false);
      this.at++;
    }
    // Draw only the destination, even for long jumps back through the score.
    c.update();
  }
}
