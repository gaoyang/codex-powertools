import { execFile } from 'node:child_process';
import { createHash, verify } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function readGitCommit(source) {
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: source, timeout: 2000 });
    const hash = stdout.trim();
    if (!/^[a-f0-9]{4,40}$/i.test(hash)) return null;
    try {
      const status = await execFileAsync('git', ['status', '--porcelain'], { cwd: source, timeout: 2000 });
      return status.stdout.trim() ? hash + '-dirty' : hash;
    } catch {
      return hash;
    }
  } catch {
    return null;
  }
}

export async function readBuildInfo(baseDir) {
  const pkg = JSON.parse(await readFile(path.join(baseDir, 'package.json'), 'utf8'));
  try {
    const info = JSON.parse(await readFile(path.join(baseDir, 'desktop/build-info.json'), 'utf8'));
    if (typeof info?.commit === 'string' && info.commit) return { version: pkg.version, commit: info.commit };
  } catch {}
  return { version: pkg.version, commit: await readGitCommit(baseDir) };
}

export const maxBytes = 16 * 1024 * 1024;
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export function versionParts(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(version)) throw Error('版本号无效');
  return version.split('.').map(Number);
}
export function newer(a, b) {
  const right = versionParts(b);
  return (versionParts(a).map((n, i) => n - right[i]).find(Boolean) ?? 0) > 0;
}
export function verifyRelease(envelope, key, nodeVersion = process.versions.node) {
  const { manifest, signature } = envelope;
  if (typeof manifest !== 'string' || !verify(null, Buffer.from(manifest), key, Buffer.from(signature, 'base64'))) throw Error('发布签名校验失败');
  const release = JSON.parse(manifest);
  versionParts(release.version);
  if (release.format !== 1 || !['reload', 'restart'].includes(release.activation)
    || typeof release.notes !== 'string' || !/^[a-f0-9]{64}$/.test(release.sha256)
    || !Number.isSafeInteger(release.bytes) || release.bytes < 1 || release.bytes > maxBytes) throw Error('发布清单无效');
  if (newer(release.minNode, nodeVersion)) throw Error('需要 Node.js ' + release.minNode + ' 或更高版本');
  return release;
}
export async function pack(source) {
  const pkgRaw = await readFile(path.join(source, 'package.json'), 'utf8');
  const files = { 'package.json': pkgRaw };
  async function walk(dir) {
    for (const item of await readdir(path.join(source, dir), { withFileTypes: true })) {
      const name = dir + '/' + item.name;
      if (item.isDirectory()) await walk(name);
      else if (item.isFile()) files[name] = await readFile(path.join(source, name), 'utf8');
      else throw Error('不支持的发布文件：' + name);
    }
  }
  await walk('desktop');
  const commit = await readGitCommit(source);
  if (commit) files['desktop/build-info.json'] = JSON.stringify({ version: JSON.parse(pkgRaw).version, commit });
  return Buffer.from(JSON.stringify(files));
}
export async function stage(root, bytes, release) {
  versionParts(release.version);
  if (bytes.length !== release.bytes || digest(bytes) !== release.sha256) throw Error('更新包校验失败');
  const files = JSON.parse(bytes);
  if (JSON.parse(files['package.json']).version !== release.version || typeof files['desktop/managed.mjs'] !== 'string') throw Error('更新包内容不完整');
  const versions = path.join(root, 'versions');
  await mkdir(versions, { recursive: true });
  const dir = await mkdtemp(path.join(versions, release.version + '-'));
  try {
    for (const [name, contents] of Object.entries(files)) {
      if (name !== 'package.json' && (!/^desktop\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*$/.test(name))) throw Error('更新包路径无效');
      const file = path.join(dir, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, contents, { flag: 'wx' });
    }
    return path.basename(dir);
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}
