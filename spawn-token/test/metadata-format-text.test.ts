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

describe('validateText refuses khutsuri Georgian letters mixed into new text', () => {
  // A khutsuri letter fused into a modern Georgian name reads
  // as the modern spelling in wallets while remaining a distinct
  // token identity. A wholly khutsuri word keeps passing.
  it.each([
    ['Asomtavruli ban', '\u10d0\u10a1\u10d2 Neon'],
    ['Nuskhuri ban', '\u10d0\u2d01\u10d2 Neon'],
    ['Asomtavruli an first', '\u10a0\u10d1\u10d2 Neon'],
    ['Nuskhuri gan last', '\u10d0\u10d1\u2d02 Neon'],
    ['Nuskhuri after Mtavruli', '\u1c90\u2d01\u10d2 Neon'],
    ['Asomtavruli before Mtavruli', '\u10a0\u1c91\u10d2 Neon'],
    ['Nuskhuri rae last', '\u10d1\u10d2\u2d1a Neon'],
    ['combining mark before Asomtavruli', '\u10d0\u0301\u10a1\u10d2 Neon'],
    ['ZWJ before Asomtavruli', '\u10d0\u200d\u10a1\u10d2 Neon'],
    ['combining marks both sides', '\u10d0\u0301\u10a1\u0301\u10d2 Neon'],
    ['ZWJ both sides', '\u10d0\u200d\u10a1\u200d\u10d2 Neon'],
  ])('refuses %s in a token name or symbol', (_label, form) => {
    expect(() => validatePublicMetadata({ ...metadata, name: form })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `S${form.slice(0, 3)}` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps wholly khutsuri words, modern spellings and capitalisation', () => {
    expect(() => validateText('Neon Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u10a0\u10a1\u10a2 Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u2d00\u2d01\u2d02 Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u1c90\u10d1\u10d2 Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u10a0 Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u10a0\u0301\u10a1\u10a2 Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u10a0\u200d\u10a1\u10a2 Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u10d0\u0301\u10d1\u10d2 Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('H\u2082O Neon', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('\u10d0\u10a1\u10d2 Neon', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew \u10d0\u10a1\u10d2 hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('\u10d0\u10a1\u10d2 Neon', 32, 'INVALID_NAME', { georgianRespelling: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText('\u10d0\u10a1\u10d2 Neon\u200b', 32, 'INVALID_NAME', { georgianRespelling: 'stored' })).toThrow();
    expect(() => validateText('\u10d0\u10a1\u10d2 Neon\u2028Live', 32, 'INVALID_NAME', { georgianRespelling: 'stored' })).toThrow();
  });
});
