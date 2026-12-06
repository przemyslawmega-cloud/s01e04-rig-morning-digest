import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readNight } from '../src/digest/read-night.js';

const night = '2026-10-28';
const valid = {
  at: '2026-10-28T23:00:02+01:00',
  job: 'job',
  status: 'ok',
  owner: 'rook',
};

describe('readNight', () => {
  let runsDir: string;

  beforeEach(() => {
    runsDir = mkdtempSync(join(tmpdir(), 'rig-digest-reader-'));
  });

  afterEach(() => {
    rmSync(runsDir, { recursive: true, force: true });
  });

  function writeLines(entries: unknown[]) {
    writeFileSync(join(runsDir, `${night}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join('\n'));
  }

  it('reads the real night without changing its fixture', () => {
    const fixtureDir = fileURLToPath(new URL('../runs/', import.meta.url));
    const fixture = join(fixtureDir, `${night}.jsonl`);
    const before = readFileSync(fixture);
    const result = readNight(fixtureDir, night);

    expect(result).not.toBeNull();
    expect(result?.malformedLines).toBe(1);
    expect(result?.counts).toEqual({ ok: 10, retry: 4, fail: 1 });
    expect(result?.rows).toEqual([
      {
        job: 'digest/render', owner: null, runs: 1, retries: 0, lastStatus: 'ok',
        lastError: null, hasFail: false,
        firstAt: '2026-10-29T05:41:09+01:00', lastAt: '2026-10-29T05:41:09+01:00',
      },
      {
        job: 'fixtures/refresh', owner: 'rook', runs: 4, retries: 3, lastStatus: 'ok',
        lastError: 'upstream 503', hasFail: false,
        firstAt: '2026-10-29T01:30:00+01:00', lastAt: '2026-10-29T01:37:00+01:00',
      },
      {
        job: 'lane/sync', owner: 'rook', runs: 8, retries: 1, lastStatus: 'ok',
        lastError: 'lock held', hasFail: false,
        firstAt: '2026-10-28T23:00:06+01:00', lastAt: '2026-10-29T05:00:04+01:00',
      },
      {
        job: 'notes/backup', owner: 'lane-07', runs: 1, retries: 0, lastStatus: 'fail',
        lastError: 'quota exceeded', hasFail: true,
        firstAt: '2026-10-29T04:00:01+01:00', lastAt: '2026-10-29T04:00:01+01:00',
      },
      {
        job: 'rig/rotate-logs', owner: 'lane-07', runs: 1, retries: 0, lastStatus: 'ok',
        lastError: null, hasFail: false,
        firstAt: '2026-10-28T23:00:02+01:00', lastAt: '2026-10-28T23:00:02+01:00',
      },
    ]);
    expect(readFileSync(fixture)).toEqual(before);
  });

  it.each(['', '../2026-10-28', '/2026-10-28', '2026-10-28/extra', '2026-10-28\\extra',
    '2026-10-28.jsonl', '2026-1-28', '2026-10-28\n', '2026-10-28\0'])('rejects unsafe or malformed night %j', (name) => {
    // A non-directory base would throw if validation allowed a filesystem read.
    const notDirectory = join(runsDir, 'file');
    writeFileSync(notDirectory, '');
    expect(readNight(notDirectory, name)).toBeNull();
  });

  it('returns null for a missing file or missing runs directory', () => {
    expect(readNight(runsDir, night)).toBeNull();
    expect(readNight(join(runsDir, 'missing'), night)).toBeNull();
  });

  it('propagates filesystem errors other than ENOENT', () => {
    mkdirSync(join(runsDir, `${night}.jsonl`));
    expect(() => readNight(runsDir, night)).toThrow();
    const notDirectory = join(runsDir, 'file');
    writeFileSync(notDirectory, '');
    expect(() => readNight(notDirectory, night)).toThrow();
  });

  it.each(['', '\n \t\r\n\n'])('distinguishes empty/blank-only content %j from missing', (content) => {
    writeFileSync(join(runsDir, `${night}.jsonl`), content);
    expect(readNight(runsDir, night)).toEqual({
      night, rows: [], malformedLines: 0, counts: { ok: 0, retry: 0, fail: 0 },
    });
  });

  it('counts malformed-only content without turning it into a missing night', () => {
    writeFileSync(join(runsDir, `${night}.jsonl`), 'not json\n \r\nnull\n[]\n{"job":\n');
    expect(readNight(runsDir, night)).toEqual({
      night, rows: [], malformedLines: 4, counts: { ok: 0, retry: 0, fail: 0 },
    });
  });

  it('continues after broken JSON, ignores CRLF blanks, and does not partially apply invalid entries', () => {
    writeFileSync(join(runsDir, `${night}.jsonl`), [
      JSON.stringify({ ...valid, status: 'fail', error: 'keep me' }),
      'broken json',
      ' \t',
      JSON.stringify({ ...valid, owner: 'must not apply', status: 'retry', error: null }),
      JSON.stringify({ ...valid, owner: null }),
      '',
    ].join('\r\n'));
    expect(readNight(runsDir, night)).toEqual({
      night, malformedLines: 2, counts: { ok: 1, retry: 0, fail: 1 },
      rows: [{
        job: valid.job, owner: null, runs: 2, retries: 0, lastStatus: 'ok',
        lastError: 'keep me', hasFail: true, firstAt: valid.at, lastAt: valid.at,
      }],
    });
  });

  it('rejects invalid fields atomically and still reads valid entries after bad lines', () => {
    const { at, job, status, owner } = valid;
    const invalid: unknown[] = [
      null, [], 4, true, 'text', {},
      { at, status, owner }, { at, job, owner }, { at, job, status }, { job, status, owner },
      ...['', null, 3, {}, []].map((job) => ({ ...valid, job })),
      ...['OK', 'pending', 'toString', '__proto__', null, 0].map((status) => ({ ...valid, status })),
      ...[0, false, {}, []].map((owner) => ({ ...valid, owner })),
      ...[null, 1, false, {}, []].map((error) => ({ ...valid, error })),
    ];
    writeLines([...invalid, { ...valid, owner: null, extra: 'ignored' }]);
    const result = readNight(runsDir, night);
    expect(result?.malformedLines).toBe(invalid.length);
    expect(result?.counts).toEqual({ ok: 1, retry: 0, fail: 0 });
    expect(result?.rows).toHaveLength(1);
    expect(result?.rows[0]).toMatchObject({ owner: null, runs: 1, lastError: null });
  });

  it.each([
    null, 123, '', 'yesterday', '2026-10-28', '2026-10-28T23:00:02',
    '2026-02-29T00:00:00Z', '2026-02-30T00:00:00Z', '1900-02-29T00:00:00Z',
    '2026-04-31T00:00:00Z', '2026-00-01T00:00:00Z', '2026-13-01T00:00:00Z',
    '2026-10-00T00:00:00Z', '2026-10-28T25:00:00Z', '2026-10-28T23:60:00Z',
    '2026-10-28T23:00:60Z', '2026-10-28T23:00:00+24:00', '2026-10-28T23:00:00+01:60',
    '2026-10-28T23:00:00Z trailing', ' 2026-10-28T23:00:00Z', '2026-10-28T23:00:00Z\n',
  ])('rejects invalid timestamp %j', (at) => {
    writeLines([{ ...valid, at }]);
    expect(readNight(runsDir, night)).toEqual({
      night, rows: [], malformedLines: 1, counts: { ok: 0, retry: 0, fail: 0 },
    });
  });

  it.each([
    '2024-02-29T00:00:00Z', '2000-02-29T00:00:00Z', '2026-10-28T12:30:01.123456-05:30',
    '2026-10-28T12:30:01+05:45', '2026-10-28T12:30Z', '2026-10-28T12:30:01+0130',
    '2026-10-28T12:30:01+01',
  ])('preserves valid timestamp %j verbatim', (at) => {
    writeLines([{ ...valid, at }]);
    expect(readNight(runsDir, night)?.rows[0]).toMatchObject({ firstAt: at, lastAt: at });
  });

  it('aggregates in file order, retains the latest supplied error, and remembers failures after recovery', () => {
    const firstAt = '2026-10-29T05:00:00+05:45';
    const lastAt = '2026-10-28T01:00:00.123-04:00';
    writeLines([
      { ...valid, at: firstAt, status: 'fail', error: 'first failure' },
      { ...valid, status: 'retry', error: 'latest failure', owner: 'new owner' },
      { ...valid, at: lastAt, owner: null },
    ]);
    const result = readNight(runsDir, night);
    expect(result).toEqual({
      night, malformedLines: 0, counts: { ok: 1, retry: 1, fail: 1 },
      rows: [{
        job: 'job', owner: null, runs: 3, retries: 1, lastStatus: 'ok',
        lastError: 'latest failure', hasFail: true, firstAt, lastAt,
      }],
    });
  });

  it('retains even an explicitly supplied empty error string', () => {
    writeLines([
      { ...valid, error: 'old' }, { ...valid, error: '' }, { ...valid },
    ]);
    expect(readNight(runsDir, night)?.rows[0].lastError).toBe('');
  });

  it('sorts jobs by code units, counts entries rather than final statuses, and returns fresh results', () => {
    const jobs = ['é', 'a', 'Z', '__proto__', 'constructor', 'A'];
    writeLines([
      ...jobs.map((job) => ({ ...valid, job, status: 'retry' })),
      ...jobs.map((job) => ({ ...valid, job })),
    ]);
    const result = readNight(runsDir, night);
    expect(result?.rows.map((row) => row.job)).toEqual(['A', 'Z', '__proto__', 'a', 'constructor', 'é']);
    expect(result?.counts).toEqual({ ok: 6, retry: 6, fail: 0 });
    expect(result?.rows.every((row) => row.runs === 2 && row.retries === 1 && row.lastStatus === 'ok')).toBe(true);
    expect(result?.rows.reduce((sum, row) => sum + row.runs, 0)).toBe(12);
    expect(readNight(runsDir, night)).toEqual(result);
    writeLines([valid]);
    expect(readNight(runsDir, night)?.rows).toHaveLength(1);
    expect(result?.rows).toHaveLength(6);
  });
});
