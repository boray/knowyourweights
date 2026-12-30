/**
 * Ollama and the Hugging Face cache store weights under their hash, with no
 * file extension. This finds the models in those folders and gives them back
 * their names. Only the small manifest files and the first bytes of a blob are read.
 */

import { isWeightFile, type PickedFile, type Selection } from "./collect";

/** Layers with Ollama's own template and settings. Every other layer is part of the model. */
const OLLAMA_OWN = new Set(["template", "prompt", "system", "params", "messages", "license"]);
const OLLAMA_LAYER = "application/vnd.ollama.image.";

interface Layer {
  mediaType?: string;
  digest?: string;
}

interface OllamaManifest {
  digest?: string;
  layers?: Layer[];
  /** Versions of the model for different hardware, given here or stored as a blob. */
  manifests?: OllamaManifest[];
}

/** Every model found in the picked folder, or an empty list if it isn't a model store. */
export async function findStoredModels(root: string | null, files: PickedFile[]): Promise<Selection[]> {
  const rooted = files.map((f) => ({ file: f, path: root ? `${root}/${f.path}` : f.path }));
  const ollama = await fromOllama(rooted);
  return ollama.length > 0 ? ollama : fromHuggingFaceCache(rooted);
}

interface Rooted {
  file: PickedFile;
  path: string;
}

/**
 * manifests/{host}/{namespace}/{model}/{tag} lists the blobs/sha256-{hash} a model uses. From version 0.40 on, Ollama
 * loads manifests-v2 instead if it is there. Those are links on Mac and Linux, and browsers may leave them out.
 */
async function fromOllama(files: Rooted[]): Promise<Selection[]> {
  const blobs = new Map<string, PickedFile>();
  for (const { file, path } of files) {
    const hash = /(?:^|\/)blobs\/sha256-([0-9a-f]{64})$/i.exec(path)?.[1];
    if (hash) blobs.set(hash, file);
  }
  if (blobs.size === 0) return [];

  const models = new Map<string, Selection>();
  for (const folder of ["manifests", "manifests-v2"]) {
    for (const { file, path } of files) {
      const parts = new RegExp(`(?:^|/)${folder}/([^/]+)/([^/]+)/([^/]+)/([^/]+)$`).exec(path);
      if (!parts) continue;
      const name = ollamaName(parts[1].replace(/%3A/i, ":"), parts[2], parts[3], parts[4]);
      const weights: PickedFile[] = [];
      const ollamaFiles: string[] = [];
      let complete = true;
      for (const layer of await readLayers(file.file, blobs)) {
        // Ollama ignores other types, such as its own notes about manifests.
        if (!layer.mediaType?.startsWith(OLLAMA_LAYER)) continue;
        const kind = layer.mediaType.slice(OLLAMA_LAYER.length);
        const blob = blobs.get(hashOf(layer.digest));
        if (OLLAMA_OWN.has(kind)) ollamaFiles.push(kind);
        else if (blob) weights.push({ ...blob, path: kind === "model" ? name : `${name} (${kind})` });
        else complete = false;
      }
      // Without all its parts we can't check the model.
      if (!complete || weights.length === 0) models.delete(name);
      else models.set(name, { root: "Ollama", ollama: name, weights, other: [], skipped: [], ollamaFiles, linked: folder === "manifests" });
    }
  }
  return [...models.values()].sort((a, b) => a.weights[0].path.localeCompare(b.weights[0].path, "en", { numeric: true }));
}

/** The name people type: "gemma4:31b", "someone/model:tag" or "hf.co/someone/model:tag". */
function ollamaName(host: string, namespace: string, model: string, tag: string): string {
  const short = `${model}:${tag}`;
  if (host !== "registry.ollama.ai" && host !== "ollama.com") return `${host}/${namespace}/${short}`;
  return namespace === "library" ? short : `${namespace}/${short}`;
}

/** A digest is written "sha256:{hash}" or "sha256-{hash}". */
function hashOf(digest = ""): string {
  return digest.replace(/^sha256[:-]/, "");
}

/** With the layers of every version for different hardware, because any of them may be loaded. */
async function readLayers(file: File, blobs: Map<string, PickedFile>): Promise<Layer[]> {
  const manifest = await readManifest(file);
  const all = list(manifest.layers);
  for (const version of list(manifest.manifests)) {
    const blob = blobs.get(hashOf(version.digest));
    all.push(...list(version.layers), ...list(blob && (await readManifest(blob.file)).layers));
  }
  return [...new Map(all.map((l) => [`${l.mediaType} ${l.digest}`, l])).values()];
}

/** Anything can be in a file, so not every list is one. */
function list<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? [...value] : [];
}

async function readManifest(file: File): Promise<OllamaManifest> {
  try {
    return (JSON.parse(await file.text()) as OllamaManifest | null) ?? {};
  } catch {
    return {}; // Not a manifest, for example a .DS_Store file.
  }
}

/** models--{owner}--{name}/{place}/{rest} */
const CACHED = /(?:^|\/)models--([^/]+)\/(.+)$/;

export function isCached(path: string): boolean {
  return CACHED.test(path);
}

/**
 * The files are in blobs/{hash}, and snapshots/{commit}/{name} links to them. Browsers may leave out links, so the names
 * can be missing. On Windows a snapshot can hold real files. Each one is a version of the model.
 */
async function fromHuggingFaceCache(files: Rooted[]): Promise<Selection[]> {
  const repos = new Map<string, { shared: PickedFile[]; snapshots: Map<string, PickedFile[]> }>();
  for (const { file, path } of [...files, ...(await sharedBlobs(files))]) {
    const [, id, inside] = CACHED.exec(path) ?? [];
    // Notes of the tools: commits, files that the repo doesn't have, file lists and locks.
    if (!inside || /^(refs|\.no_exist|trees)\//.test(inside) || /(^|\/)\.locks\//.test(path)) continue;
    const repo = id.replace("--", "/");
    const { shared, snapshots } = repos.get(repo) ?? { shared: [], snapshots: new Map<string, PickedFile[]>() };
    repos.set(repo, { shared, snapshots });
    const blob = /^blobs\/([0-9a-f]{12})[0-9a-f]+$/.exec(inside)?.[1];
    const [, commit, name] = /^snapshots\/([^/]+)\/(.+)$/.exec(inside) ?? [];
    if (blob) shared.push({ ...file, path: `${blob}…${(await weightFormat(file.file)) ?? ""}`, unnamed: true });
    else if (commit) snapshots.set(commit, [...(snapshots.get(commit) ?? []), { ...file, path: name }]);
    else shared.push({ ...file, path: inside });
  }
  const models: Selection[] = [];
  for (const [repo, { shared, snapshots }] of repos) {
    for (const [commit, own] of snapshots.size > 0 ? snapshots : [["", []] as const]) {
      const all = [...shared, ...own];
      models.push({
        root: snapshots.size > 1 ? `${repo} (${commit.slice(0, 7)})` : repo,
        weights: all.filter((f) => isWeightFile(f.path)),
        other: all.filter((f) => !isWeightFile(f.path)),
        skipped: [],
        linked: shared.some((f) => f.unnamed),
      });
    }
  }
  return models.filter((m) => m.weights.length > 0).sort((a, b) => (a.root ?? "").localeCompare(b.root ?? "", "en", { numeric: true }));
}

/**
 * Since huggingface_hub 2.0, large files are in blobs/{xx}/{id} beside the models, and a model's own blob is a link there.
 * {id}.refs lists those links, such as models--{owner}--{name}/blobs/{hash}.
 */
async function sharedBlobs(files: Rooted[]): Promise<Rooted[]> {
  const byPath = new Map(files.map((f) => [f.path, f.file]));
  const found: Rooted[] = [];
  for (const { file, path } of files) {
    const [, hub, blob] = /^(.*?)(blobs\/[0-9a-f]{2}\/[0-9a-f]{64})\.refs$/.exec(path) ?? [];
    const shared = byPath.get(`${hub}${blob}`);
    if (!shared) continue;
    for (const link of new Set((await file.file.text()).match(/^models--[^/\s]+\/blobs\/[0-9a-f]+$/gm))) {
      if (!byPath.has(hub + link)) found.push({ file: shared, path: hub + link });
    }
  }
  return found;
}

/**
 * GGUF starts with "GGUF"; safetensors with an 8-byte length and then a JSON header. PyTorch writes a ZIP file whose
 * first entry is "{name}/data.pkl", and before version 1.6 a pickle that starts with a fixed number.
 */
async function weightFormat(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 128).arrayBuffer());
  const text = String.fromCharCode(...head);
  if (text.startsWith("GGUF")) return ".gguf";
  if (text[8] === "{") return ".safetensors";
  if (text.startsWith("\x80\x02\x8a\x0al\xfc\x9cF\xf9 j\xa8P\x19.")) return ".bin";
  const name = /^PK\x03\x04[^]{26}([^/]+)\/data\.pkl/.exec(text)?.[1];
  return name && isWeightFile(`${name}.bin`) ? ".bin" : null;
}
