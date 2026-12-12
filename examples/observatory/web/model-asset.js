/** Reassemble the authored GLB without changing a byte of its geometry or textures. */
const HASH = /^[a-f0-9]{64}$/;
const FILE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.bin$/;
const MAX_BYTES = 256 * 1024 * 1024;

async function digest(bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('Verified 3D loading requires HTTPS or localhost. The diagram remains available.');
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, '0')).join('');
}

export async function loadModelBuffer(manifestUrl, { onProgress = () => {}, signal } = {}) {
  const url = new URL(manifestUrl, globalThis.location?.href || import.meta.url);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Model manifest could not load (${response.status}).`);
  const manifest = await response.json();
  if (manifest.format !== 'spawn-model-parts/v1' || !HASH.test(manifest.sha256 || '') ||
      !Number.isSafeInteger(manifest.byteLength) || manifest.byteLength < 20 || manifest.byteLength > MAX_BYTES ||
      !Array.isArray(manifest.parts) || manifest.parts.length < 1 || manifest.parts.length > 32) {
    throw new Error('Invalid model delivery manifest.');
  }
  const names = new Set();
  let declaredLength = 0;
  for (const part of manifest.parts) {
    if (!FILE.test(part.file || '') || names.has(part.file) || !HASH.test(part.sha256 || '') ||
        !Number.isSafeInteger(part.byteLength) || part.byteLength < 1 || part.byteLength > MAX_BYTES) {
      throw new Error('Invalid model part declaration.');
    }
    names.add(part.file);
    declaredLength += part.byteLength;
  }
  if (declaredLength !== manifest.byteLength) throw new Error('Model part lengths do not match the complete asset.');
  const bytes = new Uint8Array(manifest.byteLength);
  let offset = 0;
  onProgress(0);
  for (const part of manifest.parts) {
    const partResponse = await fetch(new URL(part.file, url), { signal });
    if (!partResponse.ok) throw new Error(`Model part could not load (${partResponse.status}).`);
    let written = 0;
    if (partResponse.body?.getReader) {
      const reader = partResponse.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (written + value.byteLength > part.byteLength) throw new Error('Model part exceeds its declared length.');
          bytes.set(value, offset + written);
          written += value.byteLength;
          onProgress((offset + written) / bytes.byteLength);
        }
      } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
      } finally {
        reader.releaseLock();
      }
    } else {
      const chunk = new Uint8Array(await partResponse.arrayBuffer());
      if (chunk.byteLength !== part.byteLength) throw new Error('Model part has an unexpected length.');
      bytes.set(chunk, offset);
      written = chunk.byteLength;
    }
    if (written !== part.byteLength) throw new Error('Model part is incomplete.');
    if (await digest(bytes.subarray(offset, offset + written)) !== part.sha256) throw new Error('Model part integrity check failed.');
    offset += written;
    onProgress(offset / bytes.byteLength);
  }
  if (await digest(bytes) !== manifest.sha256) throw new Error('Complete model integrity check failed.');
  const header = new DataView(bytes.buffer);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.byteLength) {
    throw new Error('Reassembled model is not a complete GLB version 2 file.');
  }
  return bytes.buffer;
}
