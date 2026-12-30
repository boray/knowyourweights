import type { PickedFile } from "./collect";

/** SHA-256 of each file, in order. Every processor core gets a worker, which hashes one file after another. */
export async function hashFiles(files: PickedFile[], signal: AbortSignal, onProgress: (fraction: number) => void): Promise<string[]> {
  const total = files.reduce((sum, f) => sum + f.size, 0);
  const hashes: string[] = [];
  let read = 0;
  // Largest first, so that no large file is left to run alone at the end.
  const queue = [...files.keys()].sort((a, b) => files[b].size - files[a].size);

  const work = (worker: Worker) =>
    new Promise<void>((resolve, reject) => {
      let current: number | undefined;
      const next = () => {
        current = queue.shift();
        if (current === undefined) resolve();
        else worker.postMessage(files[current].file);
      };
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      worker.onerror = () => reject(new Error("the files couldn't be hashed. Try again."));
      worker.onmessage = ({ data }: MessageEvent<{ read?: number; sha256?: string; error?: string }>) => {
        if (data.error) return reject(new Error(data.error));
        if (data.read) onProgress((read += data.read) / total);
        if (!data.sha256) return;
        hashes[current!] = data.sha256;
        next();
      };
      next();
    });

  const count = Math.min(navigator.hardwareConcurrency, files.length);
  const workers = Array.from({ length: count }, () => new Worker(new URL("./hash-worker.ts", import.meta.url), { type: "module" }));
  try {
    await Promise.all(workers.map(work));
    return hashes;
  } finally {
    workers.forEach((worker) => worker.terminate());
  }
}
