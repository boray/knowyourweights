import type { PickedFile } from "./collect";

/** SHA-256 of each file, in order, computed in a worker. */
export function hashFiles(files: PickedFile[], signal: AbortSignal, onProgress: (fraction: number) => void): Promise<string[]> {
  const total = files.reduce((sum, f) => sum + f.size, 0);
  const worker = new Worker(new URL("./hash-worker.ts", import.meta.url), { type: "module" });
  const hashes: string[] = [];
  let read = 0;
  return new Promise<string[]>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    worker.onerror = () => reject(new Error("the files couldn't be hashed. Try again."));
    worker.onmessage = ({ data }: MessageEvent<{ read?: number; sha256?: string; error?: string }>) => {
      if (data.error) return reject(new Error(data.error));
      if (data.read) onProgress((read += data.read) / total);
      if (!data.sha256) return;
      hashes.push(data.sha256);
      if (hashes.length === files.length) resolve(hashes);
      else worker.postMessage(files[hashes.length].file);
    };
    worker.postMessage(files[0].file);
  }).finally(() => worker.terminate());
}
