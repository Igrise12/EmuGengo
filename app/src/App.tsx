import { useEffect, useState } from 'react';
import { version } from '../../package.json';
import type { RomMeta } from './contracts.ts';
import { importDict } from './dict/dict.ts';
import { SettingsProvider, useSettings } from './ui/shared.tsx';
import { Library } from './ui/play/Library.tsx';
import { Play } from './ui/play/Play.tsx';
import { WhatsNew } from './ui/WhatsNew.tsx';
import './ui/play/play.css';

export function App() {
  return (
    <SettingsProvider>
      <Root />
    </SettingsProvider>
  );
}

type DictState = { done: number; total: number } | 'ready' | Error;

function Root() {
  const { settings } = useSettings();
  const [dict, setDict] = useState<DictState>({ done: 0, total: 0 });
  const [game, setGame] = useState<{ rom: RomMeta; bytes?: Uint8Array; fresh?: boolean } | null>(null);
  const [news, setNews] = useState(false);

  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      (document.documentElement.dataset.theme = settings.theme === 'system' ? (dark.matches ? 'dark' : 'light') : settings.theme);
    apply();
    dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  }, [settings.theme]);

  const loadDict = () => {
    setDict({ done: 0, total: 0 });
    importDict((done, total) => setDict({ done, total })).then(
      () => setDict('ready'),
      (e: Error) => setDict(e),
    );
  };
  useEffect(loadDict, []);

  if (dict !== 'ready' && !(dict instanceof Error)) {
    return (
      <main className="play-splash">
        <h1>Preparing the dictionary</h1>
        <p>This happens once, on first start.</p>
        <progress
          className="play-progress"
          aria-label="Dictionary import"
          max={dict.total || undefined}
          value={dict.total ? dict.done : undefined}
        />
      </main>
    );
  }

  return (
    <>
      {dict instanceof Error && (
        <div className="play-banner" role="alert">
          The dictionary could not be loaded ({dict.message}). Word meanings will be missing.{' '}
          <button className="play-btn" onClick={loadDict}>
            Try again
          </button>
        </div>
      )}
      {game ? (
        <Play key={game.rom.id} rom={game.rom} bytes={game.bytes} fresh={game.fresh} onExit={() => setGame(null)} />
      ) : (
        <Library onPlay={(rom, bytes, fresh) => setGame({ rom, bytes, fresh })} />
      )}
      {game ? (
        // Not a button while a game runs: a dialog Play does not know about would leave the game running behind it.
        <small className="app-version">v{version}</small>
      ) : (
        <button className="app-version" aria-label={`Version ${version}, what's new`} onClick={() => setNews(true)}>
          v{version}
        </button>
      )}
      {news && <WhatsNew onClose={() => setNews(false)} />}
    </>
  );
}
