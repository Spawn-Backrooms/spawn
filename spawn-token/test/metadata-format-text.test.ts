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

describe('validateText refuses small-form phonetic letters mixed into new text', () => {
  // A small-form phonetic letter mixed into a plain name reads
  // as the plain spelling in wallets while remaining a distinct
  // token identity. A wholly small-form word keeps passing.
  it.each([
    ['small capital K', 'Neon\u1d0bKaraoke'],
    ['small capital A', 'Neon\u1d00Karaoke'],
    ['small capital U', 'Neon\u1d1cKaraoke'],
    ['small ue', 'Neon\u1d6bKaraoke'],
    ['small en', 'Neon\u1d78Karaoke'],
    ['small b with palatal hook', 'Neon\u1d80Karaoke'],
    ['small e with retroflex hook', 'Neon\u1d9aKaraoke'],
  ])('refuses %s in a token name or symbol', (_label, form) => {
    expect(() => validatePublicMetadata({ ...metadata, name: form })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `S${form}` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps wholly small-form words, plain spellings and notation', () => {
    expect(() => validateText('Neon Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u1d0e\u1d07\u1d0f\u1d0e Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u1d0b Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('S\u0259ma Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('H\u2082O Neon', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('Neon\u1d0bKaraoke', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew Neon\u1d0bKaraoke hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('Neon\u1d0bKaraoke', 32, 'INVALID_NAME', { phoneticLetter: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText('Neon\u1d0bKaraoke\u200b', 32, 'INVALID_NAME', { phoneticLetter: 'stored' })).toThrow();
    expect(() => validateText('Neon\u1d0bKaraoke\u2028Live', 32, 'INVALID_NAME', { phoneticLetter: 'stored' })).toThrow();
  });
});
