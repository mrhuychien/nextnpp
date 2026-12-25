// Trình duyệt THẬT + server Frappe THẬT: nút "Làm mới" ở đầu trang hỏi lại máy chủ cho màn đang đứng rồi vẽ lại tại chỗ.
// Từng có: nút chỉ phát sự kiện npp:refresh không ai nghe → 0 lượt gọi API mà vẫn báo "Đã làm mới dữ liệu".
//   node real_ui_lammoi.js [http://127.0.0.1:8000]      (chạy reset.sh trước)
const { BASE, ok, mk, giu, den, sua, gia, hong, khuyenMai, cho, yen, step, cmds, open, sang, text, toasts, hash, api, charts, kich, chay } = require('./ui_chung.js');
const NUT = '#npp-btn-refresh', XONG = 'ℹ Đã làm mới dữ liệu', LOI = 'Máy chủ bận (thử)', HONG = '✕ Chưa làm mới được dữ liệu: ' + LOI;
const nav = (r) => `.npp-nav-item[data-route="${r}"]`;
const the = (p, ma, sel = '') => p.locator(`.npp-product-card[data-code="${ma}"] ${sel}`);
const lamMoi = async (p) => { await toasts(p); return step(p, () => p.click(NUT)); };      // trả các hàm API đã gọi
const tat = (p) => p.locator(NUT).isDisabled();
const soTien = (s) => Number(s.replace(/\D/g, ''));

// ── Bản thân cái nút ──
async function cuaNut(p) {
  await open(p, '#/cong-no');
  const goi = await lamMoi(p), bao = await toasts(p);
  ok(goi === 'outstanding.ledger_detail' && bao.join() === XONG, `Công nợ, bấm Làm mới: hỏi lại máy chủ đúng 1 lần rồi báo xong — ${goi || 'KHÔNG gọi gì'} · ${bao}`);

  let g = giu(p, 'outstanding.ledger_detail'); p.calls.length = 0;
  await p.click(NUT); await den(p, g);
  await p.evaluate((s) => { document.querySelector(s).click(); document.querySelector(s).click(); }, NUT); await yen(p);
  const luc = [await tat(p), await p.getAttribute(NUT, 'aria-busy'), await toasts(p), p.calls.length].join();
  g.giao(); await yen(p);
  ok(luc === 'true,true,,1' && !(await tat(p)) && (await toasts(p)).join() === XONG, 'số mới chưa về: nút tắt, bấm nữa không gọi chồng, chưa báo gì; vẽ xong mới bật lại và báo — ' + luc);

  g = giu(p, 'outstanding.ledger_detail'); await p.click(NUT); await den(p, g);
  await step(p, () => p.click(nav('/don-hang')));
  let luc2 = 'nút vẫn tắt';
  if (!(await tat(p))) {
    const g2 = giu(p, 'client.get_list'); await p.click(NUT); await den(p, g2);
    g.giao(); await yen(p);
    luc2 = [await tat(p), await toasts(p)].join();
    g2.giao(); await yen(p);
  } else { g.giao(); await yen(p); }
  ok(luc2 === 'true,' && (await toasts(p)).join() === XONG && !(await tat(p)), 'đang làm mới mà sang màn khác: nút dùng được ngay ở màn mới; lượt cũ về muộn không báo xong, không bật nút thay lượt mới — ' + luc2);

  const thoi = hong(p, 'client.get_list', LOI); await open(p, '#/don-hang'); await lamMoi(p);
  const van = (await text(p)).includes(LOI) && (await toasts(p)).join() === HONG && !(await tat(p));
  thoi(); await lamMoi(p);
  ok(van && !(await text(p)).includes(LOI) && (await toasts(p)).join() === XONG, 'màn đang báo lỗi: Làm mới vẫn hỏng thì báo hỏng, máy chủ chạy lại thì Làm mới là ra danh sách');
  let rot = true; await p.route('**/views/thong-ke.js*', (r) => (rot ? r.abort() : r.fallback()));
  await open(p, '#/thong-ke');
  const loiTrang = (await text(p)).includes('Lỗi tải trang'); rot = false; await lamMoi(p);
  ok(loiTrang && (await text(p)).includes('Phân tích kinh doanh') && (await toasts(p)).join() === XONG, 'màn "Lỗi tải trang" (rớt mạng lúc mở): Làm mới dựng lại được màn');
}

// ── Trang chủ: số liệu nhớ sẵn 2 phút trong store ──
async function trangChu(p) {
  let nhap = 1; sua(p, 'dashboard.summary', (d) => ({ ...d, draft_count: nhap }));
  const so = async () => (await text(p)).match(/(\d+) nháp/)[1];
  const raVao = async () => { await step(p, () => p.click(nav('/don-hang'))); return step(p, () => p.click(nav('/'))); };
  await open(p, '#/'); nhap = 2;
  const nho = [await raVao(), await so()].join(), goi = await lamMoi(p);
  ok(nho === ',1' && goi === 'dashboard.summary' && await so() === '2', `Trang chủ: số đang nhớ sẵn cũng được hỏi lại — ${goi || 'KHÔNG gọi gì'}, nháp 1 → ${await so()}`);

  nhap = 3; let g = giu(p, 'dashboard.summary'); await open(p, '#/');
  nhap = 4; await lamMoi(p);
  g.giao(); await yen(p);
  let ra = [await so(), await raVao(), await so()].join();
  ok(ra === '4,,4', 'số của lượt mở trang về SAU số vừa làm mới: không vẽ đè, cũng không được nhớ lại — ' + ra);

  nhap = 5; g = giu(p, 'dashboard.summary'); await p.click(NUT); await den(p, g);
  nhap = 6; await raVao();
  g.giao(); await yen(p);
  ra = [await so(), await raVao(), await so()].join();
  ok(ra === '6,,6', 'đang làm mới mà ra vào lại trang chủ, số cũ hơn về sau: cũng vậy — ' + ra);
}

// ── Đặt hàng: giỏ, tab, ô tìm giữ nguyên; giá và mã ẩn theo máy chủ ──
async function datHang(p) {
  const tong = () => text(p, '#npp-dh-summary');
  const loc = () => p.evaluate(() => [document.querySelector('.npp-dh-tab.npp-active').dataset.tab, document.getElementById('npp-dh-search').value, [...document.querySelectorAll('.npp-product-card')].filter((c) => c.checkVisibility()).map((c) => c.dataset.code)].join());
  await open(p, '#/dat-hang');
  const giaCu = soTien((await the(p, 'BXSD', '.npp-product-price').innerText()).split('đ')[0]);
  for (const ma of ['BXSD', 'BXSD', 'LX']) await the(p, ma, '[data-action="inc"]').click();
  await step(p, () => p.click('.npp-dh-tab[data-tab="tet"]'));
  const ten = await the(p, 'KNPQ', 'h6').innerText(); await p.fill('#npp-dh-search', ten); await yen(p);
  const truoc = await loc();
  gia(p, 'hienthi.hidden_for_me', ['LX']);
  sua(p, 'client.get_list', (rows, a) => (a.doctype === 'Item Price' ? rows.map((x) => ({ ...x, price_list_rate: x.price_list_rate * 2 })) : rows));
  await lamMoi(p);
  const t = await tong();
  ok(truoc === `tet,${ten},KNPQ` && await loc() === truoc && t.startsWith('2 thùng') && soTien(t.split('·')[1]) === giaCu * 4, `Đặt hàng: tab, ô tìm giữ nguyên; giỏ còn BXSD 2 thùng tính theo giá mới, mã vừa bị ẩn rời giỏ — ${await loc()} · ${t}`);
  await step(p, () => p.click('.npp-dh-tab[data-tab="traditional"]'));
  ok(await the(p, 'BXSD', '.npp-qty-input').inputValue() === '2' && !(await the(p, 'LX').count()), 'tab Truyền Thống: BXSD vẫn 2, LX không còn');

  const g = giu(p, 'client.get_list'); await p.click(NUT); await den(p, g);
  await the(p, 'BXSD', '.npp-qty-input').click(); await p.waitForSelector('#npp-numpad');
  g.giao(); await yen(p);
  await p.keyboard.press('7'); await p.keyboard.press('Enter');
  ok(await the(p, 'BXSD', '.npp-qty-input').inputValue() === '7' && (await tong()).startsWith('7 thùng'), 'đang bấm bàn phím số mà lưới vẽ lại: số vẫn vào đúng ô — ' + await tong());
}

// ── Màn quản lý có nhiều phần / ô nhập / lựa chọn ──
async function quanLy(p) {
  await open(p, '#/quan-ly'); await step(p, () => p.selectOption('#npp-ql-period', '12')); await p.fill('#npp-ql-search', 'dương');
  let g = giu(p, 'manager.sales_matrix'); p.calls.length = 0; await toasts(p);
  await p.click(NUT); await den(p, g); await yen(p);
  const luc = [await tat(p), await toasts(p)].join();
  g.giao(); await yen(p);
  const kq = [cmds(p), p.calls.find((c) => c.cmd === 'manager.overview')?.args.months, await p.inputValue('#npp-ql-period'), await p.inputValue('#npp-ql-search'), await charts(p)].join(' · ');
  ok(luc === 'true,' && kq === 'manager.overview, manager.sales_matrix · 12 · 12 · dương · 3/3' && !(await tat(p)), 'Tổng quan: hỏi lại đúng kỳ đang chọn, đợi cả bảng theo tháng vẽ xong mới bật nút; ô tìm, 3 biểu đồ còn đủ — ' + kq);
  g = giu(p, 'manager.overview'); await open(p, '#/quan-ly');
  await p.click(NUT); await yen(p); g.giao(); await yen(p);
  ok(cmds(p) === 'manager.overview, manager.overview, manager.sales_matrix' && await charts(p) === '3/3', 'bấm Làm mới lúc trang còn đang mở: bỏ hẳn lượt mở dở, không hỏi bảng theo tháng 2 lần — ' + cmds(p));
  g = giu(p, 'manager.overview'); await toasts(p); await p.click(NUT); await den(p, g);
  await step(p, () => p.selectOption('#npp-ql-period', '12')); const ky = await text(p, '#npp-ql-kpis');
  g.giao(); await yen(p);
  ok(/12 tháng/i.test(ky) && await text(p, '#npp-ql-kpis') === ky && !(await toasts(p)).length && !(await tat(p)), 'đang làm mới mà đổi kỳ: số của kỳ cũ về sau thì bỏ, không báo xong, nút bật lại — ' + ky.split('\n')[0]);

  sua(p, 'manager.targets', (d) => ({ ...d, rows: ['A', 'B', 'C'].map((c) => ({ ...d.rows[0], customer: 'NPP ' + c, customer_name: 'NPP ' + c, monthly_target: 5e6 })) }));
  const o = (c) => p.locator('#npp-tg-table tbody tr', { hasText: 'NPP ' + c }).locator('.npp-tg-input');
  await open(p, '#/ql-target'); await o('A').fill('111 tr');
  await o('B').click(); await p.keyboard.press('Control+A'); await p.keyboard.type('22');
  g = giu(p, 'manager.targets'); await p.evaluate((s) => document.querySelector(s).click(), NUT); await den(p, g);      // con trỏ không rời ô B
  g.giao(); await yen(p); await p.keyboard.type('2 tr'); await p.keyboard.press('Tab');
  const mt = (await Promise.all(['A', 'B', 'C'].map((c) => o(c).inputValue()))).join();
  ok(mt === '111.000.000,222.000.000,5.000.000', 'Mục tiêu: ô đã gõ mà chưa lưu còn nguyên, ô đang gõ dở thì gõ tiếp được — ' + mt);

  await open(p, '#/ql-npp?c=NPP Hải Dương');
  sua(p, 'manager.npp_list', (rows) => rows.filter((r) => r.customer !== 'NPP Hải Dương')); await lamMoi(p);
  ok(await p.inputValue('#npp-d-pick') === '' && hash(p) === '#/ql-npp', 'Chi tiết NPP: NPP đang xem vừa rời danh sách → về màn chọn NPP — ' + hash(p));

  khuyenMai(p); await open(p, '#/ql-km'); await step(p, () => p.click('#km-subtabs [data-t="db"]'));
  await p.click('.km-grp-head:has-text("NPP Thái Bình")');
  sua(p, 'promo_admin.points_by_npp', (d) => ({ ...d, npps: d.npps.slice().reverse() })); await lamMoi(p);
  const nhom = await p.evaluate(() => [...document.querySelectorAll('.km-grp-head')].map((h) => h.querySelector('h3').textContent.trim() + (h.nextElementSibling.hidden ? '' : ' đang xổ')).join());
  ok(nhom === '▾ NPP Thái Bình đang xổ,▸ NPP Hải Dương', 'Khuyến mại (quản lý): nhóm đang xổ vẫn xổ dù thứ tự nhóm đổi — ' + nhom);
}

async function khuyenMaiNpp(p) {
  khuyenMai(p); await open(p, '#/khuyen-mai?t=db');
  const dau = async () => [await text(p, '#npp-km-ptlist .npp-pager-info'), await p.locator('#npp-km-ptlist tbody strong').first().innerText(), await p.locator('#npp-km-ptlist tbody .npp-km-chk').first().isChecked()].join(' · ');
  await p.click('#npp-km-ptlist [data-pt-next]'); await p.locator('#npp-km-ptlist tbody .npp-km-chk').first().check();
  const truoc = await dau();
  sua(p, 'promo.npp_overview', (d) => ({ ...d, points: d.points.map((x) => ({ ...x, point_name: x.point_name + ' mới' })) })); await lamMoi(p);
  ok(truoc === 'Trang 2/3 · 45 dòng · Điểm 21 · true' && await dau() === 'Trang 2/3 · 45 dòng · Điểm 21 mới · true', 'Khuyến mại (NPP): vẫn trang 2, điểm đã tích vẫn tích, tên mới hiện ra — ' + await dau());
}

// ── Soát MỌI màn: Làm mới lúc vừa mở xong, sau khi gõ / chọn vào mọi ô (một lần cho hỏng, một lần chạy), và lúc màn
//    còn đang mở dở ──
// Chụp những thứ phải y nguyên khi máy chủ trả lại đúng số liệu cũ.
const chup = (p) => p.evaluate(() => { const v = document.getElementById('npp-view'), o = document.activeElement;
  return { khung: (v.__so ??= Math.random()), chu: v.innerText, o: [...v.querySelectorAll('input, select, textarea')].map((e) => (e.type === 'checkbox' ? e.checked : e.value)).join('|'), dung: [o.id, o.selectionStart].join(), cuon: Math.round(scrollY) }; });
const khac = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k]).map((k) => `${k} ${JSON.stringify(a[k]).slice(0, 80)} → ${JSON.stringify(b[k]).slice(0, 80)}`);
const dien = (p) => p.evaluate(() => {
  const v = document.getElementById('npp-view'), bao = (e) => ['input', 'change'].forEach((t) => e.dispatchEvent(new Event(t, { bubbles: true })));
  const cac = (sel) => [...v.querySelectorAll(sel)].filter((e) => e.checkVisibility() && !e.readOnly && !e.disabled);
  cac('[data-action="inc"]')[0]?.click();
  cac('select').forEach((e) => { if (e.options[1]) { e.selectedIndex = e.selectedIndex === 1 && e.options[2] ? 2 : 1; bao(e); } });
  const chu = cac('input, textarea').filter((e) => ['text', 'search', 'number', 'textarea'].includes(e.type));
  chu.forEach((e) => { e.value = e.type === 'number' ? '7' : 'a'; bao(e); });
  const o = chu.find((e) => e.type !== 'number'); if (o) { o.focus(); o.setSelectionRange(0, 0); }
});
// Ghi lại thứ tự: nút tắt → màn vẽ lại → nút bật (còn vẽ sau khi nút đã bật = bật sớm).
const theoDoi = (p) => p.evaluate((s) => { const nut = document.querySelector(s); window.__tt = []; window.__mo?.disconnect();
  window.__mo = new MutationObserver((ms) => ms.forEach((m) => { const x = m.target === nut ? 'nút' : 'vẽ'; if (window.__tt.at(-1) !== x) window.__tt.push(x); }));
  window.__mo.observe(nut, { attributeFilter: ['disabled'] }); window.__mo.observe(document.getElementById('npp-view'), { childList: true, subtree: true }); }, NUT);
// `man`: [route, những lượt gọi lúc mở mà Làm mới không cần gọi lại]
async function soat(p, man, ra) {
  const bam = () => step(p, () => p.evaluate((s) => document.querySelector(s).click(), NUT));      // không dời con trỏ khỏi ô đang gõ
  for (const [r, bo = ''] of man) {
    const can = (await open(p, r)).split(', '); bo.split(', ').forEach((c) => c && can.splice(can.indexOf(c), 1));
    const xau = [], goc = (await chup(p)).chu;
    const lan = async (ten, chay, baoGi) => {
      await p.evaluate(() => scrollTo(0, 250)); await toasts(p);
      const a = await chup(p); await theoDoi(p); const goi = await bam(), b = await chup(p), bao = (await toasts(p)).join(), tt = (await p.evaluate(() => window.__tt)).join('→');
      ra.cuon += a.cuon > 0; xau.push(...khac(a, b).map((x) => `${ten}: đổi ${x}`));
      if (bao !== baoGi) xau.push(`${ten}: báo "${bao}"`);
      if (chay && goi !== can.join(', ')) xau.push(`${ten}: gọi ${goi || 'không gì'}, cần ${can.join(', ')}`);
      if (tt !== (chay ? 'nút→vẽ→nút' : 'nút')) xau.push(`${ten}: thứ tự ${tt}`);
    };
    await lan('lần 1', true, XONG);
    await dien(p); await yen(p);
    const thoi = hong(p, '*', LOI); await lan('máy chủ hỏng', false, HONG); thoi();
    await lan('sau khi gõ', true, XONG);

    const g = giu(p, '*'); await open(p, r); await bam();      // lượt gọi đầu tiên của lần mở chưa về
    const a = await chup(p), bao = (await toasts(p)).join(); p.calls.length = 0;
    g.giao(); await yen(p); const b = await chup(p), them = [cmds(p), await toasts(p)].join('');
    if (a.chu !== goc || bao !== XONG) xau.push(`lúc mở dở: báo "${bao}", màn là ${JSON.stringify(a.chu.slice(0, 80))}`);
    if (khac(a, b).length || them) xau.push(`lượt mở dở về sau: đổi ${khac(a, b)} ${them}`);
    ra.man.push(r); if (xau.length) ra.xau.push(...xau.map((x) => `${r} — ${x}`));
  }
}

chay(async (browser) => {
  const NPP = ['npp-test@example.com', 'Npp@123456xyz'], QL = ['ql@example.com', 'Ql@123456xyz'], may = { width: 1200, height: 900 }, dt = { width: 390, height: 800 };
  const [n, ...ps] = await Promise.all([...[1, 2, 3, 4].map(() => mk(browser, dt, ...NPP)), ...[1, 2, 3].map(() => mk(browser, may, ...QL))]);
  await open(n, '#/don-hang');
  const don = (await api(n, 'npp.api.orders.create_order', { items: [{ item_code: 'BXSD', cases: 2 }] })).name;
  const [n2, n3, s1, m, s2, s3] = ps; [s1, s2, s3].forEach(khuyenMai);
  const ra = { man: [], xau: [], cuon: 0 };
  await Promise.all([kich('nút Làm mới', () => cuaNut(n)), kich('Trang chủ', () => trangChu(n2)).then(() => kich('Khuyến mại (NPP)', () => khuyenMaiNpp(n2))), kich('Đặt hàng', () => datHang(n3)), kich('Quản lý', () => quanLy(m)), ...[
    [s1, [['#/'], ['#/dat-hang'], ['#/dat-hang?edit=' + don, 'client.get, client.get_list, client.get_list'], ['#/don-hang'], ['#/don-hang/' + don], ['#/cong-no'], ['#/khuyen-mai?t=db'], ['#/khuyen-mai?t=tt'], ['#/thong-ke']]],
    [s2, [['#/quan-ly'], ['#/ql-sp'], ['#/ql-npp?c=NPP Hải Dương'], ['#/ql-target'], ['#/ql-alert'], ['#/ql-debt'], ['#/ql-tet']]],
    [s3, [['#/ql-ds'], ['#/ql-km'], ['#/ql-bot'], ['#/ql-tk'], ['#/ql-ht?c=NPP Hải Dương', 'hienthi.status'], ['#/ql-ld'], ['#/ql-ld?edit=' + don, 'orders.staff_get_order']]],
  ].map(([p, man]) => kich('soát ' + man[0] + '…', () => soat(p, man, ra)))]);
  ok(!ra.xau.length && ra.cuon > 9, `soát ${ra.man.length} màn: hỏi lại đủ, mỗi thứ 1 lần; ô đã gõ, bộ lọc, con trỏ, chỗ cuộn y nguyên; hỏng thì giữ màn và báo` + (ra.xau.length ? ` — SAI ${ra.xau.length}:\n     ` + ra.xau.slice(0, 14).join('\n     ') : ''));
  const khai = [...(await (await n.request.get(BASE + '/assets/npp/npp/shell.js')).text()).matchAll(/'(\/[^']*)'\s*: \(\) => import/g)].map((x) => x[1]);
  const thieu = khai.filter((r) => !ra.man.some((x) => x.slice(1).split('?')[0] === r));
  ok(khai.length > 15 && !thieu.length, `không sót màn nào khai trong shell.js (${khai.length} màn) — ` + JSON.stringify(thieu));
  // Trang có lượt gọi bị làm hỏng cố ý thì lỗi ghi ra console là đúng → chỉ kể lỗi không ai bắt.
  const errs = [...new Set([n, ...ps].flatMap((p) => p.errs.filter((e) => ![n, s1, s2, s3].includes(p) || e.startsWith('pageerror'))))];
  ok(!errs.length, 'không lỗi trang — ' + JSON.stringify(errs.slice(0, 4)));
});
