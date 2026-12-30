import "../styles.css";
import { $, esc, formatBytes, plural } from "../util";
import { fromDataTransfer, fromFileList, type PickedFile, type Selection } from "../verify/files/collect";
import { check } from "../verify/check";
import type { CheckResult, FileCheck } from "../verify/result";

const drop = $("#drop");
const panel = $("#selection");
const pickFolder = $("#pick-folder") as HTMLInputElement;
const pickFiles = $("#pick-files") as HTMLInputElement;

let current: Selection | null = null;
let controller: AbortController | null = null;

/* ---------- Input ---------- */

// Files can be dropped anywhere on the page. Dragged text only counts in the box, where it gets an explanation.
const accepts = (e: DragEvent) => e.dataTransfer?.types.includes("Files") || drop.contains(e.target as Node);
let depth = 0; // dragenter/leave fire for children too
window.addEventListener("dragenter", (e) => {
  e.preventDefault();
  depth += 1;
  if (accepts(e)) drop.classList.add("is-over");
});
window.addEventListener("dragover", (e) => {
  e.preventDefault(); // otherwise the browser would open what is dropped
  if (e.dataTransfer) e.dataTransfer.dropEffect = accepts(e) ? "copy" : "none";
});
window.addEventListener("dragleave", () => {
  depth = Math.max(0, depth - 1);
  if (depth === 0) drop.classList.remove("is-over");
});
window.addEventListener("drop", (e) => {
  depth = 0;
  drop.classList.remove("is-over");
  e.preventDefault();
  if (e.dataTransfer && accepts(e)) void open(fromDataTransfer(e.dataTransfer));
});

for (const input of [pickFolder, pickFiles]) {
  input.addEventListener("change", () => {
    void open(fromFileList(input.files));
    input.value = "";
  });
}

let opened = 0;

/** Shows at once that something arrived, and says so if it can't be used. */
async function open(reading: Promise<Selection>): Promise<void> {
  clear();
  const turn = ++opened;
  showMessage("Reading your files…");
  try {
    const selection = await reading;
    if (turn !== opened) return;
    if (selection.root === null && allFiles(selection).length === 0 && !selection.models) {
      showMessage("Your browser didn't give us a file. Drag it from Finder or your file manager, or use Choose files.");
    } else {
      select(selection);
    }
  } catch (err) {
    if (turn === opened) showMessage(`Your browser couldn't read this: ${err instanceof Error ? err.message : String(err)} Try Choose files or Choose folder.`);
  }
}

function showMessage(message: string): void {
  panel.innerHTML = `<div class="panel-body"><p>${esc(message)}</p></div>`;
  reveal();
}

/* ---------- States ---------- */

function select(selection: Selection): void {
  controller?.abort();
  current = selection;
  renderSelection(selection);
}

function clear(): void {
  opened += 1;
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
  setFoot("Checking on this device… 0%", 0);
  try {
    const result = await check(current, signal, (done) => {
      if (signal.aborted) return;
      setFoot(done === null ? "Looking up your files… This can take up to 30 seconds." : `Checking on this device… ${Math.floor(done * 100)}%`, done);
    });
    if (!signal.aborted) renderResult(result);
  } catch (err) {
    if (signal.aborted) return;
    setChecking(false);
    setFoot(`The check failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/* ---------- Rendering ---------- */

/** Files shown before "N more", so that the progress stays in view. */
const LISTED = 10;

function allFiles({ weights, other }: Selection): PickedFile[] {
  return [...weights, ...other].sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
}

function title(selection: Selection): string {
  const files = allFiles(selection);
  const name = selection.root ?? (files.length === 1 ? null : "Selected files");
  const total = files.reduce((sum, f) => sum + f.size, 0);
  return `${name ? `${esc(name)} <span class="muted">· </span>` : ""}<span class="muted">${plural(files.length, "file")} · ${formatBytes(total)}</span>`;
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

/** Why there is nothing to check. */
function noWeights(selection: Selection): string {
  return selection.root === null
    ? `<p>There is no weight file here. Many models share files such as <code>tokenizer.json</code>, so we need the weights to tell which model this is. Choose the weight file together with these files, or choose the whole folder.</p>`
    : `<p>We couldn't find a model in this folder. <a href="#where">See where your app keeps its models</a>. If it is one model from Hugging Face's cache, choose the whole <code>hub</code> folder, because newer tools keep large files outside the model's folder.</p>`;
}

function renderSelection(selection: Selection): void {
  if (selection.models) return renderModels(selection.models);
  const files = allFiles(selection);
  const empty = selection.weights.length === 0;
  // A folder without a model can hold anything, but someone who picked single files should see them.
  const listed = !empty || selection.root === null;

  panel.innerHTML = `
    <div class="panel-head">
      <p class="panel-title">${title(selection)}</p>
      <div class="panel-actions">
        <button type="button" class="btn" data-action="clear">Clear</button>
        <button type="button" class="btn primary" data-action="check" ${empty ? "disabled" : ""}>Check</button>
      </div>
    </div>
    <div class="panel-body">
      ${empty ? noWeights(selection) : ""}
      ${listed ? `<ul class="files">${files.slice(0, LISTED).map(fileRow).join("")}</ul>` : ""}
    </div>
    ${
      listed && files.length > LISTED
        ? `<div class="panel-foot">
            <details>
              <summary>${files.length - LISTED} more</summary>
              <ul class="files">${files.slice(LISTED).map(fileRow).join("")}</ul>
            </details>
          </div>`
        : ""
    }
    <div class="panel-foot" data-role="status" ${empty ? "hidden" : ""}>Press Check to start. Large models can take a few minutes.</div>
  `;
  reveal();
}

function fileRow(file: PickedFile): string {
  return `<li>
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
}

/** With a loading bar if progress is given: a fraction, or null while we can't tell how long it takes. */
function setFoot(message: string, progress?: number | null): void {
  const foot = panel.querySelector<HTMLElement>('[data-role="status"]');
  if (!foot) return;
  foot.textContent = message;
  if (progress === undefined) return;
  const bar = document.createElement("progress");
  bar.setAttribute("aria-label", message);
  if (progress !== null) bar.value = progress;
  foot.append(bar);
}

const LABEL = {
  match: { label: "Matches Hugging Face", cls: "tracked" },
  "no-match": { label: "Doesn't match", cls: "mismatch" },
  "no-hash": { label: "Published hash not found", cls: "neutral" },
  extra: { label: "Extra files", cls: "neutral" },
  unsure: { label: "Not conclusive", cls: "neutral" },
  "no-record": { label: "No record", cls: "neutral" },
} as const;

const SCANNING = "We're still building our index, so your version may not be in it yet.";

/** What the result shows, what it doesn't, and what to do, in that order. */
function explain(result: CheckResult): { sentence: string; limit: string; next: string } {
  const repo = esc(result.release?.repo ?? "");
  const owner = repo.split("/")[0];
  if (!result.release) {
    return {
      sentence: "We have no record of this model, so we can't confirm where its files came from.",
      limit: `Why. They may be private, from outside Hugging Face, or changed.${result.scanning ? ` ${SCANNING}` : ""}`,
      next: "Don't treat this copy as genuine yet. Look for the model's page on Hugging Face and compare the SHA-256 hashes there.",
    };
  }
  const { commit, missing, unchecked } = result.release;
  const names = (list: string[]) => list.slice(0, 5).map(esc).join(", ") + (list.length > 5 ? ` and ${list.length - 5} more` : "");
  if (result.verdict === "match") {
    const converted = /gguf|awq|gptq|mlx|exl2|int[48]|\dbit/i.test(repo);
    const safe = unchecked.length > 0 ? "whether the files we couldn't check are original, or whether the model is safe" : "whether the model is safe";
    const links = current?.linked ? " Nor whether your tools load exactly these files: this folder can use links, which browsers hide from us." : "";
    const limit = converted ? `Whether ${owner}'s copy is faithful to the original model, ${unchecked.length > 0 ? "" : "or "}${safe}.` : `W${safe.slice(1)}.`;
    return {
      sentence: `The ${plural(result.files.length, "file")} we compared ${result.files.length === 1 ? "is" : "are"} the same as in ${repo} on Hugging Face.`,
      limit: limit + links,
      next:
        missing.length > 0
          ? `Your copy is missing ${plural(missing.length, "file")}. Download the model again, or add the rest and repeat the check.`
          : `Check that ${repo} is the model you meant to download. To find out who ${owner} is, <a href="https://huggingface.co/${owner}">see their Hugging Face page</a>.`,
    };
  }
  if (result.verdict === "unsure") {
    return {
      sentence: `Your files are in more repositories than we could compare. The closest one we read is ${repo}, but not every file is the same.`,
      limit: "Whether another repository has exactly your files.",
      next: "Open the model's page on Hugging Face where you downloaded it, and compare the SHA-256 hashes below.",
    };
  }
  const paths = (files: FileCheck[]) => names(files.map((f) => f.path));
  const same = result.files.filter((f) => f.actual === f.expected);
  const differing = result.files.filter((f) => f.expected !== null && f.actual !== f.expected);
  const noHash = result.files.filter((f) => f.noHash);
  const extra = result.files.filter((f) => f.expected === null && !f.noHash);
  const source = `${repo} on Hugging Face`;
  const sentences: string[] = [];
  const steps: string[] = [];
  if (differing.length > 0) {
    sentences.push(`${differing.length} of ${plural(result.files.length, "file")} ${differing.length === 1 ? "is" : "are"} different from ${source}: ${paths(differing)}.`);
    const redownload = current?.ollama
      ? `Run <code>ollama rm ${esc(current.ollama)}</code> and then <code>ollama pull ${esc(current.ollama)}</code>.`
      : "Delete the model in the app you use and download it again.";
    const links = differing.map((f) => `<a href="https://huggingface.co/${repo}/blob/${esc(commit)}/${esc(f.releasePath ?? f.path)}">${esc(f.path)}</a>`);
    steps.push(`${redownload} Then repeat the check. If it still doesn't match, use a different copy. To replace only what differs, get ${links.join(", ")} from Hugging Face.`);
  } else {
    sentences.push(`${plural(same.length, "file")} ${same.length === 1 ? "is" : "are"} the same as in ${source}.`);
  }
  if (noHash.length > 0) {
    const it = noHash.length === 1 ? "it" : "them";
    sentences.push(`We couldn't find a published hash for ${paths(noHash)}, so we can't confirm ${it}.`);
    steps.push(`Look for ${it} on <a href="https://huggingface.co/${repo}/tree/${esc(commit)}">the model's page on Hugging Face</a>, and compare the SHA-256 there with yours below.`);
  }
  if (extra.length > 0) {
    sentences.push(`${plural(extra.length, "file")} ${extra.length === 1 ? "isn't" : "aren't"} part of this release: ${paths(extra)}.`);
    steps.push(`If you didn't add ${extra.length === 1 ? "this file" : "these files"} yourself, find out where ${extra.length === 1 ? "it" : "they"} came from before you use this copy.`);
  }
  if (extra.some((f) => f.unnamed)) steps.push("The Hugging Face cache also keeps files of older versions, which count as extra. Without them, download the model into an empty folder and check that.");
  const limit =
    differing.length > 0
      ? "Why. The usual causes are an incomplete download or a different version."
      : noHash.length > 0
        ? `Whether ${noHash.length === 1 ? "that file is" : "those files are"} genuine.`
        : `Where the extra ${extra.length === 1 ? "file" : "files"} came from, or whether ${extra.length === 1 ? "it is" : "they are"} safe.`;
  return { sentence: sentences.join(" "), limit: `${limit}${result.scanning ? ` ${SCANNING}` : ""}`, next: steps.join(" ") };
}

function renderResult(result: CheckResult): void {
  const { label, cls } = LABEL[result.verdict];
  const matched = result.files.filter((f) => f.expected !== null && f.actual === f.expected).length;
  const { release } = result;
  const text = explain(result);
  if (current?.ollamaFiles?.length) {
    text.sentence += " We didn't check the template and settings that Ollama added.";
    text.next += ` To read Ollama's template and settings, run <code>ollama show --modelfile ${esc(current.ollama ?? "")}</code>.`;
  }

  const facts: [string, string][] = [];
  if (release) {
    facts.push(["Release", `<a href="https://huggingface.co/${esc(release.repo)}/tree/${esc(release.commit)}">${esc(release.repo)}</a>`]);
    facts.push(["Commit", esc(release.commit)]);
  }
  facts.push(["Files", `${matched} of ${result.files.length} match`]);
  const skipped = (release?.unchecked ?? current?.ollamaFiles ?? []).map(esc);
  if (skipped.length > 0) {
    const names = skipped.slice(0, 3).join(", ") + (skipped.length > 3 ? ` and ${skipped.length - 3} more` : "");
    facts.push(["Not checked", `${names} ${current?.ollama ? "(added by Ollama)" : "(hidden)"}`]);
  }
  if (release && release.absent.length > 0) {
    const { absent } = release;
    facts.push(["Not in your copy", absent.slice(0, 5).map(esc).join(", ") + (absent.length > 5 ? ` and ${absent.length - 5} more` : "")]);
  }
  if (release && release.missing.length > 0) {
    facts.push(["Not provided", release.missing.map(esc).join("<br>")]);
  }

  const SHOWN = ["Release", "Commit", "Not checked", "Not in your copy"];
  const list = (rows: [string, string][]) =>
    `<dl class="result-facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
  const details = `
    <dl class="result-facts">
      ${facts.filter(([k]) => !SHOWN.includes(k)).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}
    </dl>
    <div class="panel-body">
      <ul class="files">${result.files.map((f) => resultRow(f, release !== null)).join("")}</ul>
    </div>`;

  panel.innerHTML = `
    <div class="panel-head">
      <p class="panel-title">Result</p>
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

function resultRow(file: FileCheck, known: boolean): string {
  const ok = file.expected !== null && file.actual === file.expected;
  const state = !known ? "No record" : file.noHash ? "Hash not found" : file.expected === null ? "Not in release" : ok ? "Match" : "Differs";
  const cls = ok ? "tracked" : file.expected === null ? "neutral" : "mismatch";
  return `<li>
    <span class="path">${esc(file.path)}</span>
    <span class="meta"><span class="status ${cls}">${state}</span></span>
    <details ${ok ? "" : "open"}>
      <summary>${formatBytes(file.size)} · SHA-256</summary>
      <dl class="hashes">
        <dt>Published</dt><dd>${file.expected ? esc(file.expected) : file.noHash ? "not found" : "none"}</dd>
        <dt>Your copy</dt><dd class="${cls === "mismatch" ? "diff" : ""}">${esc(file.actual)}</dd>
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

/** Bring the panel into view when it opens outside the window. */
function reveal(): void {
  panel.hidden = false;
  const { top, bottom } = panel.getBoundingClientRect();
  if (top < 0 || bottom > innerHeight) panel.scrollIntoView({ block: "start" });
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
