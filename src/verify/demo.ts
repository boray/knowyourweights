import type { CheckResult, Verdict } from "./result";

/**
 * Sample results for reviewing the result layout without a model
 * at hand. Open the page with ?demo= and one of the verdicts in result.ts.
 * Hashes are SHA-256 of placeholder strings, not real release hashes.
 */

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function demoVerdict(params: URLSearchParams): Verdict | null {
  const verdicts: Verdict[] = ["match", "no-match", "no-hash", "extra", "unsure", "no-record"];
  return verdicts.find((v) => v === params.get("demo")) ?? null;
}

export async function demoResult(verdict: Verdict): Promise<CheckResult> {
  const h = (s: string) => sha256(`kyw-demo:${s}`);

  if (verdict === "match") {
    const shards = await Promise.all(
      [1, 2, 3, 4].map(async (n) => {
        const actual = await h(`qwen/${n}`);
        return {
          path: `model-0000${n}-of-00004.safetensors`,
          size: n === 4 ? 2_417_502_208 : 4_983_052_288,
          actual,
          expected: actual,
        };
      }),
    );
    return {
      verdict,
      release: {
        repo: "Qwen/Qwen4-35B-A3B",
        commit: (await h("qwen/commit")).slice(0, 40),
        missing: [],
        absent: [],
        unchecked: [],
      },
      files: shards,
      scanning: false,
    };
  }

  if (verdict === "no-record") {
    const file = { path: "model.gguf", size: 4_993_250_304, actual: await h("private/model"), expected: null };
    return { verdict, release: null, files: [file], scanning: true };
  }

  const good = await h("gemma/1");
  return {
    verdict,
    release: {
      repo: "google/gemma-4-31B-it",
      commit: (await h("gemma/commit")).slice(0, 40),
      missing: [],
      absent: [],
      unchecked: [],
    },
    files: [
      { path: "model-00001-of-00002.safetensors", size: 4_993_250_304, actual: good, expected: good },
      {
        path: verdict === "extra" ? "modeling_gemma4.py" : "model-00002-of-00002.safetensors",
        size: 4_993_250_304,
        actual: await h("gemma/2-local"),
        expected: verdict === "no-hash" || verdict === "extra" ? null : await h("gemma/2"),
        noHash: verdict === "no-hash",
      },
    ],
    scanning: false,
  };
}
