import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { identityDisguise, nameDisguise } from '../spawn-backend/src/name-disguise.mjs';

const refuses = (reason, names) => {
  for (const name of names) assert.equal(nameDisguise(name), reason, JSON.stringify(name));
};
test('refuses a word that mixes alphabets', () => refuses('mix alphabets in one word', [
  'N\u0435on Room', '\u0421afe', 'Ne\u03bfn', 'Ne\u0585n', 'Neon\u13b0', 'Neon\u0c15', 'Neon\u16be', 'Neon\u{12000}',
  'Neon\u{10428}', 'Neon\u28dd', '\u6771\u4eac\u1230', 'Neon\u0301\u0c15', 'Neon\u200d\u0c15',
]));
test('refuses styled letters, two accent spellings and two digit sets', () => {
  refuses('mix styled and plain letters in one word', [
    'Ne\u24d8n', 'N\u{1d41e}on', 'Neon\uff2b', 'o\ufb03ce', 'Neon\u1d0baraoke', '\u03b1\u{1d6c3}\u03b3', '\u10d0\u10a1\u10d2',
    '\u306d\u{1b002}\u3093', '\u0627\u0644\u0633\ufee0\u0627\u0645', '\u6771\u4eac\u2f08', 'Neon\u338f',
  ]);
  refuses('mix two spellings of accented letters in one word', ['Re\u0301sum\u00e9', '\u0439\u0435\u0308\u043b\u043a\u0430']);
  refuses('mix digit sets in one number', ['Room 4\u0662', '4\uff12', '\u0664\u06f2']);
});
test('refuses hidden and look-alike characters', () => refuses('contain hidden or look-alike characters', [
  'Neon\u0378', 'Neon\ufffd', 'Neon\ufe0f', 'Neon\u{e0100}Room', 'Neon\u200dRoom', 'Neon\u200eRoom',
  ' \u0301', 'N\u0301\u0301\u0301\u0301\u0301\u0301eon', 'Neon \u{1f3fd}', 'Neon \u{1f1ee}', 'N\u20ddeon', 'a\u2010b', 'a\uff0eb',
  '\u0600', '\u0640', 'Neon\u2460Room', 'Neon\u2116', '42\ufb01', 'Neon\u{1d7d9}Room',
]));
test('accepts real names in many writing systems', () => {
  for (const name of [
    'Neon Room 42', 'Café Neon', 'Cafe\u0301', 'Tiếng Việt', 'Tiê\u0301ng Viê\u0323t', 'Łódź', 'Ĳssel', 'Paral·lel', 'O’Brien', 'Hawaiʻi',
    'Москва Neon', 'Қазақстан', 'Ελλάδα', 'ἄνθρωπος', '\u1f05\u0345', 'Neon-α', 'Հայերեն', 'ქართული', 'עִבְרִית', 'ײַדיש', '\u200fשלום (HD)',
    'العربية ١٢٣', 'می\u200cخواهم', 'कृष्ण', 'क\u094d\u200dष', 'ශ්\u200dරී', 'தமிழ்', 'ไทย น้ำ', 'ລາວ', 'བོད་ཡིག', 'မြန်မာ', 'ខ្មែរ', 'አማርኛ', 'ᠮᠣᠩᠭᠣᠯ',
    '東京タワー', 'Tシャツ', 'ネオン・ライブ', 'ﾈｵﾝ', '東京㈱', '東京\u3000太郎', '葛\u{e0100}城', '髙橋', 'K팝', '하이ㅋㅋ', '测试 A/B',
    'x²', 'H₂O', '1½', '5㎏', '10µm', 'Neon™', '№ 5', 'Room Ⅷ', '𝐁𝐨𝐥𝐝', 'ＮＥＯＮ', '⠝⠑⠕⠝', 'ᚱᚢᚾ',
    '👨\u200d👩\u200d👧 Family', '1\ufe0f\u20e3 First', '❤\ufe0f Love', '👋🏽 hi', '🇮🇩🇯🇵', '\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}', '🆒 cool',
  ]) assert.equal(nameDisguise(name), null, name);
});
test('an identity also needs plain single spaces', () => {
  for (const value of ['Neon\u00a0Room', 'Neon\u3000Room', 'Neon  Room']) {
    assert.equal(nameDisguise(value), null);
    assert.equal(identityDisguise(value), 'contain unusual spacing');
  }
  assert.equal(identityDisguise('Neon Room'), null);
  assert.equal(identityDisguise('N\u0435on'), 'mix alphabets in one word');
});
test('stays fast on very long input', () => {
  const start = performance.now();
  for (const part of ['é', '\u0301', '\u200d', '🇮', 'ا\u064b', '1\ufe0f', 'а\u0488', 'ᠠ\u180b', '٢']) nameDisguise(part.repeat(20_000));
  assert.ok(performance.now() - start < 5_000);
});
test('the token package carries the same rule', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const copy = read('../../spawn-token/src/name-disguise.ts');
  assert.equal(copy.slice(copy.indexOf('\n') + 1), read('../spawn-backend/src/name-disguise.mjs'));
});
