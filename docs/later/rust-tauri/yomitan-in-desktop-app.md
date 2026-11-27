# Using Yomitan with the desktop app

First researched 2026-11-28 (Electron), **updated the same day for Rust (Tauri 2)**.

## Answer

- **In an Electron window: yes, proven.** Someone ran Yomitan, unmodified, inside Electron on Linux
  (evidence in §2).
- **In a Tauri window (Rust): no proven way.** Tauri uses the system web view; on Linux that is
  WebKitGTK, not Chromium. I found no evidence that Chrome extensions load there.
- **Our plan with Rust: a live browser panel.** The Rust app serves the text panel on
  `http://127.0.0.1:<port>`; you open it in the browser where Yomitan is installed (Vivaldi in your
  screenshot) and hover words there. This is the standard way Yomitan is used with game text; I
  did not research that in this session, so treat it as general practice, to be confirmed in M0.

## 1. Options for a Rust app

| Option | Verdict |
|---|---|
| **Browser panel** (axum + WebSocket, loopback only) | **Chosen** |
| Yomitan inside the Tauri window | Not possible on Linux as far as I found. `wry` (Tauri's web view library) has an extensions-path setting, but I found nothing showing Chrome extensions load on WebKitGTK, and one issue reports Chrome extension loading failing on Windows WebView2 even though it worked in Electron |
| Tauri's **CEF** runtime | `tauri-runtime-cef` 3.0.0-alpha.7 (2026-11-06) over `cef` 158.0.0. Alpha; nobody I found has loaded Yomitan on it |
| The `yomitan-api` | Needs Python, a native-messaging install and a browser running Yomitan; the app would depend on that browser |
| Switch to Electron | Proven (§2), but you prefer Rust |

## 2. The Electron evidence (kept as the fallback)

Source: pull request #113 of `blankiekun/chimimouryou`, "an electron shell for the standalone
edition, with yomitan" (merged). Measured on Linux under Xvfb with **Electron 44.7.0** and an
**unmodified Yomitan 26.10.12.0 Chrome build**.

| Fact reported in the PR | Meaning |
|---|---|
| Loaded with `session.extensions.loadExtension`; Yomitan's service worker and offscreen document run | It works |
| Electron has no `chrome.permissions`; a ~50-line preload shim adds it; no Yomitan file changed | Small shim needed |
| Yomitan's content scripts match only `http(s)://` and `file://`; the app is served from a fixed `http://127.0.0.1:<port>` | Needs a fixed loopback origin |
| An unpacked extension's ID comes from its folder; the PR copies it to `<userData>/yomitan` once per version | Keeps dictionaries and settings |
| Shift+hover opened Yomitan's popup; a dictionary imported in Yomitan's settings survived a packaged build | The behaviour we would want |
| Not verified there: Windows/macOS, clipboard features; the welcome page does not open | Linux only |

Current versions: Yomitan **26.11.10.0** (2026-11-10, asset `yomitan-chrome.zip`, **GPL-3.0**);
Electron 44.x tag on npm is 44.11.6, latest 45.5.0. A third-party gist reports MV3 service-worker
registration failing on Electron 43.0.0 (unverified).

## 3. How the browser panel works

- **Server:** the Rust core runs `axum` bound to `127.0.0.1` only, on a fixed port from settings.
  It serves a read-only **panel page** (a second Vite entry that reuses the same `LineRow`
  component as the in-app panel) and a **WebSocket** that sends each new analyzed line, plus the
  last N lines when the page connects.
- **Page markup:** plain DOM text with `lang="ja"` and real `<ruby>`; no canvas, so Yomitan can
  read it. Our own hover tip and word card also work there.
- **In the app:** a **Browser** button in the panel header and a menu item open the page in your
  default browser.
- **Dictionaries:** import them in Yomitan once, in your browser. Our own JMdict copy is separate
  and feeds glosses, the word card and flashcards. Both can come from the same JMdict release.
- **Limit:** Yomitan scans the panel text only. The game screen is pixels.
- **Privacy:** loopback only, read-only, nothing leaves the machine.

## 4. Risks and unknowns

| Risk | Note |
|---|---|
| The browser-panel idea is general practice, not tested by me | Confirm in M0: open the page in your browser and hover a word |
| A second window (the browser) is part of the workflow | The in-app word card is the baseline when you do not want to switch |
| Another program may already hold the port | Pick a fixed port; show a clear error; allow changing it in Settings |
| **Licence (GPL-3.0)** | With this plan we do not bundle Yomitan at all (you install it in your own browser), which avoids the redistribution question. Not legal advice |
| If you later want Yomitan inside the window | Use Electron (§2), or revisit Tauri's CEF runtime once it leaves alpha |

## Sources

- [chimimouryou PR #113](https://github.com/blankiekun/chimimouryou/pull/113): Electron shell with Yomitan
- [Electron: Chrome Extension Support](https://www.electronjs.org/docs/latest/api/extensions)
- [Tauri: webview versions](https://v2.tauri.app/reference/webview-versions/)
- [tauri-apps/wry](https://github.com/tauri-apps/wry): the web view library, including its extension settings
- [tauri-apps/cef-rs](https://github.com/tauri-apps/cef-rs) and [`tauri-runtime-cef`](https://crates.io/crates/tauri-runtime-cef)
- [yomidevs/yomitan](https://github.com/yomidevs/yomitan) and [yomidevs/yomitan-api](https://github.com/yomidevs/yomitan-api)
