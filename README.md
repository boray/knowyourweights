# knowyourweights website

Plain multi-page site: Vite + TypeScript, no framework. Brand tokens and assets come from `kyw-brand/`.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # type-checks, then writes dist/
```

| Page | HTML | Script |
|---|---|---|
| Home (story) | `index.html` | `src/pages/home.ts` |
| Verify | `verify.html` | `src/pages/verify.ts` |
| Models | `models.html` | `src/pages/models.ts` (data in `src/data/models.ts`). Hidden: commented out in `vite.config.ts` and in the links to it |
| Tools | `tools.html` | `src/pages/tools.ts`. Hidden in the same way, along with the `kyw` steps on Verify |

## Verify
- `src/verify/check.ts`: runs a check from start to finish, using the two folders below.
- `src/verify/files/`: drop and file-picker handling, models in Ollama and Hugging Face folders, and hashing in a worker.
- `src/verify/huggingface/`: the match with Hugging Face's hashes. `api.ts` sends the SHA-256 of every file to `POST https://api.knowyourweights.com/v1/verify` and gets back the release that has them all, or the closest one. No names or contents are sent. `match.ts` compares the files with that release. For local development, run `website-backend` on port 8081.
- `src/verify/result.ts`: the result types.
- `src/verify/demo.ts`: sample results for reviewing the layout. Open `/verify.html?demo=match`, or `no-match`, `no-hash`, `extra`, `unsure` or `no-record`.

## Placeholders to replace before launch
- Home: the registry counts are as of Dec 18, 2026 and are hard-coded in `index.html`.
- `src/data/models.ts`: every build is "planned"; no real attestations exist yet.
- `tools.html`: kyw commands, flags, exit codes and `cargo install kyw` are a proposed interface.
- Models methodology describes the intended TEE build process (TDX / SEV-SNP + confidential GPU); confirm it matches the real pipeline.
