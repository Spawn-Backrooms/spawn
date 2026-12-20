import { describe, expect, it, vi } from "vitest";
import {
  externalMcpChallenge,
  insufficientScopeHeader,
} from "../src/external-work/mcp-auth";

vi.mock("@cloudflare/workers-oauth-provider", () => ({
  OAuthError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));

function wrapToolResult(wwwAuthenticate: unknown[]): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    result: {
      content: [{ type: "text", text: "missing permission" }],
      isError: true,
      _meta: { "mcp/www_authenticate": wwwAuthenticate },
    },
  });
}

describe("insufficientScopeHeader", () => {
  it("matches externalMcpChallenge step-up headers and ignores invalid_token", () => {
    const stepUp = externalMcpChallenge(
      "https://spawn.example",
      "insufficient_scope",
      ["rooms:manage_own"],
    );
    const invalidToken = externalMcpChallenge(
      "https://spawn.example",
      "invalid_token",
    );

    expect(insufficientScopeHeader(wrapToolResult([stepUp]))).toBe(stepUp);
    expect(insufficientScopeHeader(wrapToolResult([invalidToken]))).toBeNull();
  });

  it("matches RFC 6750 scheme-first Bearer error=\"insufficient_scope\" challenges", () => {
    const schemeFirst =
      'Bearer error="insufficient_scope", error_description="Need scope", ' +
      'resource_metadata="https://spawn.example/.well-known/oauth-protected-resource/api/v1/external-work", ' +
      'scope="rooms:manage_own"';
    const minimal = 'Bearer error="insufficient_scope"';
    const withOws = 'Bearer error="insufficient_scope" , scope="rooms:manage_own"';
    const unquoted = 'Bearer error=insufficient_scope, scope="rooms:manage_own"';
    const caseInsensitiveParam = 'bearer ERROR="insufficient_scope", scope="rooms:manage_own"';
    const multiChallenge =
      'Basic realm="other", Bearer error="insufficient_scope", scope="rooms:manage_own"';
    const basicToken68Prefix =
      'Basic YWI6Y2Q=, Bearer error="insufficient_scope", scope="rooms:manage_own"';
    const negotiateToken68Prefix =
      'Negotiate YII/b+c==, Bearer error="insufficient_scope", scope="rooms:manage_own"';
    const token68Suffix =
      'Bearer error="insufficient_scope", Basic YWI6Y2Q=';

    expect(insufficientScopeHeader(wrapToolResult([schemeFirst]))).toBe(schemeFirst);
    expect(
      insufficientScopeHeader(`event: message\ndata: ${wrapToolResult([schemeFirst])}\n\n`),
    ).toBe(schemeFirst);
    expect(insufficientScopeHeader(wrapToolResult([minimal]))).toBe(minimal);
    expect(insufficientScopeHeader(wrapToolResult([withOws]))).toBe(withOws);
    expect(insufficientScopeHeader(wrapToolResult([unquoted]))).toBe(unquoted);
    expect(insufficientScopeHeader(wrapToolResult([caseInsensitiveParam]))).toBe(
      caseInsensitiveParam,
    );
    expect(insufficientScopeHeader(wrapToolResult([multiChallenge]))).toBe(
      multiChallenge,
    );
    expect(insufficientScopeHeader(wrapToolResult([basicToken68Prefix]))).toBe(
      basicToken68Prefix,
    );
    expect(insufficientScopeHeader(wrapToolResult([negotiateToken68Prefix]))).toBe(
      negotiateToken68Prefix,
    );
    expect(insufficientScopeHeader(wrapToolResult([token68Suffix]))).toBe(
      token68Suffix,
    );
  });

  it("extracts step-up challenges from JSON-RPC batch response arrays", () => {
    const challenge =
      'Bearer error="insufficient_scope", scope="commissions:request"';
    const batch = JSON.stringify([
      {
        jsonrpc: "2.0",
        id: 1,
        result: { content: [{ type: "text", text: "ok" }] },
      },
      {
        jsonrpc: "2.0",
        id: 2,
        result: {
          content: [{ type: "text", text: "missing permission" }],
          isError: true,
          _meta: { "mcp/www_authenticate": [challenge] },
        },
      },
    ]);

    expect(insufficientScopeHeader(batch)).toBe(challenge);
    expect(insufficientScopeHeader(`event: message\ndata: ${batch}\n\n`)).toBe(
      challenge,
    );
  });

  it("rejects challenge strings containing CR/LF or control characters and falls back to valid entries", () => {
    const injected =
      'Bearer resource_metadata="https://spawn.example", error="insufficient_scope",\r\nX-Injected: 1';
    const withNull =
      'Bearer resource_metadata="https://spawn.example", error="insufficient_scope"\u0000';
    const withNonByteString =
      'Bearer resource_metadata="https://spawn.example", error="insufficient_scope", error_description="bad\u2028line"';
    const valid =
      'Bearer error="insufficient_scope", scope="rooms:manage_own"';

    expect(insufficientScopeHeader(wrapToolResult([injected]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([withNull]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([withNonByteString]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([injected, valid]))).toBe(valid);
  });

  it("does not match insufficient_scope inside another parameter's quoted value or malformed headers", () => {
    const insideDescription =
      'Bearer error="invalid_token", error_description="retry, error=\\"insufficient_scope\\""';
    const wrongParamName =
      'Bearer x_error="insufficient_scope", scope="rooms:manage_own"';
    const wrongErrorValue =
      'Bearer error="insufficient_scope_extra", scope="rooms:manage_own"';
    const unterminatedQuote =
      'Bearer resource_metadata="https://spawn.example", error="insufficient_scope", scope="rooms:manage_own';
    const missingComma =
      'Bearer resource_metadata="https://spawn.example", error="insufficient_scope" trailing="1"';
    const token68Only = "Basic YWI6Y2Q=";
    const negotiateToken68Only = "Negotiate YII/b+c==";
    const userContentOnly = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: {
        content: [
          {
            type: "text",
            text: 'Bearer error="insufficient_scope", scope="rooms:manage_own"',
          },
        ],
      },
    });

    expect(insufficientScopeHeader(wrapToolResult([insideDescription]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([wrongParamName]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([wrongErrorValue]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([unterminatedQuote]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([missingComma]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([token68Only]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([negotiateToken68Only]))).toBeNull();
    expect(insufficientScopeHeader(userContentOnly)).toBeNull();
  });

  it("binds error=\"insufficient_scope\" to a Bearer challenge and rejects duplicate Bearer error parameters", () => {
    const basicWithError = 'Basic error="insufficient_scope"';
    const basicRealmThenError = 'Basic realm="other", error="insufficient_scope"';
    const digestWithError = 'Digest realm="other", error="insufficient_scope"';
    const bearerThenBasicError =
      'Bearer realm="spawn", Basic error="insufficient_scope"';
    const bareBearerThenOrphanError = 'Bearer, error="insufficient_scope"';
    const bearerToken68ThenOrphanError =
      'Bearer YWI6Y2Q=, error="insufficient_scope"';
    const schemelessError = 'error="insufficient_scope"';
    const duplicateLaterInsufficient =
      'Bearer error="invalid_token", error="insufficient_scope"';
    const duplicateEarlierInsufficient =
      'Bearer error="insufficient_scope", error="invalid_token"';
    const duplicateIdenticalInsufficient =
      'Bearer error="insufficient_scope", error="insufficient_scope"';
    const separateBearerChallenges =
      'Bearer error="invalid_token", Bearer error="insufficient_scope", scope="rooms:manage_own"';
    const bareBasicThenBearer =
      'Basic, Bearer error="insufficient_scope", scope="rooms:manage_own"';
    const bearerInsufficientThenBasic =
      'Bearer error="insufficient_scope", Basic realm="other", error="invalid_token"';

    expect(insufficientScopeHeader(wrapToolResult([basicWithError]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([basicRealmThenError]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([digestWithError]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([bearerThenBasicError]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([bareBearerThenOrphanError]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([bearerToken68ThenOrphanError]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([schemelessError]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([duplicateLaterInsufficient]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([duplicateEarlierInsufficient]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([duplicateIdenticalInsufficient]))).toBeNull();
    expect(insufficientScopeHeader(wrapToolResult([separateBearerChallenges]))).toBe(
      separateBearerChallenges,
    );
    expect(insufficientScopeHeader(wrapToolResult([bareBasicThenBearer]))).toBe(
      bareBasicThenBearer,
    );
    expect(insufficientScopeHeader(wrapToolResult([bearerInsufficientThenBasic]))).toBe(
      bearerInsufficientThenBasic,
    );
  });
});
