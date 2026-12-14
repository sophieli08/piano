import { Midi } from "@tonejs/midi";
import { midiSong } from "./midi";
import { fingerprint, type PrintedPage } from "./pdf";

// Page coordinates and bar numbers apply only to this exact published edition.
// https://www.mfiles.co.uk/scores/franz-liszt-liebestraum-3.htm
export const pdfHash = "d705ac1553a31753af68d5393e5c2023087c9d97d168e707ba4bfb0429086c39";
const midiHash = "4c371021585ed6cf5f86aafb7ad4d9069815f75088faa4a185d7fde595502eb1";
const filename = "franz-liszt-liebestraum-3.mid";

export async function publisherMidi(hash: string, local: File | undefined, signal: AbortSignal) {
  if (hash !== pdfHash) return;
  if (local && await fingerprint(await local.arrayBuffer()) !== midiHash) local = undefined;
  if (!local) {
    // Fixed publisher URL only. No upload, filename or hash is sent.
    const res = await fetch("https://www.mfiles.co.uk/downloads/" + filename, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      credentials: "omit", referrerPolicy: "no-referrer",
    });
    if (!res.ok) throw new Error("matching MIDI unavailable");
    local = new File([await res.blob()], filename);
  }
  const bytes = await local.arrayBuffer();
  if (await fingerprint(bytes) !== midiHash) throw new Error("publisher MIDI has changed");
  return { file: local, midi: new Midi(bytes) };
}

// [first measure, top staff y in PDF points, bottom staff y, ...barlines].
// Cadenzas span multiple MIDI measures without printed barlines.
const systems = [
  [[1,674,596,64,132,271,410,552],[5,554,477,51,246,399,552],[8,422,345,51,243,398,552],
    [11,296,218,51,242,398,552],[14,169,92,51,246,396,552]],
  [[17,712,635,51,238,393,552],[20,578,501,51,237,400,552],[23,438,364,51,267,398,552],
    [26,301,220,51,552],[29,167,92,51,519]],
  [[32,712,629,51,243,397,552],[35,580,497,51,248,397,552],[38,440,358,51,243,403,552],
    [41,304,222,51,240,371,552],[44,161,86,51,221,379,552]],
  [[47,711,634,51,224,382,552],[50,574,503,51,309,552],[52,440,365,51,311,552],
    [54,305,233,51,303,526],[56,168,92,51,241,396,552]],
  [[59,699,619,51,250,414,552],[62,560,480,51,241,387,552],[65,417,345,51,552],
    [69,293,224,51,552],[73,172,88,51,279,412,552]],
  [[77,709,631,51,242,402,552],[80,600,527,51,230,378,552],[83,492,415,51,239,390,552],
    [86,384,311,51,237,404,552],[89,271,206,51,230,380,474,552],
    [93,170,94,51,173,250,292,373,443,511,552]],
];

export function renderEdition(pages: PrintedPage[], midi: Midi, container: HTMLElement,
  viewport: HTMLElement, seek: (beats: number[]) => void) {
  const song = midiSong(midi, filename);
  song.title = "Liebestraum No. 3";
  const bars = [0];
  let tick = 0;
  while (tick < midi.durationTicks) {
    const [n, d] = midi.header.timeSignatures.filter(t => t.ticks <= tick).at(-1)!.timeSignature;
    tick += midi.header.ppq * 4 * n / d;
    bars.push(midi.header.ticksToSeconds(tick) * song.bpm / 60);
  }
  const onsets = [...new Set(song.notes.map(n => n.start))];
  const cursorBeats: number[] = [];
  const positions: { line: HTMLElement; x: number }[] = [];
  const marker = document.createElement("span");
  marker.className = "page-cursor";
  const rows = systems.flat();
  let row = 0;
  pages.forEach(({ image, heads }, page) => {
    const wrapper = document.createElement("div");
    wrapper.className = "printed-page";
    const img = new Image();
    img.alt = `${song.title}, page ${page + 1}`;
    img.onload = img.onerror = () => URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(image);
    wrapper.append(img);
    container.append(wrapper);
    for (const [first, top, bottom, ...edges] of systems[page]) {
      const next = rows[++row]?.[0] ?? 100;
      const line = document.createElement("div");
      line.className = "printed-line";
      line.style.top = (791 - top - 12) * 100 / 791 + "%";
      line.style.height = (top - bottom + 24) * 100 / 791 + "%";
      wrapper.append(line);
      const start = positions.length;
      for (let j = 0; j < edges.length - 1; j++) {
        const left = edges[j], right = edges[j + 1];
        const from = j === 0 ? first : next - (edges.length - 1 - j);
        const to = next - (edges.length - 2 - j);
        const events = onsets.filter(t => t >= bars[from - 1] && t < bars[to - 1]);
        const columns = heads.filter(([x, y]) => y >= bottom - 12 && y <= top + 12 && x >= left && x < right)
          .map(([x]) => x).sort((a, b) => a - b).filter((x, i, xs) => !i || x - xs[i - 1] > 2);
        // Chords, ties and grace notes can make columns ambiguous. Interpolate
        // within this bar only, so any positioning error ends at the barline.
        events.forEach((beat, i) => {
          cursorBeats.push(beat);
          const fraction = events.length === 1 ? 0 : i / (events.length - 1);
          const x = columns[Math.round(fraction * (columns.length - 1))] ?? left + (right - left) * fraction;
          positions.push({ line, x });
        });
      }
      const end = positions.length;
      line.onclick = e => {
        const x = (e.clientX - line.getBoundingClientRect().left) * 595 / line.clientWidth;
        let best = start;
        for (let i = start + 1; i < end; i++)
          if (Math.abs(positions[i].x - x) < Math.abs(positions[best].x - x)) best = i;
        if (best < end) seek([cursorBeats[best]]);
      };
    }
  });
  song.cursorBeats = cursorBeats;
  const cursor = { goTo(i: number) {
    const { line, x } = positions[i];
    marker.style.left = x * 100 / 595 + "%";
    if (marker.parentElement !== line) line.append(marker);
    const bounds = viewport.getBoundingClientRect();
    const rect = marker.getBoundingClientRect();
    if (rect.bottom > bounds.bottom || rect.top < bounds.top)
      viewport.scrollTop += rect.top - bounds.top - (bounds.height - rect.height) / 2;
    if (rect.left < bounds.left || rect.right > bounds.right)
      viewport.scrollLeft += rect.left - bounds.left - bounds.width / 2;
  }};
  return { song, cursor };
}

// Keep the edition at its source. A revised PDF needs its own timing map.
export async function publisherScore(signal: AbortSignal) {
  const name = "franz-liszt-liebestraum-3.pdf";
  const res = await fetch("https://www.mfiles.co.uk/scores/" + name, {
    credentials: "omit", referrerPolicy: "no-referrer", signal,
  });
  if (!res.ok) throw new Error("publisher score unavailable");
  const bytes = await res.arrayBuffer();
  if (await fingerprint(bytes) !== pdfHash) throw new Error("publisher score has changed");
  return new File([bytes], name, { type: "application/pdf" });
}
