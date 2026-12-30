// Trình duyệt THẬT + server Frappe THẬT: lưu / duyệt MỘT dòng thì chỗ đang làm dở phải còn nguyên.
// Từng có: (1) Mục tiêu: bấm Lưu ở một NPP, hoặc đổi kỳ đang xem, thì số đang gõ mất, không báo gì; (2) Khuyến mại (quản lý):
// duyệt / từ chối từ trong một chương trình thì bị đưa sang danh sách "Cần duyệt", tab đang sáng vẫn là "Chương trình".
//   node real_ui_giucho.js [http://127.0.0.1:8000]      (chạy reset.sh trước)
const { ok, mk, giu, den, hong, khuyenMai, yen, step, open, sang, text, toasts, hop, hash, api, kich, chay } = require('./ui_chung.js');
const LOI = 'Máy chủ bận (thử)', NUT = '#npp-btn-refresh';

// ── Mục tiêu: hai NPP thật trên máy chủ thật (nhiều ca hơn, máy chủ giả: tests/target_ui.js) ──
async function mucTieu(p) {
  const AI = ['NPP Hải Dương', 'NPP Thái Bình'], [A, B] = AI, dong = (c) => p.locator('#npp-tg-table tbody tr', { hasText: c }), o = (c) => dong(c).locator('.npp-tg-input'), nut = (c) => dong(c).locator('.npp-tg-save').click();
  const datMay = (...so) => api(p, 'npp.api.manager.set_targets_bulk', { data: AI.map((customer, i) => ({ customer, amount: so[i] })) });
  const may = async () => { const { rows } = await api(p, 'npp.api.manager.targets'); return AI.map((c) => rows.find((r) => r.customer === c).monthly_target).join(); };
  const man = async () => (await Promise.all(AI.map((c) => o(c).inputValue({ timeout: 2000 }).catch(() => 'mất ô')))).join();
  const lamMoi = () => step(p, () => p.evaluate((s) => document.querySelector(s).click(), NUT));      // không dời con trỏ khỏi ô đang đứng

  await open(p, '#/ql-ht');      // có rồi mà tạo nữa thì thành hai NPP trùng tên
  if (!(await api(p, 'npp.api.manager.targets')).rows.some((r) => r.customer === B)) await api(p, 'npp.api.accounts.create_customer', { customer_name: B, with_account: 0 });
  await datMay(10e6, 20e6); await open(p, '#/ql-target');
  await o(A).fill('50.000.000'); await o(B).fill('70 tr');
  let goi = await step(p, () => nut(A)), ra = [goi, await man(), await may(), await toasts(p)].join(' · ');
  ok(ra === 'manager.set_target · 50.000.000,70.000.000 · 50000000,20000000 · ✓ Đã lưu mục tiêu của NPP Hải Dương' && (await text(p, '#npp-tg-totals')).includes('70 tr'),
    'gõ số ở 2 NPP rồi Lưu một: máy chủ chỉ đổi NPP đó, tổng tính lại, số đang gõ ở NPP kia còn nguyên — ' + ra);
  await step(p, () => p.click('#npp-tg-saveall'));
  const gui = p.calls.find((c) => c.cmd === 'manager.set_targets_bulk')?.args.data;
  ok(gui === JSON.stringify([{ customer: B, amount: 70e6 }]) && await may() === '50000000,70000000', '"Lưu tất cả" sau đó chỉ gửi NPP chưa lưu — ' + gui);

  let g = giu(p, 'manager.set_target'); await o(A).fill('60 tr'); await nut(A); await den(p, g);
  await o(A).fill('65 tr'); await o(B).click(); await p.keyboard.press('Control+A'); await p.keyboard.type('8');
  g.giao(); await yen(p); await p.keyboard.type('9 tr');
  ra = [await man(), await may()].join(' · ');
  ok(ra === '65.000.000,89 tr · 60000000,70000000', 'gõ tiếp trong lúc đợi lưu (cả ô vừa bấm Lưu): không mất chữ nào, con trỏ vẫn ở ô đang gõ — ' + ra);
  let thoi = hong(p, 'manager.set_target', LOI); await toasts(p); goi = await step(p, () => nut(A)); thoi();
  ra = [goi, await man(), await toasts(p)].join(' · ');
  ok(ra === `manager.set_target · 65.000.000,89.000.000 · ✕ Lỗi lưu: ${LOI}`, 'lưu hỏng: số vừa gõ còn nguyên để bấm lại — ' + ra);

  await step(p, () => nut(A)); await datMay(90e6, 70e6); await toasts(p); await lamMoi();
  ra = [await man(), await toasts(p)].join(' · ');
  ok(ra === '90.000.000,89.000.000 · ℹ Đã làm mới dữ liệu', 'rồi Làm mới: ô đã lưu theo số máy chủ (người khác vừa đổi), ô chưa lưu vẫn giữ — ' + ra);
  thoi = hong(p, 'manager.targets', LOI); await lamMoi(); thoi(); ra = [await man(), await toasts(p)].join(' · ');
  ok(ra === `90.000.000,89.000.000 · ✕ Chưa làm mới được dữ liệu: ${LOI}`, 'Làm mới hỏng: bảng và số đang gõ còn nguyên — ' + ra);

  // Đổi kỳ: mục tiêu là số theo THÁNG, không theo kỳ đang xem → số chưa lưu đi theo sang bảng của kỳ mới
  const doiKy = async (ky) => { await p.focus('#npp-tg-period'); return await step(p, () => p.selectOption('#npp-tg-period', ky)) + ' ' + p.calls.at(-1)?.args.months; };
  await o(A).fill('95 tr'); ra = [await doiKy('3'), await man(), await may()].join(' · ');
  ok(ra === 'manager.targets 3 · 95.000.000,89.000.000 · 90000000,70000000', 'gõ số, chưa lưu mà đổi sang "3 tháng": bảng theo kỳ mới, số đang gõ còn nguyên, máy chủ chưa đổi gì — ' + ra);
  thoi = hong(p, 'manager.targets', LOI); await doiKy('12'); thoi();
  ra = (await text(p, '#npp-tg-table')).replace(/\s+/g, ' ').trim(); await doiKy('1'); ra += ' · ' + await man();
  ok(ra === `⚠️ ${LOI} · 95.000.000,89.000.000`, 'đổi kỳ mà máy chủ hỏng: nêu lỗi, không để bảng kỳ cũ dưới ô chọn kỳ mới; chọn lại thì số đang gõ vẫn còn — ' + ra);

  // Ô mới bấm vào, chưa gõ gì
  await datMay(10e6, 20e6); await open(p, '#/ql-target'); await o(B).click();
  await datMay(10e6, 30e6); await lamMoi(); const theo = await man();
  await p.keyboard.type('0'); await o(B).blur(); ra = [theo, await man()].join(' · ');
  ok(ra === '10.000.000,30.000.000 · 10.000.000,300.000.000', 'ô mới bấm vào, chưa gõ gì mà Làm mới: theo số mới của máy chủ, con trỏ vẫn ở ô đó — ' + ra);
  await datMay(0, 0);
}

// ── Khuyến mại (quản lý): duyệt / từ chối ở đâu thì đứng lại ở đó ──
async function duyet(p) {
  const luot = khuyenMai(p), CT = 'promo_admin.program_detail';
  p.on('dialog', (d) => d.accept('Ảnh mờ'));                       // ô hỏi lý do từ chối
  const xet = (...tt) => tt.forEach((x, i) => { luot[i].workflow_state = x; });
  // Đang ở đâu: tab sáng · tên khối đầu · các nhóm đang xổ (điểm: trạng thái) · hộp đang mở
  const man = async () => [await p.evaluate(() => [document.querySelector('#km-subtabs .npp-active').dataset.t, document.querySelector('#km-content :is(h3, .npp-empty-title)').textContent.trim(),
    ...[...document.querySelectorAll('.km-grp-body:not([hidden]) tr.km-prow')].map((tr) => tr.querySelector('strong').textContent + ' ' + tr.querySelector('.npp-badge').textContent)].join(' · ')), await hop(p)].filter(Boolean).join(' · ');
  const tab = (t) => step(p, () => p.click(`#km-subtabs [data-t="${t}"]`));
  const moCT = async () => { await tab('ct'); await step(p, () => p.click('.km-progrow')); await p.click('.km-grp-head:has-text("NPP Hải Dương")'); };
  // Bấm lượt `n` (trong `khung`) rồi bấm `nut`. Trả: các hàm đã gọi | đang ở đâu | thông báo
  const lam = async (khung, n, nut) => { await step(p, () => p.click(`${khung} .km-prow[data-n="DPT-${n}"]`)); await toasts(p); return [await step(p, () => p.click(nut)), await man(), await toasts(p)].join(' | '); };
  const NHOM = '.km-grp-body:not([hidden])', DUYET = 'promo_admin.approve_participation', TU_CHOI = 'promo_admin.reject_participation';

  await open(p, '#/ql-km'); await moCT();
  let ra = await lam(NHOM, 1, '#pa-approve');
  ok(ra === `${DUYET}, ${CT} | ct · Trưng bày Tết · Điểm 1 Đã duyệt · Điểm 2 Chờ duyệt | ✓ Đã duyệt`, 'trong một chương trình, Duyệt: vẫn ở chương trình đó, nhóm đang xổ vẫn xổ, trạng thái mới — ' + ra);
  ra = await lam(NHOM, 2, '#pa-reject');
  ok(ra === `${CT}, ${TU_CHOI} | ct · Trưng bày Tết · Điểm 1 Đã duyệt · Điểm 2 Từ chối | ✓ Đã từ chối` && luot[1].reject_reason === 'Ảnh mờ', 'Từ chối: cũng vậy, lý do gửi đủ — ' + ra);
  ra = await lam(NHOM, 2, '#pa-reapprove');
  ok(ra === `${DUYET}, ${CT} | ct · Trưng bày Tết · Điểm 1 Đã duyệt · Điểm 2 Đã duyệt | ✓ Đã duyệt`, 'Duyệt lại lượt đã từ chối: cũng vậy — ' + ra);
  await p.click('.km-staff-row'); ra = await lam('#npp-modal-mount', 3, '#pa-reapprove');
  ok(ra === `${DUYET}, ${CT} | ct · Trưng bày Tết · Điểm 1 Đã duyệt · Điểm 2 Đã duyệt | ✓ Đã duyệt` && luot[2].workflow_state === 'Đã duyệt', 'mở lượt qua hộp nhân viên rồi duyệt: cũng vậy — ' + ra);

  xet('Chờ duyệt', 'Chờ duyệt', 'Từ chối'); await tab('cd');
  ra = [await lam('#km-content', 1, '#pa-approve'), await lam('#km-content', 2, '#pa-reject')].join(' || ');
  ok(ra === `${DUYET}, promo_admin.pending_participations | cd · Điểm bán cần duyệt (1) | ✓ Đã duyệt || promo_admin.pending_participations, ${TU_CHOI}, promo_admin.state_summary | cd · Không có điểm bán nào cần duyệt | ✓ Đã từ chối`,
    'từ tab Cần duyệt: vẫn ở tab đó, lượt vừa xét rời danh sách — ' + ra);
  await tab('tc'); ra = await lam('#km-content', 2, '#pa-reapprove');
  ok(ra === `${DUYET}, promo_admin.rejected_participations | tc · ❌ Điểm bán bị từ chối | ✓ Đã duyệt` && (await text(p, '#km-content')).includes('Điểm 3'), 'từ tab Từ chối: cũng vậy — ' + ra);

  xet('Chờ duyệt', 'Chờ duyệt'); await moCT(); const thoi = hong(p, CT, LOI);
  ra = await lam(NHOM, 1, '#pa-approve'); thoi();
  ok(ra === `${DUYET}, ${CT} | ct · Trưng bày Tết · Điểm 1 Chờ duyệt · Điểm 2 Chờ duyệt | ✓ Đã duyệt,✕ Chưa tải lại được danh sách: ${LOI}`, 'duyệt xong mà tải lại hỏng: màn còn nguyên, báo đúng việc nào hỏng — ' + ra);

  // Rời màn lúc đang duyệt, mở hộp khác ở màn mới
  await step(p, () => p.click(`${NHOM} .km-prow[data-n="DPT-2"]`)); await toasts(p);
  const g = giu(p, DUYET); await p.click('#pa-approve'); await den(p, g);
  await step(p, () => sang(p, '#/ql-ht')); await p.click('#npp-btn-season'); p.calls.length = 0;
  g.giao(); await yen(p);
  ra = [hash(p), await hop(p), await toasts(p), p.calls.length].join(' | ');
  ok(ra === '#/ql-ht | Chọn giao diện theo mùa | ✓ Đã duyệt | 0', 'đang duyệt mà sang màn khác: vẫn báo đã duyệt, không đóng hộp mở ở màn mới, không gọi thêm — ' + ra);
}

chay(async (browser) => {
  const ps = await Promise.all([1, 2].map(() => mk(browser, { width: 1200, height: 900 }, 'ql@example.com', 'Ql@123456xyz')));
  await Promise.all([kich('Mục tiêu', () => mucTieu(ps[0])), kich('Duyệt', () => duyet(ps[1]))]);
  // Trang có lượt gọi bị làm hỏng cố ý thì lỗi ghi ra console là đúng → chỉ kể lỗi không ai bắt.
  const errs = ps.flatMap((p) => p.errs.filter((e) => e.startsWith('pageerror')));
  ok(!errs.length, 'không lỗi trang — ' + JSON.stringify(errs.slice(0, 4)));
});
