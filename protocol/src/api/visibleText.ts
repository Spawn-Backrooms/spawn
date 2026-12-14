// These predicates inspect a copy; they never rewrite stored text or identifiers.
// Default-ignorables cover joiners, variation selectors and Hangul fillers.
// White_Space includes NEXT LINE, which JavaScript trim() does not remove.
// Lone surrogates (Cs) and noncharacters render as nothing of their own:
// a lone surrogate has no UTF-8 encoding (storage and hashes write it as
// U+FFFD, so distinct lone surrogates collide), and a noncharacter is
// permanently unassigned and must not be interchanged. A value made only
// of them names nothing, exactly like a zero-width-only value.
const BLANK_RENDERING =
  /[\p{Default_Ignorable_Code_Point}\p{White_Space}\p{Cc}\p{Cf}\p{Cs}\p{Noncharacter_Code_Point}\u2800]/gu;
export function hasVisibleText(value: string): boolean {
  return value.replace(BLANK_RENDERING, "").length > 0;
}
// Labels need content beyond isolated nonspacing/enclosing marks. Combining
// marks attached to text remain untouched, and spacing marks (Mc) remain valid.
export function hasVisibleLabel(value: string): boolean {
  return hasVisibleText(value.replace(/[\p{Mn}\p{Me}]/gu, ""));
}
