// How a release fingerprint is built. A Tracked release fingerprint is the
// SHA-256 of the exact bytes of its manifest.json (schema "tracked-v1"), a
// canonical JSON document that pins the repo, the commit and every covered
// file's path, size and SHA-256. Anyone can reproduce it without trusting
// this site.

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** JSON with object keys sorted at every level and no insignificant whitespace. */
export function canonicalJSON(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJSON(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Rebuild a release manifest with locally computed hashes and sizes.
 * The registry serialises manifest.json canonically (sorted keys, no
 * whitespace), so if every local file is identical, the SHA-256 of this text
 * equals the release fingerprint.
 * @param {object} manifest  parsed manifest.json {schema, repo, commit, files}
 * @param {Map<string, {sha256: string, size: number}>} local  path -> local result
 */
export function manifestWithLocalHashes(manifest, local) {
  return canonicalJSON({
    ...manifest,
    files: manifest.files.map((f) => {
      const mine = local.get(f.path);
      return mine ? { ...f, sha256: mine.sha256, size_bytes: mine.size } : f;
    }),
  });
}

export async function fingerprintFromLocal(manifest, local) {
  return sha256Hex(new TextEncoder().encode(manifestWithLocalHashes(manifest, local)));
}
