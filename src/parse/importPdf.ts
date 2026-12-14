import { listSongs, type SavedSong } from "../library";
import { publisherMidi } from "./edition";
import { fingerprint, PDF_READER_VERSION, recognizePdf } from "./pdf";
import { savedReference } from "./references";

export const isPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === "application/pdf";

export async function importPdf(file: File, saved: SavedSong | undefined, selected: File | undefined,
  signal: AbortSignal, progress: (message: string) => void) {
  progress("checking saved scores…");
  const library = await listSongs().catch(() => []);
  const original = isPdf(file);
  const bytes = original ? await file.arrayBuffer() : undefined;
  const hash = bytes ? await fingerprint(bytes) : saved?.pdfHash;
  signal.throwIfAborted();
  const previous = saved ?? library.filter(s => hash && s.pdfHash === hash)
    .sort((a, b) => b.added - a.added)[0];
  let reference = selected ?? savedReference(previous);
  if (bytes && hash) {
    const edition = await publisherMidi(hash, reference, signal);
    signal.throwIfAborted();
    if (edition) {
      const result = await recognizePdf(file.name, bytes, signal, progress, true);
      if (!("pages" in result)) throw new Error("missing printed pages");
      return { playable: file, hash, library, reference: edition.file, edition: { ...edition, pages: result.pages } };
    }
    if (previous?.pdfHash === hash && previous?.pdfVersion === PDF_READER_VERSION && previous.pdfReader && previous.playbackName) {
      const playable = new File([previous.file], previous.playbackName);
      return { playable, hash, library, reference, title: previous.pdfTitle, reader: previous.pdfReader };
    }
    const result = await recognizePdf(file.name, bytes, signal, progress, false);
    if ("pages" in result) throw new Error("missing transcription");
    reference ??= result.attached;
    return { playable: result.playable, hash, library, reference, title: result.title,
      reader: result.optical ? "optical" as const : "engraved" as const };
  }
  return { playable: file, hash, library, reference, title: saved?.pdfTitle, reader: saved?.pdfReader };
}
