/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { codeChallenge, randomString, base64url } from '../src/spotify/pkce';

describe('PKCE', () => {
  it('liczy code_challenge = base64url(SHA-256(verifier))', async () => {
    for (const v of ['dBjftJeZ4CVP-mJ92ZtR8qN7m3eRqIEHqsDnm8ZE6Fk', randomString(43), randomString(128)]) {
      expect(await codeChallenge(v)).toBe(createHash('sha256').update(v).digest('base64url'));
    }
  });
  it('generuje weryfikator z dozwolonych znaków', () => {
    const v = randomString(64);
    expect(v).toHaveLength(64);
    expect(/^[A-Za-z0-9\-._~]+$/.test(v)).toBe(true);
  });
  it('base64url bez dopełnienia', () => {
    expect(base64url(new Uint8Array([255, 255, 255, 255]))).toBe('_____w');
  });
});
