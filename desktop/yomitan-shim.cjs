// Session preload for frames and service workers. Electron has no chrome.permissions, which Yomitan's
// backend, settings and search pages call; this adds a stand-in that reports the manifest's permissions
// as granted. Optional permissions (clipboardRead, nativeMessaging) cannot be granted in Electron.
const { contextBridge } = require('electron');

contextBridge.executeInMainWorld({
  func: () => {
    if (globalThis.location?.protocol !== 'chrome-extension:' || !globalThis.chrome?.runtime?.getManifest) return;
    if (chrome.permissions) return;
    const manifest = chrome.runtime.getManifest();
    const granted = { permissions: manifest.permissions ?? [], origins: manifest.host_permissions ?? [] };
    const has = (p) =>
      (p?.permissions ?? []).every((x) => granted.permissions.includes(x)) &&
      (p?.origins ?? []).every((o) => granted.origins.includes('<all_urls>') || granted.origins.includes(o));
    // Callback style when a callback is given, promise style otherwise, like Chrome.
    const reply = (cb, value) => (typeof cb === 'function' ? void setTimeout(() => cb(value)) : Promise.resolve(value));
    const event = { addListener() {}, removeListener() {}, hasListener: () => false };
    chrome.permissions = {
      getAll: (cb) => reply(cb, { permissions: [...granted.permissions], origins: [...granted.origins] }),
      contains: (p, cb) => reply(cb, has(p)),
      request: (p, cb) => reply(cb, has(p)),
      remove: (_p, cb) => reply(cb, false),
      onAdded: event,
      onRemoved: event,
    };
  },
});
