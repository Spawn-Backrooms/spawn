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

describe('validateText refuses cuneiform signs mixed into new text', () => {
  it.each([
    ['cuneiform sign in Latin word', 'Neon\u{1202d} Karaoke'],
    ['cuneiform sign before word', '\u{1202d}on Karaoke'],
    ['first cuneiform sign in word', 'Neo\u{12000} Karaoke'],
    ['cuneiform sign in Han word', '東京\u{1202d} Neon'],
    ['last cuneiform sign in word', 'Neon\u{12399} Karaoke'],
    ['Early Dynastic cuneiform sign in word', 'Neon\u{12543} Karaoke'],
    ['cuneiform sign fused with accent', '\u{1202d}é Neon'],
  ])('refuses %s in a token name or symbol', (_label, form) => {
    expect(() => validatePublicMetadata({ ...metadata, name: form })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: 'Neon\u{1202d}' })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps wholly cuneiform words, print words and notation', () => {
    expect(() => validateText('Neon Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u{1202d}\u{12100}\u{1202d} Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u{12000}\u{12001}\u{12002} Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('H\u2082O Neon', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('Neon\u{1202d} Karaoke', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew Neon\u{1202d} hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('Neon\u{1202d} Karaoke', 32, 'INVALID_NAME', { cuneiformSign: 'stored' })).not.toThrow();
    expect(() => validateText('Neon\u{1202d} Karaoke\u200b', 32, 'INVALID_NAME', { cuneiformSign: 'stored' })).toThrow();
    expect(() => validateText('Neon\u{1202d} Karaoke\u2028Live', 32, 'INVALID_NAME', { cuneiformSign: 'stored' })).toThrow();
  });
});
