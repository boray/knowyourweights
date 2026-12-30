/**
 * Turns a drop or a file picker selection into a flat list of files with
 * paths relative to what the user picked. Nothing is uploaded. We look at names
 * and sizes, and read file contents only to name models in Ollama and Hugging
 * Face folders (see stores.ts).
 */

import { findStoredModels, isCached } from "./stores";

export interface PickedFile {
  /** Path relative to the picked folder, using "/" separators. */
  path: string;
  size: number;
  file: File;
  /** From the Hugging Face cache, which doesn't keep the name with the content. */
  unnamed?: boolean;
}

export interface Selection {
  /** Name of the folder the user picked, or null for loose files. */
  root: string | null;
  /** Weight files. They also find the release. */
  weights: PickedFile[];
  /** Tokenizer, config, chat template and the rest. They are checked like weights, but many models share them. */
  other: PickedFile[];
  /** Folders that we didn't look into. */
  skipped: string[];
  /** The model's name in Ollama, when it came from Ollama's folder. */
  ollama?: string;
  /** What Ollama added itself, such as its template and settings. No release has these, so we don't check them. */
  ollamaFiles?: string[];
  /** The app may load files through links, which browsers can hide from us. */
  linked?: boolean;
  /** Set when the folder holds several stored models, so the user can choose one. */
  models?: Selection[];
}

const WEIGHT_EXTENSIONS = [".safetensors", ".gguf", ".onnx", ".bin", ".pt", ".pth"];

/** What PyTorch training leaves behind. It ends like weights, but doesn't identify a model. */
const TRAINING_STATE = /(^|\/)(training_args|optimizer|scheduler|scaler|rng_state(_\d+)?)\.(bin|pt|pth)$/;

/** Local tool folders that never hold release files. */
const SKIPPED_DIRS = new Set([".git", ".cache", ".huggingface"]);

export function isWeightFile(path: string): boolean {
  const lower = path.toLowerCase();
  return WEIGHT_EXTENSIONS.some((ext) => lower.endsWith(ext)) && !TRAINING_STATE.test(lower);
}

export function isHidden(path: string): boolean {
  return path.split("/").some((part) => part.startsWith("."));
}

/** Finder writes .DS_Store files into folders that it opens. */
export function isMacFile(path: string): boolean {
  return /(^|\/)\.DS_Store$/.test(path);
}

async function toSelection(root: string | null, files: PickedFile[], skipped: Set<string>): Promise<Selection> {
  if (!files.some((f) => isWeightFile(f.path) && !isCached(`${root}/${f.path}`))) {
    const models = await findStoredModels(root, files);
    if (models.length === 1) return models[0];
    if (models.length > 1) return { root, weights: [], other: [], skipped: [], models };
  }
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
  return {
    root,
    weights: sorted.filter((f) => isWeightFile(f.path)),
    other: sorted.filter((f) => !isWeightFile(f.path)),
    skipped: [...skipped],
  };
}

/** From <input type="file"> with or without the webkitdirectory attribute. */
export async function fromFileList(list: FileList | null): Promise<Selection> {
  const files = Array.from(list ?? []);
  const relative = files.map((f) => f.webkitRelativePath || f.name);
  const first = relative[0]?.split("/");
  const root = first && first.length > 1 ? first[0] : null;

  const picked: PickedFile[] = [];
  const skipped = new Set<string>();
  files.forEach((file, i) => {
    const parts = relative[i].split("/");
    if (root) parts.shift();
    const skip = parts.slice(0, -1).findIndex((p) => SKIPPED_DIRS.has(p));
    if (skip >= 0) return void skipped.add(parts.slice(0, skip + 1).join("/"));
    picked.push({ path: parts.join("/"), size: file.size, file });
  });
  return toSelection(root, picked, skipped);
}

/** From a drag and drop. Folders are walked recursively. */
export async function fromDataTransfer(dt: DataTransfer): Promise<Selection> {
  // Everything must be taken synchronously: the item list is emptied after the first await.
  const items = Array.from(dt.items).filter((item) => item.kind === "file");
  const dropped = items.map((item) => ({ entry: item.webkitGetAsEntry(), file: item.getAsFile() }));
  const folders = dropped.flatMap(({ entry }) => (entry?.isDirectory ? [entry] : []));
  // A single file needs no entry, which some browsers can't give or read.
  const files = dropped.flatMap(({ entry, file }) => (file && !entry?.isDirectory ? [file] : []));

  const single = dropped.length === 1 ? folders[0] : undefined;
  const root = single ? single.name : null;
  const prefix = single ? `${single.fullPath}/` : "/";

  const picked: PickedFile[] = [];
  const skipped = new Set<string>();
  for (const file of files) picked.push({ path: file.name, size: file.size, file });
  for (const folder of folders) await walk(folder, picked, skipped, prefix);
  return toSelection(root, picked, skipped);
}

async function walk(entry: FileSystemEntry, out: PickedFile[], skipped: Set<string>, prefix: string): Promise<void> {
  const path = entry.fullPath.startsWith(prefix) ? entry.fullPath.slice(prefix.length) : entry.name;
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    out.push({ path, size: file.size, file });
    return;
  }
  if (!entry.isDirectory) return;
  if (SKIPPED_DIRS.has(entry.name)) return void skipped.add(path);

  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries returns results in batches; keep reading until it returns none.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) break;
    for (const child of batch) await walk(child, out, skipped, prefix);
  }
}
