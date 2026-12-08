// What changed in each version, newest first; shown in the What's new dialog (ui/WhatsNew.tsx).
export const DEVLOG: { version: string; date: string; changes: string[] }[] = [
  {
    version: '0.3.1',
    date: '2026-12-07',
    changes: [
      'Whole screen text box works: the reader finds the text lines anywhere on the screen and reads only those, by itself or with Read text. Before, a whole screen read as no text.',
      'A marked box that reads as no text (a portrait inside it, for one) is searched for text lines before giving up.',
      'The same line read twice with a small difference is kept once.',
      'PSP: the sound no longer breaks up, and the rest of the window stays smooth while a PSP game runs.',
      'A frames-per-second number in the bar under the game, on every console.',
      'NDS: Menu → Arrange the screens. Move the top screen and the touch screen where you want and give each its own size; the layout is kept per game.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-03',
    changes: [
      'NDS, PS1 and PSP games, next to GBA. PSP games have no save states for now (the game’s own saves work). Put your own console’s BIOS in PS1/BIOS/: without it fewer PS1 games run.',
      'One games folder with GBA/, NDS/, PS1/ and PSP/ inside.',
      'Pause: a button, the P key, or a pad button.',
      'New Home screen: the last screen of each game, where you left off, and a shelf to pick a game with the keyboard or a pad.',
      'Controls are set per console.',
      'OCR upscale per console, in Settings → Text boxes.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-02',
    changes: [
      'Continue or Start over: start a game from power-on without loading the autosave.',
      'Play time per game.',
      'Two more OCR engines, manga-ocr and MeikiOCR, switchable while you play.',
      'Furigana and Words switches in the text panel.',
      'Text with a drop shadow (Final Fantasy VI, Shin Megami Tensei II) reads correctly.',
      'The app is now called EmuGengo, shows its version, and has an icon and an AppImage build.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-28',
    changes: [
      'First version: play GBA games and read their text boxes with OCR.',
      'Text panel with furigana, word meanings and grammar notes; Yomitan inside the window.',
      'Flashcards with spaced repetition, and a quiz.',
      'Backup and restore of your cards and settings.',
    ],
  },
];
