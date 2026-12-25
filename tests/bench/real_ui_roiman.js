// Trình duyệt THẬT + server Frappe THẬT: rời một màn lúc nó CÒN ĐANG TẢI thì màn mới phải còn nguyên.
// Từng có: đang ở #/quan-ly mà bấm sang màn khác khi npp.api.manager.overview chưa về → lượt cũ ghi vào phần tử đã
// rời trang, ném lỗi, và shell.js vẽ "Lỗi tải trang" đè lên màn đang xem.
//   node real_ui_roiman.js [http://127.0.0.1:8000]      (chạy reset.sh trước)
const { ok, mk, giu, sua, gia, khuyenMai, cho, yen, step, cmds, open, sang, text, title, hash, api, kich, chay } = require('./ui_chung.js');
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
const den = (p, g) => cho(p, () => g.co, 'thấy lượt gọi cần giữ');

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
