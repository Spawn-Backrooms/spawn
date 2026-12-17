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

describe('validateText refuses CJK radical and compatibility forms mixed into new text', () => {
  // A Kangxi radical or CJK compatibility ideograph inside a
  // plain Han word reads as the plain spelling in wallets while
  // remaining a distinct token identity. One spelling per word
  // keeps passing.
  it.each([
    ['Kangxi radical trailing', '\u6771\u4eac\u2f08'],
    ['Kangxi radical initial', '\u2f3c\u6771\u4eac'],
    ['compatibility ideograph medial', '\u6771\uf974\u4eac'],
    ['compatibility ideograph trailing', '\u6771\u4eac\uf902'],
    ['compatibility ideograph initial', '\uf902\u6771\u4eac'],
    ['compatibility supplement medial', '\u6771\u{2f800}\u4eac'],
    ['radicals supplement trailing', '\u6771\u4eac\u2e9f'],
    // A non-folding compat-range Han letter cannot bridge a folding
    // form into a plain word.
    ['identity compat bridge', '\u6771\ufa0e\u2f08'],
    ['radical identity bridge', '\u6771\u2e80\u2f08'],
    ['identity compat bridge reversed', '\u2f08\ufa0e\u6771'],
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
    expect(() => validateText('\u6771\u4eac', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u2f08\u2f12', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\uf974\uf974', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u6771\u4eac \u2f08', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u6771\u4eac\u30bf\u30ef\u30fc', 32, 'INVALID_NAME')).not.toThrow();
    // An identity-fold compat letter with no folding form is not stray.
    expect(() => validateText('\u6771\ufa0e', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\ufa0e\u2f08', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    expect(() => validateText('\u6771\u4eac\u2f08', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('Renew \u6771\u4eac\u2f08 hosting', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText('\u6771\u4eac\u2f08', 32, 'INVALID_NAME', { cjkCompatForm: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText('\u6771\u4eac\u2f08\u200b', 32, 'INVALID_NAME', { cjkCompatForm: 'stored' })).toThrow();
    expect(() => validateText('\u6771\u4eac\u2f08\u2028Live', 32, 'INVALID_NAME', { cjkCompatForm: 'stored' })).toThrow();
  });
});
