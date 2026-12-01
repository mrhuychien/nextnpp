// Trình duyệt THẬT + server Frappe THẬT: màn Ẩn/hiện sản phẩm của /npp và form đặt hàng của NPP.
//   node real_ui.js [http://127.0.0.1:8000]      (dữ liệu: xem đầu real_check.py)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8000';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const mk = async (viewport, usr, pwd) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.errs = [];
    page.on('pageerror', (e) => page.errs.push('pageerror: ' + e));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) page.errs.push('console: ' + m.text().slice(0, 300)); });
    // Bỏ qua: asset erpnext chưa build trên site thử; ảnh fallback .gif không có ở Frappe v16 (lỗi cũ của form).
    page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(BASE) && !/erpnext-web\.bundle|fallback-thumbnail/.test(r.url())) page.errs.push(r.status() + ' ' + r.url().replace(BASE, '')); });
    page.on('dialog', (d) => d.accept());
    const lr = await page.request.post(BASE + '/api/method/login', { form: { usr, pwd } });
    if (!lr.ok()) throw new Error('đăng nhập thất bại: ' + usr);
    return page;
  };
  const sw = (p, scope) => p.locator(`.npp-switch[data-s="${scope}"]`);
  const off = (p, scope) => p.waitForFunction((s) => { const b = document.querySelector(`.npp-switch[data-s="${s}"]`); return b && !b.classList.contains('npp-on'); }, scope, { timeout: 15000 });
  const codes = (p) => p.locator('.npp-product-card').evaluateAll((els) => els.map((e) => e.dataset.code));

  // ── NPP: form ban đầu đủ 2 tab ──
  const n = await mk({ width: 390, height: 800 }, 'npp-test@example.com', 'Npp@123456xyz');
  await n.goto(BASE + '/npp#/dat-hang'); await n.waitForSelector('.npp-product-card[data-code]', { timeout: 20000 });
  ok(await n.locator('.npp-dh-tab').count() === 2, 'NPP: 2 tab');
  ok((await codes(n)).includes('BXSD') && (await codes(n)).includes('LX'), 'NPP: tab Truyền Thống có BXSD, LX');

  // ── quản lý: màn Ẩn/hiện ──
  const m = await mk({ width: 1200, height: 900 }, 'ql@example.com', 'Ql@123456xyz');
  // Vào thẳng #/ql-ht (không bấm qua #/quan-ly lúc trang đó còn đang tải: quan-ly.js có sẵn lỗi
  // ghi vào phần tử đã bị thay khi rời trang giữa chừng — không thuộc phạm vi bài thử này).
  await m.goto(BASE + '/npp#/ql-ht'); await m.waitForSelector('.npp-switch', { timeout: 20000 });
  ok(await m.locator('.npp-ql-nav a.npp-active[href="#/ql-ht"]').count() === 1, 'thanh nav quản lý có mục Ẩn/hiện SP (đang sáng)');
  ok((await m.textContent('#npp-header-title')) === 'Ẩn / hiện sản phẩm' && (await m.textContent('#npp-ht-body')).includes('Cả kênh NPP'), 'mở màn Ẩn/hiện, mặc định cài cho cả kênh NPP');
  ok(await m.locator('.npp-ht-row').count() === 7 && await m.locator('.npp-switch.npp-on').count() === 7, 'cả kênh: 2 dòng nhóm + 5 sản phẩm, hiện hết');
  await sw(m, 'Hàng Tết').click(); await off(m, 'KNPQ');
  ok((await m.locator('.npp-ht-row', { has: sw(m, 'KNPQ') }).locator('.npp-ht-note').textContent()) === 'theo nhóm sản phẩm', 'tắt cả nhóm Hàng Tết → mã Tết ẩn "theo nhóm sản phẩm"');
  await sw(m, 'LX').click(); await off(m, 'LX');
  ok((await m.textContent('#npp-ht-body')).includes('đang ẩn 3 / 5'), 'đếm đang ẩn 3 / 5');
  await m.screenshot({ path: '/tmp/npp_hienthi.png', fullPage: true });

  // ── NPP: KHÔNG tải lại trang, chỉ bấm sang tab khác rồi quay lại form ──
  await n.click('.npp-nav-item[data-route="/"]'); await n.waitForTimeout(800);
  await n.click('.npp-nav-item[data-route="/dat-hang"]'); await n.waitForSelector('.npp-product-card[data-code]');
  // Site thử chỉ có 2/28 mã Tết (mã không có trên ERP vẫn chiếm chỗ trong tab, hiện "Lỗi: <mã>" như
  // trước giờ) nên tab Tết còn; trên site thật đủ mã thì ẩn cả nhóm là tab biến mất.
  await n.waitForFunction(() => !document.querySelector('.npp-product-card[data-code="LX"]'), null, { timeout: 15000 });
  const c1 = await codes(n);
  ok(!c1.includes('LX') && c1.includes('BXSD'), 'NPP mở lại form (không tải lại trang): mất LX, còn ' + c1.filter(Boolean));
  await n.click('.npp-dh-tab[data-tab="tet"]'); await n.waitForTimeout(1500);
  const cTet = await codes(n);
  ok(!cTet.includes('KNPQ') && !cTet.includes('TVV'), 'tab Hàng Tết: KNPQ, TVV đã ẩn');
  await n.click('.npp-dh-tab[data-tab="traditional"]'); await n.waitForSelector('.npp-product-card[data-code="BXSD"]');
  await n.screenshot({ path: '/tmp/npp_form.png' });
  // đặt 1 đơn với mã còn hiện
  await n.locator('.npp-product-card[data-code="BXSD"] [data-action="inc"]').click();
  await n.click('#npp-dh-cta'); await n.waitForSelector('#npp-dh-confirm'); await n.click('#npp-dh-confirm');
  await n.waitForSelector('#npp-su-manage', { timeout: 20000 });
  ok((await n.textContent('.npp-zalo-msg')).includes('TỔNG THÙNG: 1 thùng'), 'NPP vẫn đặt được đơn với mã còn hiện');
  await n.click('#npp-modal-close');

  // ── quản lý: cài riêng cho 1 NPP (đè kênh) ──
  await m.click('#npp-ht-pick'); await m.waitForSelector('.npp-pick-row'); await m.locator('.npp-pick-row').first().click();
  await m.waitForFunction(() => location.hash.startsWith('#/ql-ht?c='));
  // chờ bảng của NPP vừa chọn vẽ xong (không bắt nhầm bảng cả kênh đang còn trên màn hình)
  await m.waitForFunction(() => (document.getElementById('npp-ht-body')?.textContent || '').includes('Riêng NPP này'), null, { timeout: 15000 });
  ok((await m.locator('.npp-ht-row', { has: sw(m, 'LX') }).locator('.npp-ht-note').textContent()) === 'theo kênh', 'cấp 1 NPP: dòng ẩn ghi "theo kênh"');
  await sw(m, 'LX').click();
  await m.waitForFunction(() => document.querySelector('.npp-switch[data-s="LX"]').classList.contains('npp-on'), null, { timeout: 15000 });
  // NPP đang đứng sẵn ở form → sang trang khác rồi quay lại (cùng URL thì trình duyệt không vẽ lại).
  await n.click('.npp-nav-item[data-route="/"]'); await n.waitForTimeout(800);
  await n.click('.npp-nav-item[data-route="/dat-hang"]');
  const reopened = await n.waitForSelector('.npp-product-card[data-code="LX"]', { timeout: 15000 }).then(() => true, () => false);
  ok(reopened, 'NPP được mở riêng LX (đè cài đặt của kênh)');
  // ── xoá cài đặt riêng → về mặc định ──
  await m.click('#npp-ht-reset'); await off(m, 'LX');
  await m.goto(BASE + '/npp#/ql-ht');
  await m.waitForFunction(() => (document.getElementById('npp-ht-body')?.textContent || '').includes('Áp dụng cho mọi NPP'), null, { timeout: 15000 });
  await m.waitForSelector('#npp-ht-reset:not([disabled])'); await m.click('#npp-ht-reset');
  await m.waitForFunction(() => document.querySelectorAll('.npp-switch.npp-on').length === 7, null, { timeout: 15000 });
  await n.click('.npp-nav-item[data-route="/"]'); await n.waitForTimeout(800);
  await n.click('.npp-nav-item[data-route="/dat-hang"]'); await n.waitForSelector('.npp-product-card[data-code]');
  await n.click('.npp-dh-tab[data-tab="tet"]');
  await n.waitForSelector('.npp-product-card[data-code="TVV"]', { timeout: 15000 });
  ok((await codes(n)).includes('KNPQ'), 'xoá hết cài đặt → NPP thấy lại mã Tết');
  ok(m.errs.length === 0, 'QUẢN LÝ: không lỗi trang — ' + JSON.stringify(m.errs));
  ok(n.errs.length === 0, 'NPP: không lỗi trang — ' + JSON.stringify(n.errs));
  await browser.close();
  console.log(fails ? `\n${fails} FAIL` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('CRASH', e.message.slice(0, 700)); process.exit(2); });
