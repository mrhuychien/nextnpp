// Trình duyệt THẬT + server Frappe THẬT: mở /npp thì màn đầu chỉ dựng MỘT lần (mỗi lượt gọi API đi đúng 1 lần);
// chuyển màn, lùi / tiến, F5 vẫn chạy. Hai chỗ từng làm màn đầu dựng lại:
//   - router.start(): module chạy TRƯỚC DOMContentLoaded nên vừa chạy ngay vừa chạy lại ở sự kiện đó;
//   - shell.js: quản lý không gắn NPP, gán location.hash trước router.start() → hashchange tới sau.
//   node real_ui_motlan.js [http://127.0.0.1:8000]      (chạy reset.sh trước; chỉ đọc, không ghi dữ liệu)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8000';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
// Không ra mạng ngoài. Chart.js (CDN) → bản giả: chỉ cần biết biểu đồ còn sống nằm trên canvas nào.
const CHART = 'window.__ch = window.__ch || new Set(); window.Chart = class { constructor(el) { this.el = el; window.__ch.add(this); } destroy() { window.__ch.delete(this); } };';
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const mk = async (viewport, usr, pwd) => {
    const ctx = await browser.newContext({ viewport });
    await ctx.route((u) => u.origin !== new URL(BASE).origin, (r) => (r.request().url().includes('/chart.js')
      ? r.fulfill({ contentType: 'text/javascript', body: CHART }) : r.fulfill({ contentType: 'text/css', body: '' })));
    const page = await ctx.newPage();
    page.errs = []; page.calls = []; page.flying = 0;
    page.on('pageerror', (e) => page.errs.push('pageerror: ' + e));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) page.errs.push('console: ' + m.text().slice(0, 300)); });
    page.on('request', (r) => {
      page.flying++;
      if (!r.url().startsWith(BASE)) return;
      const u = new URL(r.url()), body = r.postData() || u.search;
      const cmd = new URLSearchParams(body).get('cmd') || (u.pathname.startsWith('/api/method/') ? u.pathname.slice(12) : '');
      if (cmd) page.calls.push({ cmd: cmd.replace(/^npp\.api\./, ''), key: u.pathname + '|' + body });
    });
    page.on('requestfinished', () => page.flying--); page.on('requestfailed', () => page.flying--);
    const lr = await page.request.post(BASE + '/api/method/login', { form: { usr, pwd } });
    if (!lr.ok()) throw new Error('đăng nhập thất bại: ' + usr);
    return page;
  };
  // Làm 1 việc rồi chờ màn YÊN: trang đã load, hết khung xương, không lượt gọi nào đang bay, lặng 0,6 giây.
  // (Chờ "thấy nội dung" thôi là xanh giả: lần dựng thứ hai tới SAU đó.)
  const step = async (p, act) => {
    p.calls.length = 0; await act(); await p.waitForLoadState('load');
    for (let calm = 0, i = 0; calm < 6; i++) {
      if (i > 200) throw new Error('quá 20 giây màn chưa yên: ' + p.url());
      await p.waitForTimeout(100);
      calm = p.flying > 0 || await p.locator('#npp-view .npp-skeleton').count() ? 0 : calm + 1;
    }
    const n = {}; p.calls.forEach((c) => { n[c.key] = (n[c.key] || 0) + 1; });
    return { twice: Object.values(n).filter((x) => x > 1).length, cmds: p.calls.map((c) => c.cmd).sort().join(', '),
      title: await p.evaluate(() => document.getElementById('npp-header-title')?.textContent), url: decodeURIComponent(p.url().replace(BASE, '')) };
  };
  const open = async (p, path) => { await p.goto('about:blank'); return step(p, () => p.goto(BASE + path)); };
  // Số canvas trên màn có biểu đồ còn sống / tổng số canvas (vẽ lên canvas đã bị thay → thiếu).
  const charts = (p) => p.evaluate(() => { const c = [...document.querySelectorAll('#npp-view canvas')]; return `${c.filter((e) => [...window.__ch].some((x) => x.el === e)).length}/${c.length}`; });
  const nav = (r) => `.npp-nav-item[data-route="${r}"]`;

  // ── NPP: mở trang ──
  const n = await mk({ width: 390, height: 800 }, 'npp-test@example.com', 'Npp@123456xyz');
  let s = await open(n, '/npp');
  ok(s.title === 'Trang chủ' && s.cmds === 'dashboard.summary', `NPP mở /npp: mỗi API đúng 1 lần — ${s.cmds}`);
  s = await open(n, '/npp#/thong-ke');
  ok(s.title === 'Thống kê' && s.cmds === 'analytics.kpi, analytics.sales_by_item_group, analytics.sales_by_month, analytics.top_items', `NPP mở thẳng #/thong-ke: mỗi API đúng 1 lần — ${s.cmds}`);
  ok(await charts(n) === '3/3', 'biểu đồ nằm trên canvas đang hiện: ' + await charts(n));
  // ── NPP: chuyển màn, lùi, tiến, F5 — mỗi bước dựng lại đúng 1 lần ──
  s = await step(n, () => n.click(nav('/dat-hang')));
  ok(s.title === 'Đặt hàng' && s.cmds && !s.twice, `bấm Đặt hàng: không lượt gọi trùng — ${s.cmds}`);
  await n.locator('.npp-product-card[data-code="BXSD"] [data-action="inc"]').click();
  s = await step(n, () => n.click(nav('/cong-no')));
  ok(s.title === 'Công nợ' && s.cmds === 'outstanding.ledger_detail', `bấm Công nợ — ${s.cmds}`);
  s = await step(n, () => n.goBack());
  ok(s.title === 'Đặt hàng' && s.cmds && !s.twice && await n.inputValue('.npp-product-card[data-code="BXSD"] .npp-qty-input') === '1', 'nút lùi: về Đặt hàng, giỏ còn BXSD = 1');
  s = await step(n, () => n.goBack());
  ok(s.title === 'Thống kê' && s.cmds.split(', ').length === 4 && await charts(n) === '3/3', 'nút lùi: về Thống kê, vẽ lại đủ 3 biểu đồ');
  s = await step(n, () => n.goForward());
  ok(s.title === 'Đặt hàng' && s.cmds && !s.twice, 'nút tiến: lại Đặt hàng');
  s = await step(n, () => n.reload());
  ok(s.title === 'Đặt hàng' && s.cmds && !s.twice, `F5 tại Đặt hàng: không lượt gọi trùng — ${s.cmds}`);

  // ── quản lý không gắn NPP: /npp tự vào #/quan-ly ──
  const m = await mk({ width: 1200, height: 900 }, 'ql@example.com', 'Ql@123456xyz');
  s = await open(m, '/npp');
  ok(s.url === '/npp#/quan-ly' && s.title === 'Quản lý NPP' && s.cmds === 'manager.overview, manager.sales_matrix', `QUẢN LÝ mở /npp → ${s.url}: mỗi API đúng 1 lần — ${s.cmds}`);
  ok(await charts(m) === '3/3', 'biểu đồ nằm trên canvas đang hiện: ' + await charts(m));
  s = await step(m, () => m.click('.npp-ql-nav a[href="#/ql-sp"]'));
  ok(s.url === '/npp#/ql-sp' && s.cmds && !s.twice, `bấm Sản phẩm: không lượt gọi trùng — ${s.cmds}`);
  s = await step(m, () => m.goBack());
  ok(s.url === '/npp#/quan-ly' && s.cmds === 'manager.overview, manager.sales_matrix', 'nút lùi: về trang tổng quan');
  s = await step(m, () => m.goBack());
  ok(m.url() === 'about:blank', 'lùi thêm: ra khỏi /npp, không bị kéo lại — ' + m.url());

  ok(n.errs.length === 0, 'NPP: không lỗi trang — ' + JSON.stringify(n.errs));
  ok(m.errs.length === 0, 'QUẢN LÝ: không lỗi trang — ' + JSON.stringify(m.errs));
  await browser.close();
  console.log(fails ? `\n${fails} FAIL` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('CRASH', e.message.slice(0, 700)); process.exit(2); });
