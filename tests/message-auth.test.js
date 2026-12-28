import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canHandleAmplify,
  canHandleListModels,
  isTrustedExtensionSender,
} from '../shared/message-auth.js';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const OPTIONS_URL = `${EXTENSION_ORIGIN}/options/options.html`;

describe('message sender authorization', () => {
  it('rejects missing senders and other extension ids', () => {
    assert.equal(isTrustedExtensionSender(null, EXTENSION_ID), false);
    assert.equal(isTrustedExtensionSender({ id: 'other-extension' }, EXTENSION_ID), false);
    assert.equal(
      canHandleAmplify({ id: 'other-extension', tab: { id: 1 }, url: 'https://example.com' }, EXTENSION_ID, EXTENSION_ORIGIN),
      false
    );
    assert.equal(
      canHandleListModels({ id: 'other-extension', url: OPTIONS_URL }, EXTENSION_ID, OPTIONS_URL),
      false
    );
  });

  it('allows AMPLIFY_TEXT from this extension content scripts and pages', () => {
    assert.equal(
      canHandleAmplify(
        { id: EXTENSION_ID, tab: { id: 7 }, url: 'https://example.com/chat' },
        EXTENSION_ID,
        EXTENSION_ORIGIN
      ),
      true
    );
    assert.equal(
      canHandleAmplify({ id: EXTENSION_ID, url: OPTIONS_URL }, EXTENSION_ID, EXTENSION_ORIGIN),
      true
    );
  });

  it('rejects LIST_MODELS from content scripts and unexpected extension pages', () => {
    assert.equal(
      canHandleListModels(
        { id: EXTENSION_ID, tab: { id: 7 }, url: 'https://example.com/chat' },
        EXTENSION_ID,
        OPTIONS_URL
      ),
      false
    );
    assert.equal(
      canHandleListModels(
        { id: EXTENSION_ID, url: `${EXTENSION_ORIGIN}/background/service-worker.js` },
        EXTENSION_ID,
        OPTIONS_URL
      ),
      false
    );
  });

  it('allows LIST_MODELS only from the options page, including query strings', () => {
    assert.equal(canHandleListModels({ id: EXTENSION_ID, url: OPTIONS_URL }, EXTENSION_ID, OPTIONS_URL), true);
    assert.equal(
      canHandleListModels({ id: EXTENSION_ID, url: `${OPTIONS_URL}?tab=1` }, EXTENSION_ID, OPTIONS_URL),
      true
    );
  });
});
