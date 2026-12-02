import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryCredentialStore, issueCredentials, tryCredentialLogin } from './workerAuth.ts';
import { generatePin, isWeakPin } from './pinCrypto.ts';

const mk = (id: string, phone: string, role = 'WORKER') => ({
  id,
  phone,
  fullName: `TEST ${id}`,
  role,
  siteId: 'site-x',
  teamId: 'team-x',
});
const deps = (store: MemoryCredentialStore, now = () => 1_000_000) => ({
  store,
  now,
  mintToken: async (r: { workerId: string }) => `token-${r.workerId}`,
  bootstrap: async () => ({ site: null }),
});

test('generatePin: 6 số, không yếu', () => {
  for (let i = 0; i < 2000; i += 1) {
    const p = generatePin();
    assert.match(p, /^\d{6}$/);
    assert.equal(isWeakPin(p), false);
  }
  assert.equal(isWeakPin('123456'), true);
  assert.equal(isWeakPin('777777'), true);
  assert.equal(isWeakPin('987654'), true);
});

test('cấp PIN: chỉ vai WORKER/TEAM_LEADER/ENGINEER, SĐT hợp lệ và duy nhất', async () => {
  const store = new MemoryCredentialStore();
  const r = await issueCredentials(
    {
      workers: [
        mk('a', '0911000001'),
        mk('b', '0911000002', 'TEAM_LEADER'),
        mk('c', '0911000003', 'ENGINEER'),
        mk('d', '0911000004', 'ADMIN'),
        mk('e', '0911'),
        mk('f', '0911000001'), // trùng SĐT với a
      ],
    },
    store
  );
  assert.deepEqual(
    r.map((x) => x.status),
    ['ISSUED', 'ISSUED', 'ISSUED', 'ROLE_NO_PIN', 'INVALID_PHONE', 'PHONE_TAKEN']
  );
  assert.ok(r[0].pin && /^\d{6}$/.test(r[0].pin));
  // PIN không được lưu dạng rõ
  const saved = await store.getById('a');
  assert.ok(saved && !JSON.stringify(saved).includes(r[0].pin!));
});

test('cấp lại: không đổi PIN khi chưa yêu cầu, đổi khi reissue', async () => {
  const store = new MemoryCredentialStore();
  const [first] = await issueCredentials({ workers: [mk('a', '0911000001')] }, store);
  const [again] = await issueCredentials({ workers: [mk('a', '0911000001')] }, store);
  assert.equal(again.status, 'EXISTS');
  assert.equal(again.pin, undefined);
  const [re] = await issueCredentials({ reissue: true, workers: [mk('a', '0911000001')] }, store);
  assert.equal(re.status, 'ISSUED');
  assert.notEqual(re.pin, first.pin);
  // PIN cũ vô hiệu, PIN mới dùng được
  const bad = await tryCredentialLogin({ phone: '0911000001', pin: first.pin!, deviceId: 'device-aaaa' }, deps(store));
  assert.equal(bad!.status, 401);
  const ok = await tryCredentialLogin({ phone: '0911000001', pin: re.pin!, deviceId: 'device-aaaa' }, deps(store));
  assert.equal(ok!.status, 200);
  assert.equal(ok!.body.customToken, 'token-a');
});

test('đăng nhập: SĐT lạ trả null (để luồng khác xử lý)', async () => {
  const store = new MemoryCredentialStore();
  assert.equal(await tryCredentialLogin({ phone: '0999999999', pin: '482917', deviceId: 'device-aaaa' }, deps(store)), null);
});

test('khóa 5 lần sai, hết khóa sau 15 phút, đăng nhập đúng reset bộ đếm', async () => {
  const store = new MemoryCredentialStore();
  const [c] = await issueCredentials({ workers: [mk('a', '0911000001')] }, store);
  let t = 1_000_000;
  const d = () => deps(store, () => t);
  for (let i = 0; i < 4; i += 1) {
    const r = await tryCredentialLogin({ phone: '0911000001', pin: '482917', deviceId: 'device-aaaa' }, d());
    assert.equal(r!.status, 401);
  }
  const locked = await tryCredentialLogin({ phone: '0911000001', pin: '482917', deviceId: 'device-aaaa' }, d());
  assert.equal(locked!.status, 429);
  // đang khóa: kể cả PIN đúng cũng bị từ chối
  const stillLocked = await tryCredentialLogin({ phone: '0911000001', pin: c.pin!, deviceId: 'device-aaaa' }, d());
  assert.equal(stillLocked!.status, 429);
  t += 16 * 60 * 1000;
  const ok = await tryCredentialLogin({ phone: '0911000001', pin: c.pin!, deviceId: 'device-aaaa' }, d());
  assert.equal(ok!.status, 200);
});

test('thiết bị: gắn ở lần đầu, máy khác bị từ chối, Admin mở khóa thì đổi máy được', async () => {
  const store = new MemoryCredentialStore();
  const [c] = await issueCredentials({ workers: [mk('a', '0911000001')] }, store);
  const first = await tryCredentialLogin({ phone: '0911000001', pin: c.pin!, deviceId: 'device-aaaa' }, deps(store));
  assert.equal(first!.status, 200);
  const other = await tryCredentialLogin({ phone: '0911000001', pin: c.pin!, deviceId: 'device-bbbb' }, deps(store));
  assert.equal(other!.status, 403);
  const rec = await store.getById('a');
  rec!.deviceId = null; // mô phỏng "mở khóa đổi máy"
  await store.save(rec!);
  const moved = await tryCredentialLogin({ phone: '0911000001', pin: c.pin!, deviceId: 'device-bbbb' }, deps(store));
  assert.equal(moved!.status, 200);
});

test('tài khoản bị khóa (active=false) không đăng nhập được; thiếu mã thiết bị bị từ chối', async () => {
  const store = new MemoryCredentialStore();
  const [c] = await issueCredentials({ workers: [mk('a', '0911000001')] }, store);
  const noDev = await tryCredentialLogin({ phone: '0911000001', pin: c.pin!, deviceId: '' }, deps(store));
  assert.equal(noDev!.status, 400);
  const rec = await store.getById('a');
  rec!.active = false;
  await store.save(rec!);
  const off = await tryCredentialLogin({ phone: '0911000001', pin: c.pin!, deviceId: 'device-aaaa' }, deps(store));
  assert.equal(off!.status, 401);
});
