import "../styles.css";
import { $, esc, formatBytes, plural } from "../util";
import { fromDataTransfer, fromFileList, type PickedFile, type Selection } from "../verify/collect";
import { check, NotImplementedError, type CheckResult, type FileCheck } from "../verify/check";
import { demoResult, demoVerdict } from "../verify/demo";

const drop = $("#drop");
const panel = $("#selection");
const pickFolder = $("#pick-folder") as HTMLInputElement;
const pickFiles = $("#pick-files") as HTMLInputElement;

let current: Selection | null = null;
let controller: AbortController | null = null;

/* ---------- Input ---------- */

let depth = 0; // dragenter/leave fire for children too
drop.addEventListener("dragenter", (e) => {
  e.preventDefault();
  depth += 1;
  drop.classList.add("is-over");
});
drop.addEventListener("dragover", (e) => {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
});
drop.addEventListener("dragleave", () => {
  depth = Math.max(0, depth - 1);
  if (depth === 0) drop.classList.remove("is-over");
});
drop.addEventListener("drop", async (e) => {
  e.preventDefault();
  depth = 0;
  drop.classList.remove("is-over");
  if (e.dataTransfer) select(await fromDataTransfer(e.dataTransfer));
});

// A file dropped outside the zone would otherwise make the browser open it.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

for (const input of [pickFolder, pickFiles]) {
  input.addEventListener("change", async () => {
    // Resetting the input empties its list, so read the files first.
    const selection = input.files && input.files.length > 0 ? await fromFileList(input.files) : null;
    input.value = "";
    if (selection) select(selection);
  });
}

/* ---------- States ---------- */

function select(selection: Selection): void {
  controller?.abort();
  current = selection;
  renderSelection(selection);
}

function clear(): void {
  controller?.abort();
  current = null;
  panel.hidden = true;
  panel.innerHTML = "";
}

async function runCheck(): Promise<void> {
  if (!current) return;
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;

  setChecking(true);
  try {
    const result = await check(current.weights, signal);
    if (!signal.aborted) renderResult(result, false);
  } catch (err) {
    if (signal.aborted) return;
    setChecking(false);
    const message =
      err instanceof NotImplementedError
        ? "Checking isn't available yet. This preview only lists the files a check would hash."
        : `The check failed: ${err instanceof Error ? err.message : String(err)}`;
    setFoot(message);
  }
}

/* ---------- Rendering ---------- */

function title(selection: Selection): string {
  const name = selection.root ?? (selection.weights.length + selection.other.length === 1 ? null : "Selected files");
  const total = selection.weights.reduce((sum, f) => sum + f.size, 0);
  const count = plural(selection.weights.length, "weight file");
  return `${name ? `${esc(name)} <span class="muted">· </span>` : ""}<span class="muted">${count} · ${formatBytes(total)}</span>`;
}

function renderModels(models: Selection[]): void {
  panel.innerHTML = `
    <div class="panel-head">
      <p class="panel-title">Choose a model to check</p>
      <div class="panel-actions">
        <button type="button" class="btn" data-action="clear">Clear</button>
      </div>
    </div>
    <div class="panel-body">
      <ul class="files models">${models.map(modelRow).join("")}</ul>
    </div>
  `;
  reveal();
}

function modelRow(model: Selection, index: number): string {
  const size = model.weights.reduce((sum, f) => sum + f.size, 0);
  return `<li>
    <span class="path">${esc(model.ollama ?? model.root ?? model.weights[0].path)} <span class="muted">${formatBytes(size)}</span></span>
    <button type="button" class="btn" data-action="choose" data-index="${index}">Choose</button>
  </li>`;
}

function renderSelection(selection: Selection): void {
  if (selection.models) return renderModels(selection.models);
  const { weights, other } = selection;
  const empty = weights.length === 0;

  panel.innerHTML = `
    <div class="panel-head">
      <p class="panel-title">${title(selection)}</p>
      <div class="panel-actions">
        <button type="button" class="btn" data-action="clear">Clear</button>
        <button type="button" class="btn primary" data-action="check" ${empty ? "disabled" : ""}>Check</button>
      </div>
    </div>
    <div class="panel-body">
      ${
        empty
          ? `<p>We couldn't find a model in this folder. <a href="#where">See where your app keeps its models</a>.</p>`
          : `<ul class="files">${weights.map((f) => fileRow(f)).join("")}</ul>`
      }
    </div>
    ${
      other.length > 0
        ? `<div class="panel-foot" data-role="other">
            <details>
              <summary>${plural(other.length, "other file")} that won't be checked</summary>
              <ul class="files">${other.map((f) => fileRow(f, true)).join("")}</ul>
            </details>
          </div>`
        : ""
    }
    <div class="panel-foot" data-role="status" ${empty ? "hidden" : ""}>Press Check to start. Large models can take a few minutes.</div>
  `;
  reveal();
}

function fileRow(file: PickedFile, skipped = false): string {
  return `<li class="${skipped ? "skipped" : ""}">
    <span class="path">${esc(file.path)}</span>
    <span class="meta">${formatBytes(file.size)}</span>
  </li>`;
}

function setChecking(on: boolean): void {
  const button = panel.querySelector<HTMLButtonElement>('[data-action="check"]');
  if (button) {
    button.disabled = on;
    button.textContent = on ? "Checking…" : "Check";
  }
  setFoot(on ? "Hashing files on this device…" : null);
}

function setFoot(message: string | null): void {
  const foot = panel.querySelector<HTMLElement>('[data-role="status"]');
  if (!foot) return;
  foot.hidden = message === null;
  foot.textContent = message ?? "";
}

const LABEL = {
  signed: { label: "Signed by the publisher", cls: "signed" },
  match: { label: "Matches Hugging Face", cls: "tracked" },
  "no-match": { label: "Doesn't match", cls: "mismatch" },
} as const;

/** What the result shows, what it doesn't, and what to do, in that order. */
function explain(result: CheckResult): { sentence: string; limit: string; next: string } {
  const repo = esc(result.release?.repo ?? "");
  const owner = repo.split("/")[0];
  const differing = result.files.filter((f) => f.actual !== f.expected);
  if (!result.release) {
    return {
      sentence: "We couldn't find a published release with these files.",
      limit: "Why. Your copy may be a version we haven't recorded yet.",
      next: "Check that you picked the right folder. If you did, look for the model's page on Hugging Face and compare the files there.",
    };
  }
  if (result.verdict === "signed") {
    return {
      sentence: `${owner} signed this release, and your weight files are the ones they signed.`,
      limit: "Whether the model is safe. A signature shows who published it, not how it behaves.",
      next: "Nothing. Your copy is the one they published.",
    };
  }
  if (result.verdict === "match") {
    const converted = /gguf|awq|gptq|mlx|exl2|int[48]|\dbit/i.test(repo);
    return {
      sentence: `Your weight files are the same as the ones ${owner} uploaded to Hugging Face.`,
      limit: `${converted ? `Whether ${owner}'s copy is faithful to the original model, or whether the model is safe.` : "Whether the model is safe."} The upload isn't signed, which is normal: most aren't.`,
      next: `Nothing: your download is intact. To find out who ${owner} is, <a href="https://huggingface.co/${owner}">see their Hugging Face page</a>.`,
    };
  }
  const redownload = current?.ollama
    ? `Run <code>ollama rm ${esc(current.ollama)}</code> and then <code>ollama pull ${esc(current.ollama)}</code>.`
    : "Delete the model in the app you use and download it again.";
  return {
    sentence: `${differing.length} of ${result.files.length} files ${differing.length === 1 ? "is" : "are"} different from ${repo} on Hugging Face.`,
    limit: "Why. The usual causes are an incomplete download or a different version.",
    next: `${redownload} Then repeat the check. If it still doesn't match, use a different copy. To replace only the file that differs, get ${differing.map((f) => `<a href="https://huggingface.co/${repo}/blob/${esc(result.release?.commit ?? "main")}/${esc(f.path)}">${esc(f.path)}</a>`).join(", ")} from Hugging Face.`,
  };
}

function renderResult(result: CheckResult, demo: boolean): void {
  const { label, cls } = LABEL[result.verdict];
  const matched = result.files.filter((f) => f.expected !== null && f.actual === f.expected).length;
  const { release, signature } = result;
  const text = explain(result);

  const facts: [string, string][] = [];
  if (release) {
    facts.push(["Release", `<a href="https://huggingface.co/${esc(release.repo)}/tree/${esc(release.commit)}">${esc(release.repo)}</a>`]);
    facts.push(["Commit", esc(release.commit)]);
    facts.push(["Fingerprint", esc(release.fingerprint)]);
  }
  if (signature) {
    facts.push(["Signed by", esc(signature.identity)]);
    facts.push(["Issuer", esc(signature.issuer)]);
    facts.push(["Rekor entry", `<a href="https://search.sigstore.dev/?logIndex=${signature.logIndex}">${signature.logIndex}</a>`]);
  }
  facts.push(["Weight files", `${matched} of ${result.files.length} match`]);
  const skipped = current?.other.map((f) => esc(f.path)) ?? [];
  if (skipped.length > 0) {
    const names = skipped.slice(0, 3).join(", ") + (skipped.length > 3 ? ` and ${skipped.length - 3} more` : "");
    facts.push(["Not checked", `${names} (we check weight files only)`]);
  }
  if (release && release.missing.length > 0) {
    facts.push(["Not provided", release.missing.map(esc).join("<br>")]);
  }

  const SHOWN = ["Release", "Commit", "Signed by", "Issuer", "Rekor entry", "Not checked"];
  const list = (rows: [string, string][]) =>
    `<dl class="result-facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
  const details = `
    <dl class="result-facts">
      ${facts.filter(([k]) => !SHOWN.includes(k)).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}
    </dl>
    <div class="panel-body">
      <ul class="files">${result.files.map((f) => resultRow(f, result.verdict === "signed" ? "signed" : "tracked")).join("")}</ul>
    </div>`;

  panel.innerHTML = `
    <div class="panel-head">
      <p class="panel-title">Result ${demo ? '<span class="demo-flag">Demo data</span>' : ""}</p>
      <div class="panel-actions">
        <button type="button" class="btn" data-action="clear">Check another model</button>
      </div>
    </div>
    <div class="result-verdict plain">
      <span class="status ${cls}">${label}</span>
      <p class="result-sentence">${text.sentence}</p>
      <dl class="result-plain">
        <dt>Doesn't show</dt><dd>${text.limit}</dd>
        <dt>What to do</dt><dd>${text.next}</dd>
      </dl>
    </div>
    ${list(facts.filter(([k]) => SHOWN.includes(k)))}
    <details class="result-more"><summary>Files and SHA-256 hashes</summary>${details}</details>
  `;
  reveal();
}

function resultRow(file: FileCheck, matchClass: "signed" | "tracked"): string {
  const ok = file.expected !== null && file.actual === file.expected;
  const state = file.expected === null ? "Not in release" : ok ? "Match" : "Differs";
  return `<li>
    <span class="path">${esc(file.path)}</span>
    <span class="meta"><span class="status ${ok ? matchClass : "mismatch"}">${state}</span></span>
    <details ${ok ? "" : "open"}>
      <summary>${formatBytes(file.size)} · SHA-256</summary>
      <dl class="hashes">
        <dt>Published</dt><dd>${file.expected ? esc(file.expected) : "none"}</dd>
        <dt>Your copy</dt><dd class="${ok ? "" : "diff"}">${esc(file.actual)}</dd>
      </dl>
    </details>
  </li>`;
}

panel.addEventListener("click", (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>("[data-action]")?.dataset.action;
  if (action === "clear") clear();
  if (action === "choose") {
    const index = Number((e.target as HTMLElement).closest<HTMLElement>("[data-index]")?.dataset.index);
    const model = current?.models?.[index];
    if (model) select(model);
  }
  if (action === "check") void runCheck();
});

/* ---------- Demo results for review: ?demo=signed | match | no-match ---------- */

const demo = demoVerdict(new URLSearchParams(location.search));
if (demo) void demoResult(demo).then((r) => renderResult(r, true));

/** Bring the panel into view when it opens below the fold. */
function reveal(): void {
  panel.hidden = false;
  if (panel.getBoundingClientRect().bottom > innerHeight) panel.scrollIntoView({ block: "start" });
}

for (const b of document.querySelectorAll<HTMLButtonElement>("[role=tab]")) {
  b.addEventListener("click", () => {
    for (const o of document.querySelectorAll<HTMLElement>("[role=tab]")) {
      const on = o === b;
      o.setAttribute("aria-selected", String(on));
      $("#" + o.getAttribute("aria-controls")).hidden = !on;
    }
  });
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
  b.addEventListener("click", () => {
    navigator.clipboard.writeText(b.dataset.copy ?? "").then(
      () => (b.textContent = "Link copied"),
      () => (b.textContent = b.dataset.copy ?? ""),
    );
  });
}
