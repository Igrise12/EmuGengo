# Smoke frames (provisional)

Ten 240×160 frames from *Gyakuten Saiban (Japan) (Rev 1)*, episode 1 intro and the first office
scene, captured by driving the emulator during M2. They exist to smoke-test `npm run ocr:score`;
they are **not** the project's accuracy set (that is the 20–30 frames you collect and label).

- `NN.txt` is the dialogue text as read by eye by the agent that captured it. **Not user-verified.**
  Speaker names are not in the labels (the scorer compares dialogue only).
- Ellipses: the game draws them as two-dot cells; each cell is written as `…`, so a 4-dot run is `……`.
- Punctuation is full width as drawn (`!` `?` `(` `)`); the scorer ignores whitespace and width.
- `region.json`: dialogue box inside its frame, the name tag, and the ▼ arrow below the last line.
