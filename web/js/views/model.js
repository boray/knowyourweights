// One model: its evidence, pinned release, files, history, declared parents and tree.
// GET /v1/models/{repo_id} renders the page; the release, tree pages and parent
// lookups load lazily after that.

import {
  getModel, getHistoryPage, getTree, getRelease, getEvidence, findByPath,
  modelHref, modelName, modelOwner, isAbort,
} from '../api.js';
import { omsProof } from '../oms.js';
import { modelLogo } from '../logos.js';
import { handoff } from './verify.js';
import { sha256Hex } from '../manifest.js';
import {
  $, html, icon, evidenceBadge, kindBadge, digestPattern, groupedHex, copyButton, external,
  formatDate, formatBytes, formatCount, plural, download, toast, shortHex, RELATION, CATEGORY, CATEGORIES,
  FORMATS, FORMAT_LABEL, hfTreeUrl, loadingLine, inlineError,
} from '../ui.js';

const PREVIEW_FILES = 25;
const TREE_PAGE = 25;

const MANIFEST_STATE = {
  pending: 'The manifest is waiting to be recorded.',
  leased: 'The manifest is being recorded right now.',
  done: 'The manifest has been recorded.',
  failed: 'Recording the manifest failed. It will be retried.',
  unavailable: 'Hugging Face did not report file hashes for this commit, so no manifest can be recorded.',
};

const SOURCE = { card: 'model card', hub_tag: 'Hub tag' };

const dateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }) + ' UTC' : '—');

function treeItem(m) {
  return html`<li><a class="hf-item" href="${modelHref(m)}">
    ${modelLogo(m.path, 24)}
    ${m.format && m.format !== 'unknown' ? html`<span class="kind kind-quant">${FORMAT_LABEL[m.format] || m.format}</span>` : ''}
    <span class="hf-id">${m.path}</span>
    ${m.evidence === null ? html`<span class="hf-kids" title="No release evidence recorded yet">no evidence</span>` : ''}
    ${m.downloads_30d != null ? html`<span class="hf-dl" title="${plural(m.downloads_30d, 'download')}">${formatCount(m.downloads_30d)}</span>` : ''}
  </a></li>`;
}

export async function render({ params: [repoId] }) {
  let model;
  try {
    model = await getModel(repoId);
  } catch (err) {
    if (err?.kind !== 'not_found') throw err;
    return {
      title: 'Model not found',
      html: html`
        <section class="state-page">
          <p class="eyebrow">Not in the registry</p>
          <h1 tabindex="-1">This model isn’t listed</h1>
          <p class="lede">The link may be out of date, or the model was never recorded.</p>
          <a class="btn btn-primary" href="#models">Browse models</a>
        </section>`,
    };
  }

  const name = modelName(model);
  const proof = omsProof(model);
  const tracked = model.evidence === 'tracked';
  const hasRelease = model.release_id != null;
  const hf = `https://huggingface.co/${model.path}`;
  const parents = model.parents || [];
  const parentCount = new Set(parents.map(p => p.parent_path)).size;

  const view = html`
    <nav class="crumbs" aria-label="Breadcrumb">
      <a href="#models">${icon('back', 15)}Models</a>
      <span aria-hidden="true">/</span><span>${model.variant_of ? 'Official variant' : RELATION[model.kind] || modelOwner(model)}</span>
    </nav>

    <header class="record-head">
      <div class="record-title">
        <h1 tabindex="-1">${name}</h1>
        <p>${external(hf, model.path)}${kindBadge(model)}${evidenceBadge(model)}</p>
        ${parents.length ? html`<p class="record-parent">${RELATION[parents[0].relation] || 'Derived'} of ${parents[0].parent_path}${parentCount > 1 ? ` and ${plural(parentCount - 1, 'other model')}` : ''} <span class="muted">· declared by the uploader</span></p>` : ''}
        ${model.model_group === 'other' ? html`<p class="record-parent muted">Not a language or vision-language family, so it isn’t in the browsable list. It’s listed so its files can be verified.</p>` : ''}
      </div>
      ${hasRelease
        ? html`<a class="btn btn-primary" href="#verify" id="verify-mine">${icon('signed', 17)}Verify my copy</a>`
        : html`<button class="btn btn-primary" type="button" disabled title="No pinned release to check against yet">${icon('signed', 17)}Verify my copy</button>`}
    </header>

    <div class="record-grid">
      <div class="record-main">
        ${proof ? html`
        <section class="statement statement-signed">
          <span class="statement-icon">${icon('signed', 22)}</span>
          <div>
            <h2>IBM signed these weights</h2>
            <p>We verified ${external(`${hf}/resolve/${proof.commit}/model.sig`, 'IBM’s signature')} for <code>Granite-verify@ibm.com</code> and matched every covered weight hash. Rekor entry ${proof.log}.</p>
          </div>
        </section>` : html`
        <section class="statement statement-${tracked ? 'derived' : 'none'}">
          <span class="statement-icon">${icon(tracked ? 'tracked' : 'minus', 22)}</span>
          <div>
            <h2>${tracked ? 'Tracked: hashes recorded from Hugging Face, not a publisher signature' : 'No release evidence recorded yet'}</h2>
            <p>${tracked
              ? html`These file hashes were reported by Hugging Face${model.head_sha ? html` at commit <code>${model.head_sha.slice(0, 12)}</code>` : ''} and recorded by the registry. They catch changed or swapped files, but you are trusting the platform and the uploader. Nothing here is a verified signature.`
              : html`${MANIFEST_STATE[model.manifest_state] || 'The registry has not recorded a manifest for this model.'}${hasRelease ? '' : ' Release downloads and checks are unavailable until a release is recorded.'}`}</p>
          </div>
        </section>`}

        <section class="panel" id="model-tree" aria-labelledby="tree-title">
          <div class="panel-head">
            <h2 id="tree-title">Model tree for ${name}</h2>
            <span class="muted small">Direct children, as declared by uploaders</span>
          </div>
          <div id="hf-tree-host">${loadingLine('Loading the model tree…')}</div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>Release fingerprint</h2>
            <span class="muted small">SHA-256 of the pinned manifest</span>
          </div>
          ${model.fingerprint ? html`
          <div class="fingerprint">
            ${digestPattern(model.fingerprint, { size: 112, label: 'Digest pattern of the release fingerprint' })}
            <div class="fingerprint-body">
              <div class="hex-row">${groupedHex(model.fingerprint)}${copyButton(model.fingerprint, 'Copy release fingerprint')}</div>
              <p class="small muted">SHA-256 of the exact bytes of this release’s manifest.json, which pins the repository, the commit and every covered file’s hash.</p>
              ${hasRelease ? html`
              <div class="recompute">
                <button class="btn btn-ghost" type="button" id="recompute">${icon('refresh', 16)}Recompute from the manifest</button>
                <span id="recompute-result" role="status"></span>
              </div>` : ''}
            </div>
          </div>` : html`<p class="small muted">No fingerprint yet${model.manifest_state ? ` (manifest ${model.manifest_state})` : ''}.</p>`}
        </section>

        <section class="panel" id="files" aria-labelledby="files-title">
          <div class="panel-head">
            <h2 id="files-title">Files <span class="count" id="file-total"></span></h2>
            <label class="search search-sm">
              ${icon('search', 16)}
              <span class="visually-hidden">Filter files</span>
              <input type="search" id="file-filter" placeholder="Filter by name or hash" autocomplete="off" spellcheck="false" disabled>
            </label>
          </div>
          <div id="files-body">${hasRelease ? loadingLine('Loading the pinned file list…') : html`<p class="small muted">No pinned release yet, so there is no file list.</p>`}</div>
        </section>

        <section class="panel" id="history" aria-labelledby="history-title">
          <div class="panel-head">
            <h2 id="history-title">History</h2>
            <span class="muted small">Newest first, as observed by the registry</span>
          </div>
          <ul class="history" id="history-list"></ul>
          <div id="history-foot"></div>
        </section>
      </div>

      <aside class="record-side">
        <section class="panel">
          <h2 class="panel-title">Record</h2>
          <dl class="facts" id="facts">${facts(model, null)}</dl>
        </section>

        ${parents.length ? html`
        <section class="panel">
          <h2 class="panel-title">Declared parents</h2>
          <ul class="parents">${parents.map((p, i) => html`
            <li>
              <span class="kind">${RELATION[p.relation] || p.relation}</span>
              <button type="button" class="btn-text" data-parent="${i}">${p.parent_path}</button>
              <span class="muted small">from the ${SOURCE[p.source] || p.source}</span>
              <span class="small" data-parent-out="${i}"></span>
            </li>`)}</ul>
          <p class="small muted">Parent links are claims made by the uploader. They are not checked.</p>
        </section>` : ''}

        <section class="panel">
          <h2 class="panel-title">Downloads</h2>
          <div class="download-list">
            <button type="button" class="dl" data-dl="sums" ${hasRelease ? '' : 'disabled'}>${icon('file', 17)}<span><strong>SHA256SUMS</strong><small>${hasRelease ? html`Checksums for <code>sha256sum -c</code>` : 'Needs a pinned release'}</small></span></button>
            <button type="button" class="dl" data-dl="manifest" ${hasRelease ? '' : 'disabled'}>${icon('hash', 17)}<span><strong>manifest.json</strong><small>${hasRelease ? 'Its SHA-256 is the release fingerprint' : 'Needs a pinned release'}</small></span></button>
            <button type="button" class="dl" data-dl="record">${icon('database', 17)}<span><strong>record.json</strong><small>This model as the API returns it</small></span></button>
          </div>
        </section>

        <section class="panel" id="offline">
          <div class="panel-head tight">
            <h2 class="panel-title">${icon('terminal', 17)}Verify offline</h2>
            <span id="offline-copy"></span>
          </div>
          <div id="offline-body">${hasRelease ? loadingLine() : html`<p class="small muted">Available once a release is pinned.</p>`}</div>
        </section>

        <section class="panel note">
          <h2 class="panel-title">${icon('info', 17)}What a match means</h2>
          <ul>
            <li>A matching file is byte-for-byte identical to the listed one.</li>
            <li>${proof
              ? 'IBM signed the weight hashes. The registry generates the downloadable manifest.'
              : 'Tracked means the registry recorded hashes from Hugging Face.'}</li>
            ${parents.length ? html`<li>It doesn’t prove this was really made from ${parents[0].parent_path}. That link is only declared.</li>` : ''}
            <li>It says nothing about model safety or behaviour.</li>
          </ul>
          <a class="link-arrow" href="#methodology">Methodology ${icon('arrow', 15)}</a>
        </section>
      </aside>
    </div>`;

  return { title: name, html: view, mount: (root) => mount(root, model) };
}

function facts(model, release) {
  const hf = `https://huggingface.co/${model.path}`;
  const commit = release?.commit || model.head_sha;
  const rows = [
    ['Publisher', modelOwner(model)],
    ['Kind', RELATION[model.kind] || model.kind],
    ['Format', FORMAT_LABEL[model.format] || model.format || '—'],
    ...(model.pipeline_tag ? [['Task', model.pipeline_tag]] : []),
    ['Repository', external(hf, model.path)],
    ['Pinned commit', commit ? html`<span class="inline-copy">${external(`${hf}/tree/${commit}`, commit.slice(0, 12))}${copyButton(commit, 'Copy commit')}</span>` : '—'],
    ['Last modified', model.modified_at ? `${formatDate(model.modified_at)} UTC` : '—'],
    ['Manifest', model.manifest_state || 'none'],
    ['Coverage', release ? (release.coverage === 'quantized' ? 'Every .gguf, .safetensors and .onnx file' : 'Top-level .safetensors weights') : model.release_id ? '…' : '—'],
    ['Downloads', model.downloads_30d != null ? html`${formatCount(model.downloads_30d)} <span class="muted small">last 30 days</span>` : html`<span class="muted">Unavailable</span>`],
    ['Files', release ? String(release.file_count) : model.release_id ? '…' : '—'],
    ['Total size', release ? formatBytes(release.total_bytes) : model.release_id ? '…' : '—'],
  ];
  return html`${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}`;
}

function commandsFor(model, release) {
  const slug = model.path.split('/').pop();
  const gguf = release.coverage === 'quantized' && release.files.some((f) => f.path.endsWith('.gguf'));
  const sample = release.files.find((f) => /q4_k_m/i.test(f.path)) || release.files[0];
  if (gguf && sample) {
    return `# Download one file at the pinned commit
hf download ${model.path} ${sample.path} \\
  --revision ${release.commit} --local-dir ${slug}

# Its SHA-256 should be ${sample.sha256.slice(0, 16)}…
sha256sum ${slug}/${sample.path}

# Or check every file you have (macOS: shasum -a 256 -c)
cd ${slug} && sha256sum -c --ignore-missing ../SHA256SUMS`;
  }
  return `# Download exactly the pinned commit
hf download ${model.path} --revision ${release.commit} --local-dir ${slug}

# Compare every covered file (macOS: shasum -a 256 -c)
cd ${slug} && sha256sum -c ../SHA256SUMS

# Reproduce the release fingerprint from the manifest
sha256sum ../manifest.json`;
}

function mount(root, model) {
  const ctrl = new AbortController();
  const opts = { signal: ctrl.signal };
  const slug = model.path.split('/').pop();
  let release = null;

  /* ---------- Release and files (lazy) ---------- */

  let expanded = false;
  const filter = $('#file-filter', root);

  function drawFiles() {
    const body = $('#files-body', root);
    const sorted = release.files;
    const q = filter.value.trim().toLowerCase();
    const list = q ? sorted.filter((f) => f.path.toLowerCase().includes(q) || f.sha256.includes(q)) : sorted;
    const shown = expanded || q ? list : list.slice(0, PREVIEW_FILES);
    body.innerHTML = String(html`
      <p class="small muted">${release.coverage === 'quantized'
        ? 'Every .gguf, .safetensors and .onnx file in the repo, at any depth. A GGUF repo holds several alternative versions; each file (or set of split files) is a complete model.'
        : 'Top-level .safetensors weights only. Tokenizer, configuration and other formats are not covered.'}</p>
      <div class="table-wrap flat">
        <table class="files">
          <thead><tr><th scope="col">Path</th><th scope="col" class="num">Size</th><th scope="col">SHA-256</th></tr></thead>
          <tbody>${shown.map((f) => html`
            <tr>
              <td data-label="Path"><code class="path">${f.path}</code></td>
              <td data-label="Size" class="num">${formatBytes(f.size_bytes)}</td>
              <td data-label="SHA-256"><span class="hash-cell"><code class="full-hash">${f.sha256}</code>${copyButton(f.sha256, `Copy SHA-256 of ${f.path}`)}</span></td>
            </tr>`)}
            ${shown.length ? '' : html`<tr><td colspan="3" class="muted">${q ? `No files match “${q}”.` : 'This release lists no covered files.'}</td></tr>`}</tbody>
        </table>
      </div>
      <div class="table-foot">
        <span class="small muted">${q ? `${plural(list.length, 'file')} match` : `Showing ${shown.length} of ${plural(sorted.length, 'file')}`}</span>
        ${!q && !expanded && sorted.length > PREVIEW_FILES ? html`<button class="btn btn-ghost" type="button" id="show-all">Show all ${sorted.length} files</button>` : ''}
      </div>`);
  }

  async function loadRelease() {
    if (model.release_id == null) return;
    $('#files-body', root).innerHTML = String(loadingLine('Loading the pinned file list…'));
    $('#offline-body', root).innerHTML = String(loadingLine());
    try {
      const r = await getRelease(model.release_id, opts);
      release = { ...r, files: [...r.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) };
    } catch (err) {
      if (isAbort(err)) return;
      $('#files-body', root).innerHTML = String(inlineError(err, 'release', 'Couldn’t load the file list'));
      $('#offline-body', root).innerHTML = '';
      return;
    }
    $('#file-total', root).textContent = String(release.files.length);
    filter.disabled = false;
    $('#facts', root).innerHTML = String(facts(model, release));
    drawFiles();
    const cmds = commandsFor(model, release);
    $('#offline-body', root).innerHTML = String(html`<pre class="code small">${cmds}</pre>`);
    $('#offline-copy', root).innerHTML = String(copyButton(cmds, 'Copy commands'));
  }

  filter.addEventListener('input', () => release && drawFiles());

  /* ---------- History (paginated on the model endpoint) ---------- */

  let history = model.history || { items: [], next_cursor: null };
  const historyItems = [...history.items];
  let historyLoading = false;
  let historyError = null;

  function drawHistory() {
    $('#history-list', root).innerHTML = String(html`${historyItems.map((h) => html`
      <li>
        <time datetime="${h.observed_at}">${dateTime(h.observed_at)}</time>
        <span>
          ${h.listed ? 'Listed' : html`<strong>Delisted</strong>`}
          ${h.path !== model.path ? html` as <code>${h.path}</code>` : ''}
          ${h.head_sha ? html` · commit <code title="${h.head_sha}">${h.head_sha.slice(0, 12)}</code>` : ' · no commit'}
        </span>
        <span class="muted">${h.release_id != null ? html`release ${h.release_id}${h.release_id === model.release_id ? ' (current)' : ''}` : 'no release'}</span>
      </li>`)}
      ${historyItems.length ? '' : html`<li><span class="muted">No history recorded yet.</span></li>`}`);
    $('#history-foot', root).innerHTML = String(historyError
      ? inlineError(historyError, 'history', 'Couldn’t load older history')
      : historyLoading ? loadingLine('Loading older events…')
        : history.next_cursor ? html`<button type="button" class="btn btn-ghost" id="history-more">Load older events</button>` : '');
  }

  async function loadMoreHistory() {
    historyLoading = true;
    historyError = null;
    drawHistory();
    try {
      history = await getHistoryPage(model.repo_id, history.next_cursor, opts);
      historyItems.push(...history.items); // keep repeats and rollbacks, in the order returned
    } catch (err) {
      if (isAbort(err)) return;
      historyError = err;
    }
    historyLoading = false;
    drawHistory();
  }

  /* ---------- Tree (direct children, per relation) ---------- */

  let counts = null;
  let treeError = null;
  const cats = new Map(); // relation -> { open, format, items, cursor, done, loading, error, counts }

  function cat(c) {
    if (!cats.has(c)) cats.set(c, { open: false, format: '', items: [], cursor: null, done: false, loading: false, error: null, counts: null });
    return cats.get(c);
  }

  async function loadCounts() {
    treeError = null;
    $('#hf-tree-host', root).innerHTML = String(loadingLine('Loading the model tree…'));
    try {
      const first = await getTree(model.repo_id, { limit: 1 }, opts);
      counts = first.counts || {};
    } catch (err) {
      if (isAbort(err)) return;
      treeError = err;
      drawTree();
      return;
    }
    drawTree();
  }

  async function loadCat(c, { reset = false } = {}) {
    const s = cat(c);
    if (reset) Object.assign(s, { items: [], cursor: null, done: false, counts: null });
    s.loading = true;
    s.error = null;
    drawTree();
    const requestedFormat = s.format;
    try {
      const page = await getTree(model.repo_id, { kind: c, format: s.format, cursor: s.cursor, limit: TREE_PAGE }, opts);
      if (requestedFormat !== s.format) return; // the filter changed meanwhile
      const seen = new Set(s.items.map((x) => `${x.repo_id}|${x.relation}`));
      for (const x of page.items) if (!seen.has(`${x.repo_id}|${x.relation}`)) s.items.push(x);
      s.cursor = page.next_cursor;
      s.done = !page.next_cursor;
      s.counts = page.counts || null;
    } catch (err) {
      if (isAbort(err)) return;
      s.error = err;
    }
    s.loading = false;
    drawTree();
  }

  function toggleCat(c) {
    const s = cat(c);
    s.open = !s.open;
    if (s.open && !s.items.length && !s.done) loadCat(c);
    else drawTree();
  }

  function drawTree() {
    const host = $('#hf-tree-host', root);
    if (treeError) { host.innerHTML = String(inlineError(treeError, 'tree', 'Couldn’t load the model tree')); return; }
    if (!counts) return;
    const total = CATEGORIES.reduce((n, c) => n + (counts[c] || 0), 0);
    if (!total) { host.innerHTML = String(html`<p class="small muted">Nothing in the registry declares ${modelName(model)} as its parent.</p>`); return; }
    host.innerHTML = String(html`<ul class="hf-tree full">${CATEGORIES.map((c) => {
      const n = counts[c] || 0;
      const s = cat(c);
      const open = s.open && n > 0;
      const hf = hfTreeUrl(model.path, c);
      const filteredN = s.format ? (s.counts?.[c] ?? null) : n;
      return html`
        <li class="hf-cat ${n ? '' : 'is-empty'}">
          <div class="hf-cat-head">
            <button type="button" class="hf-cat-toggle" data-cat="${c}" aria-expanded="${String(open)}" ${n ? '' : 'disabled'}>${icon('chevron', 15)}<strong>${CATEGORY[c].label}</strong></button>
            <span class="hf-counts">${n.toLocaleString('en-US')} in the registry${hf ? html` · <a href="${hf}" target="_blank" rel="noopener noreferrer">on Hugging Face${icon('external', 12)}</a>` : ''}</span>
          </div>
          ${open ? html`
            <div class="chips" role="group" aria-label="Format">${[['', 'All formats'], ...FORMATS.map((f) => [f, FORMAT_LABEL[f]])].map(([v, label]) => html`
              <button type="button" class="chip" data-fmt="${c}:${v}" aria-pressed="${String(s.format === v)}">${label}${s.format === v && filteredN != null ? ` ${filteredN.toLocaleString('en-US')}` : ''}</button>`)}</div>
            ${s.items.length ? html`<ul class="hf-items">${s.items.map(treeItem)}</ul>` : ''}
            ${!s.loading && !s.error && s.done && !s.items.length ? html`<p class="small muted">No ${CATEGORY[c].many} in this format.</p>` : ''}
            ${s.error ? inlineError(s.error, `cat:${c}`, `Couldn’t load ${CATEGORY[c].many}`) : ''}
            ${s.loading ? loadingLine() : ''}
            ${!s.loading && !s.error && !s.done ? html`<button type="button" class="btn btn-ghost" data-catmore="${c}">Load more${filteredN != null ? ` (${(filteredN - s.items.length).toLocaleString('en-US')} left)` : ''}</button>` : ''}` : ''}
        </li>`;
    })}</ul>`);
  }

  /* ---------- Parents (resolved on demand) ---------- */

  async function resolveParent(i) {
    const p = model.parents[i];
    const out = $(`[data-parent-out="${i}"]`, root);
    out.innerHTML = String(html`<span class="spinner sm"></span>`);
    try {
      const found = await findByPath(p.parent_path, opts);
      if (found) { location.hash = modelHref(found).slice(1); return; }
      out.innerHTML = String(html`Not in the registry · ${external(`https://huggingface.co/${p.parent_path}`, 'Hugging Face')}`);
    } catch (err) {
      if (isAbort(err)) return;
      out.innerHTML = String(inlineError(err, `parent:${i}`, 'Couldn’t look up this parent'));
    }
  }

  /* ---------- Events ---------- */

  root.addEventListener('click', async (e) => {
    const t = e.target;
    const c = t.closest('[data-cat]');
    if (c) { toggleCat(c.dataset.cat); return; }
    const chip = t.closest('[data-fmt]');
    if (chip) {
      const [rel, fmt] = chip.dataset.fmt.split(':');
      const s = cat(rel);
      if (s.format !== fmt) { s.format = fmt; loadCat(rel, { reset: true }); }
      return;
    }
    const catMore = t.closest('[data-catmore]');
    if (catMore) { loadCat(catMore.dataset.catmore); return; }
    if (t.closest('#show-all')) { expanded = true; drawFiles(); return; }
    if (t.closest('#history-more')) { loadMoreHistory(); return; }
    const parent = t.closest('[data-parent]');
    if (parent) { resolveParent(Number(parent.dataset.parent)); return; }

    const retry = t.closest('[data-retry]');
    if (retry) {
      const key = retry.dataset.retry;
      if (key === 'release') loadRelease();
      else if (key === 'history') loadMoreHistory();
      else if (key === 'tree') loadCounts();
      else if (key.startsWith('cat:')) loadCat(key.slice(4));
      else if (key.startsWith('parent:')) resolveParent(Number(key.slice(7)));
      else if (key === 'recompute') recompute();
      return;
    }

    const dl = t.closest('[data-dl]');
    if (!dl || dl.disabled) return;
    switch (dl.dataset.dl) {
      case 'sums': {
        if (!release) { toast('The file list is still loading'); return; }
        download(`${slug}.SHA256SUMS`, release.files.map((f) => `${f.sha256}  ${f.path}`).join('\n') + '\n', 'text/plain');
        break;
      }
      case 'manifest': {
        try {
          const ev = await getEvidence(model.release_id, opts);
          // The original bytes, untouched: their SHA-256 is the fingerprint.
          await download(`${slug}.manifest.json`, new Blob([ev.bytes], { type: 'application/json' }));
        } catch (err) {
          if (!isAbort(err)) toast('Couldn’t download the manifest. Try again.', 'bad');
        }
        break;
      }
      case 'record': {
        download(`${slug}.record.json`, JSON.stringify(model, null, 2));
        break;
      }
    }
  });

  async function recompute() {
    const out = $('#recompute-result', root);
    out.className = '';
    out.textContent = 'Fetching the manifest and hashing it…';
    try {
      const ev = await getEvidence(model.release_id, opts);
      const value = await sha256Hex(ev.bytes);
      const ok = value === model.fingerprint;
      out.className = ok ? 'result-good' : 'result-bad';
      out.innerHTML = String(html`${icon(ok ? 'check' : 'x', 16)}${ok ? 'Reproduced' : 'Different'}: <code>${shortHex(value)}</code>`);
    } catch (err) {
      if (isAbort(err)) return;
      out.innerHTML = String(inlineError(err, 'recompute', 'Couldn’t fetch the manifest'));
    }
  }

  $('#recompute', root)?.addEventListener('click', recompute);
  $('#verify-mine', root)?.addEventListener('click', () => handoff({ scope: { repo_id: model.repo_id, release_id: model.release_id, path: model.path } }));

  drawHistory();
  loadCounts();
  loadRelease();

  return () => ctrl.abort();
}
