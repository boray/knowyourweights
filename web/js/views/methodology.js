import { getStatus, isAbort } from '../api.js';
import { $, html, icon, trustBadge, external, formatDate, formatKnown, inlineError } from '../ui.js';


export async function render() {

  const view = html`
    <article class="prose-page">
      <header class="page-head">
        <p class="eyebrow">Methodology</p>
        <h1 tabindex="-1">How verification works</h1>
        <p class="lede">How does knowyourweights.com check whether your files match a release? Here’s what each result means and what it can’t prove.</p>
      </header>

      <nav class="toc" aria-label="On this page">
        <a href="#methodology" data-jump="fingerprints">Fingerprints</a>
        <a href="#methodology" data-jump="signed">Signed</a>
        <a href="#methodology" data-jump="derived">Tracked</a>
        <a href="#methodology" data-jump="coverage">What's listed</a>
        <a href="#methodology" data-jump="meaning">What a match means</a>
        <a href="#methodology" data-jump="check-us">Check our work</a>
      </nav>

      <section id="fingerprints">
        <h2>Fingerprints</h2>
        <p>A fingerprint is a SHA-256 hash: a 64-character code computed from a file's exact contents. Change one byte and the fingerprint changes completely. Two files with the same fingerprint are, for every practical purpose, identical.</p>
        <p>Each registry record pins one release of one model and holds two kinds of fingerprint:</p>
        <ul>
          <li><strong>File fingerprints</strong>, one for every file the release covers, such as each weight shard.</li>
          <li><strong>A release fingerprint</strong> that summarises all file fingerprints at once. If any file changes, it changes too.</li>
        </ul>
        <p>On each model page, the 16×16 grid shows all 256 bits of the release fingerprint. You can use it to spot differences at a glance. To verify your files, use <a href="#verify">Verify</a> or compare the full hashes.</p>
      </section>

      <section id="signed">
        <div class="section-badge">${trustBadge('signed')}</div>
        <h2>Signed releases</h2>
        <p>Some publishers sign their releases with the <strong>OpenSSF Model Signing</strong> standard. The signature covers a list of every file and its fingerprint, and is made with a short-lived certificate tied to the publisher's identity. The signing event is recorded in <strong>Sigstore's Rekor</strong>, a public, append-only transparency log.</p>
        <p>For each signed record we check, against a pinned Sigstore trust root:</p>
        <ol>
          <li>the signing certificate chains to Sigstore's certificate authority and was valid at signing time;</li>
          <li>the certificate was issued to the <strong>expected publisher identity</strong> by the expected identity provider;</li>
          <li>the transparency-log entry exists and its inclusion proof is valid;</li>
          <li>the signature over the file list is valid.</li>
        </ol>
        <p class="callout callout-signed">${icon('signed', 18)}<span><strong>You are trusting the publisher.</strong> The OMS signed badge covers two reviewed Granite releases. We verified the signatures offline for <code>Granite-verify@ibm.com</code> from <code>https://sigstore.verify.ibm.com/oauth2</code> and matched all covered weight hashes. The badge is pinned to the exact commit and manifest fingerprint. IBM signed the file list. The registry generates its own manifest.</span></p>
      </section>

      <section id="derived">
        <div class="section-badge">${trustBadge('tracked')}</div>
        <h2>Tracked releases</h2>
        <p>Most publishers don't sign yet. For those releases we record the file hashes that Hugging Face reports for the repository at one specific <strong>commit</strong>, which is fixed and never moves.</p>
        <p>Coverage depends on the release. A <em>safetensors</em> release covers the top-level <code>.safetensors</code> weight files. A <em>quantized</em> release covers every <code>.gguf</code>, <code>.safetensors</code> and <code>.onnx</code> file at any depth, because each one is something people download and run. Tokenizers and configuration files are left out.</p>
        <p>The release fingerprint is the SHA-256 of the release's <code>manifest.json</code> (schema <code>tracked-v1</code>): a canonical JSON file that lists the repository, the commit, and each covered file's path, size and hash. You can download that manifest from any record and hash it yourself.</p>
        <p class="callout callout-derived">${icon('alert', 18)}<span><strong>Tracked means recorded, not verified.</strong> You are trusting the platform, not the publisher. These records catch changed, swapped or mislabelled files. They can't detect a problem that was already on the platform at that commit. Hugging Face is the only source: we don't cross-check these files on a second platform.</span></p>
      </section>

      <section id="coverage">
        <h2>What's listed</h2>
        <p>The registry scans Hugging Face and keeps the result current, with a full scan and incremental updates in between. Right now it counts <span id="meth-stats">…</span></p>
        <p>The Models page opens with recent releases from selected publishers. We check the Hub’s text generation and image-text-to-text trending lists every six hours, keep repositories created in the last 60 days with published fingerprints, and show the highest-scoring entry per publisher. Choose Browse all families to see the full catalog. The browsable list shows language and vision-language <strong>model families</strong>, with <strong>official variants</strong> from the same publisher right under them. Everything else sits in its parent's tree, as an adapter, fine-tune, merge, quantization or unclassified child. Models that aren't language models are fingerprinted so their files verify, but they appear only in search.</p>
        <p>Expanding a Models row asks Hugging Face for the three most downloaded derivatives over the last 30 days, across all types. Your browser sends the public parent model path without cookies or a referrer. Hugging Face sees your IP address. The full model page lists the registry’s indexed children by category.</p>
        <p>The parent link is only <em>declared</em>, in the uploader's model card or Hub tags: the registry shows it, but nothing yet checks that the weights really came from that parent.</p>
        <p>Each model also keeps a <strong>history</strong>: every time the registry observed a new commit, a rename, a delisting or a rollback, newest first.</p>
      </section>

      <section id="meaning">
        <h2>What a match means, and what it doesn't</h2>
        <div class="grid-2 tight">
          <div class="mean mean-yes">
            <h3>${icon('check', 18)}A match tells you</h3>
            <ul>
              <li>Your file is byte-for-byte identical to the listed file.</li>
              <li>For a full-folder match, your copy is the release that was signed or pinned.</li>
              <li>Which level of trust backs that release.</li>
            </ul>
          </div>
          <div class="mean mean-no">
            <h3>${icon('x', 18)}A match does not tell you</h3>
            <ul>
              <li>Anything about files you didn't check. One shard is not the whole model.</li>
              <li>That the model is safe, unbiased or behaves as described.</li>
              <li>Which model produced a particular AI response or API output.</li>
            </ul>
          </div>
        </div>
        <p>A <em>no match</em> is not proof of tampering either. Different versions, converted or quantized formats, and releases we haven't added yet all have fingerprints we don't list.</p>
      </section>

      <section id="check-us">
        <h2>Check our work</h2>
        <p>The site is a convenience, not an authority. Everything it shows can be downloaded and verified without us:</p>
        <ul>
          <!-- Data & API is temporarily disabled. -->
          <li>Each record offers a <code>SHA256SUMS</code> file for <code>sha256sum -c</code>, its <code>manifest.json</code> exactly as published, and the commands to check it.</li>
          <li>The release fingerprint can be recomputed in your browser from any record page.</li>
          <li>Hashing in the browser runs entirely on your device. Nothing is uploaded.</li>
        </ul>
      </section>

      <section id="references">
        <h2>References</h2>
        <ul class="refs">
          <li>${external('https://github.com/ossf/model-signing-spec', 'OpenSSF Model Signing specification')}</li>
          <li>${external('https://github.com/sigstore/model-transparency', 'model_signing library and CLI')}</li>
          <li>${external('https://docs.sigstore.dev/', 'Sigstore documentation')}</li>
          <li>${external('https://github.com/sigstore/root-signing', 'Sigstore trust root')}</li>
          <li>${external('https://huggingface.co/docs/huggingface_hub/package_reference/hf_api', 'Hugging Face Hub API')}</li>
        </ul>
      </section>
    </article>`;

  return {
    title: 'Methodology',
    html: view,
    mount(root) {
      const onClick = (e) => {
        const a = e.target.closest('[data-jump]');
        if (!a) return;
        e.preventDefault();
        const target = root.querySelector(`#${a.dataset.jump}`);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      root.addEventListener('click', onClick);

      const ctrl = new AbortController();
      const host = $('#meth-stats', root);
      async function loadStats() {
        host.textContent = '…';
        try {
          const st = await getStatus({ signal: ctrl.signal });
          host.innerHTML = String(html`${formatKnown(st.families)} model families and ${formatKnown(st.derivatives)} derivatives, with ${formatKnown(st.covered_files)} covered files${st.last_full_scan_at ? html`. The last full scan finished on ${formatDate(st.last_full_scan_at)}` : ''}.`);
        } catch (err) {
          if (!isAbort(err)) host.innerHTML = String(inlineError(err, 'meth-stats', 'Couldn’t load the current counts'));
        }
      }
      const onRetry = (e) => { if (e.target.closest('[data-retry="meth-stats"]')) loadStats(); };
      root.addEventListener('click', onRetry);
      loadStats();
      return () => { ctrl.abort(); root.removeEventListener('click', onClick); root.removeEventListener('click', onRetry); };
    },
  };
}
