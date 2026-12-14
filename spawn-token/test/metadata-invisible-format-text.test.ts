import { describe, expect, it } from 'vitest';
import { validatePublicMetadata, validateText } from '../src/metadata.js';

// validateText's 'refuse' mode is the shared gate for new token names,
// symbols, ids, hashes and URLs: it already refuses U+200B/U+2060/U+FEFF
// and line/paragraph separators. The other purely invisible format
// characters slipped through it, so "Neon\u00adKaraoke" was accepted yet
// displays as "NeonKaraoke" on the token page and in wallets -- a second
// token could carry a name that renders exactly like an existing one.
// mods/check.mjs and backrooms/check.mjs already refuse this set (plus
// the invisible mathematical operators U+2061-U+2064) in catalogue
// names and identifiers. 'stored' re-reads and 'visible' free text keep
// the old rule, like the line-separator guard.
// (U+200C/U+200D stay allowed: real scripts and emoji sequences need them.)
const invisible: [string, string][] = [
  ['U+00AD soft hyphen inside a name', 'Neon\u00adKaraoke'],
  ['U+034F combining grapheme joiner inside a name', 'Neon\u034fKaraoke'],
  ['U+180E Mongolian vowel separator inside a name', 'Neon\u180eKaraoke'],
  ['U+2061 invisible operator inside a name', 'Neon\u2061Karaoke'],
  ['U+2064 invisible separator inside a name', 'Neon\u2064Karaoke'],
  ['U+206A deprecated format control inside a name', 'Neon\u206aKaraoke'],
  ['U+206F deprecated format control inside a name', 'Neon\u206fKaraoke'],
  ['U+FFF9 interlinear annotation anchor inside a name', 'Neon\ufff9Karaoke'],
  ['U+FFFB interlinear annotation anchor inside a name', 'Neon\ufffbKaraoke'],
  ['U+13430 Egyptian format control inside a name', 'Neon\u{13430}Karaoke'],
  ['U+E0001 language tag inside a name', 'Neon\u{e0001}Karaoke'],
  ['U+E0061 tag character inside a name', 'Neon\u{e0061}Karaoke'],
  ['U+00AD inside a symbol', 'SP\u00adWN'],
];

describe('validateText refuses invisible format characters in new text', () => {
  it.each(invisible)('%s', (_label, value) => {
    expect(() => validateText(value, 32, 'INVALID_NAME')).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
  });

  it('still accepts a normal name and a ZWJ/ZWNJ name', () => {
    expect(() => validateText('Neon Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('A\u200DB', 32, 'INVALID_NAME')).not.toThrow();
    expect(() => validateText('A\u200CB', 32, 'INVALID_NAME')).not.toThrow();
  });

  it('stored re-reads and visible free text keep the old rule', () => {
    expect(() => validateText('Neon\u00adKaraoke', 32, 'INVALID_NAME', { zeroWidth: 'stored' })).not.toThrow();
    expect(() => validateText('A reason\u00adhere', 2000, 'INVALID_PROPOSAL_REASON', { zeroWidth: 'visible' })).not.toThrow();
  });

  it('validatePublicMetadata refuses a name with an embedded soft hyphen', () => {
    const metadata = {
      name: 'Neon\u00adKaraoke',
      symbol: 'SPWN',
      description: 'Fictional archivist',
      image: 'https://assets.example.org/image.png',
      showName: true,
      createdOn: 'https://spawn.example.org',
    };
    expect(() => validatePublicMetadata(metadata)).toThrow(
      expect.objectContaining({ name: 'LaunchError', code: 'INVALID_NAME' }),
    );
  });
});
