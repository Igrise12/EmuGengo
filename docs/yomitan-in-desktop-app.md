# Using Yomitan in the desktop app

Researched 2026-11-28. Question: *can Yomitan be used inside a desktop app?*

## Answer

**Yes, with Electron, and that is our shell.** Yomitan is a Chrome/Firefox/Edge extension
(GPL-3.0), and Electron is Chromium, so it can load the extension. Someone has already done it and
measured it on Linux (evidence below). It needs a small shim and a fixed local address, and it has
caveats.

Rust (Tauri) was the other candidate and was set aside because its system web view cannot load
Yomitan (§3).

## 1. Evidence for Electron

Primary source: pull request #113 of the `blankiekun/chimimouryou` project, "an electron shell for
the standalone edition, with yomitan" (merged). The author measured it on Linux under Xvfb with
**Electron 44.7.0** and an **unmodified Yomitan 26.10.12.0 Chrome build**.

| Fact (as reported in that PR) | What it means for us |
|---|---|
| Loaded with `session.extensions.loadExtension`; Yomitan's service worker and offscreen document run and its backend starts | It works in principle |
| Electron has no `chrome.permissions`, so Yomitan's backend failed at start. A ~50-line preload shim adds it; no Yomitan file is changed | We need the same shim |
| Yomitan's content scripts match only `http(s)://` and `file://`, not custom schemes | Serve the app from a **fixed loopback address** such as `http://127.0.0.1:<port>` |
| A fixed origin also keeps IndexedDB, localStorage and the service worker between runs | Our own data needs the same stable origin |
| An unpacked extension's ID comes from its folder, and Yomitan stores settings and dictionaries under that ID; an AppImage mounts at a new path each start | Copy Yomitan once per version to `<userData>/yomitan` and load it from there so the ID never changes |
| Shift+hover over a word opened Yomitan's popup (dictionary entry and deinflection); a dictionary imported through Yomitan's settings window survived in a packaged build | Exactly the behaviour we want on the panel text |
| Not verified there: Windows and macOS, clipboard features (the optional `clipboardRead` permission was not granted); Yomitan's welcome page does not open (Electron has no `chrome.tabs.create`) | Linux first; open Yomitan's Settings from our own menu |

Electron's own docs (checked via search): only **unpacked** extensions load; they must be loaded on
every launch; only a subset of the Chrome extension API is supported. A third-party gist reports MV3
service-worker registration failing on **Electron 43.0.0**; unverified, and the PR worked on 44.7.0.

Current versions (checked 2026-11-28): Yomitan **26.11.10.0** (released 2026-11-10, asset
`yomitan-chrome.zip`, licence GPL-3.0); the Electron 44.x tag on npm is **44.11.6**, latest is
45.5.0. The tested pair is Electron 44.7.0 + Yomitan 26.10.12.0, so **pin Electron 44.x and the
newest Yomitan, and test that pair first** (milestone M0).

## 2. How it fits our app

- **Where it works:** any word in the **text panel**. The game screen is pixels, so Yomitan cannot
  scan it. This is why the OCR text panel matters.
- **Two lookups, two triggers:** Yomitan opens on **Shift+hover** (its default in the PR's test);
  our own grammar tip opens on **plain hover**, and our word card on click. Settings can turn
  either off.
- **Dictionaries:** import them once in Yomitan's settings window (Yomitan menu in the app). Our
  own JMdict copy is separate and feeds glosses, the word card and flashcards. Your Yomitan
  dictionary is JMdict and ours is JMdict (English) too, so glosses should be similar, though the
  wording may differ (not compared).
- **Panel markup:** plain DOM text with `lang="ja"` (no canvas, no shadow-DOM tricks) so Yomitan
  can read it.

## 3. Options considered

| Option | Verdict |
|---|---|
| **A. Electron loads Yomitan as an extension** | **Chosen.** Proven by the PR; runs offline with your own dictionaries |
| B. Call the Yomitan API from your normal browser | Rejected. The official `yomitan-api` needs Python, a native-messaging install, and a browser running Yomitan (`/termEntries`, `/tokenize`, `/kanjiEntries` on `127.0.0.1:19633`) |
| C. Only our own word card (JMdict) | **Kept as the baseline anyway.** Flashcards and the glosses under words need meanings inside our own data; Yomitan's dictionaries live inside the extension and our code cannot read them |
| D. Rust + Tauri | Rejected. System web view (WebKitGTK on Linux), no proven extension loading. `wry` has an extensions-path setting, but nothing I found shows Chrome extensions load on Linux, and one issue reports Chrome extension loading failing on Windows WebView2. Tauri's CEF runtime is alpha (`tauri-runtime-cef` 3.0.0-alpha.7). The full Rust write-up is in `later/rust-tauri/` |
| E. Qt WebEngine (Python/C++) | Possible but untested: Qt WebEngine 6.10+ can load Manifest V3 extensions through `QWebEngineExtensionManager` (extensions start disabled and must be enabled). Nobody I found has run Yomitan on it |
| F. NW.js | Not considered further: only 2017 evidence that it does not support browser extensions |

## 4. Setup (milestone M0)

1. Electron main process: single-instance lock; start a tiny static server (Node's built-in
   `http`) on a **fixed port** on `127.0.0.1` serving the built renderer; quit with a clear message
   if the port is taken.
2. `desktop/scripts/fetch-yomitan`: download `yomitan-chrome.zip` for a **pinned tag**, check its
   SHA-256, unzip into `<userData>/yomitan` once per version, keep its `LICENSE`. Not committed.
3. Preload shim adding `chrome.permissions` for frames and service workers.
4. After `app.whenReady()`, call `session.extensions.loadExtension('<userData>/yomitan')` on every
   launch.
5. Menu: **Yomitan → Settings / Search**, each in its own window.
6. About dialog: list licences (Yomitan GPL-3.0 with its tag, mGBA MPL-2.0, EDRDG for JMdict,
   Electron/Chromium).

**M0 is done when:** Shift+hover on a word in a test page inside the app opens Yomitan's popup,
and a dictionary imported in Yomitan is still there after restarting the app.

## 5. Risks and unknowns

| Risk | Note |
|---|---|
| **COOP/COEP headers vs Yomitan's popup.** If mGBA WASM needs cross-origin isolation, we must send those headers, and they may block Yomitan's injected popup iframe | Not tested by anyone I found. Test in M0 before building more |
| An Electron or Yomitan update breaks the shim or the load | Pin both; update deliberately |
| Windows and macOS are untested for this combination | Linux first |
| **Licence (GPL-3.0)** | Fine for personal use. If the app is ever shared, Yomitan's part carries GPL obligations; the PR fetched a pinned release at setup, shipped its licence and listed it in About. Not legal advice |
| Yomitan's own settings (for example online audio sources) may contact the network | They are Yomitan's, not ours; review them in its settings |
| Electron adds roughly 100 MB to the app | The PR noted this for the Electron binary |

## Sources

- [chimimouryou PR #113](https://github.com/blankiekun/chimimouryou/pull/113): Electron shell with Yomitan
- [Electron: Chrome Extension Support](https://www.electronjs.org/docs/latest/api/extensions)
- [yomidevs/yomitan](https://github.com/yomidevs/yomitan) and [yomidevs/yomitan-api](https://github.com/yomidevs/yomitan-api)
- [Qt: QWebEngineExtensionManager](https://doc.qt.io/qt-6/qwebengineextensionmanager.html)
- [Tauri: webview versions](https://v2.tauri.app/reference/webview-versions/), [tauri-apps/wry](https://github.com/tauri-apps/wry), [tauri-runtime-cef](https://crates.io/crates/tauri-runtime-cef)
