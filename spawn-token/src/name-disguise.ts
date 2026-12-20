// @ts-nocheck -- copy of protocol/spawn-backend/src/name-disguise.mjs, kept identical below this line.
/** Finds names that display as one thing and compare as another: "Nеon" with a
 * Cyrillic е, "Neon" with a hidden mark, "Neⓞn" with a styled letter.
 *
 * Works by rule, not by a list per alphabet. Scripts come from Unicode's
 * Script_Extensions and combine as in UTS #39 "Highly Restrictive": one script
 * per word, plus the mixes Japanese, Korean and Chinese text really uses (with
 * or without Latin). For names and identities only; prose may quote anything.
 *
 * spawn-token/src/name-disguise.ts is a copy, because that package ships alone.
 * Its test fails when the two differ. */

// A name this engine does not know yet is skipped; its letters then count as
// one more, unknown script.
const SCRIPTS = ("Adlm Aghb Ahom Arab Armi Armn Avst Bali Bamu Bass Batk Beng Bhks Bopo Brah Brai Bugi Buhd Cakm " +
  "Cans Cari Cham Cher Chrs Copt Cpmn Cprt Cyrl Deva Diak Dogr Dsrt Dupl Egyp Elba Elym Ethi Gara Geor Glag Gong " +
  "Gonm Goth Gran Grek Gujr Gukh Guru Hang Hani Hano Hatr Hebr Hira Hluw Hmng Hmnp Hung Ital Java Kali Kana Kawi " +
  "Khar Khmr Khoj Kits Knda Krai Kthi Lana Laoo Latn Lepc Limb Lina Linb Lisu Lyci Lydi Mahj Maka Mand Mani Marc " +
  "Medf Mend Merc Mero Mlym Modi Mong Mroo Mtei Mult Mymr Nagm Nand Narb Nbat Newa Nkoo Nshu Ogam Olck Onao Orkh " +
  "Orya Osge Osma Ougr Palm Pauc Perm Phag Phli Phlp Phnx Plrd Prti Rjng Rohg Runr Samr Sarb Saur Sgnw Shaw Shrd " +
  "Sidd Sidt Sind Sinh Sogd Sogo Sora Soyo Sund Sunu Sylo Syrc Tagb Takr Tale Talu Taml Tang Tavt Telu Tfng Tglg " +
  "Thaa Thai Tibt Tirh Tnsa Todr Tols Toto Tutg Ugar Vaii Vith Wara Wcho Xpeo Xsux Yezi Yiii Zanb").split(" ")
  .flatMap((code) => { try { return [[code, new RegExp(`\\p{scx=${code}}`, "u")]]; } catch { return []; } });
// Writing systems that use several scripts at once; Latin joins any of them.
const TOGETHER = { Hani: ["Jpan", "Kore", "Hanb"], Hira: ["Jpan"], Kana: ["Jpan"], Hang: ["Kore"], Bopo: ["Hanb"],
  Latn: ["Jpan", "Kore", "Hanb"] };
// Scripts whose letters do not join, so a joiner between them shows nothing.
const UNJOINED = /[\p{scx=Latn}\p{scx=Grek}\p{scx=Cyrl}\p{scx=Armn}\p{scx=Geor}\p{scx=Hebr}\p{scx=Hani}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Bopo}]/u;
const RIGHT_TO_LEFT = /[\u05d0-\u08c9\ufb1d-\ufdfb\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1eeff}]/u;

/** The same function, remembering its answer for each character. */
function remember(lookup) {
  const known = new Map();
  return (char) => {
    if (!known.has(char)) {
      if (known.size > 5000) known.clear();
      known.set(char, lookup(char));
    }
    return known.get(char);
  };
}
/** Scripts a character belongs to, or null when it goes with any script. */
const scriptsOf = remember((char) => {
  // Accents shared by many scripts: newer Unicode versions list some of them.
  // The micro sign is not the Greek letter it copies: 10µm is Latin text.
  if (/[\u0300-\u036fµ]/.test(char)) return null;
  const found = SCRIPTS.filter(([, pattern]) => pattern.test(char)).map(([code]) => code);
  if (found.length) return new Set(found.flatMap((code) => [code, ...(TOGETHER[code] ?? [])]));
  const plain = char.normalize("NFKC");
  if (plain !== char) return scriptsOf([...plain][0]);
  return /[\p{Script=Common}\p{Script=Inherited}]/u.test(char) ? null : new Set(["unknown"]);
});
function mixesScripts(word) {
  let shared = null;
  for (const char of new Set(word)) {
    const scripts = scriptsOf(char);
    if (scripts === null) continue;
    shared = shared === null ? scripts : new Set([...shared].filter((code) => scripts.has(code)));
    if (shared.size === 0) return true;
  }
  return false;
}

// Compatibility letters that ordinary spelling uses inside a word: ª º, micro
// sign, Dutch, Catalan, Afrikaans and Croatian letters, long s, Armenian ech-yiwn,
// Kazakh hamza letters, Thai and Lao am, Lao ho digraphs, and Korean jamo as in 하이ㅋㅋ.
const ORDINARY = /[ªºµĲĳĿŀŉſǄ-ǌǱ-ǳև\u0675-\u0678\u0e33\u0eb3\u0edc\u0edd\u3131-\u318e]/u;
const scriptKey = remember((char) => SCRIPTS.find(([, pattern]) => pattern.test(char))?.[0] ?? null);
/** The script whose plain letters this styled or archaic letter imitates, or null. */
const restyles = remember((char) => {
  if (/[\u1d00-\u1d2b\u1d6b-\u1d77\u1d79-\u1d9a\u0262\u0274\u0280\u0299\u029c\u029f\u028f\ua730\ua731]/u.test(char)) return "Latn";
  if (/[\u10a0-\u10cd\u2d00-\u2d2f]/u.test(char)) return "Geor";
  if (/[\u{1b001}-\u{1b11f}]/u.test(char)) return "Hira";
  if (/[\u2e80-\u2fd5]/u.test(char)) return "Hani";
  // Hebrew letters no keyboard types; Yiddish ones stay allowed.
  if (/[\ufb1e\ufb20-\ufb2a\ufb2c\ufb2d]/u.test(char)) return "Hebr";
  if (char < "\u0080" || ORDINARY.test(char)) return null;
  const nfc = char.normalize("NFC"), plain = [...char.normalize("NFKC")];
  // A letter with one canonical spelling, such as the Kelvin sign. Polytonic
  // Greek keyboards type such letters, and Hindi and Yiddish ones decompose.
  const respelled = nfc !== char && [...nfc].length === 1 && !/[\u1f00-\u1fff]/.test(char);
  if (!respelled && plain.join("") === nfc) return null;
  // Symbols count only when they stand for Latin letters (ⓝ, ㎏); ™ ℠ № ℡ do not.
  if (!/[\p{L}\p{Nl}]/u.test(char) && (/[™℠№℡]/.test(char) || !/^[A-Za-z]+$/.test(plain.join("")))) return null;
  return scriptKey(plain[0]);
});
function mixesStyles(word) {
  const styled = new Set(), plain = new Set();
  for (const char of new Set(word)) {
    const imitates = restyles(char);
    if (imitates !== null) styled.add(imitates);
    else if (/\p{L}/u.test(char)) {
      const key = scriptKey(char);
      plain.add(key === "Kana" ? "Hira" : key);
      plain.add(key);
    }
  }
  return [...styled].some((key) => plain.has(key));
}

/** One word saved partly with whole accented letters and partly with separate
 * accents. Windows types Vietnamese as a whole vowel plus a tone, and Greek may
 * add its iota below separately, so those pass. */
function mixesAccentForms(word) {
  const typed = word.replace(/[âêôăơư][\u0300\u0301\u0303\u0309\u0323]|\u0345/giu, "");
  return typed.normalize("NFC").length < typed.length &&
    [...typed].some((char) => char.normalize("NFC") === char && char.normalize("NFD") !== char);
}

/** First code point of the decimal digit set a digit belongs to. */
function digitSet(char) {
  const code = char.codePointAt(0);
  let start = code;
  while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
  return start + Math.floor((code - start) / 10) * 10;
}

/** Marks that show nothing, or a placeholder, where they stand. */
const STRAY = [
  // Unassigned, replacement characters, blank fillers.
  /[\p{Cn}\ufffc\ufffd\u2800\u3164\uffa0]/u,
  /\u115f(?!\p{Script=Hangul})|(?<!\p{Script=Hangul})\u1160/u,
  // Shorthand and music controls outside their notation.
  /(?<!\p{Script=Duployan})[\u{1bca0}-\u{1bca3}](?!\p{Script=Duployan})|(?<![\u{1d100}-\u{1d1ff}])[\u{1d173}-\u{1d17a}](?![\u{1d100}-\u{1d1ff}])/u,
  // A combining mark with no letter, digit or symbol under it, or six on one.
  /(?:^|[\p{Z}\p{Cc}]|(?![#*])\p{P})(?![\ufe00-\ufe0f\u{e0100}-\u{e01ef}])\p{M}|\p{M}{6}/u,
  // Enclosing marks, except keycaps and Cyrillic numerals.
  /(?<![0-9#*]\ufe0f?)\u20e3|(?<!\p{Script=Cyrillic}\p{M}*)[\u0488\u0489\ua670-\ua672]|[\u20dd-\u20e0\u20e2\u20e4\u1abe]/u,
  // Variation selectors after a character that has no variant.
  /(?<![\p{Emoji}\p{S}])[\ufe0e\ufe0f]|[0-9#*][\ufe0e\ufe0f](?!\u20e3)/u,
  /(?<![0\p{Script=Han}\p{Script=Myanmar}\p{Script=Phags_Pa}\p{Script=Manichaean}\p{Script=Egyptian_Hieroglyphs}]|(?![\0-\x7f])[\p{S}\p{P}\p{N}\p{Script=Common}])[\ufe00-\ufe0d]/u,
  /(?<![\p{Script=Han}\p{Script=Tangut}\p{Script=Khitan_Small_Script}\p{Script=Nushu}])[\u{e0100}-\u{e01ef}]/u,
  // The long-vowel and voicing marks after anything but Japanese.
  /(?<![\p{scx=Hira}\p{scx=Kana}\p{scx=Hani}])[ーｰ]|(?<![\p{Script=Hiragana}\p{Script=Katakana}ー])[\u3099\u309a]/u,
  // Arabic and Mongolian stretching marks that stretch nothing.
  /(?<![\p{L}\p{M}])\u0640(?![\p{L}\p{M}])|(?<!\p{Script=Mongolian}\p{M}*)\u180a(?!\p{Script=Mongolian})/u,
  // Signs written around a number, or over Syriac letters, without them.
  /[\u0600-\u0605\u06dd\u0890\u0891\u08e2\u{110bd}\u{110cd}](?!\p{N})|(?<!\p{Script=Syriac}\p{M}*)\u070f(?!\p{Script=Syriac})/u,
  // Narrow punctuation in wide kana.
  /[\u3041-\u30ff][\uff61-\uff65]|[\uff61-\uff65][\u3041-\u30ff]/u,
  // Circled, wide and squared symbols (① １ ㎡ №) run into Latin, Greek or
  // Cyrillic letters. A number may come first, as in 5㎏; ㈱ may touch Japanese.
  /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]\p{M}*(?!\p{Emoji})[\u2116\u2121\u213b\u2460-\u24ff\u3200-\u33ff\uff10-\uff19\u{1d7ce}-\u{1d7ff}\u{1f100}-\u{1f1ff}\u{1fbf0}-\u{1fbf9}]/u,
  /(?!\p{Emoji})[\u2116\u2121\u213b\u2460-\u24ff\u3200-\u33ff\uff10-\uff19\u{1d7ce}-\u{1d7ff}\u{1f100}-\u{1f1ff}\u{1fbf0}-\u{1fbf9}][0-9\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u,
  // Joined letters and Roman numerals inside an ASCII name or identifier.
  /[A-Za-z0-9][-_.]?[\ufb00-\ufb06\u2160-\u217f]|[\ufb00-\ufb06\u2160-\u217f][-_.]?[A-Za-z0-9]/u,
  // Parts of an emoji on their own.
  /(?<!\p{Emoji_Modifier_Base}\ufe0f?)\p{Emoji_Modifier}|(?<!\u200d)[\u{1f9b0}-\u{1f9b3}]|(?<!\p{RI})(?:\p{RI}{2})*\p{RI}(?!\p{RI})/u,
  // Punctuation look-alikes where ASCII punctuation would stand.
  /(?<=[A-Za-z0-9])[\u2010\u2011\u2017\u2024\u2043\u2044\u204e\u2212\u2215\u2217\u2223\u2236\u2571\u29f5\u29f6\u29f8\u3002\ua789\ufe52-\ufe6b\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff5e](?=[A-Za-z0-9])/u,
];
/** A joiner or direction mark where it changes nothing. */
function strayJoiner(value) {
  if (!/[\u200c-\u200f\u061c]/u.test(value)) return false;
  const chars = [...value];
  const rightToLeft = RIGHT_TO_LEFT.test(value);
  return chars.some((char, i) => {
    const before = chars[i - 1] ?? "", after = chars[i + 1] ?? "";
    if (/[\u200e\u200f\u061c]/u.test(char)) {
      if (!rightToLeft || /[\u200e\u200f\u061c]/u.test(before)) return true;
      return /\p{L}/u.test(before) && /\p{L}/u.test(after) && RIGHT_TO_LEFT.test(before) === RIGHT_TO_LEFT.test(after);
    }
    if (char !== "\u200c" && char !== "\u200d") return false;
    if (char === "\u200d" && /[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u20e3]/u.test(before))
      return !/\p{Extended_Pictographic}/u.test(after);
    let base = i - 1;
    while (base > 0 && /\p{M}/u.test(chars[base])) base--;
    if (base < 0 || !/\p{L}/u.test(chars[base]) || UNJOINED.test(chars[base])) return true;
    return char === "\u200c" && !/[\p{L}\p{M}]/u.test(after) && !/\p{M}/u.test(before);
  });
}

/** Why the name is not what it looks like, or null. The text follows "must not". */
export function nameDisguise(value) {
  if (/^[\0-\x7f]*$/.test(value)) return null;
  // Letters joined by marks or hidden characters are one word; spaces,
  // punctuation and digits separate words.
  for (const [word] of value.matchAll(/[\p{L}\p{M}\p{Nl}\p{Cf}\p{Script=Braille}\p{So}]+/gu)) {
    for (const [letters] of word.matchAll(/(?:(?!\p{So})[^]|\p{Script=Braille})+/gu))
      if (mixesScripts(letters)) return "mix alphabets in one word";
    if (mixesAccentForms(word)) return "mix two spellings of accented letters in one word";
    if (mixesStyles(word)) return "mix styled and plain letters in one word";
  }
  for (const [digits] of value.matchAll(/\p{Nd}{2,}/gu))
    if (new Set([...digits].map(digitSet)).size > 1) return "mix digit sets in one number";
  if (STRAY.some((pattern) => pattern.test(value)) || strayJoiner(value))
    return "contain hidden or look-alike characters";
  return null;
}

/** The same for a value that is compared, not only shown. Display names keep
 * typographic spaces (French, Japanese); in an identity they, or a doubled
 * space, pass for one plain space. */
export function identityDisguise(value) {
  return nameDisguise(value) ??
    (/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]| {2}/.test(value) ? "contain unusual spacing" : null);
}
