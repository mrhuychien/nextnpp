// Trình duyệt THẬT + server Frappe THẬT: màn LÀM ĐƠN của /npp (#/ql-ld) báo TỒN KHO và mã THIẾU HÀNG.
// Tồn ở kho "Thành phẩm - HGC" (nhập bằng phiếu kho; kho khác cũng có hàng nhưng KHÔNG được cộng):
// BXSD 168 hộp = 7 thùng (24) · LX 60 = 2 thùng (30) ·
// H15 0 · KNPQ 5 hộp = 0 thùng (10) · TVV 240 = 20 thùng (12).
//   node real_ui_tonkho.js [http://127.0.0.1:8000]      (chạy reset.sh trước)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8000';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const m = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  const errs = [];
  m.on('pageerror', (e) => errs.push('pageerror: ' + e));
  m.on('console', (x) => { if (x.type() === 'error' && !x.text().startsWith('Failed to load resource')) errs.push('console: ' + x.text().slice(0, 300)); });
  m.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(BASE) && !/erpnext-web\.bundle|fallback-thumbnail/.test(r.url())) errs.push(r.status() + ' ' + r.url().replace(BASE, '')); });
  m.on('dialog', (d) => d.accept());
  const card = (code) => m.locator(`.npp-product-card[data-code="${code}"]`);
  const stockText = async (code) => (await card(code).locator('.npp-ld-stock').textContent()).trim();
  const inc = async (code, n) => { for (let i = 0; i < n; i++) await card(code).locator('[data-action="inc"]').click(); };
  const norm = (t) => t.replace(/\s+/g, ' ').trim();

  await m.request.post(BASE + '/api/method/login', { form: { usr: 'ql@example.com', pwd: 'Ql@123456xyz' } });
  await m.goto(BASE + '/npp#/ql-ld'); await m.waitForSelector('.npp-product-card', { timeout: 20000 });
  ok(norm(await m.textContent('#npp-ld-stocknote')).includes('Tồn kho tính theo:') && (await m.getAttribute('#npp-ld-stocknote', 'title')).includes('Thành phẩm - HGC') && !(await m.getAttribute('#npp-ld-stocknote', 'title')).includes('Finished Goods'), 'form ghi rõ tồn kho tính theo kho Thành phẩm - HGC');
  ok(await stockText('BXSD') === 'Tồn 7 thùng' && await stockText('LX') === 'Tồn 2 thùng', `thẻ ghi tồn quy ra thùng nguyên: BXSD "${await stockText('BXSD')}", LX "${await stockText('LX')}"`);
  ok(await stockText('H15') === 'Hết hàng' && (await card('H15').locator('.npp-ld-stock').getAttribute('class')).includes('npp-ld-out'), 'mã tồn 0 ghi "Hết hàng" (đỏ)');
  ok(await m.locator('#npp-ld-shortlist .npp-ld-shortbox').count() === 0, 'giỏ trống: chưa có khối thiếu hàng');
  // đặt trong tồn → chưa báo
  await inc('BXSD', 7);
  ok(await stockText('BXSD') === 'Tồn 7 thùng' && !(await card('BXSD').getAttribute('class')).includes('npp-ld-card-short') && await m.locator('.npp-ld-shortbox').count() === 0, 'đặt đúng bằng tồn (7/7): không báo thiếu');
  // vượt tồn → báo ngay trên thẻ, khối danh sách, thanh tổng
  await inc('BXSD', 3);
  ok(await stockText('BXSD') === 'Tồn 7 thùng · thiếu 3' && (await card('BXSD').getAttribute('class')).includes('npp-ld-card-short'), 'đặt 10 > tồn 7: thẻ viền đỏ, ghi "thiếu 3"');
  await m.click('.npp-dh-tab[data-tab="tet"]');
  ok(await stockText('KNPQ') === 'Hết hàng' && await stockText('TVV') === 'Tồn 20 thùng', 'KNPQ tồn lẻ 5 hộp (< 1 thùng) = hết hàng theo thùng; TVV 20 thùng');
  await inc('KNPQ', 1); await inc('TVV', 5);
  const box = norm(await m.textContent('#npp-ld-shortlist'));
  ok(box.includes('Thiếu hàng so với tồn kho (2 mã)') && box.includes('Sầu riêng BXSD — đặt 10, tồn 7, thiếu 3 thùng') && box.includes('đặt 1, tồn 0, thiếu 1 thùng') && !box.includes('Tết Vạn Vị'), 'khối "Thiếu hàng so với tồn kho": đúng 2 mã, không gồm mã đủ hàng — ' + box.slice(0, 120));
  ok(norm(await m.textContent('#npp-dh-summary')).includes('thiếu 2 mã'), 'thanh tổng: ' + norm(await m.textContent('#npp-dh-summary')));
  await m.screenshot({ path: '/tmp/tonkho_form.png', fullPage: true });
  // giảm về trong tồn → hết báo
  await card('KNPQ').locator('[data-action="dec"]').click();
  ok(norm(await m.textContent('#npp-ld-shortlist')).includes('(1 mã)') && await stockText('KNPQ') === 'Hết hàng', 'bỏ KNPQ khỏi giỏ → còn 1 mã thiếu');
  // bảng xác nhận
  await m.click('#npp-dh-cta'); await m.waitForSelector('#npp-pk-q'); await m.fill('#npp-pk-q', 'Hải Dương'); await m.waitForTimeout(700);
  await m.locator('.npp-pick-row').first().click(); await m.waitForSelector('#npp-review-table', { timeout: 20000 });
  const heads = (await m.locator('#npp-review-table thead th').allTextContents()).map((t) => t.trim());
  ok(JSON.stringify(heads) === JSON.stringify(['Sản phẩm', 'Tồn kho', 'SL thùng']), 'bảng xác nhận có cột Tồn kho: ' + heads.join(' | '));
  ok(norm(await m.textContent('#npp-ld-review-short')).includes('Thiếu hàng so với tồn kho (1 mã)'), 'bảng xác nhận lặp lại danh sách thiếu hàng');
  const row = m.locator('#npp-review-table tr[data-code="BXSD"]');
  ok(norm(await row.locator('.npp-review-stock').textContent()) === 'Tồn 7 thùng · thiếu 3', 'dòng BXSD trong bảng: ' + norm(await row.locator('.npp-review-stock').textContent()));
  for (let i = 0; i < 2; i++) await row.locator('[data-act="dec"]').click();
  ok(norm(await row.locator('.npp-review-stock').textContent()) === 'Tồn 7 thùng · thiếu 1' && norm(await m.textContent('#npp-ld-review-short')).includes('thiếu 1 thùng'), 'giảm BXSD về 8 ngay trong bảng → còn thiếu 1');
  await m.screenshot({ path: '/tmp/npp_tonkho_review.png' });
  // vẫn lưu được (chỉ báo, không chặn) + server báo lại lúc lưu
  await m.click('#npp-dh-confirm'); await m.waitForSelector('#npp-ld-copy', { timeout: 20000 });
  const saved = norm(await m.textContent('#npp-ld-saved-short'));
  ok(saved.includes('Đơn có 1 mã thiếu hàng') && saved.includes('BXSD') && saved.includes('đặt 8, tồn 7, thiếu 1 thùng'), 'đơn vượt tồn VẪN tạo được; hộp thoại báo mã thiếu tại lúc lưu — ' + saved);
  ok(!(await m.textContent('.npp-zalo-msg')).includes('thiếu'), 'nội dung đơn để sao chép không chứa cảnh báo tồn kho');
  await m.click('#npp-ld-delete'); await m.waitForFunction(() => !document.querySelector('#npp-modal-mount.npp-show'), null, { timeout: 15000 });
  ok(errs.length === 0, 'không lỗi trang — ' + JSON.stringify(errs));
  await browser.close();
  console.log(fails ? `\n${fails} FAIL` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('CRASH', e.message.slice(0, 700)); process.exit(2); });
