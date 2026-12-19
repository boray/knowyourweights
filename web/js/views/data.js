import { API_URL, getStatus, isAbort } from '../api.js';
import { $, html, icon, formatDate, formatKnown, copyButton, download, inlineError, loadingLine } from '../ui.js';

const ENDPOINTS = [
  ['/status', 'Scan mode, last full scan and registry counts'],
  ['/models', 'Browse and search (q, path, kind, format, evidence, sort, limit, cursor)'],
  ['/models/{repo_id}', 'One model with its declared sources and paginated history'],
  ['/models/{repo_id}/tree', 'Related models with counts (kind, format, limit, cursor)'],
  ['/releases/{release_id}', 'A pinned release: commit, coverage and every covered file'],
  ['/releases/{release_id}/evidence', 'The release’s manifest.json; its SHA-256 is the fingerprint'],
  ['/digests/prefix/{5 hex}', 'Private lookup: every hash sharing a 20-bit prefix, matched on your side'],
  ['/digests/{sha256}', 'Exact lookup: every release and file a hash belongs to'],
];

export async function render() {
  const example = `# Everything is a public GET. No key, no cookies.
curl ${API_URL}/status
curl "${API_URL}/models?q=qwen3&kind=quantized&format=gguf"

# Look up a hash privately: send 5 characters, compare the rest locally
curl ${API_URL}/digests/prefix/6cd8e`;

  const view = html`
    <header class="page-head">
      <p class="eyebrow">Data &amp; API</p>
      <h1 tabindex="-1">Take the registry with you</h1>
      <p class="lede">Everything on this site comes from a public, read-only API. Query it, mirror it or check it offline. You don't need to trust this website to use the registry.</p>
    </header>

    <div class="grid-2 data-grid">
      <section class="panel">
        <h2 class="panel-title">${icon('database', 18)}Registry status</h2>
        <div id="status-body">${loadingLine('Loading registry status…')}</div>
      </section>

      <section class="panel">
        <h2 class="panel-title">${icon('signed', 18)}Signatures</h2>
        <p class="small">No release is signed yet, so there are no signature bundles to download. Every release is labelled <strong>Tracked</strong> or has no evidence yet. Tracked means its file hashes were recorded from Hugging Face, not that a signature was verified.</p>
      </section>
    </div>

    <section class="section">
      <div class="section-head">
        <div>
          <h2>Public API <span class="pill">v1</span></h2>
          <p>Base URL <code>${API_URL}</code>. Lists are paged: pass <code>next_cursor</code> back unchanged, with the same filters, until it is null.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table class="endpoints">
          <thead><tr><th scope="col">Method</th><th scope="col">Endpoint</th><th scope="col">Returns</th></tr></thead>
          <tbody>${ENDPOINTS.map(([path, desc]) => html`
            <tr><td><span class="method method-get">GET</span></td><td><code>${path}</code></td><td>${desc}</td></tr>`)}</tbody>
        </table>
      </div>
    </section>

    <section class="section grid-2">
      <div class="panel">
        <div class="panel-head tight">
          <h2 class="panel-title">${icon('terminal', 18)}Try it</h2>
          ${copyButton(example, 'Copy commands')}
        </div>
        <pre class="code small">${example}</pre>
      </div>
      <div class="panel">
        <h2 class="panel-title">${icon('clock', 18)}Coming next</h2>
        <ul class="roadmap">
          <li><strong>Signature checks.</strong> Verify OpenSSF Model Signing where publishers sign, and show Signed only then.</li>
          <li><strong>Download rankings.</strong> Order families by recent downloads.</li>
          <li><strong>Command-line tool.</strong> Fail a deployment pipeline on any mismatch.</li>
          <li><strong>Watch a model.</strong> Get notified when its files change or a new release appears.</li>
        </ul>
      </div>
    </section>`;

  return {
    title: 'Data & API',
    html: view,
    mount(root) {
      const ctrl = new AbortController();
      let status = null;

      async function load() {
        const body = $('#status-body', root);
        body.innerHTML = String(loadingLine('Loading registry status…'));
        try {
          status = await getStatus({ signal: ctrl.signal });
        } catch (err) {
          if (!isAbort(err)) body.innerHTML = String(inlineError(err, 'status', 'Couldn’t load registry status'));
          return;
        }
        const st = status;
        body.innerHTML = String(html`
          <dl class="facts compact">
            <div><dt>Scan mode</dt><dd>${st.current_mode ? (st.current_mode === 'full' ? 'Full' : 'Incremental') : 'unavailable'}</dd></div>
            <div><dt>Last full scan</dt><dd>${st.last_full_scan_at ? formatDate(st.last_full_scan_at) : 'unavailable'}</dd></div>
            <div><dt>Counted</dt><dd>${st.counted_at ? formatDate(st.counted_at) : 'unavailable'}</dd></div>
            <div><dt>Model families</dt><dd>${formatKnown(st.families)}</dd></div>
            <div><dt>Related models</dt><dd>${formatKnown(st.derivatives)}</dd></div>
            <div><dt>Covered files</dt><dd>${formatKnown(st.covered_files)}</dd></div>
            <div><dt>Signed releases</dt><dd>${formatKnown(st.signed_releases)}</dd></div>
            <div><dt>Source</dt><dd>Hugging Face</dd></div>
          </dl>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-dl="status">${icon('download', 17)}Download status.json</button>
          </div>`);
      }

      root.addEventListener('click', (e) => {
        if (e.target.closest('[data-retry="status"]')) { load(); return; }
        if (e.target.closest('[data-dl="status"]') && status) download('status.json', JSON.stringify(status, null, 2));
      });

      load();
      return () => ctrl.abort();
    },
  };
}
