import { describe, expect, it } from 'vitest';
import { normSize, normText } from './itemsToSetUp';

describe('normSize', () => {
  it('reads sizes written differently', () => { expect(normSize('X Large')).toBe('xl'); expect(normSize('2X Large')).toBe('2xl'); expect(normSize('XXL')).toBe('2xl'); expect(normSize('Reg XXL')).toBe('2xl'); });
  it('leaves numbers and other sizes alone', () => { expect(normSize('18')).toBe('18'); expect(normSize('ONE SIZE')).toBe('onesize'); expect(normSize(null)).toBe(''); });
});
describe('normText', () => { it('ignores case and punctuation', () => { expect(normText('Navy/French Blue')).toBe('navyfrenchblue'); }); });
