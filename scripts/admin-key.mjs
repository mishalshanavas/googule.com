import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const production = process.argv.includes('--production');
const keyPath = production ? '.local-profile/production-admin-key.txt' : '.local-profile/admin-key.txt';
const envPath = production ? '.env.admin.production' : '.env.admin.local';
mkdirSync('.local-profile', { recursive: true, mode: 0o700 });
if (existsSync(keyPath) || existsSync(envPath)) {
  console.error('Key files already exist. Move both files before rotating the key.', keyPath, envPath);
  process.exit(1);
}
const key = randomBytes(32).toString('base64url');
const hash = createHash('sha256').update(key).digest('hex');
writeFileSync(keyPath, key + '\n', { flag: 'wx', mode: 0o600 });
writeFileSync(envPath, 'ADMIN_TOKEN_HASH=' + hash + '\n', { flag: 'wx', mode: 0o600 });
console.log('Sign-in key saved to', keyPath, 'and server configuration saved to', envPath);
