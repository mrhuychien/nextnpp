// Trình duyệt THẬT + server Frappe THẬT: màn LÀM ĐƠN của quản lý kênh (/npp#/ql-ld) — làm giỏ,
// gán cho 1 NPP bất kỳ, không hiện đơn giá; sửa đơn, đổi NPP, xoá đơn.
//   node real_ui_lamdon.js [http://127.0.0.1:8000]      (dữ liệu: xem đầu real_check.py; chạy reset.sh trước)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8000';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const m = await ctx.newPage();
  const errs = [];
  m.on('pageerror', (e) => errs.push('pageerror: ' + e));
  m.on('console', (x) => { if (x.type() === 'error' && !x.text().startsWith('Failed to load resource')) errs.push('console: ' + x.text().slice(0, 300)); });
  m.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(BASE) && !/erpnext-web\.bundle|fallback-thumbnail/.test(r.url())) errs.push(r.status() + ' ' + r.url().replace(BASE, '')); });
  m.on('dialog', (d) => d.accept());
  const call = (method, args) => m.evaluate(([method, args]) => new Promise((res, rej) => window.frappe.call({ method, args, callback: (r) => res(r.message), error: rej })), [method, args]);
  const card = (code) => m.locator(`.npp-product-card[data-code="${code}"]`);
  const pick = async (q) => { await m.waitForSelector('#npp-pk-q'); await m.fill('#npp-pk-q', q); await m.waitForTimeout(700); await m.locator('.npp-pick-row').first().click(); };
  const HAS_MONEY = /\d[\d.]*\s?(đ|₫|VNĐ)/;

  // Quản lý chỉ có role Sales Manager (không đọc được Item qua frappe.client) — màn này vẫn phải chạy.
  const lr = await m.request.post(BASE + '/api/method/login', { form: { usr: 'ql@example.com', pwd: 'Ql@123456xyz' } });
  ok(lr.ok(), 'quản lý kênh đăng nhập');
  await m.goto(BASE + '/npp#/ql-ld'); await m.waitForSelector('.npp-product-card', { timeout: 20000 });
  await call('npp.api.accounts.create_customer', { customer_name: 'NPP Thái Bình', with_account: 0 });
  ok((await m.textContent('#npp-header-title')) === 'Làm đơn' && await m.locator('.npp-ql-nav a.npp-active[href="#/ql-ld"]').count() === 1, 'mở màn Làm đơn từ thanh quản lý');
  ok((await m.textContent('.npp-ld-customer')).includes('Chưa chọn NPP'), 'thẻ NPP: chưa chọn');
  const tabs = (await m.locator('.npp-dh-tab').allTextContents()).map((t) => t.trim());
  ok(tabs.length === 2 && tabs[0].includes('Truyền Thống'), 'giao diện như form đặt hàng: 2 tab — ' + tabs.join(' | '));
  ok((await card('BXSD').locator('.npp-product-price').textContent()).trim() === '24 hộp / thùng', 'thẻ sản phẩm hiện quy cách thay cho giá');
  ok(!HAS_MONEY.test(await m.textContent('#npp-view')), 'KHÔNG có đơn giá / tiền trên form');
  ok(await m.locator('.npp-product-card').count() === 3, 'chỉ hiện mã có trên ERP (không có thẻ "Lỗi: <mã>")');

  // làm giỏ TRƯỚC, chưa chọn NPP
  await card('BXSD').locator('[data-action="inc"]').click(); await card('BXSD').locator('[data-action="inc"]').click();
  await m.click('.npp-dh-tab[data-tab="tet"]'); await card('TVV').locator('[data-action="inc"]').click();
  ok((await m.textContent('#npp-dh-summary')).replace(/\s+/g, ' ').trim() === '3 thùng · 0.05 m³ · chưa gán NPP', 'thanh tổng: ' + (await m.textContent('#npp-dh-summary')).replace(/\s+/g, ' ').trim());
  await call('npp.api.hienthi.set_rule', { party_type: 'Customer', party: 'NPP Hải Dương', scope_type: 'Item', scope: 'TVV', visible: 0 });
  await m.click('#npp-dh-cta'); await pick('Hải Dương');
  await m.waitForSelector('#npp-review-table', { timeout: 20000 });
  ok((await m.textContent('#npp-ld-review-name')).trim() === 'NPP Hải Dương', 'Lên đơn khi chưa có NPP → chọn NPP → vào thẳng bảng xác nhận');
  const rowCodes = await m.locator('#npp-review-table tbody tr').evaluateAll((els) => els.map((e) => e.dataset.code));
  ok(JSON.stringify(rowCodes) === JSON.stringify(['BXSD']), 'mã đang ẩn với NPP vừa chọn tự rời giỏ: còn ' + rowCodes);
  const heads = (await m.locator('#npp-review-table thead th').allTextContents()).map((t) => t.trim());
  ok(JSON.stringify(heads) === JSON.stringify(['Sản phẩm', 'Tồn kho', 'SL thùng']) && !HAS_MONEY.test(await m.textContent('.npp-modal-content')), 'bảng xác nhận: Sản phẩm + Tồn kho + SL thùng, không có tiền');
  await m.fill('#npp-dh-note', 'NPP gọi điện'); await m.click('#npp-dh-confirm');
  await m.waitForSelector('#npp-ld-copy', { timeout: 20000 });
  const msg1 = await m.textContent('.npp-zalo-msg');
  ok(msg1.includes('Nhà Phân Phối: NPP Hải Dương') && msg1.includes('TỔNG THÙNG: 2 thùng') && !msg1.includes('TỔNG TIỀN') && !HAS_MONEY.test(msg1), 'tạo đơn xong: nội dung đơn không có tiền');
  const name1 = /Đơn hàng: (\S+)/.exec(msg1)[1];
  await m.screenshot({ path: '/tmp/npp_lamdon.png' });

  // Sửa đơn → đổi NPP
  await m.click('#npp-ld-edit'); await m.waitForSelector('.npp-ld-picked');
  await m.waitForFunction(() => document.querySelector('.npp-product-card[data-code="BXSD"] .npp-qty-input')?.value === '2', null, { timeout: 15000 });
  ok((await m.textContent('#npp-ld-name')).trim() === 'NPP Hải Dương' && (await m.textContent('#npp-view')).includes('Đang sửa đơn ' + name1), 'Sửa đơn: nạp lại NPP + số lượng, mở đúng tab có hàng');
  await m.click('#npp-ld-pick'); await pick('Thái Bình');
  await m.waitForFunction(() => document.getElementById('npp-ld-name')?.textContent.trim() === 'NPP Thái Bình', null, { timeout: 15000 });
  await card('BXSD').locator('[data-action="inc"]').click();
  await m.click('#npp-dh-cta'); await m.waitForSelector('#npp-dh-confirm');
  ok((await m.textContent('.npp-modal-content')).includes('chuyển đơn sang NPP này') && await m.inputValue('#npp-dh-note') === 'NPP gọi điện', 'đổi NPP khi sửa: có cảnh báo chuyển đơn, giữ ghi chú');
  await m.click('#npp-dh-confirm'); await m.waitForSelector('#npp-ld-copy', { timeout: 20000 });
  const msg2 = await m.textContent('.npp-zalo-msg');
  const name2 = /Đơn hàng: (\S+)/.exec(msg2)[1];
  ok(name2 !== name1 && (await m.textContent('.npp-modal-content')).includes(name1) && msg2.includes('Nhà Phân Phối: NPP Thái Bình') && msg2.includes('TỔNG THÙNG: 3 thùng'), `đổi NPP: đơn mới ${name2} thay ${name1}`);
  ok((await m.evaluate(() => location.hash)) === '#/ql-ld', 'sau khi lưu: rời chế độ sửa');
  const g = await call('npp.api.orders.staff_get_order', { name: name2 });
  ok(g.customer === 'NPP Thái Bình' && g.items.length === 1 && g.items[0].cases === 3, 'đơn mới trên server: đúng NPP, 3 thùng');
  await m.click('#npp-ld-delete'); await m.waitForFunction(() => !document.querySelector('#npp-modal-mount.npp-show'), null, { timeout: 15000 });
  const clean = errs.slice();      // chốt lỗi TRƯỚC lượt gọi cố ý thất bại dưới đây (server in traceback ra console)
  const gone = await call('npp.api.orders.staff_get_order', { name: name2 }).then(() => false, () => true);
  ok(gone, 'Xóa đơn ngay sau khi tạo');
  await call('npp.api.hienthi.clear_rules', { party_type: 'Customer', party: 'NPP Hải Dương' });
  ok(clean.length === 0, 'không lỗi trang — ' + JSON.stringify(clean));
  await browser.close();
  console.log(fails ? `\n${fails} FAIL` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('CRASH', e.message.slice(0, 700)); process.exit(2); });
