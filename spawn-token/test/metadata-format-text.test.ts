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

describe('validateText refuses punctuation lookalikes between letters in new text', () => {
  // A respelling between letters or digits displays as the plain
  // punctuated token name or symbol in wallets while remaining a
  // distinct identity. Real typography keeps passing.
  it.each([
    ['fullwidth hyphen', '\uff0d'],
    ['small hyphen-minus', '\ufe63'],
    ['unicode hyphen', '\u2010'],
    ['minus sign', '\u2212'],
    ['fullwidth slash', '\uff0f'],
    ['division slash', '\u2215'],
    ['fullwidth full stop', '\uff0e'],
    ['one dot leader', '\u2024'],
    ['fullwidth colon', '\uff1a'],
    ['ratio', '\u2236'],
    ['fullwidth underscore', '\uff3f'],
    ['fullwidth at', '\uff20'],
  ])('refuses %s in a token name or symbol', (_label, form) => {
    expect(() => validatePublicMetadata({ ...metadata, name: `Neon${form}Karaoke` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `SP${form}WN` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps ASCII punctuation and real typography', () => {
    expect(() => validateText('Neon-Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Neon\u2013Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('O\u2019Brien Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Paral\u00b7lel Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u30cd\u30aa\u30f3\uff01', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('Neon\uff0dKaraoke', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew neon\uff0dkaraoke hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('Neon\uff0dKaraoke', 32, 'INVALID_NAME', { punctLookalike: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText('Neon\uff0dKaraoke\u200b', 32, 'INVALID_NAME', { punctLookalike: 'stored' })).toThrow();
    expect(() => validateText('Neon\uff0dKaraoke\u2028Live', 32, 'INVALID_NAME', { punctLookalike: 'stored' })).toThrow();
  });
});
