// Stand-alone Windows background supervisor. Keeps launcher.mjs alive across self-update restarts
// without requiring admin privileges or a visible console window.
import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const MAX_LOG_BYTES = 5 * 1024 * 1024;

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function readPidState(pidFile) {
  try {
    return JSON.parse(readFileSync(pidFile, 'utf8'));
  } catch {
    return null;
  }
}

function writePidState(pidFile, state) {
  const tmp = pidFile + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(state));
  renameSync(tmp, pidFile);
}

function removeFileQuietly(file) {
  try { unlinkSync(file); } catch {}
}

function rotateLogIfNeeded(logPath) {
  try {
    if (statSync(logPath).size >= MAX_LOG_BYTES) {
      const backup = logPath + '.1';
      removeFileQuietly(backup);
      renameSync(logPath, backup);
    }
  } catch {}
}

function openLogFd(logPath) {
  mkdirSync(path.dirname(logPath), { recursive: true });
  rotateLogIfNeeded(logPath);
  return openSync(logPath, 'a');
}

function sameFile(a, b) {
  try {
    const left = realpathSync(a);
    const right = realpathSync(b);
    return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
  } catch {
    return false;
  }
}

async function acquireSupervisorLock(lockFile) {
  mkdirSync(path.dirname(lockFile), { recursive: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(lockFile, 'wx');
      try {
        writeFileSync(fd, JSON.stringify({ supervisorPid: process.pid, startedAt: Date.now() }));
      } finally {
        closeSync(fd);
      }
      return true;
    } catch (err) {
      if (err?.code !== 'EEXIST') return false;
      let owner = readPidState(lockFile);
      if (!owner) {
        try {
          if (Date.now() - statSync(lockFile).mtimeMs < 2000) {
            await delay(60);
            owner = readPidState(lockFile);
          }
        } catch {}
      }
      if (owner && owner.supervisorPid !== process.pid && isProcessAlive(owner.supervisorPid)) {
        return false;
      }
      removeFileQuietly(lockFile);
    }
  }
  return false;
}

export async function runSupervisor({
  root = path.dirname(fileURLToPath(import.meta.url)),
  launcherPath = path.join(root, 'launcher.mjs'),
  logPath = path.join(root, 'logs', 'agent.log'),
  pidFile = path.join(root, 'supervisor.pid'),
  lockFile = path.join(root, 'supervisor.lock'),
  stopFile = path.join(root, 'stop.signal'),
  nodePath = process.execPath,
  daemonArgs = process.argv.slice(2)
} = {}) {
  const existing = readPidState(pidFile);
  if (existing && existing.supervisorPid !== process.pid && isProcessAlive(existing.supervisorPid)) {
    return;
  }
  if (!(await acquireSupervisorLock(lockFile))) {
    return;
  }
  writePidState(pidFile, {
    supervisorPid: process.pid,
    childPid: null,
    startedAt: Date.now()
  });

  let stopping = false;
  let activeChild = null;
  let backoffMs = 1000;

  const requestStop = () => {
    stopping = true;
    if (activeChild && activeChild.exitCode === null) {
      try { activeChild.kill('SIGTERM'); } catch {}
    }
  };
  process.once('SIGINT', requestStop);
  process.once('SIGTERM', requestStop);

  const stopWatcher = setInterval(() => {
    if (existsSync(stopFile)) requestStop();
  }, 300);
  stopWatcher.unref();

  try {
    while (!stopping && !existsSync(stopFile)) {
      const logFd = openLogFd(logPath);
      const startedAt = Date.now();
      let exitCode = null;
      try {
        const child = spawn(nodePath, [launcherPath, ...daemonArgs], {
          cwd: root,
          stdio: ['ignore', logFd, logFd],
          windowsHide: true
        });
        activeChild = child;
        writePidState(pidFile, {
          supervisorPid: process.pid,
          childPid: child.pid ?? null,
          startedAt
        });
        exitCode = await new Promise(resolve => {
          child.once('exit', code => resolve(code));
          child.once('error', () => resolve(1));
        });
      } finally {
        activeChild = null;
        try { closeSync(logFd); } catch {}
      }

      if (stopping || existsSync(stopFile)) break;

      const ranMs = Date.now() - startedAt;
      if (exitCode === 0) {
        // Clean exit (e.g. updates.mjs reload restart): respawn promptly.
        backoffMs = 1000;
        await delay(300);
      } else {
        if (ranMs >= 30000) backoffMs = 1000;
        await delay(backoffMs);
        backoffMs = Math.min(backoffMs * 2, 15000);
      }
    }
  } finally {
    clearInterval(stopWatcher);
    process.removeListener('SIGINT', requestStop);
    process.removeListener('SIGTERM', requestStop);
    const current = readPidState(pidFile);
    if (current?.supervisorPid === process.pid) removeFileQuietly(pidFile);
    const lockOwner = readPidState(lockFile);
    if (lockOwner?.supervisorPid === process.pid) removeFileQuietly(lockFile);
  }
}

if (process.argv[1] && sameFile(process.argv[1], fileURLToPath(import.meta.url))) {
  await runSupervisor();
}
