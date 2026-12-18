// Local file helpers: hashing via a worker, and collecting files from inputs
// and drag-and-drop (including whole folders).

export class Hasher {
  #worker = null;
  #seq = 0;
  #pending = new Map();

  #ensure() {
    if (this.#worker) return this.#worker;
    const worker = new Worker(new URL('./hash-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = this.#pending.get(data.id);
      if (!job) return;
      if (data.error) {
        this.#pending.delete(data.id);
        job.reject(new Error(data.error));
        return;
      }
      job.onProgress?.(data.loaded);
      if (data.sha256) {
        this.#pending.delete(data.id);
        job.resolve(data.sha256);
      }
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      this.#failAll(new Error('The hashing worker stopped unexpectedly.'));
    };
    this.#worker = worker;
    return worker;
  }

  #failAll(err) {
    for (const job of this.#pending.values()) job.reject(err);
    this.#pending.clear();
    this.#worker?.terminate();
    this.#worker = null;
  }

  /** @returns {Promise<string>} hex SHA-256 */
  hash(file, onProgress) {
    const id = ++this.#seq;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, onProgress });
      this.#ensure().postMessage({ id, file });
    });
  }

  cancel() {
    this.#failAll(new DOMException('Cancelled', 'AbortError'));
  }
}

/** Files from <input type=file webkitdirectory>, with the top folder stripped from paths. */
export function filesFromInput(fileList) {
  return Array.from(fileList, (file) => {
    const rel = file.webkitRelativePath || file.name;
    const parts = rel.split('/');
    return { file, path: parts.length > 1 ? parts.slice(1).join('/') : rel };
  }).filter(({ path }) => !path.split('/').some((seg) => seg.startsWith('.')));
}

/**
 * Inspect a drop. Returns { kind: 'folder'|'file'|'none', files: [{file, path}] }.
 * Folders are walked recursively; hidden files (.git, .DS_Store …) are skipped.
 */
export async function filesFromDrop(dataTransfer) {
  const entries = Array.from(dataTransfer.items || [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.())
    .filter(Boolean);

  if (entries.length === 1 && entries[0].isDirectory) {
    const files = [];
    for (const child of await readChildren(entries[0])) await collect(child, '', files);
    return { kind: 'folder', files };
  }
  if (entries.some((e) => e.isDirectory)) {
    const files = [];
    for (const e of entries) await collect(e, '', files);
    return { kind: 'folder', files };
  }
  const plain = Array.from(dataTransfer.files || []);
  if (plain.length > 1) return { kind: 'folder', files: plain.map((file) => ({ file, path: file.name })) };
  if (plain.length === 1) return { kind: 'file', files: [{ file: plain[0], path: plain[0].name }] };
  return { kind: 'none', files: [] };
}

async function readChildren(dirEntry) {
  const reader = dirEntry.createReader();
  const children = [];
  for (;;) {
    const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) return children;
    children.push(...batch);
  }
}

async function collect(entry, prefix, out) {
  if (entry.name.startsWith('.')) return;
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej));
    out.push({ file, path: prefix + entry.name });
    return;
  }
  for (const child of await readChildren(entry)) await collect(child, `${prefix}${entry.name}/`, out);
}
