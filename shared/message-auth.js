// Sender checks for privileged runtime messages. Content scripts may request
// AMPLIFY_TEXT; only the options page may list models with caller-supplied
// credentials or a caller-supplied local base URL.

export function isTrustedExtensionSender(sender, extensionId) {
  return Boolean(sender && extensionId && sender.id === extensionId);
}

function extensionPageParts(urlString) {
  const url = new URL(urlString);
  return { protocol: url.protocol, host: url.host, pathname: url.pathname };
}

export function isOptionsPageSender(sender, extensionId, optionsUrl) {
  if (!isTrustedExtensionSender(sender, extensionId) || !sender.url || !optionsUrl) {
    return false;
  }
  try {
    const actual = extensionPageParts(sender.url);
    const expected = extensionPageParts(optionsUrl);
    return (
      actual.protocol === expected.protocol &&
      actual.host === expected.host &&
      actual.pathname === expected.pathname
    );
  } catch {
    return false;
  }
}

export function isExtensionPageSender(sender, extensionId, extensionOrigin) {
  if (!isTrustedExtensionSender(sender, extensionId) || !sender.url || !extensionOrigin) {
    return false;
  }
  try {
    const actual = extensionPageParts(sender.url);
    const expected = extensionPageParts(extensionOrigin);
    return actual.protocol === expected.protocol && actual.host === expected.host;
  } catch {
    return false;
  }
}

export function isContentScriptSender(sender, extensionId) {
  return isTrustedExtensionSender(sender, extensionId) && sender.tab != null && sender.tab.id != null;
}

export function canHandleAmplify(sender, extensionId, extensionOrigin) {
  return (
    isContentScriptSender(sender, extensionId) ||
    isExtensionPageSender(sender, extensionId, extensionOrigin)
  );
}

export function canHandleListModels(sender, extensionId, optionsUrl) {
  return isOptionsPageSender(sender, extensionId, optionsUrl);
}
