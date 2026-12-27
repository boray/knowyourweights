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
| Verify | `verify.html` | `src/pages/verify.ts`. Hidden: commented out in `vite.config.ts` and in the links to it |
| Models | `models.html` | `src/pages/models.ts` (data in `src/data/models.ts`). Hidden: commented out in `vite.config.ts` and in the links to it |
| Tools | `tools.html` | `src/pages/tools.ts`. Hidden in the same way |

## Verify
- `src/verify/collect.ts`: drop and file-picker handling, recursive folder walk, weight-file filter (`.safetensors`, `.gguf`, `.onnx`).
- `src/verify/check.ts`: result types and the `check()` stub. It throws `NotImplementedError` for now; implement it here.
- `src/verify/demo.ts`: sample results for reviewing the layout. Open `/verify.html?demo=signed`, `?demo=match` or `?demo=no-match`.

## Placeholders to replace before launch
- Home: the registry counts are as of Dec 18, 2026 and are hard-coded in `index.html`.
- `src/data/models.ts`: every build is "planned"; no real attestations exist yet.
- `tools.html`: kyw commands, flags, exit codes and `cargo install kyw` are a proposed interface.
- Models methodology describes the intended TEE build process (TDX / SEV-SNP + confidential GPU); confirm it matches the real pipeline.
