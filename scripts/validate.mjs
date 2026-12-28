import { spawn } from 'node:child_process';
import { once } from 'node:events';

// Keep both diagnostics, even if one check fails first.
const results = await Promise.all(['check', 'test'].map(async task => {
  const child = spawn(process.execPath, [process.env.npm_execpath, 'run', task], { stdio: 'inherit' });
  const [code] = await once(child, 'exit');
  return code;
}));
if (results.some(code => code !== 0)) process.exitCode = 1;
