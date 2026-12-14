import type { OpenSheetMusicDisplay } from "opensheetmusicdisplay";

/** Keeps OSMD's cursor on cursor step `i` (index into Song.cursorBeats). */
export class SheetCursor {
  private at = 0;

  constructor(private osmd: OpenSheetMusicDisplay) {
    osmd.cursor.reset();
    osmd.cursor.show();
  }

  goTo(i: number) {
    const c = this.osmd.cursor;
    if (i < this.at) {
      c.reset();
      this.at = 0;
    }
    while (this.at < i && !c.Iterator.EndReached) {
      c.next();
      this.at++;
    }
  }
}
