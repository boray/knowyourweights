/** Our backend finds the Hugging Face release that a set of files comes from. Its rules are in website-backend/SPEC.md. */

// The API only accepts browser requests from knowyourweights.com, so the dev server proxies /v1.
const API = import.meta.env.DEV ? "/v1" : "https://api.knowyourweights.com/v1";
const MAX_HASHES = 1000;

export interface Answer {
  scan_in_progress: boolean;
  /** False if a closer release may exist among more matches than the backend reads. */
  search_complete: boolean;
  /** Files that were looked up and are in no indexed release. */
  unknown: string[];
  release: ApiRelease | null;
}

export interface ApiRelease {
  repo: string;
  commit: string;
  /** False if the release may have files that aren't in the list. */
  file_list_complete: boolean;
  /** A null hash means that Hugging Face didn't give us one. */
  files: { path: string; sha256: string | null }[];
}

/** Sends only SHA-256 hashes, no names. Weights go largest first, because small files are shared by more releases. */
export async function findRelease(weights: string[], others: string[], signal?: AbortSignal): Promise<Answer> {
  const body = JSON.stringify({
    weights: weights.slice(0, MAX_HASHES),
    others: others.slice(0, Math.max(0, MAX_HASHES - weights.length)),
  });
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal,
      credentials: "omit",
    }).catch((err: unknown) => {
      if (signal?.aborted) throw err;
      throw new Error("we couldn't reach the index. Check your connection and try again.");
    });
    if (res.ok) {
      const answer = (await res.json()) as Answer;
      // The files we left out may be the same in another release.
      if (weights.length + others.length > MAX_HASHES) answer.search_complete = false;
      return answer;
    }
    if (res.status === 429 && attempt < 3) {
      const seconds = Number(res.headers.get("Retry-After")) || 1;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      signal?.throwIfAborted();
      continue;
    }
    throw new Error("the index is unavailable right now. Try again later.");
  }
}
