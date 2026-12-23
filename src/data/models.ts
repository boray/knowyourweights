/**
 * Quantized builds listed on the Models page.
 *
 * PREVIEW DATA: no build has been attested yet, so every entry is "planned".
 * When a build is attested, set status to "attested" and fill in `build`.
 */

export type BuildStatus = "attested" | "building" | "planned";

export interface QuantBuild {
  /** Display name of the base model. */
  model: string;
  /** Hugging Face repo of the base release the build starts from. */
  base: string;
  /** Quantization scheme, e.g. "Q4_K_M" or "FP8". */
  quant: string;
  /** File format of the output. */
  format: "GGUF" | "safetensors";
  /** Tool that performs the quantization. */
  tool: string;
  status: BuildStatus;
  /** Present once attested. */
  build?: {
    /** Where the output files are published. */
    repo: string;
    /** Release fingerprint of the output (SHA-256 of its manifest). */
    fingerprint: string;
    /** Date the attestation was issued, ISO 8601. */
    attestedAt: string;
  };
}

export const BUILDS: QuantBuild[] = [
  { model: "Qwen4-35B-A3B", base: "Qwen/Qwen4-35B-A3B", quant: "Q4_K_M", format: "GGUF", tool: "llama.cpp", status: "planned" },
  { model: "Qwen4-35B-A3B", base: "Qwen/Qwen4-35B-A3B", quant: "Q8_0", format: "GGUF", tool: "llama.cpp", status: "planned" },
  { model: "Qwen4-35B-A3B", base: "Qwen/Qwen4-35B-A3B", quant: "FP8", format: "safetensors", tool: "llm-compressor", status: "planned" },
  { model: "gemma-4-31B-it", base: "google/gemma-4-31B-it", quant: "Q4_K_M", format: "GGUF", tool: "llama.cpp", status: "planned" },
  { model: "gemma-4-31B-it", base: "google/gemma-4-31B-it", quant: "Q8_0", format: "GGUF", tool: "llama.cpp", status: "planned" },
  { model: "DeepSeek-V4.1-Flash-1214", base: "deepseek-ai/DeepSeek-V4.1-Flash-1214", quant: "Q4_K_M", format: "GGUF", tool: "llama.cpp", status: "planned" },
  { model: "granite-4.0-h-micro", base: "ibm-granite/granite-4.0-h-micro", quant: "Q4_K_M", format: "GGUF", tool: "llama.cpp", status: "planned" },
  { model: "granite-4.0-1b", base: "ibm-granite/granite-4.0-1b", quant: "Q8_0", format: "GGUF", tool: "llama.cpp", status: "planned" },
];
