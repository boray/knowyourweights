/**
 * Ollama and the Hugging Face cache store weights under their hash, with no
 * file extension. This finds the models in those folders and gives them back
 * their names. Only the small manifest files and the first bytes of a blob are read.
 */

import type { PickedFile, Selection } from "./collect";

/** Ollama layers that hold weights. Templates, parameters and licenses are not checked. */
const OLLAMA_WEIGHTS = new Set(["model", "projector", "adapter"]);
const OLLAMA_LAYER = "application/vnd.ollama.image.";

interface OllamaManifest {
  layers?: { mediaType?: string; digest?: string }[];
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

/** manifests/{host}/{namespace}/{model}/{tag} lists the blobs/sha256-{hash} a model uses. */
async function fromOllama(files: Rooted[]): Promise<Selection[]> {
  const blobs = new Map<string, PickedFile>();
  for (const { file, path } of files) {
    const hash = /(?:^|\/)blobs\/sha256-([0-9a-f]{64})$/.exec(path)?.[1];
    if (hash) blobs.set(hash, file);
  }
  if (blobs.size === 0) return [];

  const models: Selection[] = [];
  for (const { file, path } of files) {
    const parts = /(?:^|\/)manifests\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(path);
    if (!parts) continue;
    const name = ollamaName(parts[1], parts[2], parts[3], parts[4]);
    const weights: PickedFile[] = [];
    const other: PickedFile[] = [];
    for (const layer of await readLayers(file.file)) {
      const kind = layer.mediaType?.startsWith(OLLAMA_LAYER) ? layer.mediaType.slice(OLLAMA_LAYER.length) : null;
      const blob = blobs.get(layer.digest?.replace("sha256:", "") ?? "");
      if (!kind || !blob) continue;
      if (OLLAMA_WEIGHTS.has(kind)) weights.push({ ...blob, path: kind === "model" ? name : `${name} (${kind})` });
      else other.push({ ...blob, path: kind });
    }
    if (weights.length > 0) models.push({ root: "Ollama", ollama: name, weights, other });
  }
  return models.sort((a, b) => a.weights[0].path.localeCompare(b.weights[0].path, "en", { numeric: true }));
}

/** The name people type: "gemma4:31b", "someone/model:tag" or "hf.co/someone/model:tag". */
function ollamaName(host: string, namespace: string, model: string, tag: string): string {
  const short = `${model}:${tag}`;
  if (host !== "registry.ollama.ai") return `${host}/${namespace}/${short}`;
  return namespace === "library" ? short : `${namespace}/${short}`;
}

async function readLayers(file: File): Promise<NonNullable<OllamaManifest["layers"]>> {
  try {
    const manifest = JSON.parse(await file.text()) as OllamaManifest;
    return Array.isArray(manifest.layers) ? manifest.layers : [];
  } catch {
    return []; // Not a manifest, for example a .DS_Store file.
  }
}

/** models--{owner}--{name}/blobs/{hash}. Browsers may not follow the links that carry the real names. */
async function fromHuggingFaceCache(files: Rooted[]): Promise<Selection[]> {
  const repos = new Map<string, Selection>();
  for (const { file, path } of files) {
    const parts = /(?:^|\/)models--([^/]+)\/blobs\/([0-9a-f]{64})$/.exec(path);
    if (!parts) continue;
    const ext = await weightFormat(file.file);
    if (!ext) continue;
    const repo = parts[1].replace("--", "/");
    const entry = repos.get(repo) ?? { root: repo, weights: [], other: [] };
    entry.weights.push({ ...file, path: `${parts[2].slice(0, 12)}…${ext}` });
    repos.set(repo, entry);
  }
  return [...repos.values()].sort((a, b) => (a.root ?? "").localeCompare(b.root ?? "", "en", { numeric: true }));
}

/** GGUF starts with "GGUF"; safetensors with an 8-byte length and then a JSON header. */
async function weightFormat(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 9).arrayBuffer());
  const text = String.fromCharCode(...head);
  if (text.startsWith("GGUF")) return ".gguf";
  return head.length === 9 && text[8] === "{" ? ".safetensors" : null;
}
