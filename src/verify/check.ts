import { isMacFile, type Selection } from "./files/collect";
import { hashFiles } from "./files/hash";
import { findRelease, type Answer } from "./huggingface/api";
import { compareRelease } from "./huggingface/match";
import type { CheckResult, FileCheck, Hashed, Verdict } from "./result";

/** Nearly every repo has the same ones, so looking them up is slow and tells little. */
const BOILERPLATE = /(^|\/)(\.gitattributes|licen[sc]e[^/]*|notice[^/]*)$/i;

/**
 * 1. SHA-256 every file on this device.
 * 2. Ask our index for the Hugging Face release that contains all of the files, or the closest one.
 * 3. Compare the files with it.
 *
 * onProgress gets the hashed fraction, and null once the lookup starts.
 */
export async function check(
  selection: Selection,
  signal: AbortSignal,
  onProgress: (fraction: number | null) => void,
): Promise<CheckResult> {
  const picked = [...selection.weights, ...selection.other];
  const hashes = await hashFiles(picked, signal, onProgress);
  const all: Hashed[] = picked.map((f, i) => ({ path: f.path, size: f.size, unnamed: f.unnamed, actual: hashes[i] }));
  const weights = all.slice(0, selection.weights.length);
  const others = all.slice(selection.weights.length);

  const bySize = [...weights].sort((a, b) => b.size - a.size).map((f) => f.actual);
  // The backend looks these up in this order and stops after a while.
  const isCommon = (f: Hashed) => Number(f.size === 0 || BOILERPLATE.test(f.path));
  const ordered = others.filter((f) => !isMacFile(f.path)).sort((a, b) => isCommon(a) - isCommon(b));
  onProgress(null);
  const answer = await findRelease(bySize, ordered.map((f) => f.actual), signal);
  const { release, scan_in_progress: scanning } = answer;
  if (!release) {
    const files = all.map((f) => ({ ...f, expected: null }));
    return { verdict: "no-record", release: null, files, scanning };
  }
  const result = compareRelease(weights, others, release);
  return {
    verdict: judge(result.files, answer),
    release: {
      repo: release.repo,
      commit: release.commit,
      missing: result.missing,
      absent: result.absent,
      unchecked: [...result.unchecked, ...selection.skipped, ...(selection.ollamaFiles ?? [])],
    },
    files: result.files,
    scanning,
  };
}

function judge(files: FileCheck[], answer: Answer): Verdict {
  const open = files.filter((f) => f.actual !== f.expected);
  if (open.length === 0) return "match";
  const different = open.filter((f) => f.expected !== null);
  const extra = open.filter((f) => f.expected === null && !f.noHash);
  // One of these that is in no release settles it. Otherwise a release we didn't get to read might still match.
  const deciding = [different, extra, open].find((list) => list.length > 0) ?? [];
  if (!answer.search_complete && !deciding.some((f) => answer.unknown.includes(f.actual))) return "unsure";
  if (different.length > 0) return "no-match";
  return open.length > extra.length ? "no-hash" : "extra";
}
