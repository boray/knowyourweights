import { omsProof } from './oms.js';

// Small rendering toolkit: safe HTML templates, icons, badges, formatting,
// digest patterns, clipboard, downloads and toasts. No dependencies.

/* ---------- Safe templating ---------- */

export class Raw {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
export const raw = (s) => new Raw(String(s));

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

function part(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  return esc(v);
}

/** Tagged template: interpolated values are escaped unless wrapped in raw()/html``. */
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += part(values[i]) + strings[i + 1];
  return new Raw(out);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/* ---------- Icons ---------- */

const PATHS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  check: '<path d="M5 12.5 9.5 17 19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  download: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  signed: '<path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  tracked: '<circle cx="12" cy="12" r="3.5"/><path d="M3 12h5.5M15.5 12H21"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  sort: '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>',
  up: '<path d="m7 14 5-5 5 5"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  hash: '<path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/>',
  minus: '<path d="M6 12h12"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  database: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
};

export const icon = (name, size = 18) =>
  raw(`<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ''}</svg>`);

/* ---------- Domain bits ---------- */

export const TRUST = {
  signed: {
    label: 'OMS signed',
    short: 'OMS signed',
    icon: 'signed',
    blurb: 'The covered weight hashes match IBM’s verified OpenSSF Model Signing statement.',
  },
  tracked: {
    label: 'Tracked',
    short: 'Tracked',
    icon: 'tracked',
    blurb: 'These hashes come from a pinned Hugging Face commit. No publisher signature has been verified here.',
  },
};

/** Display the evidence level for the covered weights. */
export const trustBadge = (trust, { compact = false } = {}) => {
  const t = TRUST[trust];
  if (!t) return html`<span class="badge badge-none" title="No release evidence has been recorded for this model yet.">${icon('minus', 14)}${compact ? 'None' : 'No evidence yet'}</span>`;
  return html`<span class="badge badge-${trust === 'tracked' ? 'derived' : trust}" title="${t.blurb}">${icon(t.icon, 14)}${compact ? t.short : t.label}</span>`;
};

/** A publisher signature is separate from the API's tracked manifest. */
export const evidenceBadge = (m, opts) => trustBadge(omsProof(m) ? 'signed' : m.evidence === 'tracked' ? 'tracked' : null, opts);

/** Kinds as the API names them. */
export const RELATION = {
  base: 'Base model', adapter: 'Adapter', finetune: 'Fine-tune', merge: 'Merge', quantized: 'Quantization', unknown: 'Unclassified',
};

export const FORMATS = ['safetensors', 'gguf', 'onnx', 'mixed', 'unknown'];
export const FORMAT_LABEL = { safetensors: 'Safetensors', gguf: 'GGUF', onnx: 'ONNX', mixed: 'Mixed', unknown: 'Unknown format' };

/** What a model is: its quantization format, or the kind of model. */
export const kindBadge = (m) => (m.kind === 'quantized'
  ? html`<span class="kind kind-quant" title="Quantization">${FORMAT_LABEL[m.format] || 'Quantized'}</span>`
  : html`<span class="kind">${RELATION[m.kind] || 'Model'}</span>`);

/** Tree relations, in display order. */
export const CATEGORIES = ['adapter', 'finetune', 'merge', 'quantized', 'unknown'];
export const CATEGORY = {
  adapter: { label: 'Adapters', one: 'adapter', many: 'adapters' },
  finetune: { label: 'Fine-tunes', one: 'fine-tune', many: 'fine-tunes' },
  merge: { label: 'Merges', one: 'merge', many: 'merges' },
  quantized: { label: 'Quantizations', one: 'quant', many: 'quants' },
  unknown: { label: 'Unclassified', one: 'unclassified child', many: 'unclassified children' },
};

/** Hugging Face's own page listing a model's children in one category (a plain link). */
export const hfTreeUrl = (path, category) => (category === 'unknown' ? null
  : `https://huggingface.co/models?other=${encodeURIComponent(`base_model:${category}:${path}`)}`);

const compactFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const formatCount = (n) => (n == null ? '—' : compactFmt.format(n));
/** A count the API may not know: null shows as "unavailable". */
export const formatKnown = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : 'unavailable');

function hue(s) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/** A neutral letter tile for an uploader. */
export function publisherMark(name, size = 'md') {
  const n = String(name || '?');
  const letters = n.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
    || n.slice(0, 2).toUpperCase();
  const text = letters.length === 1 ? n.slice(0, 2) : letters;
  return html`<span class="mono-tile mono-${size}" style="--h:${hue(n)}" aria-hidden="true">${text}</span>`;
}

/* ---------- Loading and error states ---------- */

export const loadingLine = (text = 'Loading…') => html`<p class="small muted loading-line"><span class="spinner sm"></span> ${text}</p>`;

/** Plain-language explanation of an ApiError. */
export function errorText(err) {
  switch (err?.kind) {
    case 'network': return 'The browser couldn’t reach api.knowyourweights.com. You may be offline, or the API may not allow requests from this page’s address yet (CORS).';
    case 'invalid': return 'The registry rejected this request as invalid.';
    case 'not_found': return 'The registry has no record of this.';
    case 'rate_limited': return 'The registry is getting too many requests. Wait a moment, then retry.';
    case 'server': return 'The registry is temporarily unavailable. Retry in a moment.';
    default: return String(err?.message || err || 'Something went wrong.');
  }
}

/** Inline error with a Retry button. The caller listens for [data-retry="key"]. */
export const inlineError = (err, key, title = 'Couldn’t load this') => html`
  <div class="inline-error" role="alert">
    ${icon('alert', 18)}
    <div><strong>${title}</strong><p class="small">${errorText(err)}</p></div>
    <button type="button" class="btn btn-ghost" data-retry="${key}">${icon('refresh', 15)}Retry</button>
  </div>`;

/**
 * Draw all 256 bits of a SHA-256 digest as a 16×16 grid.
 * Identical digests always look identical; any differing bit is visible.
 */
export function digestPattern(hex, { size = 48, label = 'Digest pattern' } = {}) {
  if (!/^[0-9a-f]{64}$/.test(hex)) return '';
  let rects = '';
  for (let y = 0; y < 16; y++) {
    const row = parseInt(hex.slice(y * 4, y * 4 + 4), 16);
    let x = 0;
    while (x < 16) {
      if (row & (0x8000 >> x)) {
        let run = 1;
        while (x + run < 16 && row & (0x8000 >> (x + run))) run++;
        rects += `<rect x="${x}" y="${y}" width="${run}" height="1"/>`;
        x += run;
      } else x++;
    }
  }
  return raw(`<svg class="pattern" width="${size}" height="${size}" viewBox="-1 -1 18 18" shape-rendering="crispEdges" role="img" aria-label="${esc(label)}"><rect class="pattern-bg" x="-1" y="-1" width="18" height="18"/>${rects}</svg>`);
}

/** Full digest split into eight 8-character groups for easier comparison. */
export const groupedHex = (hex) =>
  html`<code class="hex">${hex.match(/.{1,8}/g).map((g) => html`<span>${g}</span>`)}</code>`;

export const shortHex = (hex) => `${hex.slice(0, 8)}…${hex.slice(-6)}`;

export const copyButton = (value, label = 'Copy') =>
  html`<button type="button" class="icon-btn" data-copy="${value}" aria-label="${label}: ${value.slice(0, 12)}…" title="Copy to clipboard">${icon('copy', 16)}</button>`;

export const external = (href, text) =>
  html`<a href="${href}" target="_blank" rel="noopener noreferrer" class="ext">${text}${icon('external', 13)}</a>`;

/* ---------- Formatting ---------- */

export function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatBytes(n) {
  if (n == null) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function normalizeDigest(input) {
  return String(input).trim().toLowerCase().replace(/^sha-?256[:\s]*/, '').replace(/\s+/g, '');
}
export const isDigest = (s) => /^[0-9a-f]{64}$/.test(s);

/* ---------- Side effects ---------- */

let toastTimer;
export function toast(message, tone = 'info') {
  const el = $('#toast');
  el.textContent = message;
  el.dataset.tone = tone;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

export async function copyText(text, button, message = 'Copied to clipboard') {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
    button?.focus({ preventScroll: true });
  }
  toast(ok ? message : 'Clipboard unavailable — select the text to copy it', ok ? 'good' : 'bad');
  return ok;
  if (ok && button) {
    const before = button.innerHTML;
    button.innerHTML = String(icon('check', 16));
    button.classList.add('is-done');
    setTimeout(() => { button.innerHTML = before; button.classList.remove('is-done'); }, 1400);
  }
}

/*
 * Downloads. In a plain browser a blob link is enough. Inside Claude's
 * artifact viewer pages may not start downloads themselves; they ask the
 * host through the `downloads` capability, which confirms with the viewer.
 * Where neither works, the (text) file is copied to the clipboard instead.
 */
let downloadsNs; // undefined: plain browser · Promise: artifact viewer

export function initDownloads() {
  if (typeof window.claude?.use !== 'function') return;
  downloadsNs = Promise.resolve(window.claude.use('downloads')).catch(() => null);
}

export async function download(filename, data, type = 'application/json') {
  if (!downloadsNs) {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    toast(`Downloading ${filename}`, 'good');
    return;
  }
  const ns = await Promise.race([downloadsNs, new Promise((r) => setTimeout(() => r(null), 1500))]);
  if (ns) {
    try {
      const res = await ns.save({ filename, data });
      if (res?.status !== 'delivered') toast(`Saved ${filename}`, 'good');
      return;
    } catch (err) {
      if (err?.code === 'declined') return;
      if (err?.code === 'rate_limited') { toast('Another download is waiting for your confirmation'); return; }
      // Any other code: this view can't save files; fall back below.
    }
  }
  const text = typeof data === 'string' ? data : await new Blob([data]).text();
  await copyText(text, null, `Downloads aren't available here, so ${filename} was copied to your clipboard`);
}
