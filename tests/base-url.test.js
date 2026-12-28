import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyLocalHostname, normalizeLocalBaseUrl } from '../shared/base-url.js';

const DEFAULT_URL = 'http://localhost:11434';

describe('normalizeLocalBaseUrl', () => {
  it('keeps the default Ollama and LM Studio loopback URLs', () => {
    assert.equal(normalizeLocalBaseUrl('', DEFAULT_URL), 'http://localhost:11434');
    assert.equal(normalizeLocalBaseUrl('http://localhost:11434/', DEFAULT_URL), 'http://localhost:11434');
    assert.equal(normalizeLocalBaseUrl('http://127.0.0.1:1234', 'http://localhost:1234'), 'http://127.0.0.1:1234');
    assert.equal(normalizeLocalBaseUrl('http://[::1]:1234/', 'http://localhost:1234'), 'http://[::1]:1234');
  });

  it('allows https on loopback and preserves a reverse-proxy path', () => {
    assert.equal(
      normalizeLocalBaseUrl('https://localhost:11434/ollama/', DEFAULT_URL),
      'https://localhost:11434/ollama'
    );
  });

  it('normalizes shorthand loopback IPv4 forms the URL parser rewrites', () => {
    assert.equal(normalizeLocalBaseUrl('http://127.1:11434', DEFAULT_URL), 'http://127.0.0.1:11434');
  });

  it('rejects non-http schemes', () => {
    assert.throws(() => normalizeLocalBaseUrl('file:///etc/passwd', DEFAULT_URL), /http:\/\/ or https:\/\//);
    assert.throws(() => normalizeLocalBaseUrl('javascript:alert(1)', DEFAULT_URL), /http:\/\/ or https:\/\//);
  });

  it('rejects credentials in the URL', () => {
    assert.throws(
      () => normalizeLocalBaseUrl('http://user:pass@localhost:11434', DEFAULT_URL),
      /must not include credentials/
    );
  });

  it('rejects non-loopback http and https hosts', () => {
    assert.throws(() => normalizeLocalBaseUrl('http://example.com:11434', DEFAULT_URL), /localhost or a loopback/);
    assert.throws(() => normalizeLocalBaseUrl('https://ollama.example:11434', DEFAULT_URL), /localhost or a loopback/);
    assert.throws(() => normalizeLocalBaseUrl('http://127.0.0.1.nip.io:11434', DEFAULT_URL), /localhost or a loopback/);
  });

  it('rejects private, unspecified, and metadata SSRF targets', () => {
    assert.throws(() => normalizeLocalBaseUrl('http://192.168.1.10:11434', DEFAULT_URL), /private or unspecified/);
    assert.throws(() => normalizeLocalBaseUrl('http://10.0.0.5:11434', DEFAULT_URL), /private or unspecified/);
    assert.throws(() => normalizeLocalBaseUrl('http://172.16.0.8:11434', DEFAULT_URL), /private or unspecified/);
    assert.throws(() => normalizeLocalBaseUrl('http://0.0.0.0:11434', DEFAULT_URL), /private or unspecified/);
    assert.throws(() => normalizeLocalBaseUrl('http://169.254.169.254/', DEFAULT_URL), /metadata/);
    assert.throws(() => normalizeLocalBaseUrl('http://[::ffff:169.254.169.254]/', DEFAULT_URL), /metadata/);
    assert.throws(() => normalizeLocalBaseUrl('http://metadata.google.internal/', DEFAULT_URL), /metadata/);
  });
});

describe('classifyLocalHostname', () => {
  it('treats localhost and loopback literals as loopback', () => {
    assert.equal(classifyLocalHostname('localhost'), 'loopback');
    assert.equal(classifyLocalHostname('127.0.0.1'), 'loopback');
    assert.equal(classifyLocalHostname('[::1]'), 'loopback');
    assert.equal(classifyLocalHostname('[::ffff:7f00:1]'), 'loopback');
  });
});
