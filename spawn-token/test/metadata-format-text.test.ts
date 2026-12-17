import { describe, expect, it } from 'vitest';
import { validatePublicMetadata, validateText } from '../src/metadata.js';

const metadata = {
  name: 'Neon Karaoke',
  symbol: 'SPWN',
  description: 'Fictional archivist',
  image: 'https://assets.example.org/image.png',
  showName: true,
  createdOn: 'https://spawn.example.org',
};

describe('validateText refuses invisible format characters in new text', () => {
  it.each([
    ['U+061C', 'SPWN\u061c'],
    ['U+180E', 'SPWN\u180e'],
    ['U+206A', 'SPWN\u206a'],
    ['U+FFF9', 'SPWN\ufff9'],
  ])('refuses %s in a token name or symbol', (_label, value) => {
    expect(() => validatePublicMetadata({ ...metadata, name: value })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: value })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('still accepts ZWNJ and ZWJ in new text', () => {
    expect(() => validateText('A\u200cB', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('A\u200dB', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored and visible free text readable', () => {
    expect(() => validateText('SPWN\u061c', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew \u061c hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
  });
});

describe('complete subdivision flag emoji remain valid names', () => {
  const wales = '\u{1f3f4}\u{e0067}\u{e0062}\u{e0077}\u{e006c}\u{e0073}\u{e007f}';
  it.each(['gbeng', 'gbsct', 'gbwls'])('accepts the %s flag sequence unchanged on fresh names', region => {
    const flag = '\u{1f3f4}' + [...region].map(char => String.fromCodePoint(0xe0000 + char.charCodeAt(0))).join('') + '\u{e007f}';
    expect(() => validatePublicMetadata({ ...metadata, name: flag })).not.toThrow();
    expect(() => validateText(flag, 32, 'INVALID_NAME')).not.toThrow();
  });
  it('still rejects stray and incomplete invisible tag sequences', () => {
    expect(() => validateText('SPWN\u{e0067}', 32, 'INVALID_NAME')).toThrow();
    expect(() => validateText(wales.slice(0, -2), 32, 'INVALID_NAME')).toThrow();
  });
  it('preserves descriptions and stored tag-bearing text', () => {
    expect(() => validatePublicMetadata({ ...metadata, description: wales })).not.toThrow();
    expect(() => validateText('SPWN\u{e0067}', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
  });
});

describe('validateText refuses presentation forms mixed into new text', () => {
  // An Arabic or Hebrew presentation form inside a plain word
  // reads as the plain spelling in wallets while remaining a
  // distinct token identity. One spelling per word keeps passing.
  it.each([
    ['Arabic presentation medial', '\u0627\u0644\u0633\ufee0\u0627\u0645'],
    ['Arabic presentation initial', '\ufeb3\u0644\u0633\u0644\u0627\u0645'],
    ['Arabic presentation trailing', '\u0627\u0644\u0633\u0644\u0627\ufedf'],
    ['Allah ligature attached', '\u0627\u0644\ufdf2'],
    ['Hebrew presentation medial', '\u05e9\ufb2a\u05dc\u05d5\u05dd'],
    ['Hebrew presentation initial', '\ufb2a\u05dc\u05d5\u05dd'],
    ['Hebrew presentation trailing', '\u05e9\u05dc\u05d5\ufb26'],
  ])('refuses %s in a token name or symbol', (_label, form) => {
    expect(() => validatePublicMetadata({ ...metadata, name: form })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `S${form}` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps one spelling per word and plain names', () => {
    expect(() => validateText('Neon Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u0627\u0644\u0633\u0644\u0627\u0645', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\ufeb3\ufedf\ufeb3\ufefc\ufedf', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u05e9\u05dc\u05d5\u05dd', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\ufb21\ufb25\ufb26', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u0645\u062d\u0645\u062f \ufdfa', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('\u0627\u0644\u0633\ufee0\u0627\u0645', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew \u0627\u0644\u0633\ufee0\u0627\u0645 hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('\u0627\u0644\u0633\ufee0\u0627\u0645', 32, 'INVALID_NAME', { presentationForm: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText('\u30cd\uff75\u30f3\u200b', 32, 'INVALID_NAME', { presentationForm: 'stored' })).toThrow();
    expect(() => validateText('\u30cd\uff75\u30f3\u2028Live', 32, 'INVALID_NAME', { presentationForm: 'stored' })).toThrow();
  });
});
