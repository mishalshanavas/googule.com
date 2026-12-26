import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '@tailwindcss/node';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const input = join(root, 'app/dashboard.css');
const output = join(root, 'app/dashboard.built.css');

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, files);
    else if (/\.(tsx|ts|jsx|js)$/.test(name)) files.push(path);
  }
  return files;
}

const candidates = new Set();
for (const file of [...walk(join(root, 'app')), ...walk(join(root, 'components'))]) {
  const source = readFileSync(file, 'utf8');
  for (const raw of source.split(/\s+/)) {
    for (const piece of raw.split(/["'`]/)) {
      const token = piece.replace(/^[^A-Za-z0-9@!._[-]+/, '').replace(/[^A-Za-z0-9_\])%]+$/, '');
      if (token) candidates.add(token);
    }
  }
}

const compiler = await compile(readFileSync(input, 'utf8'), {
  base: root,
  onDependency() {},
});
writeFileSync(output, compiler.build([...candidates]));
console.log('Wrote', output, 'with', candidates.size, 'candidates');
