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

describe('validateText refuses combining marks without a base in new names and symbols', () => {
  // A combining mark at the start or after a space or hyphen has nothing
  // to render on in wallets, so a marked name displays as the plain name
  // while remaining a distinct token identity.
  it.each([
    ['U+0301', '\u0301'],
    ['U+20DD', '\u20dd'],
    ['U+093E', '\u093e'],
    ['U+05B0', '\u05b0'],
    ['U+0E31', '\u0e31'],
    ['U+20E3', '\u20e3'],
  ])('refuses baseless %s in a token name or symbol', (_label, mark) => {
    expect(() => validatePublicMetadata({ ...metadata, name: `${mark}Neon Karaoke` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `SP ${mark}WN` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps marks on a base, and stored/visible text readable', () => {
    expect(() => validateText('Cafe\u0301 Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u0915\u093e Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('1\u20e3 Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u0301Neon', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew \u0301 hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
  });
});
