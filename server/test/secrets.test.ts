import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const script = path.resolve(__dirname, '../../scripts/check-secrets.mjs');
const run = (content: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-secrets-'));
  fs.writeFileSync(path.join(dir, 'index.js'), content);
  return spawnSync(process.execPath, [script, dir], { encoding: 'utf8' }).status;
};

describe('scripts/check-secrets.mjs', () => {
  it('acepta los textos de ejemplo de la interfaz', () => {
    expect(run('placeholder:"sk-ant-…" o "sk-…" o "AIza…"; prefijo sk-ant-')).toBe(0);
  });
  it.each([
    ['Anthropic', 'sk-ant-api03-' + 'a'.repeat(40)],
    ['OpenAI', 'sk-proj-' + 'B'.repeat(40)],
    ['Google', 'AIza' + 'C'.repeat(35)],
  ])('detecta una clave de %s', (_n, key) => {
    expect(run(`const k="${key}";`)).toBe(1);
  });
});
