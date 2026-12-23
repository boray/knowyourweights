import type { CheckResult, Verdict } from "./check";

/**
 * Sample results for reviewing the result layout while the check is not
 * implemented. Open the page with ?demo=signed, ?demo=match or ?demo=no-match.
 * Hashes are SHA-256 of placeholder strings, not real release hashes.
 */

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function demoVerdict(params: URLSearchParams): Verdict | null {
  const value = params.get("demo");
  return value === "signed" || value === "match" || value === "no-match" ? value : null;
}

export async function demoResult(verdict: Verdict): Promise<CheckResult> {
  const h = (s: string) => sha256(`kyw-demo:${s}`);

  if (verdict === "signed") {
    const actual = await h("granite/model");
    return {
      verdict,
      release: {
        repo: "ibm-granite/granite-4.0-1b",
        commit: (await h("granite/commit")).slice(0, 40),
        fingerprint: await h("granite/manifest"),
        missing: [],
      },
      signature: {
        identity: "Granite-verify@ibm.com",
        issuer: "https://sigstore.verify.ibm.com/oauth2",
        logIndex: 412_903_118,
      },
      files: [{ path: "model.safetensors", size: 3_281_040_512, actual, expected: actual }],
    };
  }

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
        fingerprint: await h("qwen/manifest"),
        missing: [],
      },
      signature: null,
      files: shards,
    };
  }

  const good = await h("gemma/1");
  return {
    verdict,
    release: {
      repo: "google/gemma-4-31B-it",
      commit: (await h("gemma/commit")).slice(0, 40),
      fingerprint: await h("gemma/manifest"),
      missing: [],
    },
    signature: null,
    files: [
      { path: "model-00001-of-00002.safetensors", size: 4_993_250_304, actual: good, expected: good },
      {
        path: "model-00002-of-00002.safetensors",
        size: 4_993_250_304,
        actual: await h("gemma/2-local"),
        expected: await h("gemma/2"),
      },
    ],
  };
}
