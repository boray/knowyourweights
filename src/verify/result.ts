/** What a check returns. */

/**
 * "no-match": no release has all of these files.
 * "no-hash": a file can't be compared, because we have no published hash for it. The rest is the same.
 * "extra": files that aren't in the release were added. The rest is the same.
 * "unsure": the files are in too many releases to rule out one that has them all.
 * "no-record": none of the weight files is in the index.
 */
export type Verdict = "match" | "no-match" | "no-hash" | "extra" | "unsure" | "no-record";

export interface FileCheck {
  path: string;
  size: number;
  /** SHA-256 of the user's file, lowercase hex. */
  actual: string;
  /** SHA-256 the release lists for this file, or null if it has none. */
  expected: string | null;
  /** The release has or may have this file, but we don't know its hash. */
  noHash?: boolean;
  /** Where the release has this file. */
  releasePath?: string;
  /** From the Hugging Face cache, which doesn't keep the name with the content. */
  unnamed?: boolean;
}

export interface Release {
  /** Hugging Face repo, e.g. "ibm-granite/granite-4.0-1b". */
  repo: string;
  /** Full 40-character commit the release is pinned to. */
  commit: string;
  /** Parts of a split model that weren't found. */
  missing: string[];
  /** Files of the release that the user didn't pick, tokenizer and configuration first. */
  absent: string[];
  /** Hidden files that the release doesn't have, folders we skip, and Ollama's own files. They don't change the verdict. */
  unchecked: string[];
}

export interface CheckResult {
  verdict: Verdict;
  /** The closest release the files were compared with, if any was found. */
  release: Release | null;
  files: FileCheck[];
  /** The index is still being built, so a release may be missing from it. */
  scanning: boolean;
}

export type Hashed = Pick<FileCheck, "path" | "size" | "actual" | "unnamed">;

/** The outcome of comparing files with a release. */
export interface Comparison {
  files: FileCheck[];
  missing: string[];
  absent: string[];
  unchecked: string[];
}
