import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createContext, runInContext } from "node:vm";

const version = "1.1.11";
const integrity = "sha512-EPiIE+Os+atMHUUIodPQz6CSunSAQsClvqxBpxXNPW1CsvdNE5rnyhWDkiik8z53zgiXLtksYo0sek241edO2A==";
const archive = process.argv[2];
assert(archive && process.argv.length === 3, "Pass the pinned public Web SDK archive path");
const file = statSync(archive);
assert(file.isFile() && file.size <= 300_000, "Expected a bounded regular SDK archive");
const bytes = readFileSync(archive);
assert.equal("sha512-" + createHash("sha512").update(bytes).digest("base64"), integrity,
  "Unrecognized SDK archive; nothing extracted or executed");
const member = path => execFileSync("tar", ["-xOf", resolve(archive), "package/" + path],
  { encoding: "utf8", maxBuffer: 300_000 });
const packageInfo = JSON.parse(member("dist/package.json"));
assert.equal(packageInfo.name, "@circle-fin/w3s-pw-web-sdk");
assert.equal(packageInfo.version, version);
const source = member("dist/src/index.js"), types = member("dist/src/types.js");

// Execute the unchanged pinned public package. DOM, timers and unrelated login
// dependencies are disposable doubles; there is no iframe or network connection.
function environment() {
  const listeners = new Set(), timers = [], sent = [], frames = [];
  const forbidden = () => { throw new Error("Unexpected login dependency"); };
  const body = {
    appendChild(frame) { frame.parentNode = body; frames.push(frame); },
    removeChild(frame) { frames.splice(frames.indexOf(frame), 1); frame.parentNode = null; },
  };
  const document = {
    body,
    createElement(kind) {
      assert.equal(kind, "iframe");
      return { style: {}, contentWindow: { postMessage: (payload, origin) => sent.push({ payload, origin }) } };
    },
    getElementById(id) { return frames.find(frame => frame.id === id) ?? null; },
  };
  const window = { document, location: { protocol: "https:", host: "spawntest.invalid", hash: "" },
    localStorage: { getItem: () => null, setItem: forbidden },
    addEventListener(kind, fn) { assert.equal(kind, "message"); listeners.add(fn); },
    removeEventListener(kind, fn) { assert.equal(kind, "message"); listeners.delete(fn); },
  };
  const typeExports = {};
  runInContext(types, createContext({ exports: typeExports }), { timeout: 1000 });
  const exports = {};
  const context = createContext({ exports, window, document, URLSearchParams,
    setTimeout: (fn, delay) => { timers.push({ fn, delay }); return timers.length; },
    require: name => {
      if (name === "firebase/app") return { getApps: () => [], initializeApp: forbidden };
      if (name === "firebase/auth") return { getAuth: forbidden, getRedirectResult: forbidden, signInWithPopup: forbidden };
      if (name === "jsonwebtoken") return { decode: forbidden };
      if (name === "uuid") return { v4: forbidden };
      if (name === "../package.json") return packageInfo;
      if (name === "./types") return typeExports;
      throw new Error("Unexpected SDK dependency");
    },
  });
  runInContext(source, context, { timeout: 1000 });
  const emit = (data, origin = "https://pw-auth.circle.com") => {
    for (const listener of listeners) listener({ origin, data });
  };
  return { SDK: exports.W3SSdk, enums: typeExports, emit, sent, timers, frames, listeners };
}
const settings = name => ({ appSettings: { appId: "synthetic-app-" + name },
  authentication: { userToken: "synthetic-token-" + name, encryptionKey: "synthetic-key-" + name } });
const challenge = "11111111-1111-4111-8111-111111111111";
const checks = [];
function check(name, test) { test(); checks.push(name); }

check("runtime enums use SIGN_MESSAGE, SIGN_TRANSACTION and COMPLETE strings", () => {
  const { enums } = environment();
  assert.equal(enums.ChallengeType.SIGN_MESSAGE, "SIGN_MESSAGE");
  assert.equal(enums.ChallengeType.SIGN_TRANSACTION, "SIGN_TRANSACTION");
  assert.equal(enums.ChallengeStatus.COMPLETE, "COMPLETE");
  assert.equal(enums.ChallengeStatus.COMPLETED, undefined);
});
check("execute passes the original challenge and current credentials only to the fixed origin", () => {
  const e = environment(), callbacks = [], sdk = new e.SDK(settings("a"));
  sdk.execute(challenge, (...args) => callbacks.push(args));
  assert.equal(e.frames.length, 1);
  assert.equal(e.frames[0].src, "https://pw-auth.circle.com/?origin=https://spawntest.invalid");
  e.emit({ onFrameReady: true }, "https://untrusted.invalid");
  assert.equal(e.sent.length, 0);
  e.emit({ onFrameReady: true });
  assert.equal(e.sent.length, 1);
  assert.equal(e.sent[0].origin, "https://pw-auth.circle.com");
  assert.equal(e.sent[0].payload.w3s.challenge.challengeId, challenge);
  assert.equal(e.sent[0].payload.w3s.auth.userToken, settings("a").authentication.userToken);
  assert.equal(e.sent[0].payload.w3s.deviceInfo.version, version);
  assert.equal(callbacks.length, 0);
});
check("message completion forwards data.signature without authenticating its contents", () => {
  const e = environment(), callbacks = [], sdk = new e.SDK(settings("a"));
  sdk.execute(challenge, (...args) => callbacks.push(args));
  const result = { type: "SIGN_MESSAGE", status: "COMPLETE", data: { signature: "deliberately-invalid-synthetic-signature" } };
  e.emit({ onComplete: true, result }, "https://untrusted.invalid");
  assert.equal(callbacks.length, 0);
  e.emit({ onComplete: true, result });
  assert.equal(callbacks.length, 1);
  assert.equal(callbacks[0][0], undefined);
  assert.equal(callbacks[0][1], result);
  assert.equal(callbacks[0][1].challengeId, undefined);
  assert.equal(e.frames.length, 0);
});
check("transaction completion forwards signedTransaction separately from signature", () => {
  const e = environment(), callbacks = [], sdk = new e.SDK(settings("a"));
  sdk.execute(challenge, (...args) => callbacks.push(args));
  const result = { type: "SIGN_TRANSACTION", status: "COMPLETE",
    data: { signature: "synthetic-signature", txHash: "synthetic-hash", signedTransaction: "synthetic-serialized-transaction" } };
  e.emit({ onComplete: true, result });
  assert.equal(callbacks[0][1].data.signedTransaction, result.data.signedTransaction);
  assert.notEqual(callbacks[0][1].data.signedTransaction, callbacks[0][1].data.signature);
});
check("provider error and silent close cannot be interpreted as completion", () => {
  const e = environment(), callbacks = [], sdk = new e.SDK(settings("a"));
  sdk.execute(challenge, (...args) => callbacks.push(args));
  const error = { code: 155701, message: "synthetic cancellation" };
  e.emit({ onError: true, error });
  assert.equal(callbacks[0][0], error);
  assert.equal(callbacks[0][1], undefined);
  e.emit({ onClose: true });
  assert.equal(callbacks.length, 1);
  assert.equal(e.frames.length, 0);
  assert.equal(e.listeners.size, 0);
});
check("fresh-instance no-response timeout reports an error and does not redispatch", () => {
  const e = environment(), callbacks = [], sdk = new e.SDK(settings("a"));
  sdk.execute(challenge, (...args) => callbacks.push(args));
  assert.equal(e.timers.length, 1);
  assert.equal(e.timers[0].delay, 10_000);
  e.timers[0].fn();
  assert.equal(callbacks.length, 1);
  assert.equal(callbacks[0][0].code, 155706);
  assert.equal(callbacks[0][1], undefined);
  assert.equal(e.sent.length, 0);
});
check("singleton constructor does not refresh the returned instance; updateConfigs does", () => {
  const e = environment(), first = new e.SDK(settings("a")), second = new e.SDK(settings("b"));
  assert.equal(first, second);
  second.execute(challenge, () => {});
  e.emit({ onFrameReady: true });
  assert.equal(e.sent.at(-1).payload.w3s.auth.userToken, settings("a").authentication.userToken);
  second.updateConfigs(settings("b"));
  e.emit({ onFrameReady: true });
  assert.equal(e.sent.at(-1).payload.w3s.auth.userToken, settings("b").authentication.userToken);
});

console.log(JSON.stringify({
  schema: "spawn.circle-web-sdk-artifact-evidence.v1", package: packageInfo.name, version, integrity,
  archive_sha256: createHash("sha256").update(bytes).digest("hex"),
  runtime_sha256: createHash("sha256").update(source).digest("hex"),
  evidence_class: "offline_pinned_sdk_runtime_with_synthetic_dom_and_events", checks,
  actual_provider_contacted: false, browser_ui_qualified: false, actual_signature_qualified: false,
  native_mount_qualified: false, submission_authorized: false,
}, null, 2));
