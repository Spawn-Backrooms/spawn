// Offline boundary regression. Static defense-in-depth, not a JS sandbox.
export const marketFiles = Object.freeze([
  "common.ts",
  "stock-assets/amounts.ts",
  "stock-assets/contracts.ts",
  "stock-assets/xstocks.ts",
  "trading/autonomous-contracts.ts",
  "trading/causal/controls-domain.ts",
  "trading/causal/domain.ts",
  "trading/contracts.ts",
  "trading/fixtures.ts",
  "trading/historical-evaluation-contracts.ts",
  "trading/historical-evaluation-kernel.ts",
  "trading/historical-clock.mjs",
  "trading/paper.ts",
  "trading/paper-input-boundary.mjs",
  "trading/policy.ts",
  "trading/research-resolution.ts",
  "trading/trusted-research-contracts.ts",
  "trading/trusted-research-fixtures.ts"
]);
const external = new Set(["zod", "bs58", "@noble/hashes/sha2.js"]);
const paths = new Set(marketFiles);
function resolve(from, specifier) {
  const parts = from.split("/").slice(0,-1);
  for (const part of specifier.split("/")) {
    if (part === "." || !part) continue;
    if (part === "..") { if (!parts.length) throw new Error("IMPORT_ESCAPE"); parts.pop(); }
    else parts.push(part);
  }
  const path = parts.join("/").replace(/\.js$/, ".ts");
  return /\.(?:ts|mjs)$/.test(path) ? path : path + ".ts";
}
// A comment is whitespace to the parser: `fetch/*c*/(url)` and a line comment
// before the parenthesis are the same call as `fetch(url)`, so the gap
// between a banned token and what follows it may hold comments too. A
// line comment ends at any ECMAScript LineTerminator, not only LF.
// An optional chain is the same call too: `fetch?.(url)`, `eval?.(code)`,
// `sendTransaction?.(tx)` and `process?.env` reach the same authority as
// their plain spellings, so the gap before a call parenthesis (or the dot
// in process.env) may also hold `?.`. Bare `Function(code)` compiles code
// exactly like `new Function(code)`, so the `new` is optional there.
const gap = String.raw`(?:\s|//[^\n\r\u2028\u2029]*[\n\r\u2028\u2029]|/\*[\s\S]*?\*/)*`;
const callGap = String.raw`${gap}(?:\?\.${gap})?`;
// A unicode escape in an identifier is the same identifier: `f\u0065tch`,
// `ev\u0061l` and `proc\u0065ss.e\u006ev` reach the same authority as
// their plain spellings, so each letter of a banned name may also be
// spelled `\uXXXX` or `\u{XX}`. The lookarounds keep a longer identifier
// that merely contains the name (`myfetch`, `fetch2`, `fetch\u0032`)
// from matching. Bracket access reaches the same authority too:
// `globalThis["fetch"](url)` and `process["env"]` are the dotted calls
// with the name in a string, where the same escapes decode identically.
// Indirect comma/grouped calls `(0, eval)(...)` and `.call`/`.apply`/`.bind`
// suffixes invoke the same authority, so match those too.
const hexDigit = digit => /[a-f]/.test(digit) ? `[${digit}${digit.toUpperCase()}]` : digit;
const ident = word => [...word].map(letter => {
  const hex = letter.codePointAt(0).toString(16).padStart(2, "0");
  const digits = [...hex].map(hexDigit).join("");
  return String.raw`(?:${letter}|\\u00${digits}|\\u\{0*${digits}\})`;
}).join("");
const name = word => String.raw`(?<![A-Za-z0-9_$\\])${ident(word)}(?![A-Za-z0-9_$\\])`;
const bracket = word =>
  String.raw`\[${gap}(?<q_${word}>["'\x60])${ident(word)}\k<q_${word}>${gap}\]`;
const callSuffix = String.raw`(?:${callGap}\(|${gap}\)${gap}\(|${gap}(?:\.|\?\.)${gap}(?:call|apply|bind)${callGap}\()`;
const callNames = ["require", "eval", "fetch", "Function", "signTransaction",
  "signAllTransactions", "sendTransaction", "sendRawTransaction",
  "broadcastTransaction", "placeOrder", "submitOrder"];
// Storing the authority under another name reaches it just the same:
// `const e = eval; e(code)`, `const f = globalThis.fetch; f(url)`,
// `const { fetch: f } = globalThis; f(url)` and `const W = WebSocket;
// new W(url)` never spell a banned call, so the call patterns above miss
// them. Match the banned name in value position instead -- assigned,
// passed, returned, stored in an object/array, read off an object, or
// destructured -- while a mere mention (`"decisions require an explicit
// reason"`, a property key `{ fetch: handler }`, a longer identifier)
// stays allowed. The bracket spelling here cannot reuse `bracket` (its
// named groups would repeat in one RegExp), so the quotes are matched
// loosely; a mismatched-quote member read is not valid code anyway.
const aliasNames = [...callNames, "WebSocket", "XMLHttpRequest", "process"];
const aliasSuffix = String.raw`${gap}(?:[;,)\]}:]|&&|\|\||\?\?|===|!==|==|!=|\.(?:call|apply|bind)(?![A-Za-z0-9_$\\]))`;
const bracketRef = word =>
  String.raw`\[${gap}["'\x60]${ident(word)}["'\x60]${gap}\]`;
const aliasAuthority = String.raw`(?:[=(:,[?+]|=>|\breturn\b|\bcase\b)${gap}(?:${aliasNames.map(name).join("|")})${aliasSuffix}|\.${gap}(?:${aliasNames.map(name).join("|")})${aliasSuffix}|(?<=[A-Za-z0-9_$\])])(?<!\b(?:return|typeof|case|void|delete|yield|await|new|instanceof))(?:${aliasNames.map(bracketRef).join("|")})${aliasSuffix}|\b(?:const|let|var)${gap}\{[^}]*?(?:${aliasNames.map(name).join("|")})${gap}[:}]`;
const activeAuthority = new RegExp(
  String.raw`\bimport${gap}\(|(?:${callNames.map(name).join("|")})${callSuffix}|new${gap}(?:${name("WebSocket")}|${name("XMLHttpRequest")})${gap}\(|${name("process")}${gap}(?:(?:\.|\?\.)${gap}${name("env")}|(?:\?\.)?${bracket("env")})|(?:${[...callNames, "WebSocket", "XMLHttpRequest"].map(bracket).join("|")})${callSuffix}|${aliasAuthority}`);
const importSpecifier = new RegExp(String.raw`\b(?:from${gap}|import${gap})(["'])([^"'\n]+)\1`, "g");
export function checkMarketsBoundary(sources) {
  const edges = [];
  for (const path of marketFiles) {
    const source = sources[path];
    if (typeof source !== "string") throw new Error("MISSING_SOURCE:" + path);
    if (activeAuthority.test(source)) throw new Error("ACTIVE_AUTHORITY:" + path);
    for (const m of source.matchAll(importSpecifier)) {
      const spec = m[2];
      const target = spec.startsWith(".") ? resolve(path,spec) : spec;
      if (spec.startsWith(".") ? !paths.has(target) : !external.has(spec)) throw new Error("FORBIDDEN_IMPORT:" + path + ":" + spec);
      edges.push([path,target]);
    }
  }
  return edges;
}
