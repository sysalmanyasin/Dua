import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const getSession = vi.fn();
vi.mock('../../js/core/supabase.js', () => ({ db: () => ({ rpc, auth: { getSession } }) }));
vi.mock('../../js/core/config.js', () => ({ getConfig: () => ({ functionsUrl: 'https://x.supabase.co/functions/v1' }) }));
vi.mock('../../js/core/logger.js', () => ({ log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
const { inApp, safeRoute, startNative, stopNative, unregisterNative, sameWatch, syncAttendance } = await import('../../js/core/native.js');

const handlers = {};
const makeGlobal = ({ perm = 'granted', widget = { configured: false }, push = true, dua = true } = {}) => {
  const PushNotifications = {
    createChannel: vi.fn(async () => {}),
    checkPermissions: vi.fn(async () => ({ receive: perm })),
    requestPermissions: vi.fn(async () => ({ receive: perm === 'denied' ? 'denied' : 'granted' })),
    addListener: vi.fn((name, cb) => {
      handlers[name] = cb;
    }),
    register: vi.fn(async () => {}),
    unregister: vi.fn(async () => {}),
  };
  const DuaDevice = {
    getDeviceInfo: vi.fn(async () => ({ deviceId: 'dev-1', version: '1.0.0' })),
    getWidgetState: vi.fn(async () => widget),
    saveWidgetConfig: vi.fn(async () => {}),
    clearWidgetConfig: vi.fn(async () => {}),
  };
  return {
    PushNotifications,
    DuaDevice,
    g: {
      location: { hash: '' },
      Capacitor: { isNativePlatform: () => true, Plugins: { ...(push ? { PushNotifications } : {}), ...(dua ? { DuaDevice } : {}) } },
    },
  };
};

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: {}, error: null });
  getSession.mockReset().mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } });
});

describe('automatic attendance setup', () => {
  const site = { id: '3f2c1a9e-1111-4222-8333-444455556666', name: 'Test Shop', latitude: '10.5', longitude: '20.25', radius_m: 100 };
  const withAuto = (o = {}) => {
    const made = makeGlobal(o);
    made.g.Capacitor.Plugins.DuaDevice.startAutoAttendance = vi.fn(async () => ({}));
    made.g.Capacitor.Plugins.DuaDevice.getAutoAttendanceStatus = vi.fn(async () => ({
      enrolled: false,
      auto: false,
      hasKey: false,
      sites: [],
    }));
    made.g.Capacitor.Plugins.DuaDevice.stopAutoAttendance = vi.fn(async () => {});
    return made;
  };
  const answer = (data, error = null) =>
    rpc.mockImplementation(async (name) => (name === 'mgmt_attendance_my_site' ? { data, error } : { data: {}, error: null }));

  it('gives the phone the places when the person may check in', async () => {
    const { g } = withAuto();
    answer({ stable_seconds: 120, max_accuracy_m: 100, sites: [site] });
    await startNative({ permissions: ['attendance.check_in'] }, g);
    expect(g.Capacitor.Plugins.DuaDevice.startAutoAttendance).toHaveBeenCalledWith({
      userId: 'user-1',
      stableSeconds: 120,
      maxAccuracy: 100,
      auto: false,
      sites: [{ id: site.id, name: 'Test Shop', latitude: 10.5, longitude: 20.25, radius: 100 }],
    });
  });

  describe("with the owner's switch on", () => {
    const on = { stable_seconds: 120, max_accuracy_m: 100, auto_enabled: true, sites: [site] };
    const secret = 'ab'.repeat(32);
    const answerOn = (enrol = { data: { secret }, error: null }) =>
      rpc.mockImplementation(async (name) => {
        if (name === 'mgmt_attendance_my_site') return { data: on, error: null };
        if (name === 'app_device_attendance_enroll') return enrol;
        return { data: {}, error: null };
      });

    it("registers the install, asks for the phone's own key and passes it with the endpoint", async () => {
      const { g } = withAuto();
      answerOn();
      await startNative({ permissions: ['attendance.check_in'] }, g);
      expect(rpc).toHaveBeenCalledWith('app_device_register', expect.objectContaining({ p_device_id: 'dev-1', p_fcm_token: null }));
      expect(rpc).toHaveBeenCalledWith('app_device_attendance_enroll', { p_device_id: 'dev-1' });
      const sent = g.Capacitor.Plugins.DuaDevice.startAutoAttendance.mock.calls[0][0];
      expect(sent).toMatchObject({ auto: true, deviceId: 'dev-1', secret, maxAccuracy: 100 });
      expect(sent.endpoint).toMatch(/\/attendance-event$/);
    });

    it('does not ask for a new key when the phone already has one', async () => {
      const { g } = withAuto();
      g.Capacitor.Plugins.DuaDevice.getAutoAttendanceStatus = vi.fn(async () => ({
        enrolled: true,
        registered: true,
        auto: false,
        hasKey: true,
        stableSeconds: 120,
        maxAccuracy: 100,
        sites: [{ id: site.id, latitude: 10.5, longitude: 20.25, radius: 100 }],
      }));
      answerOn();
      await startNative({ permissions: ['attendance.check_in'] }, g);
      expect(rpc).not.toHaveBeenCalledWith('app_device_attendance_enroll', expect.anything());
      expect(g.Capacitor.Plugins.DuaDevice.startAutoAttendance.mock.calls[0][0].secret).toBeUndefined();
    });

    it('still sets the phone up when the key cannot be issued (it is asked again next time)', async () => {
      const { g } = withAuto();
      answerOn({ data: null, error: { code: '42501' } });
      await startNative({ permissions: ['attendance.check_in'] }, g);
      const sent = g.Capacitor.Plugins.DuaDevice.startAutoAttendance.mock.calls[0][0];
      expect(sent.auto).toBe(true);
      expect(sent.secret).toBeUndefined();
    });
  });

  it('makes the phone forget the places when the person may not check in', async () => {
    const { g } = withAuto();
    await startNative({ permissions: ['tasks.view_own'] }, g);
    expect(g.Capacitor.Plugins.DuaDevice.stopAutoAttendance).toHaveBeenCalled();
    expect(g.Capacitor.Plugins.DuaDevice.startAutoAttendance).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalledWith('mgmt_attendance_my_site');
  });

  it('keeps watching when the server cannot be reached (a network blip is not a reason to stop)', async () => {
    const { g } = withAuto();
    answer(null, { code: 'PGRST000' });
    await startNative({ permissions: ['attendance.check_in'] }, g);
    expect(g.Capacitor.Plugins.DuaDevice.startAutoAttendance).not.toHaveBeenCalled();
    expect(g.Capacitor.Plugins.DuaDevice.stopAutoAttendance).not.toHaveBeenCalled();
  });

  it('still registers push when automatic attendance fails', async () => {
    const { g, PushNotifications } = withAuto();
    g.Capacitor.Plugins.DuaDevice.startAutoAttendance = vi.fn(async () => {
      throw new Error('native refused');
    });
    answer({ stable_seconds: 120, sites: [site] });
    expect(await startNative({ permissions: ['attendance.check_in'] }, g)).toBe(true);
    expect(PushNotifications.register).toHaveBeenCalled();
  });

  it('does nothing in an older app without the geofence code', async () => {
    const { g } = makeGlobal();
    answer({ stable_seconds: 120, sites: [site] });
    expect(await startNative({ permissions: ['attendance.check_in'] }, g)).toBe(true);
    expect(rpc).not.toHaveBeenCalledWith('mgmt_attendance_my_site');
  });

  const same = {
    enrolled: true,
    registered: true,
    auto: false,
    hasKey: false,
    stableSeconds: 120,
    sites: [{ id: site.id, latitude: 10.5, longitude: 20.25, radius: 100 }],
  };
  const server = { stable_seconds: 120, sites: [site] };

  it('syncAttendance picks up a place added after Dua started', async () => {
    const { g } = withAuto();
    answer(server);
    const st = await syncAttendance(g);
    expect(g.Capacitor.Plugins.DuaDevice.startAutoAttendance).toHaveBeenCalledTimes(1);
    expect(st).toEqual({});
  });

  it('does not register again (which would restart the stay timer) when the phone already watches the same places', async () => {
    const { g } = withAuto();
    g.Capacitor.Plugins.DuaDevice.getAutoAttendanceStatus = vi.fn(async () => same);
    answer(server);
    expect(await syncAttendance(g)).toBe(same);
    expect(g.Capacitor.Plugins.DuaDevice.startAutoAttendance).not.toHaveBeenCalled();
  });

  it('syncAttendance keeps the phone as it is when the server cannot be read', async () => {
    const { g } = withAuto();
    answer(null, { code: 'x' });
    expect(await syncAttendance(g)).toBeNull();
    expect(g.Capacitor.Plugins.DuaDevice.startAutoAttendance).not.toHaveBeenCalled();
    expect(g.Capacitor.Plugins.DuaDevice.stopAutoAttendance).not.toHaveBeenCalled();
  });

  it('sameWatch notices the switch, the key and the accuracy limit', () => {
    const watching = { ...same, auto: true, hasKey: true, maxAccuracy: 100 };
    const wants = { ...server, auto_enabled: true, max_accuracy_m: 100 };
    expect(sameWatch(watching, wants)).toBe(true);
    expect(sameWatch(same, wants)).toBe(false); // switch turned on
    expect(sameWatch(watching, server)).toBe(false); // switch turned off
    expect(sameWatch({ ...watching, hasKey: false }, wants)).toBe(false); // no key yet
    expect(sameWatch({ ...watching, maxAccuracy: 50 }, wants)).toBe(false);
  });

  it('sameWatch leaves an older copy of the app alone (it knows nothing of the switch or key)', () => {
    const older = { enrolled: true, registered: true, stableSeconds: 120, sites: same.sites };
    expect(sameWatch(older, { ...server, auto_enabled: true, max_accuracy_m: 100 })).toBe(true);
    expect(sameWatch(older, { ...server, sites: [{ ...site, radius_m: 200 }] })).toBe(false); // places still sync
  });

  it('does not ask an older copy of the app for a key it cannot use', async () => {
    const { g } = withAuto();
    g.Capacitor.Plugins.DuaDevice.getAutoAttendanceStatus = vi.fn(async () => ({ enrolled: false, sites: [] }));
    rpc.mockImplementation(async (name) =>
      name === 'mgmt_attendance_my_site'
        ? { data: { stable_seconds: 120, max_accuracy_m: 100, auto_enabled: true, sites: [site] }, error: null }
        : { data: {}, error: null },
    );
    await startNative({ permissions: ['attendance.check_in'] }, g);
    expect(rpc).not.toHaveBeenCalledWith('app_device_attendance_enroll', expect.anything());
    expect(g.Capacitor.Plugins.DuaDevice.startAutoAttendance).toHaveBeenCalledTimes(1);
  });

  it('sameWatch notices every kind of change', () => {
    expect(sameWatch(same, server)).toBe(true);
    expect(sameWatch(null, server)).toBe(false);
    expect(sameWatch({ ...same, enrolled: false }, server)).toBe(false);
    expect(sameWatch({ ...same, registered: false }, server)).toBe(false);
    expect(sameWatch({ ...same, stableSeconds: 90 }, server)).toBe(false);
    expect(sameWatch({ ...same, sites: [] }, server)).toBe(false);
    expect(sameWatch(same, { ...server, sites: [{ ...site, radius_m: 200 }] })).toBe(false);
    expect(sameWatch(same, { ...server, sites: [{ ...site, latitude: '10.6' }] })).toBe(false);
    expect(sameWatch(same, { ...server, sites: [{ ...site, id: 'other' }] })).toBe(false);
    // no places at all, and the phone is set up with none: nothing to do
    expect(sameWatch({ enrolled: true, registered: false, stableSeconds: 120, sites: [] }, { stable_seconds: 120, sites: [] })).toBe(true);
  });

  it('stops watching at sign-out', async () => {
    const { g } = withAuto();
    await stopNative(g);
    expect(g.Capacitor.Plugins.DuaDevice.stopAutoAttendance).toHaveBeenCalled();
  });
});

describe('in a browser', () => {
  it('does nothing at all', async () => {
    expect(inApp({})).toBe(false);
    expect(await startNative({ permissions: [] }, {})).toBe(false);
    await stopNative({});
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('in the Android app', () => {
  it('registers push: channels first, permission asked, token saved when Firebase issues it', async () => {
    const { g, PushNotifications } = makeGlobal();
    expect(await startNative({ permissions: [] }, g)).toBe(true);
    expect(PushNotifications.createChannel.mock.calls.map((c) => c[0].id)).toEqual(['dua_alerts', 'dua_urgent']);
    expect(PushNotifications.register).toHaveBeenCalled();
    await handlers.registration({ value: 'FCM-TOKEN' });
    expect(rpc).toHaveBeenCalledWith('app_device_register', {
      p_device_id: 'dev-1',
      p_fcm_token: 'FCM-TOKEN',
      p_app_version: '1.0.0',
      p_want_widget: false,
    });
  });

  it('asks for notification permission and stops quietly when it is refused', async () => {
    const { g, PushNotifications } = makeGlobal({ perm: 'denied' });
    await startNative({ permissions: [] }, g);
    expect(PushNotifications.requestPermissions).toHaveBeenCalled();
    expect(PushNotifications.register).not.toHaveBeenCalled();
  });

  it('opens the screen named in a tapped notification, but only a route of this site', async () => {
    const { g } = makeGlobal();
    await startNative({ permissions: [] }, g);
    handlers.pushNotificationActionPerformed({ notification: { data: { href: '#/tools' } } });
    expect(g.location.hash).toBe('#/tools');
    handlers.pushNotificationActionPerformed({ notification: { data: { href: 'https://evil.example/' } } });
    handlers.pushNotificationActionPerformed({ notification: { data: { href: 'javascript:alert(1)' } } });
    expect(g.location.hash).toBe('#/tools');
    expect(safeRoute('#/manager/attendance')).toBe('#/manager/attendance');
    expect(safeRoute('#//evil')).toBe('#//evil'.match(/^#\/[a-z0-9/_-]*$/) ? '#//evil' : null);
    expect(safeRoute(undefined)).toBeNull();
  });

  it('gives the widget its own secret, once, for a person with the Candela permission', async () => {
    rpc.mockResolvedValue({ data: { widget_secret: 'S'.repeat(64) }, error: null });
    const { g, DuaDevice } = makeGlobal();
    await startNative({ permissions: ['candela.today_total'] }, g);
    expect(rpc).toHaveBeenCalledWith('app_device_register', {
      p_device_id: 'dev-1',
      p_fcm_token: null,
      p_app_version: '1.0.0',
      p_want_widget: true,
    });
    expect(DuaDevice.saveWidgetConfig).toHaveBeenCalledWith({
      userId: 'user-1',
      deviceId: 'dev-1',
      secret: 'S'.repeat(64),
      endpoint: 'https://x.supabase.co/functions/v1/widget-today',
    });
  });

  it('does not ask for a new secret when this person already has one on this phone', async () => {
    const { g, DuaDevice } = makeGlobal({ widget: { configured: true, userId: 'user-1' } });
    await startNative({ permissions: ['candela.view'] }, g);
    expect(rpc.mock.calls.some((c) => c[1]?.p_want_widget === true)).toBe(false);
    expect(DuaDevice.saveWidgetConfig).not.toHaveBeenCalled();
  });

  it("replaces another person's widget when someone else signs in on the same phone", async () => {
    rpc.mockResolvedValue({ data: { widget_secret: 'T'.repeat(64) }, error: null });
    const { g, DuaDevice } = makeGlobal({ widget: { configured: true, userId: 'someone-else' } });
    await startNative({ permissions: ['candela.view'] }, g);
    expect(DuaDevice.saveWidgetConfig).toHaveBeenCalledTimes(1);
  });

  it('switches the widget off for a person without the permission', async () => {
    const { g, DuaDevice } = makeGlobal();
    await startNative({ permissions: ['sales.enter'] }, g);
    expect(DuaDevice.clearWidgetConfig).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('app_widget_clear', { p_device_id: 'dev-1' });
    expect(DuaDevice.saveWidgetConfig).not.toHaveBeenCalled();
  });

  it('works with an older shell that lacks a plugin, and never throws', async () => {
    expect(await startNative({ permissions: [] }, makeGlobal({ dua: false }).g)).toBe(false);
    const { g, DuaDevice } = makeGlobal({ push: false });
    expect(await startNative({ permissions: [] }, g)).toBe(true);
    DuaDevice.getDeviceInfo.mockRejectedValue(new Error('boom'));
    expect(await startNative({ permissions: [] }, g)).toBe(false);
  });

  it('at sign-out removes the device, the widget and the push address', async () => {
    const { g, DuaDevice, PushNotifications } = makeGlobal();
    await unregisterNative(g);
    await stopNative(g);
    expect(rpc).toHaveBeenCalledWith('app_device_unregister', { p_device_id: 'dev-1' });
    expect(DuaDevice.clearWidgetConfig).toHaveBeenCalled();
    expect(PushNotifications.unregister).toHaveBeenCalled();
  });

  it('still clears the phone when the server cannot be reached at sign-out', async () => {
    rpc.mockRejectedValue(new Error('offline'));
    const { g, DuaDevice, PushNotifications } = makeGlobal();
    await expect(stopNative(g)).resolves.toBeUndefined();
    expect(DuaDevice.clearWidgetConfig).toHaveBeenCalled();
    expect(PushNotifications.unregister).toHaveBeenCalled();
  });
});
