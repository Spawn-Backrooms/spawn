/**
 * Spawn.co HTTP API helpers for CDN asset upload and world publish.
 */

const DIRECT_UPLOAD_MAX = 4 * 1024 * 1024;

const toBody = (u: Uint8Array): ArrayBuffer => u.slice().buffer as ArrayBuffer;

export async function uploadSpawnAsset(
  origin: string,
  world: string,
  token: string,
  filename: string,
  bytes: Uint8Array,
  sha256: string,
  contentType = "model/gltf-binary",
): Promise<string> {
  const base = origin.replace(/\/$/, "");
  const headers = { authorization: `Bearer ${token}` };

  if (bytes.byteLength <= DIRECT_UPLOAD_MAX) {
    const res = await fetch(`${base}/api/sdk/v1/${world}/assets/${encodeURIComponent(filename)}`, {
      method: "PUT",
      headers: { ...headers, "content-type": contentType, "x-content-sha256": sha256 },
      body: toBody(bytes),
    });
    if (!res.ok) {
      throw new Error(`Spawn asset PUT failed (${res.status}) for ${filename}`);
    }
    const payload = (await res.json().catch(() => null)) as { name?: string; path?: string } | null;
    if (payload?.path) return payload.path;
    if (payload?.name) return `cdn/${payload.name}`;
    return `cdn/value.${sha256}.glb`;
  }

  const targetRes = await fetch(`${base}/api/sdk/v1/${world}/assets/upload-target`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ name: filename, sizeBytes: bytes.byteLength, sha256 }),
  });
  if (!targetRes.ok) {
    throw new Error(`Spawn upload-target failed (${targetRes.status}) for ${filename}`);
  }
  const target = (await targetRes.json()) as { status?: string; name?: string; url?: string; path?: string };
  if (target.status === "exists" && (target.path || target.name)) {
    return target.path ?? `cdn/${target.name}`;
  }
  if (!target.url) throw new Error(`Spawn upload-target missing url for ${filename}`);
  const putRes = await fetch(target.url, {
    method: "PUT",
    headers: { "content-type": contentType },
    body: toBody(bytes),
  });
  if (!putRes.ok) throw new Error(`Spawn signed upload PUT failed (${putRes.status}) for ${filename}`);
  return target.path ?? (target.name ? `cdn/${target.name}` : `cdn/value.${sha256}.glb`);
}

export async function publishSpawnWorld(origin: string, world: string, token: string): Promise<{ ok: boolean; status: number }> {
  const base = origin.replace(/\/$/, "");
  const res = await fetch(`${base}/api/sdk/v1/${world}/agent/verb/publish`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  return { ok: res.ok, status: res.status };
}
