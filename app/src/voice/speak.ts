// System Japanese voice (docs/architecture.md §3.9). On Linux this needs speech-dispatcher with a ja voice.

const jaVoice = (uri?: string) =>
  speechSynthesis.getVoices().find((v) => (uri ? v.voiceURI === uri : v.lang.startsWith('ja')));

export const hasJaVoice = () => !!jaVoice();

/** Speaks Japanese text. Returns false when no Japanese voice is installed (nothing is played). */
export function speak(text: string, voiceUri?: string): boolean {
  const voice = jaVoice(voiceUri) ?? jaVoice();
  if (!voice) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = 'ja-JP';
  speechSynthesis.speak(u);
  return true;
}
