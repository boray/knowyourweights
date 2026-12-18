import { html } from './ui.js';

// Match only known Hub owners. A name in a third-party upload is not evidence
// that the original publisher released it. Asset sources are in icons/NOTICE.txt.
const publishers = new Map([
  ['01-ai', 'yi.svg'],
  ['Aleph-Alpha', 'alephalpha.svg'],
  ['allenai', 'ai2.svg'],
  ['Amazon-FMR', 'amazon-fmr.webp'],
  ['apple', 'apple.svg'],
  ['arcee-ai', 'arcee.svg'],
  ['BAAI', 'baai.svg'],
  ['baidu', 'baidu.svg'],
  ['bigscience', 'bigscience.webp'],
  ['black-forest-labs', 'bfl.svg'],
  ['ByteDance', 'bytedance.svg'],
  ['Cloudflare', 'cloudflare.svg'],
  ['CohereForAI', 'cohere.svg'],
  ['CohereLabs', 'cohere.svg'],
  ['deepseek-ai', 'deepseek.svg'],
  ['facebook', 'meta.svg'],
  ['ggml-org', 'ggml-org.webp'],
  ['google', 'google.svg'],
  ['HuggingFaceH4', 'huggingface.svg'],
  ['HuggingFaceTB', 'huggingfacetb.webp'],
  ['ibm-granite', 'ibm.svg'],
  ['internlm', 'internlm.svg'],
  ['jinaai', 'jina.svg'],
  ['LiquidAI', 'liquid.svg'],
  ['lmstudio-community', 'lmstudio.svg'],
  ['meta-llama', 'meta.svg'],
  ['microsoft', 'microsoft.svg'],
  ['MiniMaxAI', 'minimax.svg'],
  ['mistralai', 'mistral.svg'],
  ['mlx-community', 'mlx-community.webp'],
  ['moonshotai', 'moonshot.svg'],
  ['Nanbeige', 'nanbeige.webp'],
  ['NousResearch', 'nousresearch.svg'],
  ['nvidia', 'nvidia.svg'],
  ['openai', 'openai.svg'],
  ['openbmb', 'openbmb.webp'],
  ['perplexity-ai', 'perplexity.svg'],
  ['prism-ml', 'prism-ml.webp'],
  ['Qwen', 'qwen.svg'],
  ['sentence-transformers', 'sentence-transformers.webp'],
  ['stabilityai', 'stability.svg'],
  ['stepfun-ai', 'stepfun.svg'],
  ['tencent', 'tencent.svg'],
  ['thinkingmachines', 'thinkingmachines.webp'],
  ['THUDM', 'zhipu.svg'],
  ['tiiuae', 'tii.svg'],
  ['togethercomputer', 'together.svg'],
  ['unsloth', 'unsloth.svg'],
  ['Wan-AI', 'wan-ai.webp'],
  ['XiaomiMiMo', 'xiaomimimo.svg'],
  ['zai-org', 'zai.svg'],
]);

/** Show a local logo beside a repository path, leaving unknown owners unmarked. */
export function modelLogo(path, size = 36) {
  const [owner, name] = path.split('/');
  if (!name) return '';
  let file = publishers.get(owner);
  if (owner === 'google' && /^(?:code|med|pali|recurrent|shield|tx)?gemma/i.test(name)) file = 'gemma.svg';
  if (owner === 'moonshotai' && /^kimi/i.test(name)) file = 'kimi.svg';
  return file ? html`<img class="model-logo" src="icons/${file}" alt="" width="${size}" height="${size}" loading="lazy">` : '';
}
