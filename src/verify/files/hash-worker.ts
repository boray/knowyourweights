/** Hashes one file at a time off the main thread. Posts bytes read, then the SHA-256. */
import { sha256 } from "./sha256/sha256";

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    self.postMessage({ sha256: await sha256(file, (read) => self.postMessage({ read })) });
  } catch (error) {
    // Reading fails with a DOMException, everything else means that WebAssembly doesn't run here.
    const unreadable = error instanceof DOMException;
    self.postMessage({ error: unreadable ? `Couldn't read ${file.name}.` : "This browser can't hash the files. Try a current version of Chrome, Safari or Firefox." });
  }
};
