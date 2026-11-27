// Shared by every screen: settings state and the props of the three panel tabs.
// Agents: do not edit; report a needed change to the orchestrator.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { defaultSettings, type Line, type RomMeta, type Settings } from '../contracts.ts';
import { openDb } from '../store/db.ts';
import { getSettings, saveSettings } from '../store/stores.ts';

interface SettingsApi {
  settings: Settings;
  update(patch: Partial<Settings>): void;
}

const Ctx = createContext<SettingsApi>({ settings: defaultSettings, update() {} });

export const useSettings = () => useContext(Ctx);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(defaultSettings);
  const latest = useRef(settings); // two updates in one tick must both land
  const set = (s: Settings) => setSettings((latest.current = s));
  useEffect(() => {
    openDb().then(getSettings).then(set);
  }, []);
  const update = (patch: Partial<Settings>) => {
    const next = { ...latest.current, ...patch };
    set(next);
    openDb().then((db) => saveSettings(db, next));
  };
  return <Ctx value={{ settings, update }}>{children}</Ctx>;
}

/** True while the user is typing in a field: game and panel hotkeys must not fire. */
export function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
}

export type PanelTab = 'text' | 'flashcards' | 'quiz';

/** Text tab (ui/panel/TextTab.tsx). The parent owns the history list and stores changes. */
export interface TextTabProps {
  rom: RomMeta;
  /** This game's lines, oldest first. */
  lines: Line[];
  /** Index of the line shown. */
  index: number;
  onIndex(i: number): void;
  /** After "fix text": the parent stores the changed line. */
  onLineChange(line: Line): void;
  onLineDelete(id: string): void;
}

/** Flashcards and Quiz tabs (ui/study/). `rom` is the game being played, for the default filter. */
export interface StudyTabProps {
  rom?: RomMeta;
}

/** A Settings dialog section supplied by another folder (ui/study/StudySettings.tsx). */
export interface SettingsSectionProps {
  section: 'flashcards' | 'quiz' | 'data';
}
