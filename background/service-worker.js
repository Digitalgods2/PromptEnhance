import { AMPLIFY_PROMPT, STORAGE_KEY, MSG_AMPLIFY_TEXT, MSG_LIST_MODELS, PROVIDERS } from '../shared/constants.js';
import { stripCodeFence } from '../shared/strip-fence.js';
import { stripThinking } from '../shared/strip-thinking.js';
import { canHandleAmplify, canHandleListModels } from '../shared/message-auth.js';
import { normalizeLocalBaseUrl } from '../shared/base-url.js';
import * as anthropic from './providers/anthropic.js';
import * as openai from './providers/openai.js';
import * as google from './providers/google.js';
import * as openrouter from './providers/openrouter.js';
import * as ollama from './providers/ollama.js';
import * as lmstudio from './providers/lmstudio.js';

const ADAPTERS = { anthropic, openai, google, openrouter, ollama, lmstudio };
// Ollama and LM Studio are local, unauthenticated servers — every other provider needs a key.
const KEY_OPTIONAL_PROVIDERS = new Set(['ollama', 'lmstudio']);
const LOCAL_PROVIDERS = KEY_OPTIONAL_PROVIDERS;
const DEFAULT_LOCAL_BASE_URLS = {
  ollama: 'http://localhost:11434',
  lmstudio: 'http://localhost:1234',
};
const KEEPALIVE_ALARM = 'promptenhance-keepalive';
const OPTIONS_URL = chrome.runtime.getURL('options/options.html');
const EXTENSION_ORIGIN = `chrome-extension://${chrome.runtime.id}`;
const KNOWN_PROVIDERS = new Set(PROVIDERS);

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

// chrome.alarms firing is enough to keep the service worker alive; no work needed here.
chrome.alarms.onAlarm.addListener(() => {});

let activeRequests = 0;

function startKeepalive() {
  activeRequests += 1;
  if (activeRequests === 1) {
    chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.33 }); // ~20s
  }
}

function stopKeepalive() {
  activeRequests = Math.max(0, activeRequests - 1);
  if (activeRequests === 0) {
    chrome.alarms.clear(KEEPALIVE_ALARM);
  }
}

async function withKeepalive(fn) {
  startKeepalive();
  try {
    return await fn();
  } finally {
    stopKeepalive();
  }
}

async function handleAmplify(text) {
  const raw = (text || '').trim();
  if (!raw) {
    return { ok: false, error: 'Nothing to enhance.' };
  }

  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const root = stored[STORAGE_KEY];
  const provider = root?.provider;
  const config = root?.byProvider?.[provider];
  const keyRequired = !provider || !KEY_OPTIONAL_PROVIDERS.has(provider);
  if (!provider || !config || !config.model?.trim() || (keyRequired && !config.apiKey?.trim())) {
    return { ok: false, error: 'No model configured — open the extension Options.' };
  }

  const adapter = ADAPTERS[provider];
  if (!adapter) {
    return { ok: false, error: `Unknown provider "${provider}".` };
  }

  return withKeepalive(async () => {
    try {
      const rawResult = await adapter.call(
        {
          apiKey: (config.apiKey || '').trim(),
          model: config.model.trim(),
          baseUrl: LOCAL_PROVIDERS.has(provider)
            ? normalizeLocalBaseUrl(config.baseUrl, DEFAULT_LOCAL_BASE_URLS[provider])
            : (config.baseUrl || '').trim(),
        },
        raw,
        AMPLIFY_PROMPT
      );
      // Strip any leaked <think> block before stripping a code fence, since a
      // reasoning block (if present) comes before the fenced answer, not inside it.
      const enhanced = stripCodeFence(stripThinking(rawResult));
      if (!enhanced) {
        return { ok: false, error: 'Model returned nothing.' };
      }
      return { ok: true, result: enhanced };
    } catch (err) {
      console.error('[PromptEnhance] amplify failed', err, err?.cause);
      return { ok: false, error: err?.message || 'Request failed.' };
    }
  });
}

async function handleListModels({ provider, apiKey, baseUrl }) {
  if (!KNOWN_PROVIDERS.has(provider)) {
    return { ok: false, error: 'Unknown provider.' };
  }

  const adapter = ADAPTERS[provider];
  if (!adapter || !adapter.listModels) {
    return { ok: false, error: 'This provider does not support listing models.' };
  }

  return withKeepalive(async () => {
    try {
      const safeBaseUrl = LOCAL_PROVIDERS.has(provider)
        ? normalizeLocalBaseUrl(baseUrl, DEFAULT_LOCAL_BASE_URLS[provider])
        : '';
      const models = await adapter.listModels({ apiKey: (apiKey || '').trim(), baseUrl: safeBaseUrl });
      if (!models || !models.length) {
        return { ok: false, error: 'No models returned.' };
      }
      return { ok: true, models };
    } catch (err) {
      console.error('[PromptEnhance] listModels failed', err, err?.cause);
      return { ok: false, error: err?.message || 'Failed to list models.' };
    }
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return undefined;

  if (message.type === MSG_AMPLIFY_TEXT) {
    if (!canHandleAmplify(sender, chrome.runtime.id, EXTENSION_ORIGIN)) return undefined;
    const text = typeof message.text === 'string' ? message.text : '';
    handleAmplify(text).then(sendResponse);
    return true; // keep the async sendResponse channel open
  }

  if (message.type === MSG_LIST_MODELS) {
    // Only the options page may list models with caller-supplied credentials / base URL.
    if (!canHandleListModels(sender, chrome.runtime.id, OPTIONS_URL)) return undefined;
    handleListModels({
      provider: typeof message.provider === 'string' ? message.provider : '',
      apiKey: typeof message.apiKey === 'string' ? message.apiKey : '',
      baseUrl: typeof message.baseUrl === 'string' ? message.baseUrl : '',
    }).then(sendResponse);
    return true;
  }

  return undefined;
});

// Other extensions and web pages cannot use runtime messaging unless
// externally_connectable is declared; reject anything that still arrives.
chrome.runtime.onMessageExternal.addListener((_message, _sender, sendResponse) => {
  sendResponse({ ok: false, error: 'Unsupported.' });
});
