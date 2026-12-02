import os from 'node:os';
import {readFile, statfs} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

function cpuTimes() {
  return os.cpus().reduce((result, {times}) => {
    result.idle += times.idle;
    result.total += Object.values(times).reduce((sum, value) => sum + value, 0);
    return result;
  }, {idle: 0, total: 0});
}

export function cpuUsage(before, after) {
  const elapsed = after.total - before.total;
  if (elapsed <= 0) return null;
  return Math.max(0, Math.min(100, 100 * (1 - (after.idle - before.idle) / elapsed)));
}

export function capacity(total, available) {
  if (!Number.isFinite(available) || !Number.isFinite(total) || total < 0) return null;
  const used = Math.max(0, Math.min(total, total - available));
  return {total, used, percent: total ? used / total * 100 : null};
}

export function linuxMemory(contents) {
  const entries = Object.fromEntries([...contents.matchAll(/^(\w+):\s+(\d+) kB$/gm)]
    .map(([, key, value]) => [key, Number(value) * 1024]));
  return {
    memory: capacity(entries.MemTotal, entries.MemAvailable),
    swap: capacity(entries.SwapTotal, entries.SwapFree)
  };
}

async function snapshot(dir) {
  const before = cpuTimes();
  const [memory, disk] = await Promise.all([
    process.platform === 'linux'
      ? readFile('/proc/meminfo', 'utf8').then(linuxMemory).catch(() => ({memory: null, swap: null}))
      : {memory: capacity(os.totalmem(), os.freemem()), swap: null},
    statfs(dir).then(fs => capacity(fs.blocks * fs.bsize, fs.bfree * fs.bsize)).catch(() => null),
    delay(300)
  ]);
  return {sampledAt: Date.now(), cpu: cpuUsage(before, cpuTimes()), cores: os.cpus().length,
    uptime: Math.floor(os.uptime()), ...memory, disk};
}

// Coalesce multiple windows and avoid sampling an idle desktop.
export function metricsReader(dir) {
  let reading, sampled = 0;
  return () => {
    if (!reading || Date.now() - sampled > 2000) {
      sampled = Date.now();
      reading = snapshot(dir).catch(error => { reading = null; throw error; });
    }
    return reading;
  };
}
