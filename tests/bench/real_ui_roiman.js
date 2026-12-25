// Trình duyệt THẬT + server Frappe THẬT: rời một màn lúc nó CÒN ĐANG TẢI hoặc CÒN MỞ HỘP THOẠI thì màn mới phải còn nguyên.
// Từng có: (1) đang ở #/quan-ly mà bấm sang màn khác khi npp.api.manager.overview chưa về → lượt cũ ghi vào phần tử đã
// rời trang, ném lỗi, và shell.js vẽ "Lỗi tải trang" đè lên màn đang xem; (2) hộp thoại đang mở mà bấm Lùi → URL về màn
// trước nhưng hộp vẫn che màn đó.
//   node real_ui_roiman.js [http://127.0.0.1:8000]      (chạy reset.sh trước)
const { ok, mk, giu, den, sua, gia, khuyenMai, cho, yen, step, cmds, open, sang, text, title, hop, hash, api, kich, chay } = require('./ui_chung.js');
const nav = (r) => `.npp-nav-item[data-route="${r}"]`;
const bxsd = (p, sel) => p.locator('.npp-product-card[data-code="BXSD"] ' + sel);

// Chụp màn đang xem; hàm trả về nói từ lúc đó màn có bị đụng tới không ('' = còn nguyên từng phần tử).
async function chup(p) {
  const soi = () => p.evaluate(() => {
    const v = document.getElementById('npp-view'), all = [v, ...v.querySelectorAll('*')], la = all.filter((e) => !e.__cu).length;
    all.forEach((e) => { e.__cu = true; });
    return { la, n: all.length, chu: v.innerText, url: location.hash + ' ' + document.getElementById('npp-header-title').textContent,
      hop: document.getElementById('npp-modal-mount').innerText, bao: window.__toasts.splice(0).join(' | ') };
  });
  const a = await soi(); p.calls.length = 0;
  return async () => {
    const b = await soi();
    return [(b.la || b.n !== a.n || b.chu !== a.chu) && 'màn bị vẽ lại thành: ' + b.chu.replace(/\s+/g, ' ').slice(0, 90), b.url !== a.url && 'bị đưa sang ' + b.url,
      b.hop !== a.hop && 'bật hộp: ' + b.hop.slice(0, 60), b.bao && 'hiện thông báo: ' + b.bao, p.calls.length && 'màn cũ vẫn gọi ' + cmds(p)].filter(Boolean).join('; ');
  };
}
// Giao lượt đang bị giữ rồi xem màn đang đứng có bị đụng tới không.
async function giaoMuon(p, g, loi) { const sau = await chup(p); g.giao(loi); await yen(p); return sau(); }

// Soát từng màn: giữ lượt gọi thứ k của nó, đi chỗ khác, chờ chỗ đó vẽ xong rồi mới giao — với MỌI k. `thu` ghi lại
// các lượt đã giữ, `xau` ghi lại những lần màn đang đứng bị đụng tới.
async function soat(p, man, khac, thu, xau) {
  for (const r of man) xong: for (let k = 0; ; k++)
    for (const [dich, cach] of [[khac, 'sang màn khác'], [`${r}${r.includes('?') ? '&' : '?'}lai=1`, 'mở lại chính màn đó']]) {
      if (hash(p) === r) { await sang(p, khac); await yen(p); }   // màn tự sửa URL (bỏ ?lai=1) → phải ra ngoài rồi vào lại
      await p.evaluate(() => window.NPP.store.invalidate());      // trang chủ nhớ số liệu 60 giây → bắt hỏi lại
      const g = giu(p, '*', k);
      await sang(p, r); await yen(p, () => g.co);
      if (!g.co) { g.giao(); break xong; }                        // màn này không có lượt gọi thứ k
      await sang(p, dich); await yen(p);
      const loi = await giaoMuon(p, g), viec = `${r} đợi ${g.co}, ${cach}`;
      thu.push(viec);
      if (loi) xau.push(`${viec}: ${loi}`);
    }
}

chay(async (browser) => {
  const NPP = ['npp-test@example.com', 'Npp@123456xyz'], QL = ['ql@example.com', 'Ql@123456xyz'], may = { width: 1200, height: 900 }, dt = { width: 390, height: 800 };
  const [n, n2, m, ...ql] = await Promise.all([mk(browser, dt, ...NPP), mk(browser, dt, ...NPP), ...[1, 2, 3, 4].map(() => mk(browser, may, ...QL))]);
  await Promise.all([open(n, ''), open(n2, '#/cong-no'), ...[m, ...ql].map((p) => open(p, '#/ql-ht'))]);
  await api(m, 'npp.api.accounts.create_customer', { customer_name: 'NPP Thái Bình', with_account: 0 }).catch(() => { /* đã có */ });
  const don = (await api(n, 'npp.api.orders.create_order', { items: [{ item_code: 'BXSD', cases: 2 }] })).name;

  const quanLy = async () => {
    // ── lỗi gốc ──
    let g = giu(m, 'manager.overview');
    await open(m, '#/quan-ly'); await den(m, g);
    await step(m, () => m.click('.npp-ql-nav a[href="#/ql-ht"]'));
    ok(await title(m) === 'Ẩn / hiện sản phẩm' && await m.locator('.npp-switch').count() > 0, 'trang tổng quan còn đang tải, bấm sang Ẩn/hiện SP: màn mở ra đúng');
    let loi = await giaoMuon(m, g);
    ok(!loi, 'số liệu tổng quan về sau đó: màn Ẩn/hiện SP còn nguyên, trang cũ không gọi API tiếp' + (loi && ' — ' + loi));
    g = giu(m, 'manager.overview'); await sang(m, '#/quan-ly'); await den(m, g);
    await step(m, () => m.click('.npp-ql-nav a[href="#/ql-ht"]'));
    loi = await giaoMuon(m, g, 'Máy chủ bận (thử)');
    ok(!loi, 'lượt gọi của trang tổng quan HỎNG sau đó: cũng vậy' + (loi && ' — ' + loi));
    // ── cùng một màn, đổi lựa chọn nhanh ──
    await step(m, () => sang(m, '#/ql-npp'));
    for (const [hong, viec] of [['', 'số liệu Thái Bình về sau'], ['Máy chủ bận (thử)', 'lượt Thái Bình hỏng sau đó']]) {
      g = giu(m, 'manager.npp_detail'); await m.selectOption('#npp-d-pick', 'NPP Thái Bình'); await den(m, g);
      await step(m, () => m.selectOption('#npp-d-pick', 'NPP Hải Dương'));
      loi = await giaoMuon(m, g, hong);
      ok(!loi, `Chi tiết NPP: chọn Thái Bình rồi Hải Dương, ${viec} → vẫn là Hải Dương` + (loi && ' — ' + loi));
    }
    // ── chính file của màn về muộn (mạng chậm, lần đầu vào màn đó) ──
    let ve; const cua = new Promise((f) => { ve = f; }); await m.route('**/views/quan-ly-lamdon.js*', async (r) => { m.held++; await cua; m.held--; r.fallback(); });
    await sang(m, '#/ql-ld'); await cho(m, () => m.held, 'xin file của màn Làm đơn'); await step(m, () => sang(m, '#/ql-ht'));
    loi = await giaoMuon(m, { giao: ve });
    ok(!loi, 'file của màn Làm đơn về sau khi đã sang màn khác: màn đó không chạy nữa' + (loi && ' — ' + loi));
    // ── mở đơn để sửa rồi bỏ đi lúc đơn chưa về ──
    g = giu(m, 'orders.staff_get_order'); await sang(m, '#/ql-ld?edit=' + don); await den(m, g);
    await step(m, () => sang(m, '#/ql-ht'));
    loi = await giaoMuon(m, g);
    await step(m, () => sang(m, '#/ql-ld'));
    ok(!loi && !(await text(m)).includes('Đang sửa đơn') && await bxsd(m, '.npp-qty-input').inputValue() === '0', 'Làm đơn: bỏ đi lúc đơn cần sửa chưa về → giỏ không bị nạp đơn đó' + (loi && ' — ' + loi));
    g = giu(m, 'orders.staff_get_order'); await sang(m, '#/ql-ld?edit=' + don); await den(m, g);
    await step(m, () => sang(m, '#/ql-ht'));
    loi = await giaoMuon(m, g, 'Máy chủ bận (thử)');
    ok(!loi, 'đơn cần sửa tải HỎNG sau khi đã sang màn khác → không bị kéo về Làm đơn' + (loi && ' — ' + loi));

    // ── hộp thoại đang mở mà bấm Lùi ──
    await step(m, () => sang(m, '#/ql-tk')); await step(m, () => m.click('#npp-tk-newcus'));
    const ra = [await hop(m)]; await step(m, () => m.goBack());
    ra.push(hash(m), await hop(m)); await step(m, () => m.goForward()); ra.push(hash(m), await hop(m));
    ok(ra.join() === 'Tạo NPP mới,#/ql-ht,,#/ql-tk,', 'hộp "Tạo NPP mới" đang mở mà bấm Lùi: hộp đóng theo, bấm Tiến cũng không bật lại — ' + ra);
    khuyenMai(m); await step(m, () => sang(m, '#/ql-km')); await step(m, () => m.click('.km-prow'));
    const anh = m.locator('#npp-lightbox.npp-show'); await m.click('#npp-modal-mount img.npp-zoomable'); const to = await anh.count();
    await step(m, () => m.goBack());
    ok(to === 1 && !(await anh.count()) && !(await hop(m)), 'ảnh trong hộp đang phóng to mà bấm Lùi: ảnh và hộp đều đóng');
    // ── hộp còn đợi số liệu mà đã sang màn khác, mở hộp khác ở đó ──
    const xau = [], hd = { customer: 'NPP Hải Dương', customer_name: 'NPP Hải Dương' };
    sua(m, 'accounts.list_accounts', (d) => ({ ...d, rows: ['Chị Lan', 'Anh Tú'].map((full_name) => ({ ...hd, user: full_name, full_name, enabled: 1, has_link: 1 })), total: 2 })); gia(m, 'accounts.login_link', { login_url: 'https://npp.local/npp-login' });
    sua(m, 'manager.receivables', (d) => ({ ...d, rows: [{ ...hd, debt: 1000, overdue: 0, level: 'ok' }] }));
    for (const [r, nut, cmd, tab] of [['#/ql-tk', '#npp-tk-newcus', 'accounts.territories'], ['#/ql-tk', '[data-act="link"]', 'accounts.login_link'], ['#/ql-debt', '.db-ledger', 'manager.debt_ledger', '[data-tab="ke"]'],
      ['#/ql-km', '.km-prow', 'promo_admin.participation_detail'], ['#/ql-km', '.npp-pay-lrow', 'promo_admin.participation_payouts', '[data-t="tt"]']]) {
      for (const hong of ['', 'Máy chủ bận (thử)']) {
        await step(m, () => sang(m, r)); if (tab) await step(m, () => m.click(tab));
        g = giu(m, cmd); await m.locator(nut).first().click(); await den(m, g);
        await step(m, () => sang(m, '#/ql-ht')); const con = await hop(m); await m.click('#npp-btn-season');
        loi = await giaoMuon(m, g, hong); await m.click('#npp-modal-close');
        if (con || loi) xau.push(`${cmd}${hong && ' hỏng'}: ${con && 'hộp "' + con + '" còn trên màn mới; '}${loi}`);
      }
    }
    ok(!xau.length, '5 loại hộp còn đợi số liệu mà đã sang màn khác: hộp đóng; số liệu (hoặc lỗi) về muộn không đụng hộp đang mở ở đó' + (xau.length ? ' — ' + xau.join(' / ') : ''));
    await step(m, () => sang(m, '#/ql-tk')); const [truoc, sau] = [giu(m, 'accounts.login_link'), giu(m, 'accounts.login_link', 1)];
    await m.locator('[data-act="link"]').nth(0).click(); await den(m, truoc); await m.locator('[data-act="link"]').nth(1).click(); await den(m, sau);
    truoc.giao(); await yen(m); const giua = await hop(m); sau.giao(); await yen(m);
    ok(!giua && (await text(m, '#npp-modal-mount')).includes('Anh Tú'), 'bấm Link / QR của hai tài khoản liền nhau: hiện link của tài khoản bấm SAU');
  };

  const npp = async () => {
    // ── đang có giỏ, mở đơn cũ để sửa rồi bỏ đi lúc đơn chưa về ──
    await step(n, () => n.click(nav('/dat-hang'))); await bxsd(n, '[data-action="inc"]').click();
    let g = giu(n, 'client.get'); await sang(n, '#/dat-hang?edit=' + don); await den(n, g);
    await step(n, () => n.click(nav('/cong-no')));
    let loi = await giaoMuon(n, g);
    await step(n, () => n.click(nav('/dat-hang')));
    ok(!loi && !(await text(n)).includes('Đang sửa đơn') && await bxsd(n, '.npp-qty-input').inputValue() === '1', 'Đặt hàng: bỏ đi lúc đơn cần sửa chưa về → giỏ đang có còn nguyên' + (loi && ' — ' + loi));
    // ── hộp chi tiết đóng rồi thì số liệu về muộn không bật lại ──
    sua(n, 'outstanding.ledger_detail', (d) => ({ ...d, ledger: [{ posting_date: new Date().toISOString().slice(0, 10), voucher_type: 'Journal Entry', voucher_no: 'BT-THU', account: 'Phải thu', debit: 1000, credit: 0, running_balance: 1000 }] }));
    await step(n, () => n.click(nav('/cong-no')));
    gia(n, 'outstanding.voucher_detail', { voucher_type: 'Journal Entry', voucher_no: 'BT-THU', gl: [] });
    g = giu(n, 'outstanding.voucher_detail'); await n.click('.npp-cn-row'); await den(n, g);
    await n.click('#npp-modal-close'); await step(n, () => n.click(nav('/don-hang')));
    loi = await giaoMuon(n, g);
    ok(!loi, 'Công nợ: đóng hộp chứng từ lúc đang tải → hộp không bật lại trên màn khác' + (loi && ' — ' + loi));

    // ── bàn phím số đang mở mà bấm Lùi ──
    await step(n, () => n.click(nav('/dat-hang'))); await bxsd(n, '.npp-qty-input').click(); await n.keyboard.press('5');
    await step(n, () => n.goBack());
    const ra = [hash(n), await n.locator('#npp-numpad').count(), await n.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '7', cancelable: true })))];
    await step(n, () => n.goForward()); ra.push(await bxsd(n, '.npp-qty-input').inputValue());
    ok(ra.join() === '#/don-hang,0,true,5', 'Đặt hàng: bàn phím số đang mở mà bấm Lùi: đóng theo, không nuốt phím số ở màn trước, số vừa gõ còn trong giỏ — ' + ra);
    // ── hộp báo KẾT QUẢ vừa lưu thì phải hiện, dù đã bấm Lùi lúc đang lưu ──
    g = giu(n, 'orders.create_order'); await n.click('#npp-dh-cta'); await n.click('#npp-dh-confirm'); await den(n, g);
    await step(n, () => n.goBack()); const dangLuu = await hop(n); g.giao(); await yen(n);
    ok(!dangLuu && hash(n) === '#/don-hang' && await hop(n) === '✅ Đặt hàng thành công', 'đang tạo đơn mà bấm Lùi: bảng xác nhận đóng, tạo xong vẫn hiện hộp "Đặt hàng thành công" — ' + await hop(n));
    khuyenMai(n); gia(n, 'promo.create_staff', { username: '0900000001', password: 'Mk-hien-1-lan' });
    await n.click('#npp-modal-close'); await step(n, () => sang(n, '#/khuyen-mai?t=nv')); await n.click('#npp-km-addstaff'); await n.fill('#nv-name', 'Chị Lan'); await n.fill('#nv-phone', '0900000001');
    g = giu(n, 'promo.create_staff'); await n.click('#nv-save'); await den(n, g); await step(n, () => n.goBack()); g.giao(); await yen(n);
    ok((await text(n, '#npp-modal-mount')).includes('Mk-hien-1-lan'), 'đang tạo nhân viên mà bấm Lùi: mật khẩu (chỉ hiện 1 lần) vẫn hiện ra');
    await n.click('#npp-modal-close');
    // ── chuyển điểm bán của một nhân viên: xong thì mở lại hộp nhân viên, trừ khi đã sang màn khác ──
    sua(n, 'promo.npp_overview', (d) => ({ ...d, staff: [{ name: 'NV-1', full_name: 'Chị Lan', user: 'lan@npp.local', active: 1, points: 1, total: 0, approved: 0 }], points: d.points.map((x, i) => (i ? x : { ...x, owner_kind: 'staff', owner: 'lan@npp.local', staff: 'NV-1', staff_name: 'Chị Lan' })) }));
    gia(n, 'promo.staff_history', {}); gia(n, 'promo.assign_points', { moved: 1 });
    const chuyen = async () => { await step(n, () => sang(n, '#/khuyen-mai?t=nv')); await step(n, () => n.click('.npp-km-staffrow')); await n.click('#sm-move'); await n.check('input[name="as-target"][value="__npp__"]'); };
    await chuyen(); await step(n, () => n.click('#as-go')); const lai = await hop(n);
    await step(n, () => sang(n, '#/cong-no')); await chuyen();
    g = giu(n, 'promo.npp_overview'); await n.click('#as-go'); await den(n, g); await step(n, () => sang(n, '#/cong-no'));
    loi = await giaoMuon(n, g);
    ok(lai === '👤 Chị Lan' && !loi, 'chuyển điểm bán xong: hộp nhân viên mở lại; đã sang màn khác thì không' + (lai === '👤 Chị Lan' ? '' : ` — mở lại "${lai}"`) + (loi && ' — ' + loi));
  };

  // Hai trang chạy kịch bản riêng ở trên; các trang kia chia nhau soát mọi màn, cùng lúc.
  [n2, ...ql].forEach(khuyenMai);
  const thu = [], xau = [];
  await Promise.all([kich('quản lý', quanLy), kich('NPP', npp), ...[
    [n2, ['#/', '#/dat-hang', '#/don-hang', '#/don-hang/' + don, '#/khuyen-mai', '#/thong-ke', '#/dat-hang?edit=' + don], '#/cong-no'],
    [ql[0], ['#/quan-ly', '#/ql-target', '#/ql-alert', '#/ql-debt', '#/ql-tet'], '#/ql-ht'],
    [ql[1], ['#/ql-sp', '#/ql-ds'], '#/ql-ht'],
    [ql[2], ['#/ql-km', '#/ql-bot', '#/ql-tk', '#/ql-ld', '#/ql-ld?edit=' + don, '#/ql-ht?c=NPP Hải Dương',
      '#/ql-npp?c=NPP Hải Dương', '#/ql-npp?c=NPP Thái Bình'], '#/ql-ht'],      // Chi tiết NPP: danh sách NPP chỉ hỏi ở lần mở đầu → mở 2 NPP
  ].map(([p, man, khac]) => kich('soát ' + man, () => soat(p, man, khac, thu, xau)))]);
  if (process.env.IN) console.log(thu.join('\n'));
  ok(thu.length > 60 && !xau.length, `soát mọi màn: ${thu.length} lần bỏ đi giữa chừng, màn đang đứng không bị đụng tới lần nào` + (xau.length ? ` — SAI ${xau.length}:\n     ` + xau.slice(0, 12).join('\n     ') : ''));
  const errs = [...new Set([n, n2, m, ...ql].flatMap((p) => p.errs))];
  ok(!errs.length, 'không lỗi trang — ' + JSON.stringify(errs.slice(0, 4)));
});
