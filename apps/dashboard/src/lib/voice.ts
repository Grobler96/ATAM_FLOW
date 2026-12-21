// Talking to Danbot: the browser's own speech-to-text and read-aloud. No service of ours and no extra cost.

export interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}

/** The browser's speech recogniser, or null where there is none (the mic button is then not shown). */
export function recogniser(w: unknown = typeof window === 'undefined' ? undefined : window): (new () => Recognition) | null {
  const x = w as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition } | undefined;
  return x?.SpeechRecognition ?? x?.webkitSpeechRecognition ?? null;
}

/** What has been heard so far, added after anything already typed. */
export function heardText(before: string, results: ArrayLike<ArrayLike<{ transcript: string }>>): string {
  const heard = Array.from(results, (r) => r[0]?.transcript ?? '').join('').trim();
  return [before.trim(), heard].filter(Boolean).join(' ');
}

export function micProblem(code: string): string | null {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'The microphone is blocked. Allow it for this site in your browser, then try again.';
  if (code === 'no-speech') return 'I did not hear anything. Tap the mic and try again.';
  if (code === 'aborted') return null;
  return 'Voice did not work just then. You can type instead.';
}

/** A reply as it should be read out: no bold marks, bullets or link addresses. */
export function spoken(reply: string): string {
  return reply
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*([-*•]|#{1,6})\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/#(\d+)/g, 'order $1')
    .replace(/\border order\b/gi, 'order')
    .replace(/\n+/g, '. ')
    .replace(/([.:!?])\./g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const KEY = 'danbot-voice-muted';
export const isMuted = (): boolean => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const saveMuted = (m: boolean): void => { try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* private window: keep it for this visit only */ } };

export function hush(): void { if (typeof window !== 'undefined') window.speechSynthesis?.cancel(); }
// iPhones only let a page speak if it first spoke during a tap, and the answer arrives later. So say nothing, during the tap.
export function prime(): void {
  if (typeof window !== 'undefined') window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
}
export function say(reply: string): void {
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  hush();
  const u = new SpeechSynthesisUtterance(spoken(reply));
  u.lang = 'en-GB';
  window.speechSynthesis.speak(u);
}
