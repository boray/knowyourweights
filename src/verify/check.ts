import type { PickedFile } from "./collect";

/**
 * The check itself is not implemented yet. This module fixes the shape of
 * its result so the page can be built and reviewed now.
 *
 * Intended pipeline, all in the browser:
 *   1. SHA-256 each weight file (streamed, in a worker).
 *   2. Look the digests up in the registry to find the release they belong to.
 *   3. If that release has an OMS signature, verify it offline against the
 *      pinned Sigstore trust root and compare against the signed file list.
 *   4. Otherwise compare against the hashes Hugging Face reported at the
 *      pinned commit.
 * Only digests (never file contents) would leave the device in step 2.
 */

export type Verdict = "signed" | "match" | "no-match";

export interface FileCheck {
  path: string;
  size: number;
  /** SHA-256 of the user's file, lowercase hex. */
  actual: string;
  /** SHA-256 the release lists for this path, or null if the path isn't in it. */
  expected: string | null;
}

export interface Release {
  /** Hugging Face repo, e.g. "ibm-granite/granite-4.0-1b". */
  repo: string;
  /** Full 40-character commit the release is pinned to. */
  commit: string;
  /** SHA-256 of the release's tracked-v1 manifest.json. */
  fingerprint: string;
  /** Covered paths in the release that weren't in the user's selection. */
  missing: string[];
}

export interface Signature {
  /** Signer identity from the Fulcio certificate. */
  identity: string;
  /** OIDC issuer that vouched for the identity. */
  issuer: string;
  /** Rekor transparency log index of the signature entry. */
  logIndex: number;
}

export interface CheckResult {
  verdict: Verdict;
  /** The closest release the files were compared with, if any was found. */
  release: Release | null;
  /** Present only when verdict is "signed". */
  signature: Signature | null;
  files: FileCheck[];
}

export class NotImplementedError extends Error {
  constructor() {
    super("Verification is not implemented yet.");
    this.name = "NotImplementedError";
  }
}

export async function check(_files: PickedFile[], _signal?: AbortSignal): Promise<CheckResult> {
  throw new NotImplementedError();
}
