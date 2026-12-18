// App shell: hash router, navigation state and global event delegation.

import { $, $$, html, icon, copyText, formatDate, initDownloads, errorText } from './ui.js';
import { getStatus } from './api.js';
import * as homeView from './views/home.js';
import * as modelsView from './views/models.js';
import * as modelView from './views/model.js';
import * as verifyView from './views/verify.js';
import * as methodologyView from './views/methodology.js';
// import * as dataView from './views/data.js';

// Routes are plain #names so links survive hosts that only pass simple
// fragments, e.g. #models, #verify-folder, #model-<repo_id>.
const routes = [
  { pattern: /^(?:home)?$/, view: homeView, nav: 'home' },
  // #registry is the old name of the Models page; keep old links working.
  { pattern: /^(?:models|registry)$/, view: modelsView, nav: 'models' },
  { pattern: /^model-(.+)$/, view: modelView, nav: 'models' },
  { pattern: /^verify(?:-(hash|file|folder))?$/, view: verifyView, nav: 'verify' },
  { pattern: /^methodology$/, view: methodologyView, nav: 'methodology' },
//   { pattern: /^data$/, view: dataView, nav: 'data' },
];

const siteTitle = document.title;
const app = $('#app');
let cleanup = null;
let lastPath = null;
let renderToken = 0;

async function route() {
  const token = ++renderToken;
  const path = decodeURIComponent(location.hash.replace(/^#/, ''));
  const match = routes.find((r) => r.pattern.test(path));
  const params = match ? path.match(match.pattern).slice(1) : [];

  cleanup?.();
  cleanup = null;

  $$('[data-nav]').forEach((a) => {
    if (match && a.dataset.nav === match.nav) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  let result;
  try {
    result = match
      ? await match.view.render({ params, from: lastPath })
      : { title: 'Not found', html: notFound() };
  } catch (err) {
    if (!err?.kind) console.error(err); // API errors are shown on the page
    result = { title: 'Something went wrong', html: failure(err) };
  }
  if (token !== renderToken) return; // a newer navigation won

  // A fresh container per page, so listeners a view attaches die with it.
  const page = document.createElement('div');
  page.className = 'page';
  page.innerHTML = String(result.html);
  app.replaceChildren(page);
  document.title = result.title ? `${result.title} · ${siteTitle}` : siteTitle;
  cleanup = result.mount?.(page) || null;

  const samePage = lastPath === path;
  lastPath = path;
  if (!samePage) {
    const restore = result.scrollY ?? 0;
    window.scrollTo({ top: restore, behavior: 'instant' });
    if (!result.keepFocus) $('h1', app)?.focus({ preventScroll: true });
  }
}

function notFound() {
  return html`
    <section class="state-page">
      <p class="eyebrow">404</p>
      <h1 tabindex="-1">This page isn't in the registry</h1>
      <p class="lede">The link may be wrong, or the model may not have been added yet.</p>
      <a class="btn btn-primary" href="#models">Browse models</a>
    </section>`;
}

function failure(err) {
  const offline = location.protocol === 'file:';
  const network = err?.kind === 'network';
  return html`
    <section class="state-page">
      <p class="eyebrow">${network ? 'Connection error' : 'Error'}</p>
      <h1 tabindex="-1">${network ? 'Couldn’t connect to the registry' : 'The registry couldn’t be loaded'}</h1>
      <p class="lede">${offline
        ? 'Browsers block module loading from file:// pages. Serve the web/ folder over HTTP instead:'
        : errorText(err)}</p>
      ${offline ? html`<pre class="code">python3 -m http.server 4173 --directory web</pre>` : ''}
      <button class="btn" type="button" data-action="retry">${icon('refresh', 16)}Retry</button>
    </section>`;
}

/* ---------- Global delegation ---------- */

document.addEventListener('click', (e) => {
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    e.preventDefault();
    copyText(copy.dataset.copy, copy);
    return;
  }
  if (e.target.closest('[data-action="retry"]')) route();
  const skip = e.target.closest('.skip');
  if (skip) {
    e.preventDefault();
    $('#main').focus();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  const search = $('#models-search') || $('#home-search');
  if (search) {
    e.preventDefault();
    search.focus();
    search.select();
  }
});

window.addEventListener('hashchange', route);
initDownloads();

// Footer: when the registry was last scanned. Quietly empty if the API can't be reached;
// the page itself shows the connection error.
getStatus()
  .then((st) => {
    const parts = [];
    if (st.last_full_scan_at) parts.push(`Last full scan ${formatDate(st.last_full_scan_at)}`);
    if (st.current_mode) parts.push(`${st.current_mode === 'full' ? 'Full' : 'Incremental'} scan mode`);
    $('#snapshot-meta').textContent = parts.join(' · ');
  })
  .catch(() => {});

route();
