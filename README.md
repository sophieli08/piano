# piano

Teach-yourself-piano page for [sophieli.dev/piano](https://sophieli.dev/piano).

- Upload sheet music (MusicXML `.musicxml`/`.xml`/`.mxl`, or MIDI `.mid`), or drop it on the page
- The on-screen piano uses blue for the right hand, rose pink for the left, and periwinkle for the keys you play. Note names show and the sheet-music cursor follows along.
- Speed 25%-150%, seek, loop a section, mute either hand to practise the other
- Play it yourself with your computer keyboard: `A`-`;` white keys, `W E T Y U O P` black keys, `Z`/`X` octave

Built with Vite + TypeScript, [Tone.js](https://tonejs.github.io) (audio, Salamander piano samples), [@tonejs/midi](https://github.com/Tonejs/Midi), and [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org).

```sh
npm install
npm run dev        # http://localhost:5173/piano/
npm run build      # -> dist/
node scripts/make-demo.mjs   # regenerates public/songs/ode-to-joy.*
```
