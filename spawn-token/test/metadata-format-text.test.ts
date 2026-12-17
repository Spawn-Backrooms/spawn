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

describe('validateText refuses mixed precomposed and decomposed spellings in new text', () => {
  // Precomposed and decomposed spellings mixed in one word read
  // as the plain spelling in wallets while remaining a distinct
  // token identity. One form per word keeps passing.
  it.each([
    ['Latin mixed accents', 'R\u00e9sume\u0301'],
    ['Latin mixed ring and diaeresis', '\u00c5ngstro\u0308m'],
    ['Greek mixed tonos', '\u03ac\u03bb\u03c6\u03b1\u03c9\u0301'],
    ['Cyrillic mixed breve and diaeresis', '\u0439\u0435\u0308\u043b\u043a\u0430'],
    ['Hangul syllable plus jamo syllable', '\ud55c\u1100\u1173\u11af'],
    ['partly composed Hangul syllable', '\ud558\u11ab\uae00'],
    ['partly composed Vietnamese vowel', 'Ti\u00ea\u0301ng'],
  ])('refuses %s in a token name or symbol', (_label, form) => {
    expect(() => validatePublicMetadata({ ...metadata, name: form })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `S${form}` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps one form per word and plain names', () => {
    expect(() => validateText('Neon Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('R\u00e9sum\u00e9', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Re\u0301sume\u0301', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('R\u00e9sum\u00e9 Cafe\u0301', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\ud55c\uae00', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u1112\u1161\u11ab\u1100\u1173\u11af', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('R\u00e9sume\u0301', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew R\u00e9sume\u0301 hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('R\u00e9sume\u0301', 32, 'INVALID_NAME', { canonicalForm: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText('R\u00e9sume\u0301\u200b', 32, 'INVALID_NAME', { canonicalForm: 'stored' })).toThrow();
    expect(() => validateText('R\u00e9sume\u0301\u2028Live', 32, 'INVALID_NAME', { canonicalForm: 'stored' })).toThrow();
  });
});
