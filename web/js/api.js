// Shared client for the public registry API (https://api.knowyourweights.com/v1).
//
// Every request is a credential-free GET. Nothing here falls back to bundled or
// mock data: if a request fails, the caller gets an ApiError and shows it with a
// Retry button. repo_id and release_id are opaque strings and are only ever
// passed back to the API as they were received.

export const API_URL = 'https://api.knowyourweights.com/v1';

// tools/dev_server.py (local development only) serves the page with
// <meta name="api-base" content="/v1"> and forwards /v1 to the API on the same
// origin. Everywhere else the page calls the API directly.
const devBase = typeof document !== 'undefined' && document.querySelector('meta[name="api-base"]')?.content;
export const API_BASE = devBase === '/v1' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
  ? `${location.origin}/v1`
  : API_URL;
export const PAGE_LIMIT = 40;

const MIN_GAP_MS = 110;        // at most ~9 requests per second from this page
const MAX_429_RETRIES = 2;
const MAX_5XX_RETRIES = 1;

/** A failed API call. kind: network | invalid | not_found | rate_limited | server | http */
export class ApiError extends Error {
  constructor(kind, message, { status = 0, code = null, retryAfter = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export const isAbort = (err) => err?.name === 'AbortError';

/* ---------- Pacing ---------- */

let nextSlot = 0;
function pace(signal) {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + MIN_GAP_MS;
  return wait(at - now, signal);
}

function wait(ms, signal) {
  if (signal?.aborted) return Promise.reject(abortError());
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(t); reject(abortError()); };
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const abortError = () => new DOMException('Aborted', 'AbortError');

/* ---------- Core request ---------- */

/** Build an API URL. Params that are null, undefined or '' are left out. */
export function apiUrl(path, params = {}) {
  const url = new URL(API_BASE + path);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === '') continue;
    qs.set(k, String(v));
  }
  url.search = qs.toString();
  return url.toString();
}

function retryAfterMs(res) {
  const h = res.headers.get('Retry-After');
  if (!h) return 1000;
  const secs = Number(h);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const date = Date.parse(h);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 1000;
}

async function errorFrom(res) {
  let code = null;
  try { code = (await res.json())?.error ?? null; } catch { /* body is not JSON */ }
  const s = res.status;
  if (s === 400) return new ApiError('invalid', 'The registry rejected this request as invalid.', { status: s, code });
  if (s === 404) return new ApiError('not_found', 'Not found in the registry.', { status: s, code });
  if (s === 429) return new ApiError('rate_limited', 'Too many requests right now. Wait a moment and try again.', { status: s, code, retryAfter: retryAfterMs(res) });
  if (s >= 500) return new ApiError('server', 'The registry is temporarily unavailable.', { status: s, code });
  return new ApiError('http', `The registry answered with HTTP ${s}.`, { status: s, code });
}

/**
 * GET a path under /v1 and return the Response once it is OK.
 * 429 is retried after Retry-After (1 s if missing), and one 5xx after 1 s.
 */
async function get(path, params, { signal } = {}) {
  const url = apiUrl(path, params);
  let tries429 = 0;
  let tries5xx = 0;
  for (;;) {
    await pace(signal);
    let res;
    try {
      res = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal,
      });
    } catch (err) {
      if (isAbort(err)) throw err;
      // fetch() rejects like this only when the browser could not complete the
      // request: offline, DNS or TLS failure, or a cross-origin (CORS) block.
      throw new ApiError('network', 'Couldn’t connect to the registry API.');
    }
    if (res.ok) return res;
    const err = await errorFrom(res);
    if (err.kind === 'rate_limited' && tries429 < MAX_429_RETRIES) {
      tries429++;
      await wait(err.retryAfter, signal);
      continue;
    }
    if (err.kind === 'server' && tries5xx < MAX_5XX_RETRIES) {
      tries5xx++;
      await wait(1000, signal);
      continue;
    }
    throw err;
  }
}

async function getJSON(path, params, opts) {
  const res = await get(path, params, opts);
  try {
    return await res.json();
  } catch {
    throw new ApiError('server', 'The registry sent a response that could not be read.');
  }
}

/* ---------- Small cache for lookups that are repeated while browsing ---------- */

const cache = new Map();
function cached(key, load) {
  if (!cache.has(key)) {
    const p = load().catch((err) => { cache.delete(key); throw err; });
    cache.set(key, p);
  }
  return cache.get(key);
}

const enc = encodeURIComponent;

/* ---------- Endpoints ---------- */

/** GET /status */
export const getStatus = (opts) => getJSON('/status', {}, opts);

/** A curated shortlist of visible releases, already in display order. */
export const getFeatured = (opts) => getJSON('/featured', {}, opts);

/** Recently created releases ordered by Hub trending score. */
export const getTrending = (opts) => getJSON('/trending', {}, opts);

/**
 * GET /models: one page.
 * @param {{q?, path?, kind?, format?, evidence?, sort?, compact?, cursor?, limit?}} params
 */
export function listModels(params = {}, opts) {
  return getJSON('/models', { limit: PAGE_LIMIT, ...params }, opts);
}

/** Resolve an exact path (org/name) to its model, or null if it isn't listed. */
export function findByPath(path, opts) {
  return cached(`path:${path}`, async () => (await getJSON('/models', { path, limit: 1 }, opts)).items[0] || null);
}

/** GET /models/{repo_id}: the model with its parents and first page of history. */
export function getModel(repoId, opts) {
  return cached(`model:${repoId}`, () => getJSON(`/models/${enc(repoId)}`, {}, opts));
}

/** A later page of a model's history (history is paginated on the model endpoint). */
export async function getHistoryPage(repoId, cursor, opts) {
  return (await getJSON(`/models/${enc(repoId)}`, { cursor }, opts)).history;
}

/**
 * Rank all derivative types together on the Hub. Registry tree pages are
 * alphabetical and do not carry download counts. Only send the public path.
 */
export async function topDownloads(path, { signal } = {}) {
  const url = new URL('https://huggingface.co/api/models');
  url.search = new URLSearchParams({
    filter: `base_model:${path}`, sort: 'downloads', limit: '3', expand: 'downloads',
  });
  const response = await fetch(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(7000)].filter(Boolean)),
  });
  if (!response.ok) throw new Error(`Hugging Face returned HTTP ${response.status}.`);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Missing Hub download counts.');
  return rows.filter(r => typeof r?._id === 'string' && r._id && typeof r.id === 'string' &&
      r.id && r.id !== path && Number.isSafeInteger(r.downloads) && r.downloads > 0)
    .sort((a, b) => b.downloads - a.downloads).slice(0, 3)
    .map(r => ({ repo_id: r._id, path: r.id, downloads_30d: r.downloads }));
}

/** GET /models/{repo_id}/tree: direct children, one page. `kind` filters the relation. */
export function getTree(repoId, { kind, format, cursor, limit = PAGE_LIMIT } = {}, opts) {
  return getJSON(`/models/${enc(repoId)}/tree`, { kind, format, cursor, limit }, opts);
}

/** GET /releases/{release_id}: the pinned file list. */
export function getRelease(releaseId, opts) {
  return cached(`release:${releaseId}`, () => getJSON(`/releases/${enc(releaseId)}`, {}, opts));
}

/**
 * GET /releases/{release_id}/evidence. Keeps the exact response bytes: their
 * SHA-256 is the release fingerprint, and they are what gets downloaded.
 */
export function getEvidence(releaseId, opts) {
  return cached(`evidence:${releaseId}`, async () => {
    const res = await get(`/releases/${enc(releaseId)}/evidence`, {}, opts);
    const bytes = new Uint8Array(await res.arrayBuffer());
    let json = null;
    try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { /* still downloadable as-is */ }
    return { bytes, json };
  });
}

/** Follow next_cursor (unchanged, same filters) until it is null. */
export async function allPages(fetchPage, { maxPages = 50 } = {}) {
  const items = [];
  let cursor = null;
  for (let i = 0; i < maxPages; i++) {
    const page = await fetchPage(cursor);
    items.push(...page.items);
    cursor = page.next_cursor;
    if (!cursor) return { items, complete: true };
  }
  return { items, complete: false };
}

/**
 * Private digest lookup. Sends only the first 5 hex characters (20 bits),
 * walks every candidate page and keeps the entries whose full SHA-256 equals
 * `digest`, compared on this device. The full hash is never sent.
 */
export async function lookupDigestPrivately(digest, opts) {
  const prefix = digest.slice(0, 5);
  const { items, complete } = await allPages(
    (cursor) => getJSON(`/digests/prefix/${prefix}`, { cursor, limit: 100 }, opts),
  );
  return { hits: items.filter((h) => h.sha256 === digest), complete };
}

/** Exact lookup: sends the full hash. Only call this when the person explicitly asks. */
export async function lookupDigestExactly(digest, opts) {
  const { items, complete } = await allPages(
    (cursor) => getJSON(`/digests/${digest}`, { cursor, limit: 100 }, opts),
  );
  return { hits: items, complete };
}

/* ---------- Links and names ---------- */

/** Links carry the opaque repo_id: #model-<repo_id>. */
export const modelHref = (m) => `#model-${enc(typeof m === 'string' ? m : m.repo_id)}`;

/** Display name: the path without its owner. */
export const modelName = (m) => (m?.path || '').split('/').slice(1).join('/') || m?.path || '';
export const modelOwner = (m) => m?.publisher || (m?.path || '').split('/')[0] || '';
