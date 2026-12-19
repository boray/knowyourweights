// Models: browse publisher releases and search the full registry.

import { getFeatured, getTrending, listModels, modelHref, modelName, modelOwner, isAbort } from '../api.js';
import {
  $, $$, html, icon, evidenceBadge, kindBadge,
  formatDate, formatCount, plural, normalizeDigest, isDigest, download,
  RELATION, FORMATS, FORMAT_LABEL, loadingLine, inlineError,
} from '../ui.js';
import { modelLogo } from '../logos.js';
import { omsProof } from '../oms.js';
import { handoff } from './verify.js';

const SEARCH_DEBOUNCE = 300;

const KINDS = ['base', 'adapter', 'finetune', 'merge', 'quantized', 'unknown'];

// Survives navigation so the list looks the same when you come back from a record.
const state = {
  q: '', kind: '', format: '', evidence: '', sort: 'trending',
  key: null, items: [], cursor: null, done: false,
  scrollY: 0,
};

/** Start the list with a search already typed in (from the home page). */
export function setQuery(q) {
  Object.assign(state, { q, kind: '', format: '', evidence: '', sort: 'trending' });
}

const hasFilters = () => !!(state.kind || state.format || state.evidence);
const browseOrder = () => state.sort === 'trending' && hasFilters() ? 'name' : state.sort;
const queryKey = () => JSON.stringify([state.q.trim(), state.kind, state.format, state.evidence, state.sort]);

export async function render({ from }) {
  const view = html`
    <header class="page-head">
      <p class="eyebrow">The registry</p>
      <h1 tabindex="-1">Models</h1>
      <p class="lede">Browse publisher releases, including instruct and reasoning models. Search the full registry for fine-tunes, adapters, merges and quantizations.</p>
    </header>

    <section class="section models-list" aria-label="All models">
      <div class="toolbar">
        <label class="search">
          ${icon('search', 18)}
          <span class="visually-hidden">Search models</span>
          <input id="models-search" type="search" value="${state.q}" placeholder="Search model paths, e.g. qwen4 or google/gemma-4" autocomplete="off" spellcheck="false">
          <kbd aria-hidden="true">/</kbd>
        </label>
        ${select('kind-filter', 'Model type', state.kind, [['', 'Any model type'], ...KINDS.map((k) => [k, k === 'base' ? 'No declared source' : RELATION[k]])])}
        ${select('format-filter', 'Format', state.format, [['', 'Any format'], ...FORMATS.map((f) => [f, FORMAT_LABEL[f]])])}
        ${select('evidence-filter', 'Evidence', state.evidence, [['', 'Any evidence'], ['tracked', 'Has hashes'], ['signed', 'OMS signed']])}
      </div>

      <div id="families-view">
        <div class="filter-note">
          <strong id="browse-label"></strong>
          <button type="button" class="btn-text" id="browse-switch"></button>
        </div>
        <div class="table-wrap">
          <table class="families">
            <thead>
              <tr>
                ${sortHeader('name', 'Model')}
                <th scope="col">Evidence</th>
                <th scope="col">Format</th>
                ${sortHeader('updated', 'Updated')}
              </tr>
            </thead>
            <tbody id="rows"></tbody>
          </table>
          <div id="list-state"></div>
          <div class="empty" id="empty" hidden>
            ${icon('search', 26)}
            <h3>No models match these filters</h3>
          </div>
        </div>
        <div class="table-foot">
          <span id="result-count"></span>
          <span class="btn-row">
            <button class="btn" type="button" id="more" hidden>Load more</button>
            <button class="btn btn-ghost" type="button" id="export">${icon('download', 16)}Export loaded rows as JSON</button>
          </span>
        </div>
      </div>

      <div id="search-view" hidden aria-live="polite"></div>
    </section>`;

  return {
    title: 'Models',
    html: view,
    scrollY: from?.startsWith('model-') ? state.scrollY : 0,
    mount: (root) => mount(root),
  };
}

function select(id, label, value, options) {
  return html`
    <label class="select">
      <span class="visually-hidden">${label}</span>
      <select id="${id}">
        ${options.map(([v, text, disabled]) => html`<option value="${v}" ${value === v ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${text}</option>`)}
      </select>
      ${icon('chevron', 16)}
    </label>`;
}

// The API sorts by name (A to Z) or by last update (newest first).
function sortHeader(key, label) {
  const active = browseOrder() === key;
  const dir = key === 'name' ? 'ascending' : 'descending';
  return html`<th scope="col" ${active ? html`aria-sort="${dir}"` : ''}>
    <button type="button" class="th-sort" data-sort="${key}">${label}${icon(active ? (key === 'name' ? 'up' : 'down') : 'sort', 14)}</button>
  </th>`;
}

function modelRow(m) {
  return html`
    <tr class="fam-row">
      <td data-label="Model">
        <div class="model-cell">
          ${modelLogo(m.path)}
          <div>
            <a href="${modelHref(m)}" class="model-name">${modelName(m)}</a>
            <span class="model-id">${m.path}</span>
          </div>
        </div>
      </td>
      <td data-label="Evidence"><span class="badge-row">${evidenceBadge(m, { compact: true })}</span></td>
      <td data-label="Format">${FORMAT_LABEL[m.format] || '—'}</td>
      <td data-label="Updated">${m.modified_at ? html`<time datetime="${m.modified_at}">${formatDate(m.modified_at)}</time>` : '—'}</td>
    </tr>`;
}

function mount(root) {
  const search = $('#models-search', root);
  const rows = $('#rows', root);
  const listState = $('#list-state', root);
  const familiesView = $('#families-view', root);
  const searchView = $('#search-view', root);
  const more = $('#more', root);
  const browseSwitch = $('#browse-switch', root);
  let ctrl = null;          // the list request in flight
  let loading = false;
  let lastError = null;
  const kindFilter = $('#kind-filter', root);
  const formatFilter = $('#format-filter', root);
  const searchFormats = ['gguf', 'onnx', 'mixed'];

  const filters = () => ({
    q: state.q.trim() || null,
    catalog: state.q.trim() ? null : true,
    compact: true,
    kind: state.kind, format: state.format, evidence: state.evidence,
    sort: !state.q.trim() && state.sort === 'updated' ? 'updated' : null,
  });

  /* ---------- Loading pages ---------- */

  async function fetchPage(opts) {
    // Only the two reviewed homepage releases have pinned OMS proofs in v1.
    if (state.evidence === 'signed') {
      const q = state.q.trim().toLowerCase();
      const items = (await getFeatured(opts)).filter(m => omsProof(m) &&
        m.path.toLowerCase().includes(q) &&
        (!state.kind || m.kind === state.kind) &&
        (!state.format || m.format === state.format));
      items.sort(browseOrder() === 'updated'
        ? (a, b) => Date.parse(b.modified_at) - Date.parse(a.modified_at)
        : (a, b) => a.path.localeCompare(b.path));
      return { items, next_cursor: null };
    }
    if (!state.q.trim() && browseOrder() === 'trending') {
      return { items: await getTrending(opts), next_cursor: null };
    }
    return listModels({ ...filters(), cursor: state.cursor }, opts);
  }

  async function loadPage({ reset = false } = {}) {
    if (reset) {
      clearTimeout(debounce);
      if (!state.q.trim()) {
        state.kind = kindFilter.value = '';
        if (searchFormats.includes(state.format)) state.format = formatFilter.value = '';
      }
      state.key = queryKey();
      state.items = [];
      state.cursor = null;
      state.done = false;
    }
    ctrl?.abort();
    lastError = null;
    ctrl = null;
    if (isDigest(normalizeDigest(state.q.trim()))) { loading = false; draw(); return; } // a hash is never sent as a search term
    ctrl = new AbortController();
    const mine = ctrl;
    loading = true;
    draw();
    try {
      const page = await fetchPage({ signal: mine.signal });
      if (mine !== ctrl) return;
      state.items.push(...page.items);
      state.cursor = page.next_cursor;
      state.done = !page.next_cursor;
    } catch (err) {
      if (isAbort(err) || mine !== ctrl) return;
      lastError = err;
    }
    loading = false;
    draw();
  }

  /* ---------- Drawing ---------- */

  function draw() {
    const searching = !!state.q.trim();
    kindFilter.closest('label').hidden = !searching;
    for (const option of formatFilter.options) {
      option.hidden = !searching && searchFormats.includes(option.value);
    }
    familiesView.hidden = searching;
    searchView.hidden = !searching;
    if (searching) drawSearch();
    else drawFamilies();
  }

  function drawFamilies() {
    const trending = browseOrder() === 'trending';
    $('#browse-label', root).textContent = trending ? 'Trending · Added to the Hub in the last 60 days' : hasFilters() ? 'Filtered models' : 'All models';
    browseSwitch.textContent = trending ? 'Browse all models' : hasFilters() ? 'Clear filters' : 'Show trending models';
    $('#empty h3', root).textContent = trending ? 'No trending models available' : 'No models match these filters';
    rows.innerHTML = String(html`${state.items.map(modelRow)}`);

    listState.innerHTML = String(lastError
      ? inlineError(lastError, 'list', 'Couldn’t load models')
      : loading ? loadingLine(state.items.length ? 'Loading more…' : 'Loading models…') : '');
    $('#empty', root).hidden = loading || !!lastError || state.items.length > 0;
    $('#result-count', root).textContent = state.items.length
      ? `Showing ${plural(state.items.length, 'model')}${state.done ? '' : ' so far'}`
      : '';
    more.hidden = loading || !!lastError || state.done;
    $$('th', root).forEach((th) => {
      const btn = $('[data-sort]', th);
      if (!btn) return;
      const key = btn.dataset.sort;
      const active = key === browseOrder();
      if (active) th.setAttribute('aria-sort', key === 'name' ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
      $('svg', btn).outerHTML = String(icon(active ? (key === 'name' ? 'up' : 'down') : 'sort', 14));
    });
  }

  /* ---------- Grouped search ---------- */

  function resultItem(m) {
    const where = m.model_group === 'other'
      ? html`<span class="muted">${m.pipeline_tag || RELATION[m.kind] || 'Model'}</span>`
      : html`${RELATION[m.kind] || 'Model'}${m.variant_of ? ' · official variant' : ''}`;
    return html`<li><a class="result-item" href="${modelHref(m)}">
      ${modelLogo(m.path)}
      <span class="result-text"><strong>${m.path}</strong><small>${where}</small></span>
      <span class="badge-row">${m.kind === 'quantized' ? kindBadge(m) : ''}${evidenceBadge(m, { compact: true })}</span>
      <span class="hf-dl">${formatCount(m.downloads_30d)}</span>
    </a></li>`;
  }

  function group(title, list) {
    if (!list.length) return '';
    return html`
      <section class="result-group">
        <h3>${title} <span class="count">${list.length.toLocaleString('en-US')}</span></h3>
        <ul class="result-list">${list.map(resultItem)}</ul>
      </section>`;
  }

  function drawSearch() {
    const q = state.q.trim();
    const digest = normalizeDigest(q);
    if (isDigest(digest)) {
      searchView.innerHTML = String(html`
        <div class="search-head">
          <span>This looks like a SHA-256.</span>
          <button type="button" class="btn-text" data-reset>Clear search</button>
        </div>
        <section class="result-group">
          <h3>Check it privately in Verify</h3>
          <p class="small muted">Verify sends only the first 5 characters of the hash and compares the full hash on this device, so the hash itself is never sent.</p>
          <a class="btn btn-primary" href="#verify" data-verify-digest="${digest}">${icon('signed', 16)}Check this hash</a>
        </section>`);
      return;
    }
    const flat = state.items;
    // Keep the first publisher's results together before the broader matches.
    const top = [];
    for (const item of flat) {
      if (top.length === 6 || modelOwner(item) !== modelOwner(flat[0])) break;
      top.push(item);
    }
    const rest = flat.slice(top.length);
    const fams = rest.filter((m) => m.model_group === 'family');
    const related = rest.filter((m) => m.model_group === 'derivative');
    const other = rest.filter((m) => m.model_group === 'other');

    searchView.innerHTML = String(html`
      <div class="search-head">
        <span>${flat.length || state.done ? `${plural(flat.length, 'match', 'matches')}${state.done ? '' : ' so far'}` : ''}</span>
        <button type="button" class="btn-text" data-reset>Clear search</button>
      </div>
      ${lastError ? inlineError(lastError, 'list', 'Search failed') : ''}
      ${!lastError && state.done && !flat.length ? html`
        <div class="empty">${icon('search', 26)}<h3>No models match “${q}”</h3><p>Search matches any part of a model path, ignoring case.</p></div>` : ''}
      ${flat.length ? html`
        ${group('Top matches', top)}
        ${group('Model families', fams)}
        ${group('Related models', related)}
        ${group('Other models', other)}` : ''}
      ${loading ? loadingLine(flat.length ? 'Loading more…' : 'Searching…') : ''}
      ${!loading && !lastError && !state.done && flat.length ? html`<button type="button" class="btn" data-more-search>Load more results</button>` : ''}`);
  }

  /* ---------- Events ---------- */

  function reset() {
    setQuery('');
    search.value = '';
    formatFilter.value = '';
    $('#evidence-filter', root).value = '';
    loadPage({ reset: true });
  }

  let debounce;
  search.addEventListener('input', () => {
    state.q = search.value;
    ctrl?.abort();
    clearTimeout(debounce);
    debounce = setTimeout(() => loadPage({ reset: true }), SEARCH_DEBOUNCE);
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) {
      e.preventDefault();
      search.value = '';
      state.q = '';
      clearTimeout(debounce);
      loadPage({ reset: true });
    }
  });
  for (const [id, field] of [['kind-filter', 'kind'], ['format-filter', 'format'], ['evidence-filter', 'evidence']]) {
    $(`#${id}`, root).addEventListener('change', (e) => { state[field] = e.target.value; loadPage({ reset: true }); });
  }
  more.addEventListener('click', () => loadPage());
  browseSwitch.addEventListener('click', () => {
    if (hasFilters()) return reset();
    state.sort = state.sort === 'trending' ? 'name' : 'trending';
    loadPage({ reset: true });
  });

  root.addEventListener('click', (e) => {
    const sortBtn = e.target.closest('[data-sort]');
    if (sortBtn) {
      if (state.sort !== sortBtn.dataset.sort) { state.sort = sortBtn.dataset.sort; loadPage({ reset: true }); }
      return;
    }
    if (e.target.closest('[data-retry="list"]')) { loadPage(); return; }
    if (e.target.closest('[data-more-search]')) { loadPage(); return; }
    if (e.target.closest('[data-reset]')) { reset(); search.focus(); return; }
    const verifyLink = e.target.closest('[data-verify-digest]');
    if (verifyLink) { handoff({ digest: verifyLink.dataset.verifyDigest }); return; }
    const row = e.target.closest('tr.fam-row');
    if (row && !e.target.closest('a, button') && !getSelection()?.toString()) {
      row.querySelector('a.model-name').click();
    }
  });

  $('#export', root).addEventListener('click', () => {
    download('knowyourweights-models.json', JSON.stringify(state.items, null, 2));
  });

  // Coming back with the same filters keeps what was loaded; anything else starts over.
  if (state.key === queryKey() && (state.items.length || state.done)) draw();
  else loadPage({ reset: true });

  return () => {
    state.scrollY = window.scrollY;
    clearTimeout(debounce);
    ctrl?.abort();
    if (loading) state.key = null; // an interrupted load must not look finished later
  };
}
