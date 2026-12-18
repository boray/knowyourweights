// Runs off the main thread so hashing a 5 GB shard never freezes the page.
// Files are read from disk in slices and never leave this device.

import { Sha256 } from './sha256.js';

const NATIVE_LIMIT = 256 * 1024 * 1024; // small enough to hold in memory: use WebCrypto
const CHUNK = 8 * 1024 * 1024;

const toHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

self.onmessage = async ({ data: { id, file } }) => {
  try {
    let sha256;
    if (file.size <= NATIVE_LIMIT && self.crypto?.subtle) {
      sha256 = toHex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    } else {
      const hash = new Sha256();
      for (let start = 0; start < file.size; start += CHUNK) {
        hash.update(new Uint8Array(await file.slice(start, start + CHUNK).arrayBuffer()));
        self.postMessage({ id, loaded: Math.min(start + CHUNK, file.size) });
      }
      sha256 = hash.hex();
    }
    self.postMessage({ id, loaded: file.size, sha256 });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
