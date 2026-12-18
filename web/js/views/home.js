// Home: what this is, a search box, a live preview of real fingerprints, and two ways in.

import { getStatus, getFeatured, modelHref, modelName, isAbort } from '../api.js';
import {
  $, html, icon, trustBadge, evidenceBadge, copyButton, formatKnown, formatDate,
  loadingLine, inlineError,
} from '../ui.js';
import { setQuery } from './models.js';

// Keep the homepage self-contained. Unrecognized models render without a logo.
const logos = new Map([
  ['ibm-granite/granite-4.0-1b', 'ibm.svg'],
  ['ibm-granite/granite-4.0-h-micro', 'ibm.svg'],
  ['Qwen/Qwen4-35B-A3B', 'qwen.svg'],
  ['google/gemma-4-31B-it', 'gemma.svg'],
  ['deepseek-ai/DeepSeek-V4.1-Flash-1214', 'deepseek.svg'],
  ['thinkingmachines/Inkling-2-Mini', 'thinkingmachines.webp'],
]);

function modelLogo(path) {
  const file = logos.get(path);
  return file ? html`<img class="model-logo" src="icons/${file}" alt="" width="52" height="52">` : '';
}

export async function render() {
  const view = html`
    <section class="home-hero">
      <p class="eyebrow">Open model provenance registry</p>
      <h1 tabindex="-1">Is that the model they actually released?</h1>
      <p class="lede">Public SHA-256 fingerprints for open-weight models and everything built from them. Look one up, or check your own files in seconds. Files stay on your device.</p>

      <form class="home-search" id="home-search-form" role="search">
        <label class="search">
          ${icon('search', 18)}
          <span class="visually-hidden">Search models</span>
          <input id="home-search" type="search" placeholder="Search models, uploaders or paste a SHA-256…" autocomplete="off" spellcheck="false">
          <kbd aria-hidden="true">/</kbd>
        </label>
      </form>

      <div class="btn-row home-actions">
        <a class="btn btn-primary" href="#models">${icon('database', 17)}Browse models</a>
        <a class="btn" href="#verify">${icon('signed', 17)}Verify a model</a>
      </div>

      <div id="home-stats" class="home-stats-host">${loadingLine('Loading registry counts…')}</div>
    </section>

    <section class="section" aria-labelledby="preview-title">
      <div class="section-head">
        <div>
          <h2 id="preview-title">Popular open-weight models</h2>
          <p>IBM’s signed Granite weights alongside Qwen4, Gemma 4 and other open releases.</p>
        </div>
        <a class="link-arrow" href="#models">See what’s trending ${icon('arrow', 16)}</a>
      </div>
      <div id="home-preview">${loadingLine('Loading featured models…')}</div>
    </section>

    <section class="section explainer" aria-labelledby="trust-title">
      <div class="section-head">
        <div>
          <h2 id="trust-title">How much each record can be trusted</h2>
          <p>A fingerprint is only as good as its source, so every record says where its fingerprints came from.</p>
        </div>
        <a class="link-arrow" href="#methodology">How verification works ${icon('arrow', 16)}</a>
      </div>
      <div class="grid-2">
        <article class="trust-card">
          ${trustBadge('signed')}
          <h3>The publisher vouched for it</h3>
          <p>For two Granite releases, we verified IBM’s signature and matched every covered weight hash to its signed file list.</p>
          <p class="trust-means"><strong>You are trusting:</strong> the publisher.</p>
        </article>
        <article class="trust-card">
          ${trustBadge('tracked')}
          <h3>Hugging Face reported it</h3>
          <p>Most models aren't signed. We record the file hashes Hugging Face reports at one fixed commit. Tracked means recorded, not verified.</p>
          <p class="trust-means"><strong>You are trusting:</strong> Hugging Face and the uploader.</p>
        </article>
      </div>
      <ul class="principles">
        <li>${icon('lock', 20)}<div><strong>Private by default</strong><span>Files are hashed in your browser. No uploads, accounts or tracking.</span></div></li>
        <li>${icon('download', 20)}<div><strong>Check us, don't trust us</strong><span>Every manifest can be downloaded and its fingerprint recomputed in your browser.</span></div></li>
        <li>${icon('info', 20)}<div><strong>Limits stated plainly</strong><span>A match proves the bytes are identical. It says nothing about how a model behaves.</span></div></li>
      </ul>
    </section>`;

  return {
    html: view,
    mount(root) {
      setQuery('');
      $('#home-search-form', root).addEventListener('submit', (e) => {
        e.preventDefault();
        setQuery($('#home-search', root).value.trim());
        location.hash = 'models';
      });

      const ctrl = new AbortController();
      const opts = { signal: ctrl.signal };

      async function loadStats() {
        const host = $('#home-stats', root);
        host.innerHTML = String(loadingLine('Loading registry counts…'));
        try {
          const st = await getStatus(opts);
          host.innerHTML = String(html`
            <p class="home-stats">
              <span><strong>${formatKnown(st.families)}</strong> model families</span>
              <span><strong>${formatKnown(st.derivatives)}</strong> derivatives</span>
              <span><strong>${formatKnown(st.covered_files)}</strong> files fingerprinted</span>
            </p>
            ${st.counted_at ? html`<p class="small muted">Counted ${formatDate(st.counted_at)}.</p>` : ''}`);
        } catch (err) {
          if (!isAbort(err)) host.innerHTML = String(inlineError(err, 'stats', 'Couldn’t load registry counts'));
        }
      }

      async function loadPreview() {
        const host = $('#home-preview', root);
        host.innerHTML = String(loadingLine('Loading featured models…'));
        try {
          const models = await getFeatured(opts);
          host.innerHTML = String(models.length ? html`
            <ul class="preview-list">
              ${models.map((m) => html`
                <li class="preview-item">
                  ${modelLogo(m.path)}
                  <div class="preview-main">
                    <a class="model-name" href="${modelHref(m)}">${modelName(m)}</a>
                    <span class="model-id">${m.path}</span>
                    <span class="preview-hash">
                      <code title="Release fingerprint (SHA-256 of the manifest)">${m.fingerprint.slice(0, 32)}…</code>
                      ${copyButton(m.fingerprint, 'Copy fingerprint')}
                    </span>
                  </div>
                  <span class="badge-row">${evidenceBadge(m, { compact: true })}</span>
                </li>`)}
            </ul>` : html`<p class="small muted">No models to show yet.</p>`);
        } catch (err) {
          if (!isAbort(err)) host.innerHTML = String(inlineError(err, 'preview', 'Couldn’t load featured models'));
        }
      }

      root.addEventListener('click', (e) => {
        const retry = e.target.closest('[data-retry]');
        if (!retry) return;
        if (retry.dataset.retry === 'stats') loadStats();
        if (retry.dataset.retry === 'preview') loadPreview();
      });

      loadStats();
      loadPreview();
      return () => ctrl.abort();
    },
  };
}
