// Game menu (design §2.9): save/load slots and autosave, speed, fullscreen, text size, controls, settings.
import { useEffect, useState } from 'react';
import type { EmuCore, RomMeta } from '../../contracts.ts';
import { consoleOf } from '../../consoles/index.ts';
import { platform } from '../../platform/index.ts';
import { useSettings } from '../shared.tsx';
import { AUTOSAVE_SLOT, noStatesNote, saveName, SLOTS } from './logic.ts';
import { Modal } from './Modal.tsx';
import type { Dialog } from './Play.tsx';

export const SPEEDS = [0.5, 1, 2, 3];
export const TEXT_SIZES: [string, number][] = [
  ['Small', 0.85],
  ['Normal', 1],
  ['Large', 1.2],
  ['Extra large', 1.45],
];

interface Props {
  rom: RomMeta;
  emu: EmuCore;
  hints: boolean;
  onHints(on: boolean): void;
  onSaveSlot(slot: number): Promise<void>;
  onNavigate(d: Dialog): void;
  /** Place and size the console's screens (only called for a console that has ConsoleDef.screens). */
  onArrange(): void;
  /** Back to games; reloads the window for a console that needs it (Play). */
  onExit(): void;
  say(msg: string): void;
}

export function GameMenu({ rom, emu, hints, onHints, onSaveSlot, onNavigate, onArrange, onExit, say }: Props) {
  const { settings, update } = useSettings();
  const [states, setStates] = useState<Record<number, Uint8Array | null>>({});
  const close = () => onNavigate(null);
  const def = consoleOf(rom);

  useEffect(() => {
    if (!def.states) return;
    void Promise.all([AUTOSAVE_SLOT, ...SLOTS].map(async (n) => [n, await platform.readSave(def.id, saveName(rom.fileName, `state${n}`))] as const)).then(
      (list) => setStates(Object.fromEntries(list)),
    );
  }, []);

  async function save(n: number) {
    try {
      await onSaveSlot(n);
      say(`Saved to slot ${n}`);
      close();
    } catch (e) {
      say(`Could not save: ${(e as Error).message}`);
    }
  }

  async function load(n: number) {
    const s = states[n];
    if (!s) return;
    try {
      await emu.loadState(s);
      say(n === AUTOSAVE_SLOT ? 'Loaded the autosave' : `Loaded slot ${n}`);
      close();
    } catch (e) {
      say(`Could not load: ${(e as Error).message}`);
    }
  }

  return (
    <Modal title="Menu" onClose={close} className="play-menu">
      <div className="play-menu-body">
        <button className="play-btn play-btn-primary" onClick={close} autoFocus>
          Resume
        </button>

        <fieldset className="play-group">
          <legend>Save and load</legend>
          {!def.states ? (
            <p>{noStatesNote(def)}</p>
          ) : (
            <table className="play-slots">
              <tbody>
                {SLOTS.map((n) => (
                  <tr key={n}>
                    <th scope="row">Slot {n}</th>
                    <td>
                      <button className="play-btn" onClick={() => save(n)}>
                        Save<span className="play-sr"> to slot {n}</span>
                      </button>
                    </td>
                    <td>
                      <button className="play-btn" disabled={!states[n]} onClick={() => load(n)}>
                        Load<span className="play-sr"> slot {n}</span>
                      </button>
                    </td>
                    <td className="play-dim">{states[n] ? '' : 'empty'}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">Autosave</th>
                  <td />
                  <td>
                    <button className="play-btn" disabled={!states[AUTOSAVE_SLOT]} onClick={() => load(AUTOSAVE_SLOT)}>
                      Load<span className="play-sr"> autosave</span>
                    </button>
                  </td>
                  <td className="play-dim">
                    {states[AUTOSAVE_SLOT] ? '' : 'none yet'}
                    {settings.autosaveSec ? '' : ' (off)'}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </fieldset>

        <fieldset className="play-group">
          <legend>Game speed</legend>
          <div className="play-row">
            {SPEEDS.map((s) => (
              <label key={s} className="play-choice">
                <input type="radio" name="speed" checked={settings.speed === s} onChange={() => update({ speed: s })} /> {s}×
              </label>
            ))}
          </div>
        </fieldset>

        <label className="play-field">
          Text size
          <select value={settings.textSize} onChange={(e) => update({ textSize: Number(e.target.value) })}>
            {TEXT_SIZES.map(([label, v]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <div className="play-row">
          <button
            className="play-btn"
            onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}
          >
            {document.fullscreenElement ? 'Leave fullscreen' : 'Fullscreen'}
          </button>
          <label className="play-choice">
            <input type="checkbox" checked={hints} onChange={(e) => onHints(e.target.checked)} /> Show key hints
          </label>
        </div>

        <div className="play-row">
          <button className="play-btn" onClick={() => onNavigate({ kind: 'boxes' })}>
            Mark the text boxes…
          </button>
          {def.screens && (
            <button className="play-btn" onClick={onArrange}>
              Arrange the screens…
            </button>
          )}
          <button className="play-btn" onClick={() => onNavigate({ kind: 'settings', section: 'controls' })}>
            Controls…
          </button>
          <button className="play-btn" onClick={() => onNavigate({ kind: 'settings' })}>
            All settings…
          </button>
        </div>

        <button className="play-btn" onClick={onExit}>
          Back to games
        </button>
      </div>
    </Modal>
  );
}
