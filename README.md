# monkeynotes

Type along with the lecture. A 3D monkey types with you.

- **Lectures**: paste a transcript, captions (SRT, VTT or a copied YouTube transcript), or rough notes, or drop in a PDF or PowerPoint. It splits into slides as you type, and each slide becomes a typing run against the lecturer's pace. *Memory* hides key words or everything but first letters. *Lecture clock* moves on in real time.
- **Live**: notes during a real class. Every line gets a time, words complete with Tab, shorthand expands (`bc` becomes `because`; Backspace undoes it), and browser speech captions can be dropped into the notes. Then practice what you wrote.
- **Typing test**: time, words, quotes, or the keys you miss most.
- **Progress**: speed over time and a heat map on the 3D keyboard.

Lectures, notes and progress are kept in the browser's local storage. Captions use the browser's own speech service, which may send audio to its maker. "Write notes with AI" appears only when the page runs as a Claude artifact.

## Working on it

`index.html` is built from `src/`: edit there, not in the root file. The 3D scene is built to `monkey.js` and fetched after the page is ready to type in; keep the two files side by side. They can be hosted anywhere or opened from disk, though some browsers are unreliable about saving for pages opened from disk.

```
npm install
npm run build     # src/ -> index.html, monkey.js
npm test          # parser, typing engine, note helpers
npm run test:ui   # drives the built page; needs Playwright installed
```

| File | What it does |
|---|---|
| `src/parse.js` | text, captions and slides into typing-sized slides |
| `src/engine.js` | typing rules, speed, accuracy |
| `src/typist.js` | the typing surface: input, carets, scrolling |
| `src/scene.js` | the 3D monkey and keyboard (three.js), loaded late by `src/stage.js` |
| `src/live.js`, `src/assist.js` | live notes, completion, shorthand, captions |
| `src/main.js` | views and everything that joins them |
