import { describe, expect, it } from 'vitest';
import { heardText, micProblem, recogniser, spoken } from './voice';

describe('voice', () => {
  it('finds the recogniser under either name, or says there is none', () => {
    class R {}
    expect(recogniser({ SpeechRecognition: R })).toBe(R);
    expect(recogniser({ webkitSpeechRecognition: R })).toBe(R);
    expect(recogniser({})).toBeNull();
  });
  it('adds what was heard after what was typed', () => {
    expect(heardText('', [[{ transcript: 'which orders ' }], [{ transcript: 'are late' }]])).toBe('which orders are late');
    expect(heardText('About 637111:', [[{ transcript: 'move it to today' }]])).toBe('About 637111: move it to today');
  });
  it('explains a blocked mic and stays quiet when stopped on purpose', () => {
    expect(micProblem('not-allowed')).toContain('blocked');
    expect(micProblem('aborted')).toBeNull();
  });
  it('reads a reply without its formatting', () => {
    expect(spoken('**Two** orders are late:\n- #637111\n- order #637112')).toBe('Two orders are late: order 637111. order 637112');
    expect(spoken('See [the order](https://x.test/1) https://x.test/2')).toBe('See the order');
  });
});
