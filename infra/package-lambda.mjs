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
// Stable entry order and timestamps keep the same release key for an unchanged Lambda.
execFileSync('python3', ['-c', `
from pathlib import Path
from stat import S_IFREG
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

with ZipFile('../googule-lambda-arm64.zip', 'w') as archive:
    for path in [Path('index.cjs'), *sorted(Path('node_modules').rglob('*'))]:
        if not path.is_file() or path.is_symlink() or path.name == '.package-lock.json':
            continue
        entry = ZipInfo(path.as_posix())
        entry.external_attr = (S_IFREG | 0o644) << 16
        archive.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED)
`], {
  cwd: directory,
  stdio: 'inherit',
});
