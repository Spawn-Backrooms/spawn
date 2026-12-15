import { describe, expect, it } from 'vitest';
import { validatePublicMetadata, validateText } from '../src/metadata.js';

const metadata = {
  name: 'Neon Karaoke',
  symbol: 'SPWN',
  description: 'A karaoke token for the backrooms.',
  image: 'https://example.com/token.png',
};

describe('private-use characters in new token text', () => {
  it('refuses U+E000 in a new name', () => {
    expect(() => validateText('Neon\uE000Karaoke', 32, 'INVALID_NAME')).toThrow('INVALID_NAME');
    expect(() => validatePublicMetadata({ ...metadata, name: 'Neon\uE000Karaoke' })).toThrow(
      'INVALID_NAME',
    );
  });

  it('refuses U+F8FF and a private-use-only new name', () => {
    for (const name of ['Neon\uF8FFKaraoke', '\uE000\uF8FF']) {
      expect(() => validateText(name, 32, 'INVALID_NAME')).toThrow('INVALID_NAME');
      expect(() => validatePublicMetadata({ ...metadata, name })).toThrow('INVALID_NAME');
    }
  });

  it('refuses supplementary private-use characters in a new name', () => {
    expect(() => validateText('Neon\u{F0000}Karaoke', 32, 'INVALID_NAME')).toThrow('INVALID_NAME');
    expect(() => validatePublicMetadata({ ...metadata, name: 'Neon\u{F0000}Karaoke' })).toThrow(
      'INVALID_NAME',
    );
  });

  it('refuses private-use characters in a new symbol', () => {
    expect(() => validateText('SP\uE000WN', 13, 'INVALID_SYMBOL')).toThrow('INVALID_SYMBOL');
    expect(() => validatePublicMetadata({ ...metadata, symbol: 'SP\uE000WN' })).toThrow(
      'INVALID_SYMBOL',
    );
  });

  it('refuses private-use characters in a new description', () => {
    expect(() =>
      validatePublicMetadata({ ...metadata, description: 'A karaoke\uE000token.' }),
    ).toThrow('INVALID_DESCRIPTION');
  });

  it('accepts normal text and keeps the old rule for stored, visible and allowed text', () => {
    expect(() => validatePublicMetadata(metadata)).not.toThrow();
    expect(() => validateText('Neon Karaoke', 32, 'INVALID_NAME')).not.toThrow();
    expect(() =>
      validateText('Neon\uE000Karaoke', 32, 'INVALID_NAME', { zeroWidth: 'stored' }),
    ).not.toThrow();
    expect(() =>
      validateText('Neon\uE000Karaoke', 32, 'INVALID_NAME', { zeroWidth: 'visible' }),
    ).not.toThrow();
    expect(() =>
      validateText('Neon\uE000Karaoke', 32, 'INVALID_NAME', { allowPrivateUse: true }),
    ).not.toThrow();
  });
});
