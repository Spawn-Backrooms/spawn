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

describe('validateText refuses multi-letter folds mixed into new text', () => {
  // A multi-letter fold inside a plain word reads as the plain
  // spelling in wallets while remaining a distinct token identity.
  // Notation keeps passing.
  it.each([
    ['fi ligature', 'Neon \ufb01le'],
    ['ffi ligature', 'o\ufb03ce'],
    ['ff ligature', 'Neon \ufb00ect'],
    ['st ligature initial', '\ufb05ar Neon'],
    ['roman eight trailing', 'Neon\u2167'],
    ['roman eight initial', '\u2167eon'],
    ['squared kt trailing', 'Neon\u33cf'],
    ['squared kg trailing', 'Neon\u338f'],
    ['enclosed dj trailing', 'Neon\u{1f190}'],
    ['numero trailing', 'Neon\u2116'],
    ['fi ligature after digits', 'Neon42\ufb01'],
    ['fi ligature after accented letter', 'caf\u00e9\ufb01'],
    ['fi ligature after combining mark', 'Neon\u0301\ufb01'],
    ['roman eight after digit', 'room8\u2167'],
    ['fi ligature after hyphen', 'neon-\ufb01'],
    ['fi ligature before hyphen', '\ufb01-neon'],
    ['fi ligature after underscore', 'neon_\ufb01'],
    ['fi ligature after dot', 'neon.\ufb01'],
    ['roman eight after hyphen', 'Room-\u2167'],
  ])('refuses %s in a token name or symbol', (_label, form) => {
    expect(() => validatePublicMetadata({ ...metadata, name: form })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `S${form}` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps notation and plain names', () => {
    expect(() => validateText('Neon Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Room \u2167', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Neon 5\u338f', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Neon\u2122', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u0132ssel Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('caf\u00e9 Neon', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('Neon \ufb01le', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew Neon \ufb01le hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('Neon \ufb01le', 32, 'INVALID_NAME', { multiLetterFold: 'stored' })).not.toThrow();
    // The widened adjacency is new-writes only too: a historical
    // digit-adjacent fold still replays under the waiver.
    expect(() => validateText('Neon42\ufb01', 32, 'INVALID_NAME', { multiLetterFold: 'stored' })).not.toThrow();
    expect(() => validateText('neon-\ufb01', 32, 'INVALID_NAME', { multiLetterFold: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText('Neon \ufb01le\u200b', 32, 'INVALID_NAME', { multiLetterFold: 'stored' })).toThrow();
    expect(() => validateText('Neon \ufb01le\u2028Live', 32, 'INVALID_NAME', { multiLetterFold: 'stored' })).toThrow();
  });
});
