# piano

Teach-yourself-piano page for [sophieli.dev/piano](https://sophieli.dev/piano).

- Upload printed or scanned sheet music as a PDF, MusicXML (`.musicxml`, `.xml`, `.mxl`), or MIDI (`.mid`, `.midi`), or drop it on the page.
- The on-screen piano uses blue for the right hand, rose pink for the left, and periwinkle for the keys you play. Note names show and the sheet-music cursor follows along.
- Click or tap a note or rest on either staff to jump to its beat. Playback continues if already playing. Seeking ends mic practice and clears a loop if you jump outside it.
- Choose **practice with mic** after loading a score. Play the indicated notes or chord on a real piano. The sheet cursor advances when the pitches match. The hand buttons select what to practice. Microphone audio is analyzed on the device and released when practice ends.
- Speed 25%-150%, seek, loop a section, mute either hand to practise the other
- Play it yourself with your computer keyboard: `A`-`;` white keys, `W E T Y U O P` black keys, `Z`/`X` octave

Built with Vite + TypeScript, [Tone.js](https://tonejs.github.io) (audio, Salamander piano samples), [@tonejs/midi](https://github.com/Tonejs/Midi), and [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org).

PDF import reads note symbols, stem and beam positions, and barlines directly for supported legacy and Opus piano engravings. It checks both hands against the printed meter, including pickups, and checks that all noteheads were read. This path supports common two-staff layouts with local accidentals. It does not reconstruct all markings, key signatures or independent voices. Allegretto without a printed metronome marking defaults to 112 bpm. Run `node --test scripts/*.test.mjs` to check the reader.

Scans and unsupported layouts use [pdf2music](https://github.com/pllopis/pdf2music/tree/6ccbbd6f0c97fb28795547093c38102d311d0f21) and [homr](https://github.com/liebharc/homr) to recognize printed notation in a browser worker. The worker draws embedded glyph outlines directly to avoid missing music fonts. The first optical import downloads the recognition models in parallel. Supported browsers use multiple CPU cores. The reader retries at a different scale when the pitch count disagrees substantially with the detected noteheads or too many measures are empty. If both attempts fail these checks it leaves your saved score untouched. Reimporting the same PDF under the same filename reuses its transcription only if both the content and reader version match. The PDF stays on the device and the recognized MusicXML is saved in the browser for later playback. Use clear, upright scans for best results. Recognition can misread notes or rhythms.

The dev and production builds prepare the independently bundled AGPL-3.0 reader and its model files with `scripts/prepare-pdf-reader.sh`. The worker's matching upstream source is served at [reader-source.tar.gz](https://www.sophieli.dev/piano/pdf-reader/reader-source.tar.gz).

```sh
npm install
npm run dev        # http://localhost:5173/piano/
npm run build      # -> dist/
node scripts/make-demo.mjs   # regenerates public/songs/ode-to-joy.*
```
