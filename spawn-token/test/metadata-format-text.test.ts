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

describe('validateText refuses excessive combining-mark stacks in new text', () => {
  // Six or more marks on one character is the zalgo spelling: it
  // towers over the token name or symbol in wallets while remaining
  // a distinct identity. Real stacked spellings keep passing.
  it.each([
    ['six above', '\u030d\u030e\u0304\u0305\u033f\u0311'],
    ['twelve below', '\u0316\u0317\u0318\u0319\u031c\u031d\u031e\u031f\u0320\u0324\u0325\u0326'],
    ['six overlay', '\u0334\u0335\u0336\u035c\u035d\u035e'],
    ['mixed eight', '\u030d\u030e\u0304\u0316\u0317\u0318\u0334\u0335'],
  ])('refuses %s in a token name or symbol', (_label, stack) => {
    expect(() => validatePublicMetadata({ ...metadata, name: `N${stack}eon` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
    expect(() => validatePublicMetadata({ ...metadata, symbol: `S${stack}PWN` })).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_SYMBOL' }),
    );
  });

  it('keeps real stacked spellings, keycap digits and the five-mark boundary', () => {
    expect(() => validateText('Tie\u0302\u0301ng Vie\u0323\u0302t', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u05d1\u05b0\u05bc\u05b8\u0591 Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('\u0f56\u0f92\u0fb2\u0f71 Neon', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('Neon 1\ufe0f\u20e3', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('N\u030d\u030e\u0304\u0305\u033feon', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('keeps stored/visible text readable, and the historical waiver waives only this rule', () => {
    const stack = '\u030d\u030e\u0304\u0305\u033f\u0311';
    expect(() => validateText(`N${stack}eon`, 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText(`Renew N${stack}eon hosting`, 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
    expect(() => validateText(`N${stack}eon`, 32, 'INVALID_NAME', { markStack: 'stored' })).not.toThrow();
    // The waiver does not reopen zero-width or line-separator text.
    expect(() => validateText(`N${stack}eon\u200b`, 32, 'INVALID_NAME', { markStack: 'stored' })).toThrow();
    expect(() => validateText(`N${stack}eon\u2028Karaoke`, 32, 'INVALID_NAME', { markStack: 'stored' })).toThrow();
  });
});
