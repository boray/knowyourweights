/** Compares the user's files with one Hugging Face release. */

import { isHidden, isMacFile, isWeightFile } from "../files/collect";
import type { Comparison, FileCheck, Hashed } from "../result";
import type { ApiRelease } from "./api";

type Listed = ApiRelease["files"][number];

export function compareRelease(weights: Hashed[], others: Hashed[], release: ApiRelease): Comparison {
  const published = matcher(weights, others, release.files);
  // A file we can't find may be one that we have no hash for, if it is a weight file under another name or has no name.
  const weightGaps = release.files.some((f) => !f.sha256 && isWeightFile(f.path));
  const gaps = release.files.some((f) => !f.sha256);
  const compare = (file: Hashed, isWeight: boolean): FileCheck => {
    const found = published(file, isWeight);
    const noHash = found ? !found.sha256 : (isWeight ? weightGaps : file.unnamed && gaps) || !release.file_list_complete;
    return { ...file, expected: found?.sha256 ?? null, releasePath: found?.path, noHash };
  };
  const all = [...weights.map((f) => compare(f, true)), ...others.map((f) => compare(f, false))];
  all.sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
  // Every file counts. Only hidden files may be added, and macOS may change its own.
  const skipped = (f: FileCheck) => (isHidden(f.path) && !f.releasePath) || (isMacFile(f.path) && f.actual !== f.expected);
  return {
    files: all.filter((f) => !skipped(f)),
    missing: missingParts(all, release.files),
    absent: absentFiles(all, release.files),
    unchecked: all.filter(skipped).map((f) => f.path),
  };
}

/**
 * Finds the release's version of a file: the one in the same place, even if the release has the user's content somewhere
 * else. People rename weight files, and the Hugging Face cache doesn't keep names, so for those the content is enough.
 * For the rest the name decides what a tool does with the file.
 */
function matcher(weights: Hashed[], others: Hashed[], listed: Listed[]): (file: Hashed, isWeight: boolean) => Listed | undefined {
  const byPath = new Map(listed.map((f) => [f.path, f]));
  const byHash = new Map(listed.map((f) => [f.sha256, f]));
  const { from, to } = alignFolders(weights, [...weights, ...others], listed, byPath);
  return ({ path, actual, unnamed }, isWeight) => {
    const byContent = isWeight || unnamed ? byHash.get(actual) : undefined;
    if (!path.startsWith(from)) return byPath.get(path) ?? byContent;
    const rest = path.slice(from.length);
    return byPath.get(to + rest) ?? byContent ?? byPath.get(rest);
  };
}

/**
 * The user may pick a folder above or inside the one that was published. A weight file that both have suggests which
 * folder of the user (from) is which folder of the release (to). The pair under which most files agree wins.
 */
function alignFolders(weights: Hashed[], all: Hashed[], listed: Listed[], byPath: Map<string, Listed>): { from: string; to: string } {
  const pairs = new Map([["", { from: "", to: "" }]]);
  for (const weight of weights) {
    for (const file of listed) {
      if (file.sha256 !== weight.actual) continue;
      const from = weight.path.split("/").slice(0, -1);
      const to = file.path.split("/").slice(0, -1);
      while (from.length > 0 && from.at(-1) === to.at(-1)) {
        from.pop();
        to.pop();
      }
      const pair = { from: from.map((d) => `${d}/`).join(""), to: to.map((d) => `${d}/`).join("") };
      pairs.set(`${pair.from}\n${pair.to}`, pair);
    }
  }
  const agree = ({ from, to }: { from: string; to: string }) =>
    all.filter((f) => f.path.startsWith(from) && byPath.get(to + f.path.slice(from.length))?.sha256 === f.actual).length;
  return [...pairs.values()]
    .map((pair) => ({ ...pair, agree: agree(pair) }))
    .sort((a, b) => b.agree - a.agree || a.from.length + a.to.length - b.from.length - b.to.length)[0];
}

function absentFiles(files: FileCheck[], listed: Listed[]): string[] {
  const paths = new Set(files.map((f) => f.releasePath));
  const have = new Set(files.map((f) => f.actual));
  const absent = listed.filter((f) => !isHidden(f.path) && !paths.has(f.path) && !(f.sha256 && have.has(f.sha256))).map((f) => f.path);
  return [...absent.filter((p) => !isWeightFile(p)), ...absent.filter(isWeightFile)];
}

/** "model-00001-of-00004.safetensors" needs the other three. Other files in a repo are separate versions. */
function missingParts(files: FileCheck[], listed: Listed[]): string[] {
  const set = (path: string) => (/-\d{5}-of-\d{5}\.\w+$/.test(path) ? path.replace(/-\d{5}-of-/, "-of-") : null);
  const have = new Set(files.flatMap((f) => f.expected ?? []));
  const sets = new Set(listed.filter((f) => f.sha256 && have.has(f.sha256)).map((f) => set(f.path)));
  return listed.filter((f) => set(f.path) && sets.has(set(f.path)) && !(f.sha256 && have.has(f.sha256))).map((f) => f.path);
}
