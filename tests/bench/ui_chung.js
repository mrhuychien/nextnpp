// Đồ nghề chung của real_ui_roiman.js, real_ui_lammoi.js và real_ui_giucho.js: đăng nhập, ghi lại lượt gọi API + thông
// báo, chờ màn yên, và can thiệp vào lượt gọi API (giữ lại giao sau, sửa số liệu, làm hỏng). Còn lại là server Frappe THẬT.
// Bench thử không có app salep nên riêng màn khuyến mại chạy trên số liệu giả (khuyenMai).
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8000';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
// Không ra mạng ngoài. Chart.js (CDN) → bản giả: chỉ cần biết biểu đồ còn sống nằm trên canvas nào.
const CHART = 'window.__ch = window.__ch || new Set(); window.Chart = class { constructor(el) { this.el = el; window.__ch.add(this); } destroy() { window.__ch.delete(this); } };';

// 1 request → { cmd: tên hàm (bỏ tiền tố chung), args }; không phải lượt gọi API → null
const apiOf = (r) => {
  const u = new URL(r.url());
  if (u.origin !== new URL(BASE).origin) return null;
  const { cmd = u.pathname.startsWith('/api/method/') ? u.pathname.slice(12) : '', ...args } = Object.fromEntries(new URLSearchParams(r.postData() || u.search));
  return cmd ? { cmd: cmd.replace(/^npp\.api\.|^frappe\./, ''), args } : null;
};

async function mk(browser, viewport, usr, pwd) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route((u) => u.origin !== new URL(BASE).origin, (r) => (r.request().url().includes('/chart.js')
    ? r.fulfill({ contentType: 'text/javascript', body: CHART }) : r.fulfill({ contentType: 'text/css', body: '' })));
  const p = await ctx.newPage(); p.setDefaultTimeout(15000);
  Object.assign(p, { errs: [], calls: [], flying: new Set(), held: 0, rules: [] });
  p.on('pageerror', (e) => p.errs.push('pageerror: ' + e));
  p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !t.startsWith('Failed to load resource')) p.errs.push('console: ' + (t.length > 400 ? '…' + t.slice(-300) : t)); });
  p.on('request', (r) => { p.flying.add(r); const a = apiOf(r); if (a) p.calls.push(a); });
  p.on('requestfinished', (r) => p.flying.delete(r)); p.on('requestfailed', (r) => p.flying.delete(r));
  // Lượt gọi API đi qua các luật đang đặt cho nó, mới đặt trước; hết luật thì hỏi máy chủ thật.
  await p.route((u) => u.origin === new URL(BASE).origin, async (r) => {
    const a = apiOf(r.request()), luat = a ? p.rules.filter((x) => (x.cmd === '*' || x.cmd === a.cmd) && x.skip-- <= 0) : [];
    if (!luat.length) return r.fallback();
    const hoi = async () => { const x = luat.shift(); if (x) return x.run(a, hoi); const res = await r.fetch(); return { response: res, body: await res.body() }; };
    await r.fulfill(await hoi()).catch(() => { /* trang đã đóng */ });
  });
  // Mọi thông báo đã hiện (thông báo tự tắt sau 3,5 giây)
  await p.addInitScript(() => {
    window.__toasts = [];
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.classList?.contains('npp-toast')) window.__toasts.push(n.textContent.replace(/\s+/g, ' ').trim()); })))
      .observe(document, { childList: true, subtree: true });
  });
  const lr = await p.request.post(BASE + '/api/method/login', { form: { usr, pwd } });
  if (!lr.ok()) throw new Error('đăng nhập thất bại: ' + usr);
  return p;
}

// Đặt 1 luật cho hàm API `cmd` ('*' = mọi hàm). Trả hàm bỏ luật đó.
const dat = (p, cmd, run, skip = 0) => { const x = { cmd, run, skip }; p.rules.unshift(x); return () => { p.rules = p.rules.filter((y) => y !== x); }; };
const DUOC = (message) => ({ contentType: 'application/json', body: JSON.stringify({ message }) });
const LOI = (exception) => ({ status: 500, contentType: 'application/json', body: JSON.stringify({ exception }) });

/** Giữ 1 lượt gọi `cmd` (bỏ qua `skip` lượt đầu): máy chủ trả lời NGAY nên mang số liệu lúc này, nhưng trang chỉ
 *  nhận khi gọi giao(). (Làm chậm lượt GỬI thì máy chủ đọc số liệu lúc nhận được: phản hồi "muộn" lại mang số mới.)
 *  giao('câu lỗi') = lượt đó hỏng. */
function giu(p, cmd, skip = 0) {
  let mo; const cua = new Promise((f) => { mo = f; });
  const bo = dat(p, cmd, async (a, hoi) => {
    bo();
    const tra = await hoi();
    g.co = a.cmd; p.held++;
    const loi = await cua;
    p.held--;
    return loi ? LOI(loi) : tra;
  }, skip);
  const g = { co: '', giao: (loi) => { bo(); mo(loi); } };      // co = tên hàm đang bị giữ
  return g;
}
/** Chờ tới lúc lượt cần giữ đã bay đi (và bị giữ lại). */
const den = (p, g) => cho(p, () => g.co, 'thấy lượt gọi cần giữ');

// Ba hàm dưới: mọi lượt `cmd` từ giờ… Trả hàm thôi can thiệp.
/** …trả số liệu đã qua doi(số liệu, tham số). */
const sua = (p, cmd, doi) => dat(p, cmd, async (a, hoi) => DUOC(doi(JSON.parse(String((await hoi()).body)).message, a.args)));
/** …trả số liệu giả, không hỏi máy chủ. `ra` là hàm thì tính theo tham số của lượt gọi. */
const gia = (p, cmd, ra) => dat(p, cmd, (a) => DUOC(typeof ra === 'function' ? ra(a.args) : ra));
/** …hỏng. */
const hong = (p, cmd, exception) => dat(p, cmd, () => LOI(exception));

/** Số liệu giả cho màn khuyến mại, đúng hình dạng npp.api.promo.* / promo_admin.* trả về. Trả 3 lượt tham gia giả:
 *  duyệt / từ chối trên màn thì đổi trạng thái ngay trong đó, lượt hỏi sau thấy trạng thái mới. */
function khuyenMai(p) {
  const NPPS = ['NPP Hải Dương', 'NPP Thái Bình'], DUYET = 'Đã duyệt', TU_CHOI = 'Từ chối';
  const diem = (i) => ({ name: 'DP-' + i, point_name: 'Điểm ' + i, address_line: i + ' Trần Phú', phone: null, is_active: true, owner_kind: 'npp', participated: false, participations: 0, approved: 0 });
  gia(p, 'promo.npp_overview', { customer: 'NPP Hải Dương', totals: { points: 45, active_points: 45 }, programs: [], staff: [], points: Array.from({ length: 45 }, (_, i) => diem(i + 1)) });
  gia(p, 'promo.npp_participations', []);
  gia(p, 'promo.payout_progress', { totals: {}, programs: [], rows: [] });

  const ct = { name: 'CT-1', program: 'CT-1', program_name: 'Trưng bày Tết', status: 'Đang chạy' };
  const luot = [[NPPS[0], 'Chờ duyệt'], [NPPS[0], 'Chờ duyệt'], [NPPS[1], TU_CHOI]].map(([npp, workflow_state], i) => ({
    name: 'DPT-' + (i + 1), display_point: 'DP-' + (i + 1), point_name: 'Điểm ' + (i + 1), npp, staff: 'Chị Lan', program_name: ct.program_name, workflow_state }));
  const chuaXet = () => luot.filter((x) => x.workflow_state !== DUYET && x.workflow_state !== TU_CHOI);
  const daDuyet = (rows) => rows.filter((x) => x.workflow_state === DUYET).length;
  const xet = (workflow_state) => (a) => Object.assign(luot.find((x) => x.name === a.name), { workflow_state, reject_reason: a.reason });
  gia(p, 'promo_admin.pending_participations', chuaXet);
  gia(p, 'promo_admin.rejected_participations', () => luot.filter((x) => x.workflow_state === TU_CHOI));
  gia(p, 'promo_admin.state_summary', () => ({ total: luot.length, by_state: {}, points: luot.length, programs: 1 }));
  gia(p, 'promo_admin.programs', () => [{ ...ct, participations: luot.length, approved: daDuyet(luot), pending: chuaXet().length, npp_count: 2 }]);
  gia(p, 'promo_admin.program_detail', () => ({
    program: ct, totals: { participations: luot.length, pending: chuaXet().length, approved: daDuyet(luot) }, coverage: {}, points: [], by_npp: [], pending: chuaXet(),
    by_staff: [{ full_name: 'Chị Lan', total: luot.length, approved: daDuyet(luot), items: luot }],
    participants_by_npp: NPPS.map((c) => { const items = luot.filter((x) => x.npp === c); return { customer: c, customer_name: c, approved: daDuyet(items), items }; }) }));
  gia(p, 'promo_admin.participation_detail', (a) => { const x = luot.find((y) => y.name === a.name);
    return { participation: x, point: { point_name: x.point_name }, program: ct, npp: x.npp, staff: x.staff, image_groups: [{ label: 'Ảnh trưng bày', images: [{ url: '/assets/frappe/images/frappe-favicon.svg' }] }] }; });
  gia(p, 'promo_admin.approve_participation', xet(DUYET));
  gia(p, 'promo_admin.reject_participation', xet(TU_CHOI));
  gia(p, 'promo_admin.payout_progress', { totals: {}, programs: [], rows: [{ participation: 'DPT-1', point_name: 'Điểm 1' }] });
  gia(p, 'promo_admin.participation_payouts', { eligible: true, rounds: [] });
  gia(p, 'promo_admin.points_by_npp', { total: 2, npps: NPPS.map((c, i) => ({ customer: c, customer_name: c, count: 1, active: 1, points: [diem(i + 1)] })) });
  return luot;
}

/** Chờ `dk()` đúng, tối đa 20 giây. */
async function cho(p, dk, viec) {
  for (let i = 0; !(await dk()); i++) { if (i > 400) throw new Error('quá 20 giây chưa ' + viec + ': ' + p.url()); await p.waitForTimeout(50); }
}

/** Chờ màn YÊN: hết khung xương (chỉ kể phần đang hiện: tab chưa mở thì chưa tải), không lượt gọi nào đang bay (trừ lượt đang bị giữ), lặng 0,3 giây. Hoặc tới khi som(). */
async function yen(p, som = () => false) {
  let calm = 0;
  await cho(p, async () => {
    if (som()) return true;
    const busy = p.flying.size > p.held || (!p.held && await p.locator('#npp-view .npp-skeleton:visible').count());
    calm = busy ? 0 : calm + 1;
    return calm > 6;
  }, 'yên');
}

/** Làm 1 việc rồi chờ yên. Trả tên các hàm API đã gọi (xếp theo chữ cái). */
async function step(p, act) {
  p.calls.length = 0; await act(); await p.waitForLoadState('load'); await yen(p);
  return cmds(p);
}
const cmds = (p) => p.calls.map((c) => c.cmd).sort().join(', ');
/** Mở trang từ đầu. Lượt gọi vừa xong mà rời trang ngay thì Playwright có khi không báo là đã xong → quên các lượt của trang cũ. */
const open = async (p, hash) => { await p.goto('about:blank'); p.flying.clear(); return step(p, () => p.goto(BASE + '/npp' + hash)); };
const sang = (p, hash) => p.evaluate((h) => { location.hash = h; }, hash);

const text = (p, sel = '#npp-view') => p.locator(sel).innerText();
const toasts = (p) => p.evaluate(() => window.__toasts.splice(0));      // đọc xong thì xoá
const title = (p) => p.textContent('#npp-header-title');
/** Tên hộp thoại đang mở ('' = không có hộp nào). */
const hop = (p) => p.evaluate(() => document.querySelector('#npp-modal-mount.npp-show h3')?.textContent.trim() || '');
const hash = (p) => decodeURIComponent(new URL(p.url()).hash);
const api = (p, method, args) => p.evaluate(([method, args]) => new Promise((res, rej) => {
  const hong = () => rej(new Error('gọi hỏng ' + method));
  window.frappe.call({ method, args, callback: (r) => res(r.message), error: hong })?.fail?.(hong);      // lỗi 500 chỉ tới .fail()
}), [method, args]);
// Số canvas trên màn có biểu đồ còn sống / tổng số canvas
const charts = (p) => p.evaluate(() => { const c = [...document.querySelectorAll('#npp-view canvas')]; return `${c.filter((e) => [...window.__ch].some((x) => x.el === e)).length}/${c.length}`; });

/** Chạy 1 kịch bản; dừng giữa chừng thì kể là 1 mục hỏng, các kịch bản khác vẫn chạy. */
const kich = (ten, fn) => fn().catch((e) => ok(false, `${ten}: dừng giữa chừng — ${String(e.message).split('\n')[0]}`));

/** Chạy bài: fn(browser) rồi in tổng kết + mã thoát. */
function chay(fn) {
  (async () => {
    const browser = await chromium.launch({ args: ['--no-proxy-server'] });
    await fn(browser);
    await browser.close();
    console.log(fails ? `\n${fails} FAIL` : '\nALL PASS'); process.exit(fails ? 1 : 0);
  })().catch((e) => { console.error('CRASH', String(e.stack || e).slice(0, 900)); process.exit(2); });
}

module.exports = { BASE, ok, mk, giu, den, sua, gia, hong, khuyenMai, cho, yen, step, cmds, open, sang, text, toasts, title, hop, hash, api, charts, kich, chay };
