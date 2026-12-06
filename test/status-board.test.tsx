import { describe, expect, it } from 'vitest';
import type { Status } from '../src/status.js';
import { StatusBoard } from '../src/views/status.js';

const status: Status = {
  adapter: 'shim',
  installed: '2026-10-29T14:06:00+01:00',
  lastBeat: { at: '2026-10-29T14:07:00+01:00', pid: 42, laneId: 'lane-07' },
  nights: [
    { night: '2026-10-28', counts: { ok: 4, retry: 3, fail: 2 } },
    { night: '2026-10-27', counts: { ok: 0, retry: 0, fail: 0 } },
  ],
};

describe('status board view', () => {
  it('links every night with its supplied entry counts, including zero counts', () => {
    const html = <StatusBoard status={status} />;
    expect(html.toString()).toContain('<a href="/digest/2026-10-28">2026-10-28</a> · ok 4 / retry 3 / fail 2');
    expect(html.toString()).toContain('<a href="/digest/2026-10-27">2026-10-27</a> · ok 0 / retry 0 / fail 0');
  });

  it('preserves the adapter, installation and heartbeat fields', () => {
    const html = (<StatusBoard status={status} />).toString();
    expect(html).toContain('<th>adapter</th><td>shim</td>');
    expect(html).toContain('<th>installed</th><td>2026-10-29T14:06:00+01:00</td>');
    expect(html).toContain('2026-10-29T14:07:00+01:00 · pid 42');
  });

  it('preserves the empty directory and missing heartbeat messages', () => {
    const html = (<StatusBoard status={{ ...status, lastBeat: null, nights: [] }} />).toString();
    expect(html).toContain('<span class="warn">none</span>');
    expect(html).toContain('<p class="mute">nothing in runs/</p>');
    expect(html).not.toContain('/digest/');
  });
});
