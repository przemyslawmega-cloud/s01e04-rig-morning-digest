import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DigestRow, DigestStatus, ReadNight } from './types.js';

type Entry = {
  at: string;
  job: string;
  status: DigestStatus;
  owner: string | null;
  error?: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|([+-])(\d{2})(?::?(\d{2}))?)$/.exec(value);
  if (!parts) return false;

  const [, year, month, day, hour, minute, second, , offsetHour, offsetMinute] = parts;
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const leapYear = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  // Check calendar components directly: Date.parse normalizes dates such as February 30.
  return m >= 1 && m <= 12 && d >= 1 && d <= days[m - 1]
    && Number(hour) <= 23 && Number(minute) <= 59 && Number(second ?? 0) <= 59
    && Number(offsetHour ?? 0) <= 23 && Number(offsetMinute ?? 0) <= 59;
}

function parseEntry(line: string): Entry | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(value)
    || typeof value.job !== 'string' || value.job.length === 0
    || !isTimestamp(value.at)
    || (value.status !== 'ok' && value.status !== 'retry' && value.status !== 'fail')
    || (typeof value.owner !== 'string' && value.owner !== null)
    || ('error' in value && typeof value.error !== 'string')) {
    return null;
  }
  return {
    at: value.at,
    job: value.job,
    status: value.status,
    owner: value.owner,
    ...(typeof value.error === 'string' ? { error: value.error } : {}),
  };
}

export const readNight: ReadNight = (runsDir, night) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(night)) return null;

  let text: string;
  try {
    text = readFileSync(join(runsDir, `${night}.jsonl`), 'utf8');
  } catch (error) {
    if (isObject(error) && error.code === 'ENOENT') return null;
    throw error;
  }

  const jobs = new Map<string, DigestRow>();
  const counts = { ok: 0, retry: 0, fail: 0 };
  let malformedLines = 0;

  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const entry = parseEntry(line);
    if (!entry) {
      malformedLines += 1;
      continue;
    }

    counts[entry.status] += 1;
    const row = jobs.get(entry.job);
    if (row) {
      row.owner = entry.owner;
      row.runs += 1;
      row.retries += Number(entry.status === 'retry');
      row.lastStatus = entry.status;
      if (entry.error !== undefined) row.lastError = entry.error;
      row.hasFail ||= entry.status === 'fail';
      row.lastAt = entry.at;
    } else {
      jobs.set(entry.job, {
        job: entry.job,
        owner: entry.owner,
        runs: 1,
        retries: Number(entry.status === 'retry'),
        lastStatus: entry.status,
        lastError: entry.error ?? null,
        hasFail: entry.status === 'fail',
        firstAt: entry.at,
        lastAt: entry.at,
      });
    }
  }

  const rows = [...jobs.values()].sort((a, b) => a.job < b.job ? -1 : a.job > b.job ? 1 : 0);
  return { night, rows, malformedLines, counts };
};
