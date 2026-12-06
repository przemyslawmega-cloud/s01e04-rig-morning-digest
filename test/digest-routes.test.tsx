import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { DigestNight } from '../src/digest/types.js';

const night = '2026-10-28';
const firstAt = '2026-10-28T23:00:00+05:30';
const lastAt = '2026-10-28T21:00:00-04:00';

function entry(job: string, status: string, owner: string | null, at = firstAt, error?: string) {
  return JSON.stringify({ at, job, status, owner, ...(error === undefined ? {} : { error }) });
}

// Deliberately not job-sorted. Timestamp offsets must survive both representations.
const log = [
  entry('zulu-retries', 'retry', 'zoe'),
  entry('charlie-two-retries', 'retry', 'chen'),
  entry('bravo-recovered', 'fail', 'old-owner', firstAt, 'upstream unavailable'),
  entry('alpha-quiet', 'ok', null),
  entry('zulu-retries', 'retry', 'zoe'),
  entry('charlie-two-retries', 'retry', 'chen'),
  entry('zulu-retries', 'retry', 'zoe'),
  entry('bravo-recovered', 'ok', 'bea', lastAt),
  entry('charlie-two-retries', 'ok', 'chen', lastAt),
  entry('zulu-retries', 'ok', 'zoe', lastAt),
].join('\n') + '\n';

const expected: DigestNight = {
  night,
  rows: [
    {
      job: 'alpha-quiet', owner: null, runs: 1, retries: 0, lastStatus: 'ok',
      lastError: null, hasFail: false, firstAt, lastAt: firstAt,
    },
    {
      job: 'bravo-recovered', owner: 'bea', runs: 2, retries: 0, lastStatus: 'ok',
      lastError: 'upstream unavailable', hasFail: true, firstAt, lastAt,
    },
    {
      job: 'charlie-two-retries', owner: 'chen', runs: 3, retries: 2, lastStatus: 'ok',
      lastError: null, hasFail: false, firstAt, lastAt,
    },
    {
      job: 'zulu-retries', owner: 'zoe', runs: 4, retries: 3, lastStatus: 'ok',
      lastError: null, hasFail: false, firstAt, lastAt,
    },
  ],
  malformedLines: 0,
  counts: { ok: 4, retry: 5, fail: 1 },
};

function text(html: string) {
  return html.replace(/<[^>]*>/g, ' ')
    .replace(/&mdash;|&#8212;|&#x2014;/gi, '—')
    .replace(/\s+/g, ' ').trim();
}

function tableRows(html: string) {
  return [...html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr\s*>/gi)]
    .map(([row]) => ({
      html: row,
      cells: [...row.matchAll(/<(td|th)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)]
        // Row headers are data; column-only header rows are excluded below.
        .filter(([, tag, attributes]) => tag.toLowerCase() === 'td'
          || /\bscope\s*=\s*(?:"row"|'row'|row(?=[\s>]|$))/i.test(attributes))
        .map(([, , , cell]) => text(cell)),
    }))
    .filter((row) => row.cells.length > 0);
}

const warnClass = /\bclass\s*=\s*["'][^"']*\bwarn\b[^"']*["']/i;

describe('digest routes', () => {
  let runsDir: string;

  beforeEach(() => {
    runsDir = mkdtempSync(join(tmpdir(), 'rig-digest-routes-'));
  });

  afterEach(() => {
    rmSync(runsDir, { recursive: true, force: true });
  });

  function app() {
    return createApp({
      adapter: 'shim', installed: '2026-10-29T14:06:00+01:00', beatEverySeconds: 60,
      runsDir,
    });
  }

  function writeNight(contents: string) {
    writeFileSync(join(runsDir, `${night}.jsonl`), contents);
  }

  it('returns the full aggregated night as JSON with original timestamp offsets', async () => {
    writeNight(log);

    const response = await app().request(`/api/digest/${night}`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/application\/json/i);
    expect(await response.json()).toEqual(expected);
  });

  it('renders all job fields, placeholders, and the same stable job order as JSON', async () => {
    writeNight(log);
    const instance = app();
    const response = await instance.request(`/digest/${night}`);
    const jsonResponse = await instance.request(`/api/digest/${night}`);

    expect(response.status).toBe(200);
    expect(jsonResponse.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/text\/html/i);
    const html = await response.text();
    const json: DigestNight = await jsonResponse.json();
    const rows = tableRows(html);
    expect(html.match(/<table\b/gi)).toHaveLength(1);
    expect(rows).toHaveLength(expected.rows.length);
    expect(json.rows.map((row) => row.job)).toEqual(expected.rows.map((row) => row.job));
    expect(rows.map((row) => row.cells.find((cell) => json.rows.some((job) => job.job === cell))))
      .toEqual(json.rows.map((row) => row.job));

    for (const job of expected.rows) {
      const row = rows.find((row) => row.cells.includes(job.job));
      expect(row, `table row for ${job.job}`).toBeDefined();
      expect(row!.cells).toEqual([
        job.job, job.owner ?? '—', String(job.runs), String(job.retries),
        // A recovered status can include an explanation of the failure history.
        expect.stringMatching(new RegExp(`^${job.lastStatus}\\b`)),
        job.lastError ?? '—', job.firstAt, job.lastAt,
      ]);
    }

    const quiet = rows.find((row) => row.cells.includes('alpha-quiet'))!;
    expect(quiet.cells.filter((cell) => cell === '—')).toHaveLength(2);
  });

  it('marks failure history and at least three retries, even after recovery', async () => {
    writeNight(log);
    const response = await app().request(`/digest/${night}`);

    expect(response.status).toBe(200);
    const rows = tableRows(await response.text());
    for (const job of expected.rows) {
      const row = rows.find((row) => row.cells.includes(job.job));
      expect(row, `table row for ${job.job}`).toBeDefined();
      expect(warnClass.test(row!.html), `warning for ${job.job}`)
        .toBe(job.hasFail || job.retries >= 3);
    }
  });

  it('returns 404 for a missing night in both representations', async () => {
    const instance = app();
    const page = await instance.request(`/digest/${night}`);
    const json = await instance.request(`/api/digest/${night}`);

    expect(page.status).toBe(404);
    expect(json.status).toBe(404);
    expect(json.headers.get('content-type')).toMatch(/application\/json/i);
    expect(await json.json()).toEqual({ error: 'night not found' });
  });

  it.each(['', '\n  \n\t\n'])('serves an empty or blank-only night (%j)', async (contents) => {
    writeNight(contents);
    const instance = app();
    const page = await instance.request(`/digest/${night}`);
    const json = await instance.request(`/api/digest/${night}`);

    expect(page.status).toBe(200);
    expect(json.status).toBe(200);
    const html = await page.text();
    expect(text(html)).toMatch(/nothing ran/i);
    expect(await json.json()).toEqual({
      night, rows: [], malformedLines: 0, counts: { ok: 0, retry: 0, fail: 0 },
    });
  });

  it('keeps valid rows and exposes the malformed-line count in HTML and JSON', async () => {
    writeNight(`${log}not json\n\n${entry('invalid-status', 'unknown', 'owner')}\n`);
    const instance = app();
    const page = await instance.request(`/digest/${night}`);
    const json = await instance.request(`/api/digest/${night}`);

    expect(page.status).toBe(200);
    expect(json.status).toBe(200);
    const html = await page.text();
    expect(await json.json()).toEqual({ ...expected, malformedLines: 2 });
    expect(tableRows(html).map((row) => row.cells.find((cell) => expected.rows.some((job) => job.job === cell))))
      .toEqual(expected.rows.map((row) => row.job));
    // Accept either label/value order and explanatory prose, not one exact heading.
    expect(text(html)).toMatch(/(?:\b2\b[^.]{0,80}(?:malformed|bad|invalid|rejected)|(?:malformed|bad|invalid|rejected)[^.]{0,80}\b2\b)/i);
  });

  it('treats a malformed-only file as a present night, not a missing one', async () => {
    writeNight('not json\n');
    const instance = app();
    const page = await instance.request(`/digest/${night}`);
    const json = await instance.request(`/api/digest/${night}`);

    expect(page.status).toBe(200);
    expect(json.status).toBe(200);
    expect(await json.json()).toEqual({
      night, rows: [], malformedLines: 1, counts: { ok: 0, retry: 0, fail: 0 },
    });
  });
});
