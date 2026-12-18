import { omsProof } from '../oms.js';
import {
  getRelease, getEvidence, lookupDigestPrivately, modelHref, modelName, isAbort,
} from '../api.js';
import { Hasher, filesFromDrop, filesFromInput } from '../files.js';
import { fingerprintFromLocal } from '../manifest.js';
import {
  $, $$, html, icon, groupedHex, copyButton, formatBytes, plural, normalizeDigest, isDigest, inlineError,
} from '../ui.js';

/*
 * Verify: one drop target, one sentence.
 * Files are hashed on this device in a worker and never uploaded.
 *  - A pasted hash or a single file: only the first 5 hex characters go to
 *    /digests/prefix; every candidate page is fetched and full hashes are
 *    compared here.
 *  - A folder checked against a known release ("Verify my copy"): the pinned
 *    manifest is fetched first and everything else happens locally.
 *  - A folder with no release given: one small weight file is hashed and
 *    looked up the same private way to find candidate releases, then every
 *    covered path and hash of one release must match.
 * No registry hit is inconclusive, never a verdict on the file.
 */

const LIMITS = 'Identical bytes only. This says nothing about how the model behaves.';
const WEIGHT_EXT = /\.(safetensors|gguf|onnx)$/i;
const MAX_PROBES = 3;       // weight files hashed to identify an unknown folder
const MAX_CANDIDATES = 6;   // releases fetched per probe

/* A digest or a release to compare against may be handed over by another page. */
let pendingHandoff = null;
export function handoff(payload) { pendingHandoff = payload; }

export async function render() {
  const intent = pendingHandoff || {};
  pendingHandoff = null;
  const scope = intent.scope?.release_id != null ? intent.scope : null;

  const view = html`
    <header class="page-head">
      <p class="eyebrow">Verify</p>
      <h1 tabindex="-1">Verify a model</h1>
      <p class="lede">Check that the model on your disk is exactly the one that was published.</p>
    </header>

    <div class="verify-simple">
      <div class="dropzone" data-drop>
        <span class="dropzone-icon">${icon('folder', 26)}</span>
        <strong>Drop a model folder or file here</strong>
        <div class="btn-row">
          <label class="btn btn-primary">${icon('folder', 17)}Choose folder<input type="file" class="visually-hidden" data-pick="folder" webkitdirectory multiple></label>
          <label class="btn">${icon('file', 17)}Choose file<input type="file" class="visually-hidden" data-pick="file"></label>
        </div>
        <p class="fineprint">${icon('lock', 14)}Hashed on this device. Files are never uploaded. You can also paste a SHA-256.</p>
      </div>
      <p class="scope-note" id="scope-note" ${scope ? '' : 'hidden'}>Checking against <strong>${scope ? modelName(scope) : ''}</strong>, using its pinned manifest only. <button type="button" class="btn-text" id="unscope">Detect automatically</button></p>
      <section id="result" class="result-area" aria-live="polite"></section>
    </div>`;

  return { title: 'Verify', html: view, mount: (root) => mount(root, { scope, intent }) };
}

/* ---------------------------------------------------------------- */

function mount(root, { scope: initialScope, intent }) {
  const hasher = new Hasher();
  const digestCache = new WeakMap(); // File -> hex, so nothing is hashed twice
  const result = $('#result', root);
  const ctrl = new AbortController();
  const opts = { signal: ctrl.signal };
  let scope = initialScope;
  let runId = 0;
  let lastAction = null;     // re-run by Retry after an API error

  const show = (markup) => { result.innerHTML = String(markup); };
  const reveal = () => {
    result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    $('h2', result)?.focus({ preventScroll: true });
  };
  const apiFailed = (err, title) => {
    show(html`<div class="result is-neutral">${inlineError(err, 'verify', title)}</div>`);
    reveal();
  };

  result.addEventListener('click', (e) => {
    if (e.target.closest('[data-cancel]')) hasher.cancel();
    if (e.target.closest('[data-retry="verify"]')) lastAction?.();
  });

  $('#unscope', root).addEventListener('click', () => {
    scope = null;
    $('#scope-note', root).hidden = true;
  });

  const hashOf = async (file, onProgress) => {
    if (digestCache.has(file)) return digestCache.get(file);
    const hex = await hasher.hash(file, onProgress);
    digestCache.set(file, hex);
    return hex;
  };

  /* ---------- A pasted hash ---------- */

  async function checkDigest(digest) {
    const id = ++runId;
    hasher.cancel();
    lastAction = () => checkDigest(digest);
    show(busy('Looking up this hash', 'Only its first 5 characters are sent. The full hash is compared on this device.', { bar: false }));
    try {
      const { hits, complete } = await lookupDigestPrivately(digest, opts);
      if (id !== runId) return;
      show(digestVerdict(digest, hits, null, complete));
      reveal();
    } catch (err) {
      if (id !== runId || isAbort(err)) return;
      apiFailed(err, 'Couldn’t look up this hash');
    }
  }

  /* ---------- One file ---------- */

  async function checkFile(file) {
    const id = ++runId;
    hasher.cancel();
    lastAction = () => checkFile(file);
    show(busy(html`Checking <code>${file.name}</code>`, `${formatBytes(file.size)} · on this device`));
    const meter = speedMeter(file.size);
    let hex;
    try {
      hex = await hashOf(file, (loaded) => {
        if (id !== runId) return;
        progress(file.size ? loaded / file.size : 1, meter(loaded));
      });
    } catch (err) {
      if (id !== runId) return;
      show(err.name === 'AbortError'
        ? verdict('neutral', 'minus', 'Stopped.', 'Nothing was checked.')
        : verdict('neutral', 'alert', 'Couldn’t read this file.', 'Try choosing it again.'));
      return;
    }
    if (id !== runId) return;
    try {
      if (scope) {
        // Fully local: compare against the pinned manifest of the chosen release.
        const release = await getRelease(scope.release_id, opts);
        if (id !== runId) return;
        const entry = release.files.find((f) => f.sha256 === hex);
        const { release_id, repo_id, repo, commit } = release;
        const hits = entry ? [{ match_type: 'file', release_id, repo_id, repo, commit, path: entry.path }] : [];
        show(entry ? digestVerdict(hex, hits, file, true)
          : verdict('bad', 'x', `Not a file of ${modelName(scope)}.`, `No file in its pinned release has this SHA-256. If it should be part of that release, it may be another version, a broken download or a modified file.`,
            html`<details class="files"><summary>Show SHA-256</summary><div class="hex-row">${groupedHex(hex)}${copyButton(hex, 'Copy SHA-256')}</div></details>`));
      } else {
        const { hits, complete } = await lookupDigestPrivately(hex, opts);
        if (id !== runId) return;
        show(digestVerdict(hex, hits, file, complete));
      }
      reveal();
    } catch (err) {
      if (id !== runId || isAbort(err)) return;
      apiFailed(err, 'Your file was hashed, but the registry couldn’t be reached');
    }
  }

  /* ---------- A folder ---------- */

  async function checkFolder(files) {
    const id = ++runId;
    hasher.cancel();
    lastAction = () => checkFolder(files);
    if (!files.length) { show(verdict('neutral', 'minus', 'That folder is empty.', '')); return; }

    let plan;
    let alternatives = [];
    try {
      if (scope) {
        show(busy(`Reading ${plural(files.length, 'file')}…`, 'Fetching the pinned manifest for this release.', { bar: false }));
        const release = await getRelease(scope.release_id, opts);
        if (id !== runId) return;
        plan = locate(release, files);
      } else {
        const ranked = await identify(files, id);
        if (id !== runId || !ranked) return;
        [plan, ...alternatives] = ranked;
      }
    } catch (err) {
      if (id !== runId) return;
      if (isAbort(err)) { show(verdict('neutral', 'minus', 'Stopped.', 'Nothing was checked.')); return; }
      if (err.kind) { apiFailed(err, 'Couldn’t reach the registry to identify this folder'); return; }
      show(verdict('neutral', 'alert', 'Couldn’t read these files.', 'Try choosing the folder again.'));
      return;
    }
    if (id !== runId) return;

    if (!plan || plan.matchedPaths === 0) {
      show(verdict('neutral', 'minus', 'No match in the registry. That is inconclusive.',
        scope
          ? `None of these files are at the paths ${modelName(scope)} lists. Pick the model folder itself.`
          : 'No listed release contains these weight files. That says nothing good or bad about them. Pick the model folder itself, not a folder of several models.'));
      reveal();
      return;
    }
    runFolder(plan, alternatives.slice(0, 3));
  }

  /**
   * Find candidate releases without sending any full hash: hash the smallest
   * weight files one at a time, look each up by its 5-character prefix and
   * fetch the pinned manifests of the releases that list it.
   */
  async function identify(files, id) {
    const probes = files.filter((f) => WEIGHT_EXT.test(f.path))
      .sort((a, b) => a.file.size - b.file.size).slice(0, MAX_PROBES);
    if (!probes.length) return [];
    const releases = new Map();
    for (const probe of probes) {
      show(busy(html`Identifying the model from <code>${probe.path}</code>`, `${formatBytes(probe.file.size)} · hashed on this device`));
      const meter = speedMeter(probe.file.size);
      const hex = await hashOf(probe.file, (loaded) => {
        if (id === runId) progress(probe.file.size ? loaded / probe.file.size : 1, meter(loaded));
      });
      if (id !== runId) return null;
      const { hits } = await lookupDigestPrivately(hex, opts);
      const ids = [...new Set(hits.filter((h) => h.match_type === 'file').map((h) => h.release_id))].slice(0, MAX_CANDIDATES);
      for (const rid of ids) {
        if (!releases.has(rid)) releases.set(rid, await getRelease(rid, opts));
      }
      if (id !== runId) return null;
      if (releases.size) break;
    }
    return [...releases.values()].map((r) => locate(r, files))
      .filter((c) => c.matchedPaths > 0)
      .sort((a, b) => b.coverage - a.coverage || b.matchedPaths - a.matchedPaths || a.extra.length - b.extra.length);
  }

  /** Pair a release's covered files with local files by exact relative path. */
  function locate(release, files) {
    const byPath = new Map(files.map((f) => [f.path, f]));
    const pairs = [...release.files].sort((a, b) => (a.path < b.path ? -1 : 1))
      .map((entry) => ({ entry, local: byPath.get(entry.path) || null }));
    const covered = new Set(release.files.map((f) => f.path));
    const matchedPaths = pairs.filter((p) => p.local).length;
    return {
      release, pairs, matchedPaths,
      extra: files.filter((f) => !covered.has(f.path)),
      coverage: pairs.length ? matchedPaths / pairs.length : 0,
    };
  }

  async function runFolder(plan, alternatives) {
    const id = ++runId;
    lastAction = () => runFolder(plan, alternatives);
    const { release, pairs } = plan;
    const name = modelName({ path: release.repo });
    const present = pairs.filter((p) => p.local);
    const totalBytes = present.reduce((n, p) => n + p.local.file.size, 0);
    const statuses = pairs.map((p) => (p.local ? 'queued' : 'missing'));
    const meter = speedMeter(totalBytes);

    show(html`
      <div class="result is-busy" id="run">
        <div class="result-head">
          <span class="result-icon" id="run-icon"><span class="spinner"></span></span>
          <div><h2 tabindex="-1" id="run-title">Checking ${name}</h2><p id="run-sub">${plural(present.length, 'file')} · ${formatBytes(totalBytes)}</p></div>
        </div>
        ${alternatives.length && !scope ? html`<p class="small muted alt">Not this one? ${alternatives.map((c, i) => html`${i ? ', ' : ''}<button type="button" class="btn-text" data-alt="${i}">${c.release.repo}</button>`)}</p>` : ''}
        <div id="run-progress">
          <progress max="1" value="0"></progress>
          <div class="form-row"><span class="small muted" id="run-stat">Starting…</span><button type="button" class="btn btn-ghost" id="cancel">Cancel</button></div>
        </div>
        <div id="run-actions"></div>
        <details class="files" id="run-files">
          <summary>Show files</summary>
          <div class="table-wrap flat">
            <table class="run-table">
              <thead><tr><th scope="col">Status</th><th scope="col">File</th><th scope="col" class="num">Size</th></tr></thead>
              <tbody>${pairs.map((p, i) => html`
                <tr id="run-${i}" class="st-${statuses[i]}">
                  <td class="st">${statusCell(statuses[i])}</td>
                  <td><code class="path">${p.entry.path}</code><span class="detail"></span></td>
                  <td class="num">${formatBytes(p.local?.file.size ?? p.entry.size_bytes)}</td>
                </tr>`)}</tbody>
            </table>
          </div>
          ${plan.extra.length ? html`<p class="small muted">${plural(plan.extra.length, 'other file')} in your folder ${plan.extra.length === 1 ? 'isn’t' : 'aren’t'} covered by this release and ${plan.extra.length === 1 ? 'wasn’t' : 'weren’t'} checked.</p>` : ''}
          <p class="small muted" id="run-fingerprint"></p>
        </details>
      </div>`);

    const run = $('#run', result);
    $('#cancel', run).addEventListener('click', () => hasher.cancel());
    $$('[data-alt]', run).forEach((b) => b.addEventListener('click', () => {
      hasher.cancel();
      const picked = alternatives[Number(b.dataset.alt)];
      runFolder(picked, [plan, ...alternatives.filter((c) => c !== picked)]);
    }));

    function setStatus(i, status, detail = '') {
      statuses[i] = status;
      const row = $(`#run-${i}`, run);
      row.className = `st-${status}`;
      $('.st', row).innerHTML = String(statusCell(status));
      $('.detail', row).innerHTML = String(detail);
    }

    // Fail fast: size mismatches need no hashing, and small files go before big weights.
    const order = pairs.map((p, i) => i).filter((i) => pairs[i].local)
      .sort((a, b) => pairs[a].local.file.size - pairs[b].local.file.size);
    for (const i of order) {
      const { entry, local } = pairs[i];
      if (entry.size_bytes != null && entry.size_bytes !== local.file.size) {
        setStatus(i, 'different', html`Size is ${formatBytes(local.file.size)}, release lists ${formatBytes(entry.size_bytes)}`);
      }
    }

    const hashed = new Map(); // path -> { sha256, size }
    let doneBytes = 0;
    let cancelled = false;
    for (const i of order) {
      const { entry, local: lf } = pairs[i];
      if (statuses[i] === 'different') { doneBytes += lf.file.size; continue; }
      setStatus(i, 'hashing');
      const base = doneBytes;
      let hex;
      try {
        hex = await hashOf(lf.file, (loaded) => {
          if (id !== runId) return;
          progress(totalBytes ? (base + loaded) / totalBytes : 1, meter(base + loaded));
        });
      } catch (err) {
        if (id !== runId) return;
        if (err.name === 'AbortError') { cancelled = true; break; }
        setStatus(i, 'error', 'Could not read this file');
        doneBytes += lf.file.size;
        continue;
      }
      if (id !== runId) return;
      doneBytes += lf.file.size;
      progress(totalBytes ? doneBytes / totalBytes : 1, meter(doneBytes));
      hashed.set(entry.path, { sha256: hex, size: lf.file.size });
      if (hex === entry.sha256) setStatus(i, 'match');
      else setStatus(i, 'different', html`Got <code title="${hex}">${hex.slice(0, 12)}…</code>, release lists <code title="${entry.sha256}">${entry.sha256.slice(0, 12)}…</code>`);
    }
    if (id !== runId) return;
    if (cancelled) statuses.forEach((s, i) => { if (s === 'queued' || s === 'hashing') setStatus(i, 'cancelled'); });

    const count = (s) => statuses.filter((x) => x === s).length;
    const matched = count('match');
    const bad = count('different') + count('error');
    const missing = count('missing');
    const total = pairs.length;
    const proof = omsProof(release);

    let tone, ic, title, sub;
    if (bad) {
      [tone, ic] = ['bad', 'x'];
      title = `${plural(bad, 'file')} ${bad === 1 ? 'differs' : 'differ'} from ${name}.`;
      sub = 'Same path, different bytes. It may be another version, a broken download or a modified file. Don’t use it until you know why.';
    } else if (cancelled) {
      [tone, ic] = ['neutral', 'minus'];
      title = `Stopped. ${matched} of ${total} files checked.`;
      sub = 'Everything checked so far matches.';
    } else if (missing) {
      [tone, ic] = ['warn', 'minus'];
      title = `${matched} of ${total} files match. ${missing} ${missing === 1 ? 'is' : 'are'} missing.`;
      sub = 'What you have is right, but this isn’t a full match: every covered file of the release has to be present.';
    } else {
      [tone, ic] = ['tracked', 'check'];
      title = proof ? 'All covered files match IBM’s signed weight hashes.' : 'Matches the hashes Hugging Face reported. Not a signature.';
      sub = `Identical to ${release.repo} at commit ${release.commit?.slice(0, 7) || '?'} (${plural(total, 'covered file')}). ${LIMITS}`;
    }

    run.className = `result is-${tone}`;
    $('#run-progress', run).remove();
    $('.alt', run)?.remove();
    $('#run-icon', run).innerHTML = String(icon(ic, 22));
    $('#run-title', run).textContent = title;
    $('#run-sub', run).textContent = sub;
    $('#run-actions', run).innerHTML = String(actions(release.repo_id, release.repo, tone, proof));
    if (bad || missing) $('#run-files', run).open = true;
    reveal();

    // A complete, clean run reproduces the release fingerprint from your own hashes.
    if (tone === 'tracked' && release.fingerprint) {
      try {
        const ev = await getEvidence(release.release_id, opts);
        if (id !== runId || !ev.json?.files) return;
        const fp = await fingerprintFromLocal(ev.json, hashed);
        if (id !== runId) return;
        $('#run-fingerprint', run).innerHTML = String(fp === release.fingerprint
          ? html`Release fingerprint reproduced from your files: <code>${fp}</code>`
          : html`Release fingerprint differs: <code>${fp}</code>`);
      } catch (err) {
        if (!isAbort(err)) $('#run-fingerprint', run).textContent = 'The manifest couldn’t be fetched, so the release fingerprint wasn’t recomputed.';
      }
    }
  }

  function progress(fraction, stat) {
    const bar = $('progress', result);
    if (bar) bar.value = fraction;
    const label = $('#run-stat', result);
    if (label) label.textContent = stat;
  }

  /* ---------- Inputs ---------- */

  function accept({ kind, files }) {
    if (kind === 'file') checkFile(files[0].file);
    else if (kind === 'folder') checkFolder(files);
  }

  root.addEventListener('change', (e) => {
    const input = e.target.closest('[data-pick]');
    if (!input) return;
    const files = filesFromInput(input.files);
    input.value = '';
    if (!files.length) return;
    accept(input.dataset.pick === 'file' ? { kind: 'file', files } : { kind: 'folder', files });
  });

  const zone = $('[data-drop]', root);
  let depth = 0;
  zone.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; zone.classList.add('is-dragging'); });
  zone.addEventListener('dragover', (e) => e.preventDefault());
  zone.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; zone.classList.remove('is-dragging'); } });
  zone.addEventListener('drop', async (e) => {
    e.preventDefault();
    depth = 0;
    zone.classList.remove('is-dragging');
    const dropped = await filesFromDrop(e.dataTransfer);
    if (dropped.kind === 'none') show(verdict('neutral', 'minus', 'Nothing to check in that drop.', ''));
    else accept(dropped);
  });

  // A SHA-256 pasted anywhere on the page (an Ollama blob name works too).
  const onPaste = (e) => {
    if (e.target.closest?.('input, textarea, [contenteditable]')) return;
    const value = normalizeDigest((e.clipboardData?.getData('text') || '').replace(/^sha256-/i, ''));
    if (!value) return;
    e.preventDefault();
    if (isDigest(value)) checkDigest(value);
    else show(verdict('neutral', 'alert', 'That isn’t a SHA-256.', 'A SHA-256 is 64 characters, 0–9 and a–f.'));
  };
  document.addEventListener('paste', onPaste);

  /* ---------- Start-up ---------- */

  if (intent.files?.length) accept({ kind: intent.kind, files: intent.files });
  else if (intent.digest) {
    const d = normalizeDigest(intent.digest);
    if (isDigest(d)) checkDigest(d);
  }

  return () => {
    runId++;
    hasher.cancel();
    ctrl.abort();
    document.removeEventListener('paste', onPaste);
  };
}

/* ---------------------------------------------------------------- */

/** What to do next: open the record and, unless it failed, ask the publisher to sign. */
function actions(repoId, path, tone, proof) {
  const record = html`<a class="btn btn-ghost" href="${modelHref(repoId)}">Open the record ${icon('arrow', 15)}</a>`;
  if (proof || tone === 'bad' || !path) return html`<div class="btn-row">${record}</div>`;
  return html`<div class="btn-row">
    <a class="btn" href="${askToSignUrl(path)}" target="_blank" rel="noopener">${icon('signed', 17)}Ask the publisher to sign</a>
    ${record}
  </div>`;
}

function askToSignUrl(path) {
  const title = 'Please sign this model with OpenSSF Model Signing';
  const body = [
    'Hi! Could you sign the files in this repo with OpenSSF Model Signing (OMS)?',
    '',
    'It takes one command with the `model_signing` tool and adds a `model.sig` file. Anyone can then check that their copy is exactly what you released, even if they got it from a mirror or a re-upload.',
    '',
    '- Spec: https://github.com/ossf/model-signing-spec',
    '- Tool: https://github.com/sigstore/model-transparency',
    '',
    'Thanks!',
  ].join('\n');
  return `https://huggingface.co/${path}/discussions/new?title=${encodeURIComponent(title)}&description=${encodeURIComponent(body)}`;
}

/** Verdict for a single file or a pasted hash. Hits identify pinned releases. */
function digestVerdict(digest, hits, file, complete) {
  const what = file ? 'Your file' : 'This hash';
  const hashLine = html`<div class="hex-row">${groupedHex(digest)}${copyButton(digest, 'Copy SHA-256')}</div>`;
  if (!hits.length) {
    return verdict('neutral', 'minus', 'No match in the registry. That is inconclusive.',
      `${complete ? '' : 'The lookup stopped early, so a match may have been missed. '}This says nothing good or bad about the ${file ? 'file' : 'hash'}.`,
      html`<details class="files"><summary>Show SHA-256</summary>${hashLine}</details>`);
  }
  // The current head can differ from the release that matched the digest.
  const rank = h => h.match_type === 'release' ? 2 : omsProof(h, digest) ? 1 : 0;
  const ranked = [...hits].sort((a, b) => rank(b) - rank(a));
  const hit = ranked[0];
  const proof = omsProof(hit, digest);
  const repo = hit.repo;
  const where = hit.match_type === 'release' ? `the whole-release fingerprint of ${repo}` : `${hit.path} in ${repo}`;
  const partOfMore = hit.match_type === 'file' && !hit.path?.endsWith('.gguf') ? ' This checks one file. Drop the whole folder to check the rest.' : '';
  const split = hit.match_type === 'file' && /-\d{5}-of-\d{5}\.gguf$/.test(hit.path || '') ? ' This is one part of a split GGUF. Check the other parts too.' : '';
  const others = ranked.length > 1
    ? html`<p class="small muted">Also in ${plural(ranked.length - 1, 'other place')}: ${ranked.slice(1, 6).map((h, i) => html`${i ? ', ' : ''}<a href="${modelHref(h.repo_id)}">${h.repo} @ ${h.commit.slice(0, 7)}${h.path ? ` (${h.path})` : ''}</a>`)}${ranked.length > 6 ? '…' : ''}</p>`
    : '';
  const tail = html`${actions(hit.repo_id, repo, 'ok', proof)}<details class="files"><summary>Show details</summary>${hashLine}${others}</details>`;
  return verdict('tracked', 'check',
    hit.match_type === 'release' ? `${what} matches a release fingerprint.`
      : proof ? `${what} matches a weight hash signed by IBM.`
      : `${what} matches the hashes Hugging Face reported. Not a signature.`,
    `Identical to ${where} at commit ${hit.commit.slice(0, 7)} (release ${hit.release_id}).${partOfMore}${split} ${LIMITS}`,
    tail);
}

function busy(title, sub, { bar = true } = {}) {
  return html`
    <div class="result is-busy">
      <div class="result-head"><span class="result-icon"><span class="spinner"></span></span>
        <div><h2 tabindex="-1">${title}</h2><p>${sub}</p></div>
      </div>
      <div id="run-progress" ${bar ? '' : 'hidden'}>
        <progress max="1" value="0"></progress>
        <div class="form-row"><span class="small muted" id="run-stat">Starting…</span><button type="button" class="btn btn-ghost" data-cancel>Cancel</button></div>
      </div>
    </div>`;
}

function verdict(tone, ic, title, sub, extra = '') {
  return html`
    <div class="result is-${tone}">
      <div class="result-head"><span class="result-icon">${icon(ic, 22)}</span>
        <div><h2 tabindex="-1">${title}</h2>${sub ? html`<p>${sub}</p>` : ''}</div>
      </div>
      ${extra}
    </div>`;
}

function statusCell(status) {
  const map = {
    queued: ['clock', 'Queued'],
    hashing: [null, 'Checking'],
    match: ['check', 'Match'],
    different: ['x', 'Different'],
    error: ['alert', 'Unreadable'],
    missing: ['minus', 'Missing'],
    cancelled: ['minus', 'Not checked'],
  };
  const [ic, label] = map[status];
  return html`<span class="status status-${status}">${ic ? icon(ic, 14) : html`<span class="spinner sm"></span>`}${label}</span>`;
}

function speedMeter(total) {
  const start = performance.now();
  return (done) => {
    const secs = (performance.now() - start) / 1000;
    const rate = secs > 0.2 ? done / secs : 0;
    const pct = total ? Math.floor((100 * done) / total) : 100;
    if (!rate) return `${pct}%`;
    const left = (total - done) / rate;
    return `${pct}% · ${formatBytes(rate)}/s · ${left < 1 ? 'almost done' : `about ${formatDuration(left)} left`}`;
  };
}

function formatDuration(secs) {
  if (!Number.isFinite(secs)) return '—';
  if (secs < 60) return `${Math.max(1, Math.round(secs))} s`;
  const m = Math.floor(secs / 60);
  if (m < 60) return `${m} min ${Math.round(secs % 60)} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
