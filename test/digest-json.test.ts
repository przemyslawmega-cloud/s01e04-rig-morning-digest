import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RigConfig } from '../src/config.js';
import { registerDigestJson } from '../src/digest/json-routes.js';
import type { DigestNight, ReadNight } from '../src/digest/types.js';

const { readNight } = vi.hoisted(() => ({ readNight: vi.fn<ReadNight>() }));
vi.mock('../src/digest/read-night.js', () => ({ readNight }));

const config: RigConfig = {
  adapter: 'shim',
  installed: '2026-10-29T14:06:00+01:00',
  beatEverySeconds: 60,
  runsDir: '/unused/mock-runs',
};

function createApp() {
  const app = new Hono();
  registerDigestJson(app, config);
  return app;
}

describe('digest JSON registrar', () => {
  beforeEach(() => readNight.mockReset());

  it('returns the full reader result without sorting or aggregating it again', async () => {
    const row = {
      job: 'z-job',
      owner: null,
      runs: 5,
      retries: 3,
      lastStatus: 'ok' as const,
      lastError: 'temporary failure',
      hasFail: true,
      firstAt: '2026-10-28T01:00:00+01:00',
      lastAt: '2026-10-28T02:00:00+01:00',
    };
    const digest: DigestNight = {
      night: '2026-10-28',
      // Deliberately reversed: sorting belongs exclusively to the reader.
      rows: [row, { ...row, job: 'a-job', owner: 'rook' }],
      malformedLines: 1,
      counts: { ok: 2, retry: 6, fail: 2 },
    };
    readNight.mockReturnValue(digest);

    const res = await createApp().request('/api/digest/2026-10-28');

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual(digest);
    expect(readNight).toHaveBeenCalledExactlyOnceWith(config.runsDir, '2026-10-28');
  });

  it('returns a JSON 404 when the reader returns null', async () => {
    readNight.mockReturnValue(null);

    const res = await createApp().request('/api/digest/2099-01-01');

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ error: 'night not found' });
    expect(readNight).toHaveBeenCalledExactlyOnceWith(config.runsDir, '2099-01-01');
  });

  it.each([0, 2])('returns a present night with no rows and %i malformed lines', async (malformedLines) => {
    const digest: DigestNight = {
      night: '2026-10-29',
      rows: [],
      malformedLines,
      counts: { ok: 0, retry: 0, fail: 0 },
    };
    readNight.mockReturnValue(digest);

    const res = await createApp().request('/api/digest/2026-10-29');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(digest);
  });
});
