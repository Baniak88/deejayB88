/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Regresja: w aplikacji Android (Capacitor) <input type=file> bez atrybutu accept
// powoduje NullPointerException w BridgeWebChromeClient.showFilePicker i zamknięcie aplikacji.
describe('pola wyboru pliku', () => {
  it('każde <input type=file> ma atrybut accept', () => {
    const dir = join(__dirname, '..', 'src');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(d, e.name));
        else if (e.name.endsWith('.ts')) files.push(join(d, e.name));
      }
    };
    walk(dir);
    for (const f of files) {
      for (const line of readFileSync(f, 'utf8').split('\n')) {
        if (line.includes("type: 'file'")) expect(line, f).toMatch(/accept:/);
      }
    }
  });
});
