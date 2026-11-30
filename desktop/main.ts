// Electron shell: one window on a fixed loopback origin, Yomitan loaded as an extension, ROM/save IPC.
import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell, type Extension } from 'electron';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { listRoms, readRom, readSave, saveTestFrame, writeSave } from './files.ts';
import { isolationHeaders, serve } from './serve.ts';

// productName would move userData: keep the package-name folder fetch-yomitan.ts uses, so all builds share one profile.
// An explicit --user-data-dir (tests on a scratch profile) still wins.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), 'gba-text-reader'));

const PORT = 38417; // APP_PORT in app/src/contracts.ts
const ORIGIN = `http://127.0.0.1:${PORT}`;
const dev = process.argv.includes('--dev');
const root = app.getAppPath();
// Inside an AppImage the app path is a read-only mount; APPIMAGE is the AppImage file, so GBA/ sits next to it.
// isPackaged: a dev run started from another AppImage's terminal inherits that variable.
const gbaDir = process.env.GBA_DIR || join(app.isPackaged && process.env.APPIMAGE ? dirname(process.env.APPIMAGE) : root, 'GBA');
const savesDir = join(gbaDir, 'saves');
const yomitanDir = join(app.getPath('userData'), 'yomitan');
const headers = isolationHeaders(process.env.APP_COEP);

let win: BrowserWindow | null = null;
let yomitan: Extension | null = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(start);
}

async function start() {
  try {
    if (dev) {
      const { createServer } = await import('vite');
      const vite = await createServer({ configFile: join(root, 'app/vite.config.ts'), server: { headers } });
      await vite.listen();
    } else {
      await serve(join(root, 'dist'), PORT, headers);
    }
  } catch (e) {
    const msg = `Cannot serve the app on ${ORIGIN}: ${(e as Error).message}\nIs another copy (or another program) using port ${PORT}?`;
    console.error(msg);
    dialog.showErrorBox('Port in use', msg);
    return app.exit(1);
  }

  const shim = join(import.meta.dirname, '../yomitan-shim.cjs');
  session.defaultSession.registerPreloadScript({ type: 'frame', filePath: shim });
  session.defaultSession.registerPreloadScript({ type: 'service-worker', filePath: shim });
  // Chromium's spellchecker downloads its dictionaries from a Google server; this app sends nothing out.
  session.defaultSession.setSpellCheckerEnabled(false);
  // A broken Yomitan folder must not stop the app from opening.
  const loaded = existsSync(join(yomitanDir, 'manifest.json'))
    ? await session.defaultSession.extensions.loadExtension(yomitanDir).catch((e: Error) => console.error(`Yomitan failed to load: ${e.message}`))
    : null;
  if (loaded) {
    yomitan = loaded;
    console.log(`Yomitan ${yomitan.version} loaded from ${yomitanDir}`);
    // Under COEP the page blocks Yomitan's popup iframe (ERR_BLOCKED_BY_RESPONSE) unless the frame opts in.
    const coep = headers['Cross-Origin-Embedder-Policy'];
    if (coep) {
      session.defaultSession.webRequest.onHeadersReceived({ urls: [`${yomitan.url}*`] }, (d, cb) =>
        cb(d.resourceType !== 'subFrame' ? {} : {
          responseHeaders: { ...d.responseHeaders, 'Cross-Origin-Embedder-Policy': [coep], 'Cross-Origin-Resource-Policy': ['cross-origin'] },
        }),
      );
    }
  } else {
    console.warn(`Yomitan is not loaded from ${yomitanDir}; run "npm run fetch:yomitan". Starting without it.`);
  }

  registerIpc();
  Menu.setApplicationMenu(menu());
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: app.getName(),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload.cjs'),
      additionalArguments: dev ? ['--app-dev'] : [],
    },
  });
  // window.platform must only ever be reachable from our own origin.
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGIN + '/')) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('page-title-updated', (e) => e.preventDefault()); // the window keeps the product name, not the page's <title>
  win.on('closed', () => (win = null));
  await win.loadURL(ORIGIN + '/');
}

function openYomitanPage(page: string) {
  if (!yomitan) {
    dialog.showMessageBox({ message: `Yomitan is not installed. Run "npm run fetch:yomitan", then restart the app.` });
    return;
  }
  const w = new BrowserWindow({ width: 1000, height: 800 });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); // links in Yomitan's pages must not open the web inside the app
  void w.loadURL(`${yomitan.url}${page}`);
}

async function openGbaFolder() {
  await mkdir(gbaDir, { recursive: true });
  await shell.openPath(gbaDir);
}

// Closing the window quits the app; a save still being written must finish first.
const writing = new Set<Promise<void>>();
app.on('will-quit', (e) => {
  if (!writing.size) return;
  e.preventDefault();
  void Promise.allSettled([...writing]).then(() => app.quit());
});

function registerIpc() {
  const handle = (name: string, fn: (...args: any[]) => unknown) =>
    ipcMain.handle(`platform:${name}`, (e, ...args) => {
      if (!e.senderFrame || new URL(e.senderFrame.url).origin !== ORIGIN) throw new Error('not allowed');
      return fn(...args);
    });
  handle('listRoms', () => listRoms(gbaDir));
  handle('readRom', (name) => readRom(gbaDir, name));
  handle('readSave', (name) => readSave(savesDir, name));
  handle('writeSave', (name, bytes) => {
    const p = writeSave(savesDir, name, bytes);
    writing.add(p);
    return p.finally(() => writing.delete(p));
  });
  handle('openGbaFolder', openGbaFolder);
  handle('openYomitanSettings', () => openYomitanPage('settings.html'));
  if (dev) handle('saveTestFrame', (game, png, text, regions) => saveTestFrame(join(root, 'test/frames'), game, png, text, regions));
}

function menu() {
  return Menu.buildFromTemplate([
    { label: 'File', submenu: [{ label: 'Open GBA folder', click: () => void openGbaFolder() }, { role: 'quit' }] },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    {
      label: 'Yomitan',
      submenu: [
        { label: 'Settings', click: () => openYomitanPage('settings.html') },
        { label: 'Search', click: () => openYomitanPage('search.html') },
      ],
    },
    { label: 'Help', submenu: [{ label: 'About and licences', click: () => void dialog.showMessageBox({ message: app.getName(), detail: about() }) }] },
  ]);
}

// Attribution the licences require (docs/project_brief.md, Constraints → Legal).
const about = () => `Version ${app.getVersion()}. Everything runs on this computer; the app sends nothing out.

Bundled or loaded software:
• Yomitan ${yomitan?.version ?? '(not installed)'}: GPL-3.0 (loaded unmodified; its LICENSE is in the yomitan folder of the app's data directory)
• mGBA (WebAssembly build @thenick775/mgba-wasm): MPL-2.0
• Tesseract.js and Tesseract Japanese data: Apache-2.0
• manga-ocr model by kha-white (ONNX conversion by onnx-community): Apache-2.0
• MeikiOCR models by rtr46: LGPL-3.0
• ONNX Runtime Web: MIT
• kuromoji and the IPADIC dictionary: Apache-2.0 and the NAIST licence
• ts-fsrs, WanaKana, React, Vite, Electron and Chromium: their own open-source licences

Dictionary data:
JMdict and KANJIDIC2 are the property of the Electronic Dictionary Research and Development Group (EDRDG) and are used under its licence, CC BY-SA 4.0, via the jmdict-simplified project. The licence text and the release used are under Settings → Data.

No game is included. Use ROMs you dumped yourself.`;
