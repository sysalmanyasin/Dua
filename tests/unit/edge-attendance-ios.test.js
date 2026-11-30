// attendance-event, iPhone paths (migration 1406; Audit 0): an Apple Shortcut builds its request by hand, so the reader forgives how a value is
// written (text numbers, seconds, dashless ids, no accuracy) but never what is allowed, and never takes an employee from the request.
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { ENV, loadHandler, post } from '../helpers/edgeHarness.js';

const DEVICE = '3f2b8c1e-6a4d-4e0b-9c57-1d2e3f4a5b6c';
const SECRET = 'ef'.repeat(32);
const sha = (s) => createHash('sha256').update(s).digest('hex');

async function setup(impl = async () => ({ data: { recorded: true, next_secret: 'n'.repeat(64) }, error: null })) {
  const rpc = vi.fn(impl);
  const handler = await loadHandler('attendance-event', { env: ENV, clients: { serviceClient: () => ({ rpc }) } });
  return { rpc, handler };
}
const base = { device_id: DEVICE, secret: SECRET };

describe('attendance-event: iPhone signals', () => {
  it('"confirm" asks the database for a confirm signal and sends no location', async () => {
    const { handler, rpc } = await setup();
    const res = await handler(post({ ...base, kind: 'confirm', latitude: 33.5, longitude: 73.1 }));
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('app_attendance_ios_signal', {
      p_device_id: DEVICE,
      p_secret_hash: sha(SECRET),
      p_kind: 'confirm',
      p_lat: null,
      p_lng: null,
      p_accuracy: null,
    });
  });
  it('"test" sends the location it was given, and a missing accuracy becomes null', async () => {
    const { handler, rpc } = await setup();
    await handler(post({ ...base, kind: 'test', latitude: '33.5', longitude: '73.1' }));
    expect(rpc.mock.calls[0]).toEqual([
      'app_attendance_ios_signal',
      { p_device_id: DEVICE, p_secret_hash: sha(SECRET), p_kind: 'test', p_lat: 33.5, p_lng: 73.1, p_accuracy: null },
    ]);
  });
  it('the answer, including the rolling next_secret, is passed through unchanged', async () => {
    const answer = { ok: true, next_secret: 'q'.repeat(64) };
    const { handler } = await setup(async () => ({ data: answer, error: null }));
    expect(await (await handler(post({ ...base, kind: 'confirm' }))).json()).toEqual(answer);
  });
  it('the secret itself never reaches the database', async () => {
    const { handler, rpc } = await setup();
    await handler(post({ ...base, kind: 'confirm' }));
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(SECRET);
  });
});

describe('attendance-event: forgiving about how, strict about what', () => {
  const event = {
    ...base,
    kind: 'in',
    event_id: '9a8b7c6d5e4f4a3b8c2d1e0f9a8b7c6d',
    at: 1_800_000_000,
    latitude: '33.5',
    longitude: '73.1',
    accuracy: '12',
  };
  it('accepts text numbers, a dashless event id and a time in seconds, and sends the normal event call', async () => {
    const { handler, rpc } = await setup();
    expect((await handler(post(event))).status).toBe(200);
    const [fn, args] = rpc.mock.calls[0];
    expect(fn).toBe('app_attendance_event');
    expect(args).toMatchObject({
      p_event_id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
      p_kind: 'in',
      p_lat: 33.5,
      p_lng: 73.1,
      p_accuracy: 12,
      p_mock: false,
    });
    expect(args.p_at).toBe(new Date(1_800_000_000_000).toISOString());
  });
  it('accepts an ISO time that names its zone, and an upper-case kind, and no accuracy', async () => {
    const { handler, rpc } = await setup();
    const noAcc = { ...event };
    delete noAcc.accuracy;
    await handler(post({ ...noAcc, kind: 'OUT', at: '2026-11-28T09:30:00+05:00' }));
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_kind: 'out', p_accuracy: null, p_at: '2026-11-28T04:30:00.000Z' });
  });
  it('a phone can never mark an event as mock', async () => {
    const { handler, rpc } = await setup();
    await handler(post({ ...event, mock: true }));
    expect(rpc.mock.calls[0][1].p_mock).toBe(false);
  });
  it.each([
    ['an ISO time with no zone', { at: '2026-11-28T09:30:00' }],
    ['a time before 2020', { at: 1000 }],
    ['a latitude beyond 90', { latitude: '91' }],
    ['a longitude beyond 180', { longitude: '-181' }],
    ['a negative accuracy', { accuracy: '-1' }],
    ['an accuracy that is not a number', { accuracy: 'high' }],
    ['an unknown kind', { kind: 'sideways' }],
    ['a bad event id', { event_id: '123' }],
    ['a bad device id', { device_id: 'abc' }],
    ['a short secret', { secret: 'abcd' }],
    ['no coordinates', { latitude: undefined }],
  ])('refuses %s with 400 and never calls the database', async (_n, patch) => {
    const { handler, rpc } = await setup();
    expect((await handler(post({ ...event, ...patch }))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('nothing in the request can name an employee: an employee id in the body is ignored', async () => {
    const { handler, rpc } = await setup();
    await handler(post({ ...event, staff_id: 'someone-else', employee_id: 'x', user_id: 'y' }));
    expect(JSON.stringify(rpc.mock.calls)).not.toMatch(/someone-else|employee|user_id|staff_id/);
  });
  it('a revoked phone, wrong secret or switched-off person (no row) is 401 for every kind of signal', async () => {
    const { handler } = await setup(async () => ({ data: null, error: null }));
    for (const body of [event, { ...base, kind: 'confirm' }, { ...base, kind: 'test', latitude: '1', longitude: '1' }]) {
      expect((await handler(post(body))).status).toBe(401);
    }
  });
});
