/** Hashes one file off the main thread, a slice at a time. Posts bytes read, then the SHA-256. */
import { Sha256 } from "./sha256";

const CHUNK = 8 * 1024 * 1024;

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    const hash = new Sha256();
    for (let start = 0; start < file.size; start += CHUNK) {
      const bytes = new Uint8Array(await file.slice(start, start + CHUNK).arrayBuffer());
      hash.update(bytes);
      self.postMessage({ read: bytes.length });
    }
    self.postMessage({ sha256: hash.hex() });
  } catch {
    self.postMessage({ error: `Couldn't read ${file.name}.` });
  }
};
