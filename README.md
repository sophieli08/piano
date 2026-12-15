# piano

Teach-yourself-piano page for [sophieli.dev/piano](https://sophieli.dev/piano).

- Upload printed or scanned sheet music as a PDF, MusicXML (`.musicxml`, `.xml`, `.mxl`), or MIDI (`.mid`, `.midi`), or drop it on the page.
- The on-screen piano uses blue for the right hand, rose pink for the left, and periwinkle for the keys you play. Note names show and the sheet-music cursor follows along.
- Click or tap a note or rest on either staff to jump to its beat. Playback continues if already playing. Seeking ends mic practice and clears a loop if you jump outside it.
- Choose **practice with mic** after loading a score. Play the indicated notes or chord on a real piano. The sheet cursor advances when the pitches match. The hand buttons select what to practice. Microphone audio is analyzed on the device and released when practice ends.
- Speed 25%-150%, seek, loop a section, mute either hand to practise the other
- Play it yourself with your computer keyboard: `A`-`;` white keys, `W E T Y U O P` black keys, `Z`/`X` octave

Built with Vite + TypeScript, [Tone.js](https://tonejs.github.io) (audio, Salamander piano samples), [@tonejs/midi](https://github.com/Tonejs/Midi), and [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org).

### Find music

Choose **find music** and enter a title, composer or opus number. Try [Chopin Ballade No. 2, Op. 38](https://www.sophieli.dev/piano?piece=chopin_ballade_2). The search runs locally against built-in pieces and a catalog from [PianoBit](https://pianobit.app/library) and [Piano Soloist](https://pianosoloist.app/songs). Selecting an edition fetches the music from its publisher. Choosing **search online for free music** sends the query to [Online Sequencer](https://onlinesequencer.net/) through the site's API and to [BitMidi](https://bitmidi.com/). Try “Gurenge” or “Golden Hour”. The player generates practice notation from the same notes it plays. Community arrangements can vary in length, tuning and accuracy. The Online Sequencer integration reduces pitched parts to piano and skips percussion.

The menu includes [Cornfield Chase arranged by Yummers](https://onlinesequencer.net/4315430) and an eight-bar Cigarette Smoke exercise based on the [chorus chords](https://www.hooktheory.com/theorytab/view/olivia-rodrigo/cigarette-smoke). The exercise omits the melody and links to a [piano tutorial](https://www.youtube.com/watch?v=b0XMt9HlTM0).

Sheet results open as MusicXML. For editions with companion MIDI, the app checks pitch and onset alignment before using that performance for playback, scrolling and seeking. At least 98% of note starts must agree and the lengths must be within four beats. Ornaments may still differ. The app otherwise plays the notation. [Für Elise](https://www.sophieli.dev/piano?piece=beethoven_fur_elise) pairs the bundled [Noctave score](https://noctavepiano.com/en/sheet-music/beethoven-lettre-a-elise/) (CC0, based on the Mutopia edition) with PianoBit playback.

For MIDI uploads and search results without a score, the browser generates a two-staff reading aid. Rhythms are rounded to 32nd notes with one voice per hand. Hand assignments, spelling, meter and durations can be approximate. Playback follows the original MIDI timing and pedal data. Very large files may play without a score.

Catalog search results can be revisited via their URLs. Refresh the index with `node scripts/index-scores.mjs`.

Oversized scans offer **find a free edition** with a local search suggestion from the filename. The optical reader budgets 40 million pixels across all pages and skips scans whose combined image would exceed that budget at the model's working width.

### Saved and shared songs

Uploads stay in this browser by default. Use **rename** beside the title to change the name in **your songs**. MIDI playback follows tempo changes and sustain pedal releases. The keyboard still shows when each key lifts.

To publish, open the private `.pianokey` file using the upload control on the production site. This enables publishing for 90 days in that browser. Listen through your saved song, choose **share**, confirm that it sounds right and that you can share it, then choose **share with everyone**. PDF transcriptions also need a matching MIDI. Only the playable score and title are published. Score files can contain embedded metadata. To remove a public copy, open it under **shared songs** and choose **unpublish**. Renaming and forgetting a local song only affect your browser.

The API needs a private Vercel Blob store and a random `PIANO_PUBLISH_KEY` secret matching the key file. Keep the file outside version control. Rotating the secret invalidates existing publisher sessions. Plain Vite serves the local library without the production API.

### Checking uploaded scores

Upload a PDF or MusicXML file by itself. Playback becomes available while a background worker looks for a MIDI. The app checks remembered or attached files, saved songs and built-in arrangements. It compares pitch patterns locally with an index of [mfiles](https://www.mfiles.co.uk/classical-midi.htm) and [Mutopia](https://www.mutopiaproject.org/) pieces. It also matches titles locally against [BitMidi](https://bitmidi.com/about) catalog phrases. Requests can reveal the candidate piece to the provider. The lookup sends only public catalog phrases or identifiers, never the uploaded file, raw filename or notes.

The worker fetches up to four candidates from each lookup and stops after six seconds. A title or similar melody alone never establishes a match. The comparison ignores count-ins, track order and tempo changes. It checks every pitch and note start within 1/16 of a quarter note and allows duration differences up to 20% or 1/16 of a quarter note, whichever is larger. It reports a different starting tempo separately. A matching MIDI cannot verify all performance details.

Confirmed pairings are saved in this browser and checked again when reopened. If the closest arrangement differs, **first difference** jumps to the earliest discrepancy and **open MIDI instead** plays the alternative separately. Missing matches and incomplete searches leave playback unverified. You can still choose a reference manually or drop a PDF together with a MIDI.

To refresh the catalogs, run `node scripts/index-midi.mjs /path/to/cache` with a fresh directory outside the repository, then `node scripts/index-titles.mjs`. Commit only the generated indexes in `public/`. The Mutopia relay in `api/midi.js` requires Vercel functions and accepts only listed file digests.

For the [mfiles edition of Liebestraum No. 3](https://www.mfiles.co.uk/scores/franz-liszt-liebestraum-3.htm), the app verifies the exact PDF and MIDI by SHA-256. It fetches the publisher’s MIDI directly on first use unless supplied locally. The request uses a fixed public URL with no PDF, filename or digest from the user. This edition plays from the MIDI tempo map and shows the original printed pages. Cursor positions within a bar are approximate, particularly in cadenzas. The PDF and MIDI are kept together in the browser. Other editions go through the standard reader.

### PDF reader

PDF import reads note symbols, stem and beam positions, and barlines directly for supported legacy and Opus piano engravings. It checks both hands against the printed meter, including pickups, and checks that all noteheads were read. This path supports common two-staff layouts with local accidentals. It does not reconstruct all markings, key signatures or independent voices. Allegretto without a printed metronome marking defaults to 112 bpm. Run `node --test scripts/*.test.mjs` to check the reader.

Scans and unsupported layouts use [pdf2music](https://github.com/pllopis/pdf2music/tree/6ccbbd6f0c97fb28795547093c38102d311d0f21) and [homr](https://github.com/liebharc/homr) to recognize printed notation in a browser worker. The worker draws embedded glyph outlines directly to avoid missing music fonts. The first optical import downloads the recognition models in parallel. Supported browsers use multiple CPU cores. The reader retries at a different scale when the pitch count disagrees substantially with the detected noteheads or too many measures are empty. If both attempts fail these checks it leaves your saved score untouched. The reader loads OpenCV only for optical scans, expands grayscale pixels per inference batch and reuses a warm worker for up to a minute. Reimporting the same PDF, even under a new name, reuses its transcription only if the content digest and reader version match. The PDF stays on the device and the recognized MusicXML is saved in the browser for later playback. Use clear, upright scans for best results. Recognition can misread notes or rhythms.

The dev and production builds prepare the independently bundled AGPL-3.0 reader and its model files with `scripts/prepare-pdf-reader.sh`. The worker's matching upstream source is served at [reader-source.tar.gz](https://www.sophieli.dev/piano/pdf-reader/reader-source.tar.gz).

```sh
npm install
npm run dev        # http://localhost:5173/piano/
npm run build      # -> dist/
node scripts/make-demo.mjs   # regenerates public/songs/ode-to-joy.*
```
