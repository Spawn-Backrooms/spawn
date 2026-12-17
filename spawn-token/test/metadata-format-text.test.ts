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

describe('validateText refuses mixed digit systems in new text', () => {
  // A digit run mixing systems reads as the plain number in
  // wallets while remaining a distinct token identity. A pure run
  // in any one system keeps passing.
  it.each([
    ['ascii + arabic-indic', '4\u0662'],
    ['arabic-indic + ascii', '\u06644'],
    ['arabic + extended arabic', '\u0664\u06f2'],
    ['devanagari + bengali', '\u096a\u09ea'],
    ['thai + khmer', '\u0e54\u17e2'],
    ['ascii + fullwidth', '4\uff12'],
    ['math bold + double-struck', '\u{1d7d2}\u{1d7da}'],
    ['tai tham hora + tham', '\u1a84\u1a92'],
    ['ascii + osmanya', '4\u{104a2}'],
    ['ascii + segmented', '4\u{1fbf2}'],
  ])('refuses %s in a token name or symbol', (_label, form) => {
    expect(() => validatePublicMetadata({ ...metadata, name: `Neon ${form}` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `S${form}` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps pure runs in any one system', () => {
    expect(() => validateText('Neon 42', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Neon \u0664\u0662', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Neon 42 / \u0664\u0662', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Version 2.0', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('Neon 4\u0662', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew neon 4\u0662 hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('Neon 4\u0662', 32, 'INVALID_NAME', { mixedDigits: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText('Neon 4\u0662\u200b', 32, 'INVALID_NAME', { mixedDigits: 'stored' })).toThrow();
    expect(() => validateText('Neon 4\u0662\u2028Live', 32, 'INVALID_NAME', { mixedDigits: 'stored' })).toThrow();
  });
});
