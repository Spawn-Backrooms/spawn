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

describe('validateText refuses halfwidth forms mixed into new text', () => {
  // A halfwidth kana or jamo inside a fullwidth word reads as the
  // fullwidth spelling in wallets while remaining a distinct token
  // identity. One width per word keeps passing.
  it.each([
    ['halfwidth kana medial', '\u30cd\uff75\u30f3'],
    ['halfwidth kana initial', '\uff88\u30aa\u30f3'],
    ['halfwidth kana trailing', '\u30cd\u30aa\uff9d'],
    ['halfwidth prolonged mark', '\u30cd\uff70\u30aa\u30f3'],
    ['halfwidth handakuten', '\u30cf\uff9f'],
    ['halfwidth jamo medial', '\ud55c\uffa1\uae00'],
    ['halfwidth jamo initial', '\uffa1\ud55c\uae00'],
    ['halfwidth jamo trailing', '\ud55c\uae00\uffa1'],
    ['halfwidth kana past a joiner', '\u30cd\u200d\uff75\uff9d'],
    ['halfwidth kana before a joiner', '\uff75\uff9d\u200c\u30cd'],
    ['halfwidth kana past a combining mark', '\u30cd\u0301\uff75\uff9d'],
    ['halfwidth jamo past a joiner', '\ud55c\u200d\uffa1\uffa4'],
    ['halfwidth jamo before a combining mark', '\uffa1\uffa4\u0301\ud55c'],
  ])('refuses %s in a token name or symbol', (_label, form) => {
    expect(() => validatePublicMetadata({ ...metadata, name: form })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `S${form}` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps one width per word and plain names', () => {
    expect(() => validateText('Neon Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u30cd\u30aa\u30f3', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\uff88\uff75\uff9d', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u6771\u4eac\uff80\uff9c\uff70', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\ud55c\uae00', 32, 'INVALID_NAME')).not.toThrow();
    // U+30FB separates words like a space, and a joiner inside one
    // width does not mix widths.
    expect(() => validateText('\uff88\uff75\uff9d\u30fb\uff97\uff72\uff8c\uff9e', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\uff88\u200d\uff75\uff9d', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('\u30cd\uff75\u30f3', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew \u30cd\uff75\u30f3 hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('\u30cd\uff75\u30f3', 32, 'INVALID_NAME', { halfwidthForm: 'stored' })).not.toThrow();
    expect(() => validateText('\u30cd\u200d\uff75\uff9d', 32, 'INVALID_NAME', { halfwidthForm: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText('\u30cd\uff75\u30f3\u200b', 32, 'INVALID_NAME', { halfwidthForm: 'stored' })).toThrow();
    expect(() => validateText('\u30cd\uff75\u30f3\u2028Live', 32, 'INVALID_NAME', { halfwidthForm: 'stored' })).toThrow();
  });
});
