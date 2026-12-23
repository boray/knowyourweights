/**
 * Turns a drop or a file picker selection into a flat list of files with
 * paths relative to what the user picked. Nothing is uploaded. We look at names
 * and sizes, and read file contents only to name models in Ollama and Hugging
 * Face folders (see stores.ts).
 */

import { findStoredModels } from "./stores";

export interface PickedFile {
  /** Path relative to the picked folder, using "/" separators. */
  path: string;
  size: number;
  file: File;
}

export interface Selection {
  /** Name of the folder the user picked, or null for loose files. */
  root: string | null;
  /** Weight files that a check would hash. */
  weights: PickedFile[];
  /** Everything else (config, tokenizer, README, ...), listed but not checked. */
  other: PickedFile[];
  /** The model's name in Ollama, when it came from Ollama's folder. */
  ollama?: string;
  /** Set when the folder holds several stored models, so the user can choose one. */
  models?: Selection[];
}

/** Formats the registry fingerprints. Tokenizers and config are out of scope. */
export const WEIGHT_EXTENSIONS = [".safetensors", ".gguf", ".onnx"] as const;

/** Local tool folders that never hold release files. */
const SKIPPED_DIRS = new Set([".git", ".cache", ".huggingface"]);

export function isWeightFile(path: string): boolean {
  const lower = path.toLowerCase();
  return WEIGHT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

async function toSelection(root: string | null, files: PickedFile[]): Promise<Selection> {
  if (!files.some((f) => isWeightFile(f.path))) {
    const models = await findStoredModels(root, files);
    if (models.length === 1) return models[0];
    if (models.length > 1) return { root, weights: [], other: [], models };
  }
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
  return {
    root,
    weights: sorted.filter((f) => isWeightFile(f.path)),
    other: sorted.filter((f) => !isWeightFile(f.path)),
  };
}

/** From <input type="file"> with or without the webkitdirectory attribute. */
export async function fromFileList(list: FileList): Promise<Selection> {
  const files = Array.from(list);
  const relative = files.map((f) => f.webkitRelativePath || f.name);
  const first = relative[0]?.split("/");
  const root = first && first.length > 1 ? first[0] : null;

  const picked: PickedFile[] = [];
  files.forEach((file, i) => {
    const parts = relative[i].split("/");
    if (root) parts.shift();
    if (parts.slice(0, -1).some((p) => SKIPPED_DIRS.has(p))) return;
    picked.push({ path: parts.join("/"), size: file.size, file });
  });
  return toSelection(root, picked);
}

/** From a drag and drop. Folders are walked recursively. */
export async function fromDataTransfer(dt: DataTransfer): Promise<Selection> {
  // Entries must be taken synchronously: the item list is emptied after the first await.
  const entries = Array.from(dt.items)
    .filter((item) => item.kind === "file")
    .map((item) => item.webkitGetAsEntry())
    .filter((e): e is FileSystemEntry => e !== null);

  if (entries.length === 0) return fromFileList(dt.files);

  const single = entries.length === 1 && entries[0].isDirectory ? entries[0] : null;
  const root = single ? single.name : null;
  const prefix = single ? `${single.fullPath}/` : "/";

  const picked: PickedFile[] = [];
  for (const entry of entries) await walk(entry, picked, prefix);
  return toSelection(root, picked);
}

async function walk(entry: FileSystemEntry, out: PickedFile[], prefix: string): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    const path = entry.fullPath.startsWith(prefix) ? entry.fullPath.slice(prefix.length) : entry.name;
    out.push({ path, size: file.size, file });
    return;
  }
  if (!entry.isDirectory || SKIPPED_DIRS.has(entry.name)) return;

  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries returns results in batches; keep reading until it returns none.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) break;
    for (const child of batch) await walk(child, out, prefix);
  }
}
