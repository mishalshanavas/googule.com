import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url)));
const sharp = lock.packages['node_modules/sharp'].version;
const directory = 'dist/lambda';

await rm(directory, { recursive: true, force: true });
await mkdir(directory, { recursive: true });
await writeFile(directory + '/package.json', JSON.stringify({ private: true, dependencies: { sharp } }));
execFileSync('npm', [
  'install', '--prefix', directory, '--omit=dev', '--no-audit', '--no-fund',
  '--ignore-scripts', '--os=linux', '--cpu=arm64', '--libc=glibc',
], { stdio: 'inherit' });

const nativeDir = directory + '/node_modules/@img/sharp-linux-arm64/lib/';
const nativeFile = (await readdir(nativeDir)).find((name) => name.endsWith('.node'));
if (!nativeFile) throw new Error('Missing Sharp native module.');
const native = await readFile(nativeDir + nativeFile);
if (native.subarray(0, 4).toString('hex') !== '7f454c46' || native.readUInt16LE(18) !== 183) {
  throw new Error('Sharp native module is not Linux arm64.');
}
await build({
  entryPoints: ['apps/api/lambda.ts'],
  outfile: directory + '/index.cjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  external: ['sharp'],
});
execFileSync('python3', ['-m', 'zipfile', '-c', '../googule-lambda-arm64.zip', 'index.cjs', 'node_modules'], {
  cwd: directory,
  stdio: 'inherit',
});
