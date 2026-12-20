/** Whether JSON text names one object member twice, escaped spellings included.
 * JSON.parse keeps the last copy and SQLite json_extract reads the first, so
 * two readers of such a row can disagree: treat it as corrupt. The text must
 * already have parsed. TypeScript callers use parseStoredJson in common.ts. */
export function hasDuplicateMember(text) {
  const open = [];
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"(?:[ \t\r\n]*:)?|[{}[\]]/g)) {
    if (token === '{' || token === '[') open.push(new Set());
    else if (token === '}' || token === ']') open.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, token.lastIndexOf('"') + 1));
      const keys = open.at(-1);
      if (keys.has(key)) return true;
      keys.add(key);
    }
  }
  return false;
}
