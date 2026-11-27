// Manual test page for the Text tab: http://127.0.0.1:<port>/dev/panel.html (not part of the app).
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Line, RomMeta, Settings } from '../src/contracts.ts';
import { importDict } from '../src/dict/dict.ts';
import { TextTab } from '../src/ui/panel/TextTab.tsx';
import { SettingsProvider, useSettings } from '../src/ui/shared.tsx';
import '../src/ui/theme.css';

const rom: RomMeta = { id: 'dev', fileName: 'dev.gba', title: 'DEV', addedAt: 0, names: ['成歩堂', '御剣', '真宵'] };

const TEXTS: [string, string?][] = [
  ['異議あり！', '成歩堂'],
  ['弁護側は、被告人の無実を証明する証拠を提出します。', '成歩堂'],
  ['ふーん。そんなこと、だれがしんじるのかな？', '真宵'],
  ['ズバババーン！ギュイーン！'],
  ['御剣検事は、その証拠が捏造されたものだと主張していますが、私にはどうしても信じられません。なぜなら、事件の夜、被告人は別の場所にいたはずだからです。', '裁判長'],
  ['陸が見えたぞ！さあ、到着だ。', 'ナギサ船長'],
];

function Page() {
  const [lines, setLines] = useState<Line[]>(TEXTS.map(([text, speaker], k) => ({ id: `dev/${k}`, romId: 'dev', at: k, text, speaker, frameHash: '' })));
  const [index, setIndex] = useState(lines.length - 1);
  const { settings, update } = useSettings();
  const toggle = (k: keyof Settings) => (
    <label>
      <input type="checkbox" checked={!!settings[k]} onChange={(e) => update({ [k]: e.target.checked })} /> {k}
    </label>
  );
  return (
    <div style={{ display: 'flex', height: '100%' }}>
      <aside style={{ flex: 1, padding: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
        {toggle('furigana')}
        {toggle('romaji')}
        {toggle('glossUnderWords')}
        {toggle('grammarBox')}
        {toggle('hoverTip')}
        <select value={settings.levelPreset} onChange={(e) => update({ levelPreset: e.target.value as Settings['levelPreset'] })}>
          {['starter', 'building', 'reading', 'immersion', 'custom'].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select value={settings.grammarLevelCutoff ?? ''} onChange={(e) => update({ grammarLevelCutoff: (e.target.value || undefined) as Settings['grammarLevelCutoff'] })}>
          <option value="">no cutoff</option>
          {['N5', 'N4', 'N3', 'N2', 'N1'].map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <button id="dev-add" onClick={() => setLines((l) => [...l, { id: `dev/${l.length}`, romId: 'dev', at: l.length, text: 'ありがとう。また明日会おうね。', frameHash: '' }])}>
          add line
        </button>
        <pre id="dev-log" style={{ whiteSpace: 'pre-wrap' }} />
      </aside>
      <div style={{ width: settings.panelWidth, borderLeft: '1px solid var(--border)', overflow: 'auto' }}>
        <TextTab
          rom={rom}
          lines={lines}
          index={index}
          onIndex={setIndex}
          onLineChange={(line) => setLines((ls) => ls.map((l) => (l.id === line.id ? line : l)))}
          onLineDelete={(id) => setLines((ls) => ls.filter((l) => l.id !== id))}
        />
      </div>
    </div>
  );
}

function Boot() {
  const [ready, setReady] = useState('Importing dictionary…');
  useEffect(() => {
    importDict((n, total) => setReady(`Importing dictionary… ${Math.round((n / total) * 100)}%`)).then(() => setReady(''));
  }, []);
  return ready ? <p>{ready}</p> : <Page />;
}

createRoot(document.getElementById('root')!).render(
  <SettingsProvider>
    <Boot />
  </SettingsProvider>,
);
