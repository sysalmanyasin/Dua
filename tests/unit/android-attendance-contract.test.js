// Phase 5: the Android app must be unaffected by iPhone attendance. These tests tie the server's request reader and Edge Functions to what the
// Android code ACTUALLY sends (read from its source files), so a change on either side that would break the app fails here, not on a phone.
// The database side of the same promise is supabase/tests/1499_android_attendance_unchanged_test.sql.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  HEALTH_STATES,
  parseAttendanceEvent,
  parseAttendanceHealth,
  parseAttendanceRequest,
} from '../../supabase/functions/_shared/attendance.ts';
import { ENV, loadHandler, post } from '../helpers/edgeHarness.js';

const JAVA = 'android-app/overlay/app/src/main/java/com/duapharma/dua';
const read = (f) => readFileSync(join(JAVA, f), 'utf8');
const DEVICE = '3f2b8c1e-6a4d-4e0b-9c57-1d2e3f4a5b6c';
const EVENT = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const SECRET = 'cd'.repeat(32);
const sha = (s) => createHash('sha256').update(s).digest('hex');

// The keys the Android worker puts in a queued event, and the two the sender adds.
const keysIn = (text, from, to) =>
  [...text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from))).matchAll(/\.put\("([a-z_]+)"/g)].map((m) => m[1]).sort();
const EVENT_KEYS = keysIn(read('AttendanceEventWorker.java'), 'JSONObject event = new JSONObject()', 'store.queueAdd(event)');
const SENDER_KEYS = keysIn(read('AttendanceSender.java'), 'JSONObject request = new JSONObject(event.toString())', 'try (OutputStream');
const HEALTH_KEYS = keysIn(read('AttendanceSender.java'), 'JSONObject request = new JSONObject();', 'connection = (HttpURLConnection)');

// An event exactly as the app builds it: its own keys, with the kinds of value Java's JSON writes (numbers are numbers, mock a boolean).
const androidEvent = (o = {}) => ({
  event_id: EVENT,
  kind: 'in',
  at: 1_800_000_000_000,
  latitude: 33.123456,
  longitude: 73.654321,
  accuracy: 12.5,
  mock: false,
  device_id: DEVICE,
  secret: SECRET,
  ...o,
});

describe('what the Android code sends (read from its source)', () => {
  it('queues an event with exactly these fields, and the sender adds the device id and secret', () => {
    expect(EVENT_KEYS).toEqual(['accuracy', 'at', 'event_id', 'kind', 'latitude', 'longitude', 'mock']);
    expect(SENDER_KEYS).toEqual(['device_id', 'secret']);
    expect(Object.keys(androidEvent()).sort()).toEqual([...EVENT_KEYS, ...SENDER_KEYS].sort());
  });
  it('reports tracking with exactly these fields', () => {
    expect(HEALTH_KEYS).toEqual(['device_id', 'pending', 'secret', 'state']);
  });
  it('reads only status and reason from the answer, and understands only the three outcomes the database gives an Android phone', () => {
    const sender = read('AttendanceSender.java');
    expect([...sender.matchAll(/answer\.(?:optString|isNull)\("([a-z_]+)"/g)].map((m) => m[1]).sort()).toEqual([
      'reason',
      'reason',
      'status',
    ]);
    const logic = read('AttendanceLogic.java');
    for (const s of ['accepted', 'rejected', 'ignored']) expect(logic).toContain(`"${s}".equals(status)`);
    expect(sender).toMatch(/code == 400[\s\S]*queueRemoveHead/); // a 400 drops the event: the server must never give one to a good event
    expect(sender).toMatch(/code == 401[\s\S]*clearKey/);
  });
  it('knows nothing about the iPhone: no rolling secret, no setup page, no iPhone platform', () => {
    const files = readdirSync(JAVA).filter((f) => statSync(join(JAVA, f)).isFile());
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect(read(f), f).not.toMatch(/next_secret|attendance-enrol|ios_shortcuts|enrol\.html/);
  });
});

describe('the server reads an Android event exactly as before', () => {
  it.each([[true], [false]])('keeps every field, including mock = %s', (mock) => {
    const body = androidEvent({ mock });
    const strict = parseAttendanceEvent(body);
    expect(strict).toMatchObject({
      deviceId: DEVICE,
      secret: SECRET,
      eventId: EVENT,
      kind: 'in',
      at: new Date(1_800_000_000_000).toISOString(),
      latitude: 33.123456,
      longitude: 73.654321,
      accuracy: 12.5,
      mock,
    });
    expect(parseAttendanceRequest(body)).toEqual({ type: 'event', ...strict });
  });
  it('treats an absent mock as false and anything but true as false', () => {
    const { mock, ...without } = androidEvent();
    expect(mock).toBe(false);
    for (const m of [undefined, null, 'true', 1, 0, false]) expect(parseAttendanceRequest({ ...without, mock: m }).mock).toBe(false);
  });
  it.each([
    ['the lowest accuracy', { accuracy: 0 }],
    ['the highest accuracy', { accuracy: 100000 }],
    ['the earliest time', { at: 1_600_000_000_000 }],
    ['the latest time', { at: 4_000_000_000_000 }],
    ['the north pole and the date line', { latitude: 90, longitude: 180 }],
    ['the south pole and the date line', { latitude: -90, longitude: -180 }],
    ['an upper-case event id and device id', { event_id: EVENT.toUpperCase(), device_id: DEVICE.toUpperCase() }],
    ['a leaving event', { kind: 'out' }],
  ])('accepts %s', (_n, patch) => {
    expect(parseAttendanceRequest(androidEvent(patch))?.type).toBe('event');
  });
  it('still refuses what it refused before when nothing can make it valid', () => {
    for (const patch of [
      { kind: 'sideways' },
      { latitude: 91 },
      { longitude: -181 },
      { accuracy: -1 },
      { accuracy: 100001 },
      { event_id: 'x' },
      { secret: 'z'.repeat(64) },
      { device_id: 'x' },
    ])
      expect(parseAttendanceRequest(androidEvent(patch)), JSON.stringify(patch)).toBeNull();
  });
  it('reads a claimed mock flag only on the exact path the Android app uses (a known, harmless limit)', () => {
    // The forgiving reader (for the iPhone's Shortcuts) never takes a mock flag, so an Android body whose numbers were written as text would
    // lose its claim. The real app always writes JSON numbers, so it always takes the exact path. A tampered client could equally send
    // mock = false on the exact path, so nothing is weakened. Changing this would change the event contract, so it is pinned here instead.
    expect(parseAttendanceRequest(androidEvent({ mock: true })).mock).toBe(true);
    expect(parseAttendanceRequest(androidEvent({ latitude: '33.12', mock: true }))).toMatchObject({ type: 'event', mock: false });
  });
  it('never reads an employee id from any request', () => {
    const r = parseAttendanceRequest(androidEvent({ staff_id: 'x', user_id: 'y', employee_id: 'z' }));
    expect(JSON.stringify(r)).not.toMatch(/staff|user_id|employee/);
  });
  it('never mistakes a tracking report for an event, or the reverse', () => {
    const report = { device_id: DEVICE, secret: SECRET, state: null, pending: 0 };
    expect(parseAttendanceRequest(report)).toBeNull();
    expect(parseAttendanceHealth(report)).not.toBeNull();
    expect(parseAttendanceHealth(androidEvent())).toBeNull();
  });
});

describe('the server reads an Android tracking report exactly as before', () => {
  it('accepts no problem and each of the five problems, with any waiting count up to 1000', () => {
    for (const state of [null, ...HEALTH_STATES])
      for (const pending of [0, 1, 1000])
        expect(parseAttendanceHealth({ device_id: DEVICE, secret: SECRET, state, pending })).toMatchObject({ state, pending });
  });
  it('refuses an unknown problem or a count it cannot hold', () => {
    for (const patch of [{ state: 'ios_off' }, { pending: 1001 }, { pending: -1 }, { pending: 1.5 }, { pending: '1' }])
      expect(parseAttendanceHealth({ device_id: DEVICE, secret: SECRET, state: null, pending: 0, ...patch })).toBeNull();
  });
});

describe('the Edge Functions answer an Android phone as before', () => {
  const rpcOf = (impl) => vi.fn(impl);
  const eventHandler = async (rpc) => loadHandler('attendance-event', { env: ENV, clients: { serviceClient: () => ({ rpc }) } });
  const healthHandler = async (rpc) => loadHandler('attendance-health', { env: ENV, clients: { serviceClient: () => ({ rpc }) } });

  it('hands an Android event to the same database function with the same nine arguments, and sends only the hash of the secret', async () => {
    const rpc = rpcOf(async () => ({
      data: { status: 'accepted', reason: null, kind: 'in', at: 'x', distance_m: 5, place: 'Shop' },
      error: null,
    }));
    const res = await (await eventHandler(rpc))(post(androidEvent({ mock: true })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'accepted', reason: null, kind: 'in', at: 'x', distance_m: 5, place: 'Shop' });
    expect(rpc).toHaveBeenCalledTimes(1);
    const [fn, args] = rpc.mock.calls[0];
    expect(fn).toBe('app_attendance_event');
    expect(args).toEqual({
      p_device_id: DEVICE,
      p_secret_hash: sha(SECRET),
      p_event_id: EVENT,
      p_kind: 'in',
      p_at: new Date(1_800_000_000_000).toISOString(),
      p_lat: 33.123456,
      p_lng: 73.654321,
      p_accuracy: 12.5,
      p_mock: true,
    });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(SECRET);
  });
  it('answers 401 for a refused key, which the app turns into "stop and ask for a new key"', async () => {
    const res = await (await eventHandler(rpcOf(async () => ({ data: null, error: null }))))(post(androidEvent()));
    expect(res.status).toBe(401);
  });
  it('answers a server problem with 500 (the app keeps the event and tries again), never 400 (the app would throw it away)', async () => {
    for (const impl of [
      async () => ({ data: null, error: { code: 'XX000', message: 'boom' } }),
      async () => Promise.reject(new Error('boom')),
    ]) {
      const res = await (await eventHandler(rpcOf(impl)))(post(androidEvent()));
      expect(res.status).toBe(500);
    }
  });
  it('gives a good Android event a 400 only if the database itself says the event is invalid', async () => {
    const res = await (
      await eventHandler(rpcOf(async () => ({ data: null, error: { code: '22023', message: 'invalid' } })))
    )(post(androidEvent()));
    expect(res.status).toBe(400);
  });
  it('hands a tracking report to the same function with the same four arguments', async () => {
    const rpc = rpcOf(async () => ({ data: { status: 'on' }, error: null }));
    const res = await (await healthHandler(rpc))(post({ device_id: DEVICE, secret: SECRET, state: 'location_off', pending: 3 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'on' });
    expect(rpc).toHaveBeenCalledWith('app_attendance_health', {
      p_device_id: DEVICE,
      p_secret_hash: sha(SECRET),
      p_state: 'location_off',
      p_pending: 3,
    });
  });
  it('never sends an Android event to the iPhone-only function', async () => {
    const rpc = rpcOf(async () => ({ data: { status: 'ignored' }, error: null }));
    const handler = await eventHandler(rpc);
    for (const kind of ['in', 'out']) await handler(post(androidEvent({ kind })));
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['app_attendance_event', 'app_attendance_event']);
  });
});
