import { fileURLToPath } from 'node:url';
import { createPublicKey, sign } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { digest, pack, verifyRelease } from '../desktop/release-format.mjs';

const { values } = parseArgs({ options: {
  key: { type: 'string' }, out: { type: 'string', default: 'dist' },
  activation: { type: 'string', default: 'reload' }, notes: { type: 'string', default: '' },
  'min-node': { type: 'string', default: '22.0.0' }
} });
if (!values.key) throw Error('请使用 --key 指定仓库外的 Ed25519 私钥路径');
const source = new URL('../', import.meta.url);
const keyPath = await realpath(values.key);
if (keyPath.startsWith(await realpath(source) + path.sep)) throw Error('请将私钥保存在仓库外');
const key = await readFile(keyPath);
const publicKey = createPublicKey(key);
if (publicKey.asymmetricKeyType !== 'ed25519') throw Error('需要 Ed25519 密钥');
try {
  const pinned = createPublicKey(await readFile(new URL('release.pub', source)));
  if (!pinned.equals(publicKey)) throw Error('签名密钥与仓库 release.pub 不匹配');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const { version } = JSON.parse(await readFile(new URL('package.json', source)));
const bytes = await pack(fileURLToPath(source));
const manifest = JSON.stringify({ format: 1, version, minNode: values['min-node'], activation: values.activation,
  notes: values.notes, bytes: bytes.length, sha256: digest(bytes) });
const envelope = { manifest, signature: sign(null, Buffer.from(manifest), key).toString('base64') };
verifyRelease(envelope, publicKey);
await mkdir(values.out, { recursive: true });
for (const [name, content] of Object.entries({
  'release.json': JSON.stringify(envelope), 'powertools.json': bytes,
  'release.pub': publicKey.export({ format: 'pem', type: 'spki' })
})) await writeFile(path.join(values.out, name), content);
console.log('已生成 v' + version + ' 发布文件：' + values.out);
