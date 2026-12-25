// Màn 🎯 Mục tiêu (#/ql-target) trên trình duyệt thật, KHÔNG cần bench: www/npp.html + JS thật của app; máy chủ là bản giả ngay
// trong file này, giữ danh sách NPP trong bộ nhớ (tên và số đều bịa). Phần máy chủ thật kiểm riêng ở tests/target_check.py.
//   NODE_PATH=$(npm root -g) node tests/target_ui.js          (cần playwright + chromium; thoát 0 = đạt)
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');

const APP = path.join(process.env.NPP_ROOT || path.join(__dirname, '..'), 'npp');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const same = (got, want, m) => { const [g, w] = [got, want].map((x) => JSON.stringify(x)); ok(g === w, g === w ? m : `${m}\n     được ${g}\n     cần  ${w}`); };

// ── Máy chủ giả ──────────────────────────────────────────────────────────
const [A, B, C, D, E, F] = ['NPP Thử Nghiệm A', 'KH-0002', 'NPP Thử Nghiệm C', 'NPP Thử Nghiệm D, kho 2', 'KH-0005', 'KH-0006'];
/** [mã, tên, mục tiêu tháng đang lưu, doanh số tháng, gợi ý]; hai NPP cuối trùng tên. */
const LIST = [[A, A, 100e6, 80e6, 120e6], [B, 'NPP Thử Nghiệm B', 0, 30e6, 40e6], [C, C, 150, 60e6, 70e6], [D, D, 0, 0, -5e6],
    [E, 'NPP Thử Nghiệm E', 50e6, 55e6, 60e6], [F, 'NPP Thử Nghiệm E', 0, 5e6, 6e6]];
let rows, calls, gate, refuse, busy = 0;
const reset = () => { rows = LIST.map(([customer, customer_name, monthly_target, revenue, suggested]) => ({ customer, customer_name, territory: 'Hà Nội', monthly_target, revenue, suggested })); calls = []; gate = null; refuse = null; };
const API = {
    targets({ months }) {
        const n = Number(months), out = rows.map((r) => ({ ...r, revenue: r.revenue * n, target: r.monthly_target * n, attainment_pct: r.monthly_target ? r.revenue / r.monthly_target * 100 : null }));
        const sum = (k) => out.reduce((t, r) => t + r[k], 0);
        return { months: n, rows: out, expected_pace_pct: 50, totals: { target: sum('target'), revenue: sum('revenue'), attainment_pct: sum('target') ? sum('revenue') / sum('target') * 100 : null } };
    },
    set_target({ customer, amount }) { rows.find((r) => r.customer === customer).monthly_target = Number(amount); return { customer, monthly_target: Number(amount) }; },
    set_targets_bulk({ data }) {
        const list = JSON.parse(data), [has, missing] = [true, false].map((yes) => list.filter((x) => rows.some((r) => r.customer === x.customer) === yes));
        has.forEach((x) => API.set_target(x));
        return { updated: has.length, missing: missing.map((x) => x.customer) };
    },
};
const stored = (customer, amount) => { rows.find((r) => r.customer === customer).monthly_target = amount; };   // người khác sửa ở máy khác, hay ở /kd
const VALUES = { npp_v: 'thu', 'npp_v | tojson': '"thu"', 'frappe.utils.now()': 'thu', '(is_manager or 0)|tojson': '1' };   // biến jinja của trang
const shell = () => `<!doctype html><meta charset="utf-8"><script>${FRAPPE}</script>` + fs.readFileSync(path.join(APP, 'www', 'npp.html'), 'utf8')
    .replace(/\{% block title %\}.*?\{% endblock %\}|\{%.*?%\}/g, '').replace(/\{\{\s*(.*?)\s*\}\}/g, (_, k) => VALUES[k] ?? (/tojson/.test(k) ? '""' : ''));
/** Như frappe.call của trang web (frappe/website/js/website.js): thêm cmd và đổi mọi giá trị không phải chữ thành JSON NGAY TRONG args của
 *  người gọi; lỗi 417 về error(thân), mọi lỗi về fail của jqXHR. */
const FRAPPE = `window.frappe = { call({ method, args = {}, callback, error }) {
    const b = new URLSearchParams(), hong = [];
    args.cmd = method;
    for (const k of Object.keys(args)) if (typeof args[k] !== 'string' && args[k] !== null) args[k] = JSON.stringify(args[k]);
    for (const [k, v] of Object.entries(args)) if (k !== 'cmd') b.append(k, v ?? '');
    fetch('/api/method/' + method, { method: 'POST', body: b }).then(async (r) => {
        const d = await r.json();
        if (r.ok) callback(d); else { if (r.status === 417) error(d); hong.forEach((f) => f({ status: r.status, responseJSON: d })); }
    }).catch(() => hong.forEach((f) => f({ status: 0, statusText: 'mất mạng' })));
    return { fail(f) { hong.push(f); } };
} };`;
const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), send = (code, type, body) => { res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8` }); res.end(body); };
    if (url.pathname === '/npp') return send(200, 'text/html', shell());
    if (url.pathname.startsWith('/assets/npp/')) {
        const f = path.join(APP, 'public', url.pathname.slice('/assets/npp/'.length));
        return fs.existsSync(f) ? send(200, MIME[path.extname(f)] || 'application/octet-stream', fs.readFileSync(f)) : send(404, 'text/plain', '');
    }
    if (!url.pathname.startsWith('/api/method/')) return send(404, 'text/plain', '');
    let body = '';
    for await (const c of req) body += c;
    const name = url.pathname.split('.').pop(), args = Object.fromEntries(new URLSearchParams(body));
    if (!API[name]) return send(404, 'application/json', '{}');
    busy++;
    res.on('finish', () => { busy--; });
    calls.push({ name, ...args, ...(args.data ? { data: JSON.parse(args.data) } : {}) });
    const says = refuse && name !== 'targets' ? refuse : null, read = name === 'targets' ? API.targets(args) : null;
    if (gate) await gate(name, args);
    if (says) return send(417, 'application/json', JSON.stringify({ exc_type: 'ValidationError', _server_messages: JSON.stringify([JSON.stringify({ message: says })]) }));
    send(200, 'application/json', JSON.stringify({ message: read || API[name](args) }));
});
const writes = () => calls.filter((c) => c.name !== 'targets').map(({ name, ...x }) => [name, x]);
/** Giữ các lời gọi khớp which(tên, tham số): lời ghi chưa ghi, lời đọc đã đọc xong mà chưa trả lời. → hàm thả hết, hay chỉ một tên. */
function hold(which) {
    const held = [];
    gate = (name, args) => (which(name, args) ? new Promise((go) => held.push([name, go])) : null);
    return (only) => { if (!only) gate = null; held.forEach(([name, go]) => { if (!only || name === only) go(); }); };
}

// ── Trình duyệt ──────────────────────────────────────────────────────────
let browser;
async function open({ width = 1200, height = 900 } = {}) {
    reset();
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(5000);
    page.errs = [];
    page.on('pageerror', (e) => page.errs.push(String(e)));
    await page.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());   // chữ, biểu tượng ở ngoài: không cần mạng
    await page.goto(`http://127.0.0.1:${server.address().port}/npp#/ql-target`);
    await page.waitForSelector('.npp-tg-input');
    return page;
}
const row = (p, customer) => p.locator('#npp-tg-table tbody tr').nth(LIST.findIndex(([c]) => c === customer));
const input = (p, customer) => row(p, customer).locator('.npp-tg-input');
const values = (p, ...list) => Promise.all(list.map((c) => input(p, c).inputValue()));
const text = (p, sel) => p.locator(sel).innerText({ timeout: 1000 }).catch(() => '(không có)');
/** Gõ như người dùng: bôi đen, gõ từng phím, rời ô. */
const type = async (p, customer, s) => { await input(p, customer).click(); await input(p, customer).press('Control+a'); await input(p, customer).press('Delete'); await input(p, customer).pressSequentially(s); await input(p, customer).blur(); };
const marks = (p, ...list) => Promise.all(list.map((c) => row(p, c).locator('.npp-tg-pct').innerText()));   // chữ ở cột % đạt
/** [bảng khoá (cả trên điện thoại chưa có inert), ba nút khoá]; khoá một nửa thì ra chữ 'nửa'. */
const locked = (p) => p.evaluate(() => {
    const t = document.getElementById('npp-tg-table'), all = (l) => (l.every(Boolean) ? true : l.some(Boolean) ? 'nửa' : false);
    return [all([t.inert, t.style.pointerEvents === 'none']), all(['fill', 'saveall', 'apply'].map((x) => document.getElementById(`npp-tg-${x}`).disabled))];
});
/** Mép trên của từng dòng, tính từ đầu trang (bấm vào đâu trình duyệt có thể cuộn tới đó). */
const tops = (p) => p.$$eval('#npp-tg-table tbody tr', (l) => l.map((tr) => Math.round(tr.getBoundingClientRect().top + scrollY)));
/** Nhấn, nhả chuột tại chỗ con trỏ đang đứng; trình duyệt đếm đây là cú thứ count (detail). */
const press = async (p, count) => { await p.mouse.down({ clickCount: count }); await p.mouse.up({ clickCount: count }); };
const save = (p, customer) => row(p, customer).locator('.npp-tg-save').click();
const toast = async (p) => { const t = p.locator('.npp-toast').last(); await t.waitFor({ timeout: 3000 }).catch(() => {}); return (await t.innerText({ timeout: 500 }).catch(() => '')).replace(/\s+/g, ' ').slice(2); };
/** Đọc bảng dán ngay bằng lib/money.js trên trang ("→" thay cho tab). → [[[mã, số]…], [[dòng, lý do]…]] */
const read = (p, list, ...lines) => p.evaluate(async ([s, rows]) => {
    const m = await import('/assets/npp/npp/lib/money.js').catch(() => null), r = m?.readPasted(s, rows);
    return r && [[...r.hits].map(([k, v]) => [k, v.amount]), r.bad.map((b) => [b.line, b.why])];
}, [lines.join('\n').replace(/→/g, '\t'), list.map(([customer, customer_name]) => ({ customer, customer_name }))]);
const quiet = async (p) => { do { await p.waitForTimeout(80); } while (busy); await p.waitForTimeout(80); };   // mọi lời gọi đã trả lời, trang đã vẽ xong
async function paste(p, s) {
    if (!(await p.locator('#npp-tg-paste').isVisible())) await p.click('summary');
    await p.fill('#npp-tg-paste', s);
    await p.click('#npp-tg-apply');
}

const TESTS = {
    async 'đọc số: mọi cách viết quen dùng'() {
        const p = await open();
        const got = await p.evaluate(async (list) => {
            const m = await import('/assets/npp/npp/lib/money.js').catch(() => null);
            return m && list.map((s) => m.readMoney(s).value);
        }, ['150.000.000', '150,000,000', '150 000 000', '150\u00a0000\u00a0000', '150000000', '150.000.000 đ', '150.000.000₫', 'VNĐ 150.000.000', '150tr', '150 triệu', '1,5 tỷ', '1.5 tỷ', '0.150 tỷ', '150000000.00', '0150.000.000', '150,000,000.00', '150000k', '150.000 nghìn', '150.000 ngàn', '1,5 tỉ', '1,5 tỷ'.normalize('NFD'), '', '0', '150 trieu', '150.000.000 VNĐ', '150.000.000 vnd', '150.000.000 đồng', '150.000.000 dong', '1,5 ty', '1,5 ti', '1 500 tr']);
        same(got, [...Array(10).fill(150e6), 1.5e9, 1.5e9, ...Array(7).fill(150e6), 1.5e9, 1.5e9, 0, 0, ...Array(5).fill(150e6), 1.5e9, 1.5e9, 1.5e9], 'đọc đúng');
        const bad = await p.evaluate(async (list) => {
            const m = await import('/assets/npp/npp/lib/money.js').catch(() => null);
            return m && list.filter((s) => m.readMoney(s).value !== null || !m.readMoney(s).why);
        }, ['150', '1.5', '1,5', '15.00', '999,9', '150.000,000', '1,250 tỷ', '98000000,150000000', '150.00.000', '150000.000', '-150.000.000', '(150.000.000)', 'abc', '150 tr/tháng', '1e9', '150%', '2.000 tỷ', '150 200 300', '150\t200\t300', '150 200', '150 200 300,5']);
        same(bad, [], 'số có hai cách hiểu, quá nhỏ, âm, chữ lạ, mấy ô dán chung một chỗ: không đoán, có lý do');
        const why = await p.evaluate(async (list) => {
            const m = await import('/assets/npp/npp/lib/money.js').catch(() => null);
            return m && list.map((s) => m.readMoney(s).why.split(/ \(|:/)[0]);
        }, ['-5 tr', '(150.000.000)', ' -   ', ' -   ₫ ', '(chưa chốt)', '(Hà Nội) 150tr', '1 tỷ 200 triệu', '150', '1,5', '98.5', '999,9', '2.000 tỷ', '150.00.000', '150000.000']);
        same(why, ['số âm', 'số âm', 'không có số tiền', 'không có số tiền', 'không có số tiền', 'không đọc được số tiền', 'không đọc được số tiền', ...Array(4).fill('số quá nhỏ'), 'số quá lớn', ...Array(2).fill('không rõ dấu chấm, phẩy là hàng nghìn hay phần lẻ')], 'lý do nói đúng cái sai');
    },
    async 'dán: bảng có hai cột số thì không điền dòng nào'() {
        const p = await open(), NPP = [['K1', 'NPP Thử A'], ['K2', 'NPP Thử B'], ['K3', 'NPP Thử C']], JUST = 'chỉ chép cột NPP và cột mục tiêu', TWO = `có hai cột số: ${JUST}`, SEE = `có hai cột số (xem dòng 2): ${JUST}`;
        same(await read(p, NPP, 'NPP→Mục tiêu→Thực hiện', 'NPP Thử A→150.000.000→80.000.000', 'NPP Thử B→→31.000.000', 'NPP Thử C→chờ duyệt→61.000.000', 'K1→→', 'NPP Thử B, 90 tr'),
            [[['K2', 90e6]], [[1, 'không có NPP nào tên hay mã này trong bảng'], [2, TWO], [3, SEE], [4, SEE], [5, 'không có số tiền']]], 'ô mục tiêu trống hay ghi chữ: không lấy số của cột bên; dòng kiểu khác vẫn điền');
        const cells = ['#N/A', '########', '1 tỷ 200 triệu', '150tr/tháng', '1,5E+08', '150.000.000 (dự kiến)', ' -   ', '(chưa chốt)', '0', '150'];
        same((await Promise.all(cells.map((c) => read(p, NPP, `NPP Thử A→${c}→31.000.000`)))).filter((r) => JSON.stringify(r) !== JSON.stringify([[], [[1, TWO]]])), [], 'ô mục tiêu lỗi hay chưa đọc được: một dòng cũng hỏi lại');
        same(await read(p, NPP, 'NPP Thử A→150.000.000→chốt qua điện thoại', 'NPP Thử B→150→tr', 'NPP Thử C→90.000.000→'),
            [[], [[1, `cột cuối không phải số tiền: ${JUST}`], [2, `cột cuối không phải số tiền: ${JUST}`], [3, `cột cuối đang trống: ${JUST}`]]], 'cột cuối là ghi chú, đơn vị, hay trống: nói đúng như vậy');
        same(await read(p, NPP, '(1)→(2)→(3)→(4)', '1→NPP Thử A→→150.000.000', '2→NPP Thử B→12 Trần Phú→90 tr', '3→NPP Thử C→20%→70 tr'),
            [[['K1', 150e6], ['K2', 90e6], ['K3', 70e6]], [[1, 'không có NPP nào tên hay mã này trong bảng']]], 'một cột số, ở giữa là ô trống, địa chỉ, phần trăm: điền như thường');
        same(await read(p, NPP, 'NPP Thử A→-→150 tr', 'NPP Thử B→→90 tr', '10234→NPP Thử C→70 tr'), [[['K2', 90e6], ['K3', 70e6]], [[1, TWO]]],
            'dấu gạch ở giữa: chỉ hỏi lại dòng đó, cột tên tính theo từng dòng');
        same(await read(p, NPP, 'NPP Thử A→0912345678→150 tr', 'NPP Thử B→→90 tr', 'NPP Thử C→0912.345.678'), [[['K1', 150e6], ['K2', 90e6]], [[3, 'giống số điện thoại, không phải số tiền']]], 'cột số điện thoại: không phải cột số tiền, cũng không thành mục tiêu');
        same(await read(p, NPP, 'NPP Thử A→→80.000.000', 'NPP Không Có→150.000.000→61.000.000'), [[], [[1, SEE], [2, 'không có NPP nào tên hay mã này trong bảng']]], 'dòng của người không có trong bảng cũng cho biết bảng dán có hai cột số');
        same(await read(p, NPP, '1.→NPP Thử A→→80.000.000', '2.→NPP Không Có→150.000.000→61.000.000'), [[], [[1, SEE], [2, 'không có NPP nào tên hay mã này trong bảng']]], '… cả khi các dòng đánh số "1."');
    },
    async 'dán: tên, mã, số lẫn nhau'() {
        const p = await open(), NPP = [['K1', 'NPP Thử'], ['K2', 'NPP Thử 2'], ['NPP H', 'NPP H'], ['NPP H - 1', 'NPP H'], ['K5', 'NPP "Hoa" F'], ['K6', 'Đại lý Số Tám'], ['K7', 'NPP Thử Thanh Hóa'], ['K8', 'NPP Thử Thuỷ'], ['K9', 'NPP Thử Hoà'], ['K10', 'NPP Thử Hòa'], ['K11', 'NPP Thử Bình Hòa'], ['K12', 'NPP Thử Thụy'], ['K13', 'Đại lý Số Tám 1368']];
        const WHERE = 'không rõ chỗ ngắt giữa tên và số tiền: ngăn hai phần bằng dấu hai chấm', only = (long, name) => `không có NPP nào tên “${long}” trong bảng, chỉ có “${name}”`;
        same(await read(p, NPP, '1→10234→Đại lý Số Tám→Hà Nội→5 tr'.normalize('NFD'), '"NPP ""Hoa"" F"→8 tr', 'K1→NPP Thử 2→6 tr', 'K1→0'),
            [[['K6', 5e6], ['K5', 8e6]], [[3, 'dòng này có tên của hai NPP khác nhau'], [4, 'số 0: muốn bỏ mục tiêu thì sửa ngay trong bảng']]], 'số thứ tự, chữ tổ hợp, ô có nháy: đọc được; hai NPP, số 0: hỏi lại');
        same([await read(p, NPP, 'NPP H→7 tr', 'NPP H→NPP H→3 tr', 'NPP H - 1→NPP H→4 tr', 'npp “hoa” f→5 tr'), await read(p, NPP, 'NPP H – 1: 4 tr')],
            [[[['NPP H', 3e6], ['NPP H - 1', 4e6], ['K5', 5e6]], [[1, 'có 2 NPP cùng tên này (NPP H, NPP H - 1): dùng mã khách hàng hoặc nhập thẳng trong bảng']]], [[['NPP H - 1', 4e6]], []]],
            'hai NPP cùng tên mà mã của một NPP chính là tên đó: chỉ có tên thì hỏi lại, đủ mã và tên thì điền; nháy cong, gạch dài của Word vẫn nhận ra');
        same(await read(p, NPP, 'NPP Thử Thanh Hoá→150.000.000', 'npp thử thủy, 90 tr', 'NPP Thử Hòa→1 tr', 'NPP Thử Hoà→2 tr', 'NPP Thử Bình Hoà→3 tr', 'NPP Thử Thuỵ→4 tr', ''), [[['K7', 150e6], ['K8', 90e6], ['K10', 1e6], ['K9', 2e6], ['K11', 3e6], ['K12', 4e6]], []], 'dấu thanh đặt kiểu nào cũng nhận ra; có cả hai cách viết thì đúng từng chữ');
        same(await read(p, NPP, 'Đại lý Số Tám 3 150 tr', 'Đại lý Số Tám    98    150 tr', 'Đại lý Số Tám - 1 150tr', 'NPP Thử 2 150 000 000', 'Đại lý Số Tám 3: 150 tr', 'Đại lý Số Tám 98000000 150000000', 'NPP Thử 2,150,000,000'),
            [[], [[1, WHERE], [2, WHERE], [3, WHERE], [4, WHERE], [5, only('Đại lý Số Tám 3', 'Đại lý Số Tám')], [6, 'có hai cột số: chỉ chép cột NPP và cột mục tiêu'], [7, WHERE]]], 'số của tên hay của cột khác: không ghép vào số tiền');
        same(await read(p, NPP, 'NPP Thử 2: 150 000 000', 'Đại lý Số Tám 150 000 000', 'NPP Thử Thanh Hóa - 1,5 tỷ', 'K5 = 1 500 000 000'), [[['K2', 150e6], ['K6', 150e6], ['K7', 1.5e9], ['K5', 1.5e9]], []], 'ngăn bằng dấu hai chấm như câu nhắc: đọc được');
        same(await read(p, NPP, 'Đại lý Số Tám Hà Nội 150 tr', 'NPP Thử Hoà, kho lạnh, 90.000.000', 'K5 ; 1 tỷ 200 triệu'), [[], [[1, only('Đại lý Số Tám Hà Nội', 'Đại lý Số Tám')], [2, only('NPP Thử Hoà, kho lạnh', 'NPP Thử Hoà')], [3, 'không đọc được số tiền (viết như 150.000.000, 150 tr, 1,5 tỷ)']]],
            'trước số tiền còn chữ: nói đó là tên chưa có, không chê số tiền');
        same(await read(p, NPP, 'Đại lý Số Tám 1368', 'Đại lý Số Tám 150.000.000', 'npp thử 2,'), [[['K6', 150e6]], [[1, 'không có số tiền'], [3, 'không có số tiền']]], 'dòng chỉ có tên: số ở cuối tên không thành mục tiêu của NPP có tên ngắn hơn');
        const EMPTY = 'cột cuối đang trống: chỉ chép cột NPP và cột mục tiêu';
        same(await read(p, NPP, 'K1,98000000,', 'K6;97.000.000 ;', 'K5;8 tr,', 'NPP Thử Hoà 9 tr'), [[['K5', 8e6]], [[1, EMPTY], [2, EMPTY], [4, 'có hai cột số (xem dòng 1): chỉ chép cột NPP và cột mục tiêu']]],
            'ngăn cột bằng dấu phẩy mà ô cuối trống: số đứng trước là của cột khác');
    },
    async 'dán: chữ không có tab (tin nhắn, PDF)'() {
        const p = await open(), NPP = [['K1', 'NPP Thử A'], ['K2', 'NPP Thử B'], ['K3', 'NPP Thử C'], ['K4', '3 Thử']], NOBODY = 'không có NPP nào tên hay mã này trong bảng', JUST = 'chỉ chép cột NPP và cột mục tiêu', SEE = (n) => `có hai cột số (xem dòng ${n}): ${JUST}`;
        same(await read(p, NPP, 'Mục tiêu tháng 1:', '1. NPP Thử A: 150tr;', '2)NPP Thử B 90 tr,', '3/ NPP Thử C -> 70 triệu.', '- 3 Thử→5 tr'), [[['K1', 150e6], ['K2', 90e6], ['K3', 70e6], ['K4', 5e6]], [[1, NOBODY]]], 'danh sách đánh số, gạch đầu dòng, dấu cuối dòng, mũi tên');
        same(await read(p, NPP, '3 Thử: 5 tr', '4.3 Thử: 6 tr', '7 NPP Thử A 8 tr'), [[['K4', 5e6]], [[2, NOBODY], [3, NOBODY]]], 'số đầu dòng có thể là của tên: chỉ bỏ khi rõ là số thứ tự');
        same(await read(p, NPP, 'NPP Thử A 150.000.000 80.000.000', 'NPP Thử B 61.000.000', 'NPP Thử C: 70 tr', 'K4→5 tr'), [[['K3', 70e6], ['K4', 5e6]], [[1, `có hai cột số: ${JUST}`], [2, SEE(1)]]], 'một dòng có hai số tiền: dòng chỉ ngăn bằng dấu cách có thể đang trống ô mục tiêu');
        same(await read(p, NPP, 'NPP Thử A 90 triệu', 'NPP Thử B - 61 triệu', 'Tổng cộng 300 triệu 172 triệu'), [[], [[1, SEE(3)], [2, SEE(3)], [3, NOBODY]]], 'dòng tổng cũng cho biết điều đó');
        same(await read(p, NPP, 'Mục tiêu 2026 so với 2025', 'NPP Thử A 1 tỷ 200 triệu', 'NPP Thử B 90 tr'), [[['K2', 90e6]], [[1, NOBODY], [2, 'không đọc được số tiền (viết như 150.000.000, 150 tr, 1,5 tỷ)']]], 'hai năm trong tiêu đề, "1 tỷ 200 triệu": không phải hai cột số');
    },
    async 'dán: tiêu đề ghi số tính bằng nghìn, triệu'() {
        const p = await open(), NPP = [['K1', 'NPP Thử A'], ['K2', 'NPP Thử B'], ['K3', 'NPP Thử C']], NOBODY = 'không có NPP nào tên hay mã này trong bảng';
        const unit = (n, u) => `dòng ${n} ghi số tính bằng ${u}: đổi ra đủ số đồng rồi bỏ dòng đó, hoặc thêm "k", "tr", "tỷ" vào từng số`, wrong = [];
        for (const [head, u] of [['Mục tiêu (nghìn đồng)', 'nghìn đồng'], ['MT (1.000đ)', '1.000đ'], ['MT (000đ)', '000đ'], ['MT (x1000)', '1000'], ['Mục tiêu (Tr.đ)', 'tr.đ'], ['Mục tiêu (tr)', 'tr'], ['Mục tiêu 2026, triệu đồng', 'triệu đồng'], ['KH 2026 triệu đồng', 'triệu đồng'],
            ['KẾ HOẠCH (ĐVT: Tỷ)', 'tỷ'], ['Đơn vị tính: ngàn', 'ngàn'], ['ĐV: 1 triệu đồng', '1 triệu đồng'], ['MT (1.000.000đ)', '1.000.000đ'], ['MT (tr/tháng)', 'tr'], ['MT (VNĐ nghìn)', 'nghìn'], ['MT (K)', 'k']]) {
            const got = await read(p, NPP, `Tên→${head}`, 'NPP Thử A→1.250');
            if (JSON.stringify(got) !== JSON.stringify([[], [[1, NOBODY], [2, unit(1, u)]]])) wrong.push([head, got]);
        }
        same(wrong.splice(0), [], 'số không tự ghi đơn vị: hỏi lại, không coi là đồng');
        same(await read(p, NPP, 'NPP Thử A→150', 'NPP Thử B→90 tr', 'NPP Thử C→5.000.000 đ', '(ĐVT: triệu đồng)'), [[['K2', 90e6], ['K3', 5e6]], [[1, unit(4, 'triệu đồng')], [4, NOBODY]]], 'số tự ghi đơn vị thì vẫn điền; dòng đơn vị nằm đâu cũng được');
        for (const head of ['Mục tiêu (đồng)', 'ĐVT: VNĐ', 'Đại lý Thử Triệu→150 triệu đồng', 'Đại lý Lạ (Triệu Thử)→90 tr', 'Khách Lạ→150.000đ', 'Khách Lạ: 150 000 đ', 'Khách Lạ→1.000.000đ', 'Khách Lạ→2 tỷ đồng', 'ĐVT: kg']) if ((await read(p, NPP, head, 'NPP Thử A→5.000.000'))[0].length !== 1) wrong.push(head);
        same(wrong, [], 'chữ "triệu", "000đ" của tên và của số tiền: không phải đơn vị của cột');
    },
    async 'dán: một NPP nằm ở nhiều dòng thì không lấy số của một dòng'() {
        const p = await open(), NPP = [['K1', 'NPP Thử A'], ['K2', 'NPP Thử B'], ['K3', 'NPP Thử C']], NOBODY = 'không có NPP nào tên hay mã này trong bảng', MANY = (a, b) => `NPP này nằm ở nhiều dòng (${a}, ${b}): chỉ để một dòng có tổng mục tiêu`;
        same(await read(p, NPP, 'NPP Thử A→Bánh→100.000.000', '→Bột→50.000.000', '→Kẹo→7.000.000', 'NPP Thử B→Bánh→40.000.000', '→→197.000.000', '→Miền Nam→90.000.000'), [[['K2', 40e6]], [[1, MANY(1, 2)], [2, MANY(1, 2)], [3, MANY(1, 3)], [5, NOBODY], [6, NOBODY]]],
            'ô tên gộp lại, mỗi nhóm hàng một dòng: không điền; dòng tổng không ghi chữ không tính vào NPP cuối');
        same(await read(p, NPP, 'NPP Thử A→Bánh→100 tr', 'NPP Thử A→Bột→100 tr', 'NPP Thử B→8 tr', 'K2→9 tr', 'K3→5 tr', 'NPP Thử C: 5 tr'), [[], [[1, MANY(1, 2)], [2, MANY(1, 2)], [3, MANY(3, 4)], [4, MANY(3, 4)], [5, MANY(5, 6)], [6, MANY(5, 6)]]],
            'khác nhóm hàng, khác số hay cùng số: đều không điền');
        same(await read(p, NPP, 'NPP Thử A→Bánh→60.000.000', '→Kẹo→-', '→Bột→chờ duyệt', '→Mứt→40.000.000', 'NPP Thử B→Bánh→', '→Kẹo→7 tr', 'NPP Thử C→Bánh→9 tr', '→Kẹo→1 tỷ 200 triệu'),
            [[], [[1, MANY(1, 4)], [2, NOBODY], [3, NOBODY], [4, MANY(1, 4)], [5, 'không có số tiền'], [6, MANY(5, 6)], [7, MANY(7, 8)], [8, MANY(7, 8)]]], 'ô tên gộp lại mà nhóm ở giữa chưa có số: nhóm sau vẫn là của NPP đó, kể cả khi số của nhóm sau chưa đọc được');
        same(await read(p, NPP, 'NPP Thử A→Bánh→60.000.000', '→Kẹo→-', '→Mứt→0', '→Bột→', 'NPP Thử B→Nghệ An→9 tr', '→Người lập→Giám đốc'), [[['K1', 60e6], ['K2', 9e6]], [[2, NOBODY], [3, NOBODY], [4, NOBODY], [6, NOBODY]]],
            '… chỉ một dòng có tiền thì điền; dòng ký tên dưới bảng không tính vào NPP cuối');
        same(await read(p, NPP, 'K1→5 tr', 'K1→0', 'K2→#N/A', 'K2→6 tr', 'K3→7 tr', 'K3→'), [[], [[1, MANY(1, 2)], [2, MANY(1, 2)], [3, MANY(3, 4)], [4, MANY(3, 4)], [5, MANY(5, 6)], [6, 'không có số tiền']]],
            'dòng kia là số 0, chưa đọc được hay trống: cũng không điền');
        same(await read(p, NPP, 'K1→60 tr', 'K1→40 tr', 'K1→60 tr', 'K2→5 tr', 'NPP Thử B→5 tr', 'K2→9 tr'), [[], [[1, MANY(1, 2)], [2, MANY(1, 2)], [3, MANY(1, 3)], [4, MANY(4, 5)], [5, MANY(4, 5)], [6, MANY(4, 6)]]],
            'ba dòng mà hai dòng cùng số: dòng nào cũng hỏi lại');
        same(await read(p, NPP, 'NPP Thử A→Hà Nội→150.000.000', 'NPP Thử B→Nghệ An→90.000.000', '→Tổng cộng→240.000.000'), [[['K1', 150e6], ['K2', 90e6]], [[3, NOBODY]]], 'dòng tổng ghi chữ ở cột giữa: không phải dòng thứ hai của NPP cuối');
    },
    async 'dán: số viết có dấu chấm, phẩy, đơn vị'() {
        const p = await open();
        await paste(p, `${A}\t150.000.000\nkh-0002\t150,000,000\n${C}, 90 tr\n${D}, 1,5 tỷ`);
        same(await values(p, A, B, C, D), ['150.000.000', '150.000.000', '90.000.000', '1.500.000.000'], 'điền đúng số vào bảng');
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same(writes(), [['set_targets_bulk', { data: [[A, 150e6], [B, 150e6], [C, 90e6], [D, 1.5e9]].map(([customer, amount]) => ({ customer, amount })) }]], 'gửi lên đúng số đồng');
        await p.reload();
        await p.waitForSelector('.npp-tg-input');
        same(await values(p, A, B, C, D), ['150.000.000', '150.000.000', '90.000.000', '1.500.000.000'], 'tải lại trang vẫn đúng');
    },
    async 'dán: dòng không chắc thì không điền, nêu lý do'() {
        const p = await open(), before = await values(p, A, B, C, D, E, F);
        await paste(p, `NPP\tMục tiêu\n${A}\t98.000.000\t150.000.000\nKH-0002\t98.000.000\t\nNPP <i>Không Có</i>\t5.000.000\nNPP Thử Nghiệm E\t70.000.000\n${C}\t1.5\n${D}\n${D}\t-98.000.000\t150.000.000`);
        same(await values(p, A, B, C, D, E, F), before, 'không ô nào bị đổi');
        const says = await text(p, '#npp-tg-bad');
        same([1, 2, 3, 4, 5, 6, 7, 8].filter((n) => !says.includes(`Dòng ${n} `)), [], 'kể đủ tám dòng');
        ok(says.includes('<i>Không Có</i>') && /giữ nguyên số đang có/.test(says) && /hai cột số/.test(says) && /cột cuối đang trống/.test(says) && /2 NPP cùng tên này/.test(says) && /không có số tiền/.test(says), 'mỗi dòng một lý do: ' + says.replace(/\s+/g, ' ').slice(0, 400));
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same(writes(), [], 'bấm Lưu tất cả: không có gì để ghi');
        const twins = await p.evaluate(async (list) => {
            const m = await import('/assets/npp/npp/lib/money.js').catch(() => null);
            return m && m.readPasted(`${list[0]}\t90.000.000`, list.map((c) => ({ customer: c, customer_name: c }))).hits.size;
        }, [A, A.replace(' ', '  ')]);
        same(twins, 0, 'hai mã chỉ khác nhau dấu cách: không chọn thay');
        await paste(p, Array(23).fill('NPP Không Có\t5.000.000').join('\n'));
        ok(/và 3 dòng nữa$/.test(await text(p, '#npp-tg-bad')), 'quá 20 dòng hỏng: nói còn bao nhiêu');
        await paste(p, `${A}\t150.000.000`);
        same(await text(p, '#npp-tg-bad'), '', 'dán lại cho đúng: hết danh sách dòng hỏng của lần trước');
    },
    async 'gõ tay 150.000.000 rồi Lưu; các ô khác giữ nguyên'() {
        const p = await open();
        await type(p, B, '70 tr');
        await type(p, A, '150.000.000');
        same(await values(p, A, B), ['150.000.000', '70.000.000'], 'rời ô: hiện lại số đã hiểu');
        await p.waitForTimeout(400);
        same(await marks(p, A, B, E), ['chưa lưu', 'chưa lưu', '110%'], 'hai dòng ghi "chưa lưu" thay cho % của mục tiêu cũ');
        const reads = calls.length;
        await save(p, A);
        await quiet(p);
        same(calls.slice(reads).map(({ name, ...x }) => [name, x]), [['set_target', { customer: A, amount: '150000000' }]], 'gửi đúng 150 triệu, không tải lại cả bảng');
        same(await values(p, A, B), ['150.000.000', '70.000.000'], 'ô chưa lưu của NPP khác còn nguyên');
        same(await marks(p, A, B), ['53%', 'chưa lưu'], '% đạt tính lại theo mục tiêu mới; dòng kia vẫn chưa lưu');
        same((await text(p, '#npp-tg-totals .npp-kpi-card:first-child .npp-kpi-value')), '200 tr', 'tổng mục tiêu tính lại');
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same(writes().slice(1), [['set_targets_bulk', { data: [{ customer: B, amount: 70e6 }] }]], 'Lưu tất cả: chỉ ghi ô còn lại');
    },
    async 'thêm, xoá chữ số trong số màn đã viết: dấu chấm của màn không làm số bị từ chối'() {
        const p = await open(), wrong = [];
        /** Chép chữ vào bộ nhớ tạm, để Control+v là dán thật. */
        const copy = (s) => p.evaluate((x) => { const t = document.body.appendChild(document.createElement('textarea')); t.value = x; t.select(); document.execCommand('copy'); t.remove(); }, s);
        /** Gõ qua bộ gõ (bàn phím Android, Telex): trình duyệt báo là đang ghép chữ, không báo là gõ phím hay dán. */
        const ime = await p.context().newCDPSession(p);
        const compose = async (s) => { for (let i = 1; i <= s.length; i++) await ime.send('Input.imeSetComposition', { text: s.slice(0, i), selectionStart: i, selectionEnd: i }); await ime.send('Input.insertText', { text: s }); };
        // "+": gõ từng phím; "^": gõ qua bộ gõ; "~": dán; "=": bàn phím điện thoại dán hộ, cả đoạn một lúc mà không báo là dán
        const how = { '+': (s) => p.keyboard.type(s), '^': compose, '~': () => p.keyboard.press('Control+v'), '=': (s) => p.keyboard.insertText(s) };
        const edit = async (from, keys) => {
            await type(p, A, from);
            await copy(keys.map((k) => (k.startsWith('~') ? k.slice(1) : '')).join(''));
            await input(p, A).focus();
            for (const k of keys) await (how[k[0]] ? how[k[0]](k.slice(1)) : p.keyboard.press(k));
            await input(p, A).blur();
            return (await values(p, A))[0];
        };
        for (const [from, keys, want] of [['100000000', ['End', '+0'], '1.000.000.000'], ['50000000', ['End', 'Backspace'], '5.000.000'], ['100000000', ['Home', 'Delete', '+2'], '200.000.000'], ['100000000', ['Home', '+1'], '1.100.000.000'],
            ['100000000', ['Home', 'ArrowRight', 'Delete', '+5'], '150.000.000'], ['100000000', ['Home', 'Delete', '+2', 'End', 'Backspace'], '20.000.000'], ['1500000000', ['End', ...Array(10).fill('Backspace'), '+ tỷ'], '1.500.000.000'],
            ['100000000', ['Control+a', '+150.000.00'], '150.000.00'], ['100000000', ['End', '+.5000'], '100.000.000.5000'], ['100000000', ['Home', 'Delete'], '00.000.000'],
            ['100000000', ['End', '^0'], '1.000.000.000'], ['100000000', ['End', '^.50'], '100.000.000.50'], ['1500000000', ['End', ...Array(10).fill('Backspace'), '^ tỷ'], '1.500.000.000'],
            ['150000000', ['Control+a', '=150.5'], '150.5'], ['1500000000', ['Control+a', '=1.500.50'], '1.500.50'], ['150000000', ['Control+a', '=150.5 tr'], '150.500.000'], ['100000000', ['Control+a', '=120.000.000'], '120.000.000'],
            ['5000000', ['End', 'Backspace'], '5.000.00'], ['150000000', ['End', '=000'], '150.000.000.000']]) {
            const got = await edit(from, keys);
            if (got !== want) wrong.push([from, keys, got, want]);
        }
        same(wrong.splice(0), [], 'chỉ thêm, xoá chữ số thì hiểu đúng; có gõ dấu hay chữ thì đọc như đã gõ, không chắc vẫn hỏi lại');
        for (const [from, s, want] of [['1500000000', '1.833333', '1.833333'], ['1500000000', '1.500000', '1.500000'], ['150000000', '172096194.000', '172096194.000'], ['150000000', '150.3333', '150.3333'], ['150000000', '150.00.000', '150.00.000'], ['150000000', '150 200 300', '150 200 300'], ['150000000', '120.000.000', '120.000.000'], ['1500000000', '1833333000', '1.833.333.000']]) {
            for (const by of ['~', '=']) {
                const got = await edit(from, ['Control+a', by + s]);
                if (got !== want) wrong.push([from, by + s, got, want]);
            }
        }
        same(wrong, [], 'dán đè cả ô mà trùng vài chữ số với số cũ: đọc như đã dán, không ghép vào số cũ');
        await type(p, A, '100000000');
        await input(p, A).press('End');
        await p.keyboard.type('0');
        same(await marks(p, A), ['chưa lưu'], 'chưa rời ô đã ghi "chưa lưu"');
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same([writes(), await values(p, A)], [[['set_targets_bulk', { data: [{ customer: A, amount: 1e9 }] }]], ['1.000.000.000']], 'ghi đúng số');
    },
    async 'gõ chữ không đọc được: không ghi, không coi là 0'() {
        const p = await open(), height = async () => (await row(p, B).boundingBox()).height, before = await height();
        await type(p, A, '150.00.000');
        await save(p, A);
        ok(/^Chưa lưu/.test(await toast(p)), 'Lưu một NPP: báo chưa lưu');
        await p.click('#npp-tg-saveall');
        ok((await toast(p)).includes(A), 'Lưu tất cả: nêu tên NPP chưa đọc được số');
        await quiet(p);
        same([writes(), await values(p, A)], [[], ['150.00.000']], 'không gửi gì, chữ đang gõ còn nguyên');
        await row(p, A).getByText('không rõ dấu chấm').waitFor().catch(() => {});
        ok(/không rõ/.test(await row(p, A).innerText()), 'lý do nằm ngay dưới ô');
        same(await height(), before, 'câu lý do không ép các cột khác xuống dòng');
        await input(p, A).press('1');
        ok(!/không rõ/.test(await row(p, A).innerText()), 'gõ tiếp là câu lý do cũ mất');
        await type(p, A, '150.000.000');
        await p.waitForTimeout(400);
        ok(!/không rõ/.test(await row(p, A).innerText()), 'gõ lại đúng thì hết báo');
        await type(p, B, '70 tr');
        await input(p, A).fill('abc');   // chưa rời ô: lý do hiện ra lúc rời ô, tức là giữa cú bấm dưới đây
        await row(p, B).locator('.npp-tg-save').click({ delay: 120 });
        await quiet(p);
        same(writes(), [['set_target', { customer: B, amount: '70000000' }]], 'bấm Lưu dòng dưới ngay sau đó: cú bấm không trượt');
    },
    async 'để trống = bỏ mục tiêu, nói rõ'() {
        const p = await open();
        await type(p, A, '');
        same(await values(p, A), [''], 'xoá trắng rồi rời ô: vẫn trắng, không tự hiện số 0');
        await save(p, A);
        ok(/bỏ mục tiêu/i.test(await toast(p)), 'báo là đã bỏ mục tiêu: ' + await toast(p));
        await quiet(p);
        same(writes(), [['set_target', { customer: A, amount: '0' }]], 'ghi 0');
        ok(/chưa đặt/.test(await row(p, A).innerText()), '% đạt về "chưa đặt"');
        same(await text(p, '#npp-tg-tiny'), (await text(p, '#npp-tg-tiny')).includes(A) ? 'không kể NPP vừa bỏ mục tiêu' : await text(p, '#npp-tg-tiny'), 'câu nhắc mục tiêu dưới 1.000đ không kể NPP này');
        await save(p, A);
        same([await toast(p), writes().length], ['Không có thay đổi để lưu', 1], 'bấm Lưu lần nữa: không ghi, không báo đã bỏ');
        await input(p, B).click({ position: { x: 4, y: 10 } });   // bấm vào mép trái ô chưa có mục tiêu
        await p.keyboard.type('150000000');
        await input(p, B).blur();
        same([await values(p, B), await input(p, D).getAttribute('placeholder')], [['150.000.000'], '0'], 'gõ vào ô chưa có mục tiêu: không dính số 0 nào; ô trống thì hiện số 0 mờ');
    },
    async 'số quá nhỏ với một mục tiêu tháng: nhắc, vẫn lưu được'() {
        const p = await open(), why = (c) => row(p, c).locator('.npp-tg-why').innerText();
        await paste(p, `${A}\t150.000\n${B}\t1.200.000`);
        await p.waitForTimeout(400);
        same([await why(A), await why(B), await row(p, A).locator('.npp-tg-why .npp-text-muted').count()], ['đang hiểu là 150.000 đồng; tính bằng nghìn hay triệu thì thêm "k", "tr"', '', 1], 'dán cột tính bằng nghìn đồng: câu nhắc, không phải câu báo lỗi màu đỏ');
        await save(p, A);
        await quiet(p);
        same(writes(), [['set_target', { customer: A, amount: '150000' }]], 'lưu được');
        await p.selectOption('#npp-tg-period', '3');
        await quiet(p);
        ok(/đang hiểu là 150.000 đồng/.test(await why(A)), 'mục tiêu đang lưu mà nhỏ như vậy cũng nhắc');
    },
    async 'mục tiêu vừa được người khác sửa: không ghi đè số cũ lên'() {
        const p = await open();
        await paste(p, `${A}\t100.000.000`);   // bằng số đang lưu
        await input(p, E).press('End');
        await input(p, E).press('1');
        await input(p, E).press('Backspace');   // gõ nhầm rồi xoá: trình duyệt không báo "ô đã đổi"
        await save(p, B);                        // bấm nhầm Lưu ở dòng chưa nhập gì
        same([await toast(p), writes()], ['Không có thay đổi để lưu', []], 'bấm Lưu ở dòng không đổi: không ghi');
        [[A, 130e6], [B, 90e6], [E, 60e6]].forEach((x) => stored(...x));
        await p.selectOption('#npp-tg-period', '3');
        await quiet(p);
        same(await values(p, A, B, E), ['130.000.000', '90.000.000', '60.000.000'], 'đổi kỳ: hiện mục tiêu mới');
        await type(p, D, '70 tr');
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same(writes(), [['set_targets_bulk', { data: [{ customer: D, amount: 70e6 }] }]], 'Lưu tất cả: chỉ ghi ô vừa sửa');
    },
    async 'mục tiêu đã lưu dưới 1.000đ: báo để nhập lại'() {
        const p = await open(), warn = () => text(p, '#npp-tg-tiny'), top = async () => (await tops(p))[0], home = await top(), TINY = 'số quá nhỏ: ghi đủ số đồng, hoặc thêm "tr", "tỷ"';
        ok((await warn()).includes(C), 'nêu tên NPP: ' + await warn());
        same([await row(p, C).locator('.npp-tg-why').innerText(), await marks(p, C)], [TINY, ['40000000%']], 'câu dưới ô nói cách nhập lại; dòng chưa đụng tới thì không ghi "chưa lưu"');
        await save(p, C);
        same(await toast(p), `Chưa lưu: ${TINY}`, 'bấm Lưu khi chưa nhập lại: nói vì sao chưa lưu');
        await type(p, B, '70 tr');
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same([writes(), await marks(p, C)], [[['set_targets_bulk', { data: [{ customer: B, amount: 70e6 }] }]], ['40000000%']], 'dòng đó không chặn Lưu tất cả, cũng không bị gửi lại');
        await type(p, C, '150.000.000');
        await save(p, C);
        await quiet(p);
        same([await warn(), await top()], ['', home], 'nhập lại xong thì hết báo; bảng không nhích lên giữa chừng');
        [[A, 1.5], [B, 98.5], [D, 1.125], [E, 2.35]].forEach((x) => stored(...x));
        await p.selectOption('#npp-tg-period', '3');
        await quiet(p);
        same(await values(p, A, B, D, E), ['1,5', '98,5', '1,1250', '2,35'], 'số lẻ (bản trước đọc "1.500.000.000" thành 1,5): hiện cả phần lẻ, không làm tròn');
        const sent = writes().length;
        await save(p, D);
        await quiet(p);
        same([writes().length, await values(p, D)], [sent, ['1,1250']], 'phần lẻ ba chữ số: chỉ bấm Lưu thì không thành 1.125đ');
        await input(p, A).press('End');
        await p.keyboard.type(' tỷ');
        await input(p, B).press('End');
        await p.keyboard.type(' tr');
        await input(p, D).press('End');
        await p.keyboard.type(' tỷ');
        await input(p, D).blur();
        same(await values(p, A, B, D), ['1.500.000.000', '98.500.000', '1.125.000.000'], 'thêm đơn vị theo câu nhắc: ra đúng số lúc đầu');
        [A, B, D, E].forEach((c) => stored(c, 5e6));
        await p.selectOption('#npp-tg-period', '1');
        await quiet(p);
        ok(await top() < home, 'tải lại bảng: không còn chỗ trống của câu nhắc');
    },
    async 'máy chủ từ chối: hiện đúng câu, giữ số đang gõ'() {
        const p = await open();
        await type(p, A, '150.000.000');
        refuse = 'Khách này đang bị khoá.';
        await save(p, A);
        ok((await toast(p)).includes(refuse), 'câu của máy chủ');
        await quiet(p);
        same(await values(p, A), ['150.000.000'], 'số đang gõ còn nguyên');
        refuse = null;
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same(writes().slice(1), [['set_targets_bulk', { data: [{ customer: A, amount: 150e6 }] }]], 'lưu lại được');
    },
    async 'điền gợi ý: chỉ ô chưa có mục tiêu'() {
        const p = await open();
        await type(p, F, 'chưa rõ');
        await p.click('#npp-tg-fill');
        same(await values(p, A, B, D, E, F), ['100.000.000', '40.000.000', '', '50.000.000', 'chưa rõ'], 'B được điền; ô đã có số, ô đang gõ dở, ô có gợi ý âm giữ nguyên');
        await row(p, A).locator('.npp-tg-use').click();
        await type(p, B, '70 tr');
        await p.click('#npp-tg-fill');
        same([await values(p, A, B), await marks(p, A), await toast(p)], [['120.000.000', '70.000.000'], ['chưa lưu'], 'Không còn ô trống nào có gợi ý để điền'], 'bấm "dùng" ở một dòng: thành số chưa lưu; điền lần nữa không đè số vừa gõ');
    },
    async 'đổi kỳ: số chưa lưu còn nguyên, trả lời về muộn bị bỏ'() {
        const p = await open();
        await type(p, A, '150.00.000');
        await paste(p, `${B}\t70.000.000`);
        await input(p, B).press('End');
        await p.keyboard.type('7');
        await p.keyboard.press('Backspace');   // thêm rồi xoá: trình duyệt không báo "ô đã đổi", bảng vẽ lại vẫn phải ra 70.000.000 chứ không phải 70000000
        const release = hold((name, { months }) => name === 'targets' && months === '3');
        await p.selectOption('#npp-tg-period', '3');
        await p.selectOption('#npp-tg-period', '6');
        await p.waitForFunction(() => document.querySelector('#npp-tg-totals').innerText.includes('1,4 tỷ'), null, { timeout: 3000 }).catch(() => {});
        release();
        await quiet(p);
        ok((await text(p, '#npp-tg-totals')).includes('1,4 tỷ'), 'doanh số của kỳ chọn sau cùng (6 tháng)');
        same([await values(p, A, B), /không rõ/.test(await row(p, A).innerText())], [['150.00.000', '70.000.000'], true], 'chữ và số chưa lưu còn nguyên, cả câu lý do');
        await save(p, B);
        await quiet(p);
        same([await text(p, '#npp-tg-totals .npp-kpi-card:first-child .npp-kpi-value'), await marks(p, B)], ['1,3 tỷ', ['43%']], 'lưu khi đang xem 6 tháng: tổng và % tính theo 6 tháng');
    },
    async 'đang lưu: bấm lần nữa không gửi hai lượt'() {
        const p = await open();
        await type(p, A, '150.000.000');
        const release = hold((name) => name !== 'targets');
        await save(p, A);
        await save(p, A);
        await p.click('#npp-tg-saveall');
        same(await toast(p), 'Đang lưu lượt trước, chờ một chút rồi bấm lại', 'nói là phải chờ');
        await p.waitForTimeout(200);
        await type(p, A, '160.000.000');   // gõ tiếp trong lúc chờ
        release();
        await quiet(p);
        same([writes().length, await values(p, A)], [1, ['160.000.000']], 'một lượt ghi; số gõ sau đó không bị ghi đè');
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same(rows.find((r) => r.customer === A).monthly_target, 160e6, 'lưu tiếp được số gõ sau');
        await type(p, A, '170.000.000');
        const free = hold(() => true);
        await save(p, A);
        await p.selectOption('#npp-tg-period', '3');
        await p.waitForTimeout(150);
        const sums = await text(p, '#npp-tg-totals');
        free('set_target');
        await p.waitForTimeout(150);
        same(await text(p, '#npp-tg-totals'), sums.replace('210 tr', '220 tr').replace('110%', '105%'), 'đổi kỳ khi đang lưu: ghi xong mà bảng mới chưa về thì các ô tổng tính luôn số vừa lưu');
        free();
        await quiet(p);
        same([await values(p, A), await toast(p)], [['170.000.000'], `Đã lưu mục tiêu của ${A}`], 'đổi kỳ khi đang lưu: bảng đọc lại sau khi ghi xong, không hiện mục tiêu cũ; vẫn báo đã lưu');
        await paste(p, `${E}\t50.000.000`);   // bằng số đang lưu
        await type(p, A, '180.000.000');
        const go = hold(() => true);
        await save(p, A);
        await p.selectOption('#npp-tg-period', '1');
        stored(E, 65e6);   // người khác vừa đặt lại
        go();
        await quiet(p);
        same(await values(p, A, E), ['180.000.000', '65.000.000'], 'đổi kỳ khi đang lưu: ô không sửa gì hiện mục tiêu mới của người khác');
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same([await toast(p), rows.find((r) => r.customer === E).monthly_target], ['Không có thay đổi để lưu', 65e6], '… và Lưu tất cả không ghi đè lên');
        await type(p, A, '190.000.000');
        const late = hold(() => true);
        await save(p, A);
        await type(p, A, '180.000.000');   // đổi ý ngay lúc đang lưu: gõ lại đúng số trước đó
        await p.selectOption('#npp-tg-period', '3');
        late();
        await quiet(p);
        same([rows.find((r) => r.customer === A).monthly_target, await values(p, A), await marks(p, A)], [190e6, ['180.000.000'], ['chưa lưu']], 'gõ lại số cũ trong lúc đang lưu số mới: còn là số chưa lưu');
    },
    async 'NPP không còn trên hệ thống: nói ra, không cộng vào tổng'() {
        const p = await open();
        await type(p, A, '150 tr');
        await type(p, C, '90 tr');
        rows = rows.filter((r) => r.customer !== C);
        await p.click('#npp-tg-saveall');
        ok((await toast(p)).includes('1 NPP không còn trên hệ thống'), await toast(p));
        same([await text(p, '#npp-tg-totals .npp-kpi-card:first-child .npp-kpi-value'), await marks(p, A, C)], ['200 tr', ['53%', 'chưa lưu']], 'tổng mục tiêu; dòng đó vẫn chưa lưu');
    },
    async 'tải hỏng: nói ra; chọn lại kỳ thì dùng tiếp được'() {
        const p = await open(), url = '**/npp.api.manager.targets';
        await type(p, C, '70 tr');
        await save(p, C);
        await quiet(p);
        await p.route(url, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"exception":"Máy chủ bận"}' }));
        await p.selectOption('#npp-tg-period', '3');
        await p.waitForTimeout(200);
        same([(await text(p, '#npp-tg-table')).includes('Máy chủ bận'), ...await locked(p)], [true, false, true], 'bảng nêu câu lỗi, chưa lưu được');
        same(await p.$$eval('#npp-tg-totals, #npp-tg-tiny', (l) => l.map((e) => [e.innerText, e.offsetHeight])), [['', 0], ['', 0]], 'không còn các ô tổng của kỳ trước, không chừa chỗ trống');
        await p.unroute(url);
        await p.selectOption('#npp-tg-period', '1');
        await quiet(p);
        await type(p, A, '150 tr');
        same([await values(p, A), await locked(p)], [['150.000.000'], [false, false]], 'gõ, lưu được như thường');
    },
    async 'nút "Làm mới": mục tiêu người khác vừa sửa hiện ra, số chưa lưu và con trỏ còn nguyên'() {
        const p = await open(), months = () => calls.filter((c) => c.name === 'targets').map((c) => c.months).join(), at = () => p.evaluate(() => document.activeElement.id || document.activeElement.className || 'không ở ô nào');
        /** Bấm nút mà con trỏ không rời ô, như Safari trên iPhone. */
        const tap = () => p.$eval('#npp-btn-refresh', (b) => b.click());
        await p.selectOption('#npp-tg-period', '3');
        await quiet(p);
        await type(p, B, '70 tr');
        await type(p, C, '150.00.000');
        stored(A, 130e6);
        await p.click('#npp-btn-refresh');
        await quiet(p);
        same([months(), await toast(p), await values(p, A, B, C), await marks(p, A, B)], ['1,3,3', 'Đã làm mới dữ liệu', ['130.000.000', '70.000.000', '150.00.000'], ['62%', 'chưa lưu']], 'hỏi lại một lần, đúng kỳ đang chọn');
        for (const what of ['đang làm mới thì khoá bảng; xong thì con trỏ về cuối ô đang gõ dở, gõ tiếp ra đúng số', '… điện thoại cũ chưa có inert cũng vậy']) {
            await input(p, E).press('Control+a');
            await p.keyboard.type('65000000');
            const release = hold((name) => name === 'targets');
            await tap();
            await p.waitForTimeout(150);
            const during = await locked(p);
            await p.keyboard.type('9');   // bảng đang khoá: không vào ô nào
            release();
            await quiet(p);
            await p.keyboard.type('0');
            const typing = await values(p, E, B);
            await p.keyboard.press('Tab');
            same([during, await locked(p), typing, await values(p, E)], [[true, true], [false, false], ['65.000.0000', '70.000.000'], ['650.000.000']], what);
            await p.evaluate(() => Object.defineProperty(HTMLElement.prototype, 'inert', { value: false, writable: true }));
        }
        for (const [go, want, what] of [[() => p.focus('#npp-tg-period'), 'npp-tg-period', 'đã sang chỗ khác trong lúc chờ: không kéo con trỏ về'],
            [async () => { for (const h of ['#/khong-co', '#/ql-target']) { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(200); } }, 'không ở ô nào', '… cả khi đã rời màn rồi vào lại']]) {
            await input(p, E).focus();
            let n = 0;
            const late = hold((name) => name === 'targets' && !n++);   // chỉ giữ lượt làm mới
            await tap();
            await p.waitForTimeout(100);
            await go();
            late();
            await quiet(p);
            same(await at(), want, what);
        }
    },
    async '"Làm mới" hỏng: bảng đang hiện dùng tiếp được, không hiện bảng của kỳ khác'() {
        const p = await open(), url = '**/npp.api.manager.targets', down = () => p.route(url, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"exception":"Máy chủ bận"}' }));
        const again = async () => { await p.click('#npp-btn-refresh'); await p.waitForTimeout(150); }, table = async () => ((await text(p, '#npp-tg-table')).includes('Máy chủ bận') ? 'câu lỗi' : await p.locator('.npp-tg-input').count() ? await values(p, A, B) : 'bảng trống');
        await type(p, B, '70 tr');
        const sums = await text(p, '#npp-tg-totals');
        await down();
        await again();
        same([await toast(p), await table(), await locked(p), await text(p, '#npp-tg-totals')], ['Chưa làm mới được dữ liệu: Máy chủ bận', ['100.000.000', '70.000.000'], [false, false], sums], 'báo hỏng kèm lý do; bảng, ô tổng, số chưa lưu còn nguyên');
        await p.click('#npp-tg-saveall');
        await quiet(p);
        same([writes(), await marks(p, B)], [[['set_targets_bulk', { data: [{ customer: B, amount: 70e6 }] }]], ['43%']], '… và lưu được');
        await type(p, A, '150 tr');
        const release = hold((name) => name === 'set_target');
        await save(p, A);
        await p.selectOption('#npp-tg-period', '3');   // còn chờ ghi xong mới tải kỳ mới
        await again();
        release();
        await quiet(p);
        same([await table(), await locked(p)], ['câu lỗi', [false, true]], 'vừa đổi kỳ thì làm mới, máy chủ hỏng: không để bảng tháng này dưới ô chọn "3 tháng"');
        await p.unroute(url);
        await again();
        await quiet(p);
        same([calls.at(-1).months, await table(), await locked(p)], ['3', ['150.000.000', '70.000.000'], [false, false]], '… máy chủ chạy lại, bấm nữa là ra bảng của kỳ đang chọn');
        await p.selectOption('#npp-tg-period', '1');
        await quiet(p);
        await type(p, A, '160 tr');
        const done = hold((name) => name === 'set_target');
        await save(p, A);
        for (const h of ['#/khong-co', '#/ql-target']) { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(200); }
        await down();
        await again();
        done();
        await quiet(p);
        same([await table(), await locked(p)], ['câu lỗi', [false, true]], 'vào lại màn khi đang lưu rồi làm mới, máy chủ hỏng: nêu câu lỗi, không để bảng trống');
    },
    async 'rời màn khi đang tải, đang lưu: không lỗi'() {
        const p = await open();
        const release = hold(() => true);
        await type(p, B, '70 tr');
        await type(p, A, '150.000.000');
        await save(p, A);
        await p.selectOption('#npp-tg-period', '3');
        same(await locked(p), [true, true], 'đang tải: khoá bảng và nút');
        await p.evaluate(() => { location.hash = '#/khong-co'; document.getElementById('npp-view').innerHTML = ''; });
        await p.waitForTimeout(200);
        release();
        await quiet(p);
        same(p.errs, [], 'không ném lỗi');
        await p.evaluate(() => { location.hash = '#/ql-target'; });
        await p.waitForSelector('.npp-tg-input');
        same(await values(p, A, B), ['150.000.000', ''], 'quay lại màn: số đã lưu còn, số chưa lưu bỏ');
        await type(p, A, '160.000.000');
        const done = hold(() => true);
        await save(p, A);
        await p.evaluate(() => { location.hash = '#/khong-co'; document.getElementById('npp-view').innerHTML = ''; });
        await p.waitForTimeout(200);
        done();
        await quiet(p);
        same([await toast(p), p.errs], [`Đã lưu mục tiêu của ${A}`, []], 'rời màn khi chỉ đang lưu: vẫn báo đã lưu');
        await p.evaluate(() => { location.hash = '#/ql-target'; });
        await p.waitForSelector('.npp-tg-input');
        await p.selectOption('#npp-tg-period', '12');
        await quiet(p);
        await type(p, A, '170.000.000');
        const free = hold(() => true);
        await save(p, A);
        for (const h of ['#/khong-co', '#/ql-target']) { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(200); }
        free('set_target');
        await p.waitForTimeout(150);
        same(await text(p, '#npp-tg-totals'), '', 'vào lại màn khi đang lưu: lưu xong thì ô tổng vẫn chờ bảng mới, không hiện số của kỳ cũ');
        free();
        await quiet(p);
        same([await values(p, A), (await text(p, '#npp-tg-totals')).split('\n')[1]], [['170.000.000'], '220 tr'], '… bảng mới về thì đúng số vừa lưu, của tháng này');
    },
    async 'gõ xong, lưu xong: các dòng khác không nhảy chỗ'() {
        for (const width of [390, 768, 800, 810, 834, 1200]) {
            const p = await open({ width, height: 1000 });
            await p.addStyleTag({ content: 'body { letter-spacing: .02em; padding: 0 1.5rem; }' });   // khung trang web của Frappe: chữ giãn thêm thì cột % đạt cũng rộng ra
            rows.forEach((r) => { r.customer_name = 'Công ty thử nghiệm có tên rất dài ở tận cuối huyện xa nhất'; r.monthly_target = 0; r.revenue = 987654321; });
            await p.selectOption('#npp-tg-period', '12');
            await quiet(p);
            const before = await tops(p);
            await type(p, A, '150 tr');
            await type(p, B, '70 tr');
            const typedIn = await tops(p);
            await p.click('#npp-tg-saveall');
            await quiet(p);
            same([typedIn, await tops(p)], [before, before], `${width}px`);
            await input(p, C).fill('150000');
            await input(p, C).press('Tab');
            const now = await tops(p);
            await p.waitForTimeout(500);
            same(await tops(p), now, `${width}px: câu dưới ô hiện ngay lúc rời ô, không hiện muộn`);
            await p.close();
        }
    },
    async 'nhập lại lần lượt các mục tiêu quá nhỏ: phần ở trên bảng không làm bảng nhích'() {
        for (const width of [320, 360, 820, 1200]) {
            const p = await open({ width, height: 1000 }), moved = [];
            rows.forEach((r, i) => { r.monthly_target = 150; r.customer_name = i < 5 ? `NPP Thử ${i}` : 'Công ty thử nghiệm có tên rất dài ở tận cuối huyện xa nhất, chi nhánh thứ hai'; });
            await p.selectOption('#npp-tg-period', '12');
            await quiet(p);
            for (const c of [A, B, C, D]) {
                await type(p, c, '150 tr');
                const before = await tops(p);
                await save(p, c);
                await quiet(p);
                const now = await tops(p);
                if (String(now) !== String(before)) moved.push([c, now[0] - before[0]]);
            }
            same([moved, (await text(p, '#npp-tg-tiny')).split(' NPP')[0]], [[], '⚠️ 2'], `${width}px`);
            await p.selectOption('#npp-tg-period', '1');
            await quiet(p);
            same(await p.$eval('#npp-tg-totals', (e) => { const h = e.offsetHeight; e.style.minHeight = 0; return h - e.offsetHeight; }), 0, '… tải lại bảng: không còn chỗ trống dưới các thẻ tổng');
            await p.close();
        }
    },
    async 'bấm đúp vào dòng khác, câu dưới ô hiện ra giữa hai cú: không lạc sang NPP khác'() {
        for (const [width, s, how = 'chuột', wait = 60, count = 2] of [[390, '750.000'], [834, '150tr/thang', 'Safari không đếm lần chạm', 120, 1], [1200, '750.000'],
            [1200, '750.000', 'Safari không đếm lần chạm', 120, 1], [1200, '750.000', 'máy đặt bấm đúp chậm', 600], [1200, '150']]) {
            const p = await open({ width, height: 3200 }), list = [A, B, C, D, E, F], wrong = [];
            /** Hai cú chuột cùng một chỗ trên màn hình, ngay sau khi gõ s vào ô của A. */
            const twice = async (el) => {
                await input(p, A).fill('100 tr');
                await input(p, A).blur();
                await input(p, A).fill(s);
                const old = await values(p, ...list), b = await el.boundingBox();
                const at = [b.x + b.width / 2, b.y + b.height / 2];
                await p.mouse.click(...at);
                await p.waitForTimeout(wait);
                await press(p, count);
                return old;
            };
            for (const [i, c] of [B, C, D, E, F].entries()) {
                const want = await twice(input(p, c));
                await p.keyboard.type('90000000');
                await p.keyboard.press('Tab');
                want[i + 1] = '90.000.000';
                const got = await values(p, ...list);
                if (String(got) !== String(want)) wrong.push([c, got]);
            }
            await p.evaluate(() => window.addEventListener('click', (e) => { window.LAST = e; }, true));
            const want = await twice(row(p, F).locator('.npp-tg-use'));
            want[5] = '6.000.000';
            same([wrong, await values(p, ...list), await p.evaluate(() => window.LAST.defaultPrevented)], [[], want, true], `${width}px, ${how}, gõ "${s}": số gõ tiếp vào đúng ô đã bấm; "dùng" chỉ điền một dòng`);
            await twice(row(p, F).locator('.npp-tg-save'));
            await quiet(p);
            same(writes(), [['set_target', { customer: F, amount: '6000000' }]], '… "Lưu" chỉ ghi một dòng');
            await twice(input(p, E));
            await p.keyboard.type('90000000');
            await p.keyboard.press('Tab');
            await p.keyboard.press('Enter');
            await quiet(p);
            same(writes().slice(1), [['set_target', { customer: E, amount: '90000000' }]], '… gõ xong bấm Tab, Enter vào "Lưu": vẫn lưu');
            await p.close();
        }
    },
    async 'bấm nhanh hai chỗ khác nhau, hay bấm lại chỗ cũ sau một lúc: không phải bấm đúp, cú nào cũng tính'() {
        const p = await open({ height: 1600 }), over = async (c) => { const b = await row(p, c).locator('.npp-tg-use').boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); };
        await input(p, A).fill('80.000');   // câu dưới ô hiện ra giữa hai cú, các dòng dưới xuống
        await over(B);
        await press(p, 1);
        await p.waitForTimeout(50);
        await over(F);
        await press(p, 2);   // điện thoại có thể đếm cả hai lần chạm ở hai nút gần nhau
        same(await values(p, B, F), ['40.000.000', '6.000.000'], 'bấm "dùng" của hai dòng liền tay: điền cả hai');
        const i = await input(p, B).boundingBox(), s = await row(p, B).locator('.npp-tg-save').boundingBox();
        await p.mouse.click(i.x + i.width - 4, i.y + i.height / 2);
        await p.waitForTimeout(120);
        await p.mouse.move(s.x + 5, s.y + s.height / 2);
        await press(p, 2);
        await quiet(p);
        same(writes(), [['set_target', { customer: B, amount: '40000000' }]], 'bấm trượt vào mép ô rồi bấm lại ngay nút "Lưu" kế bên: vẫn lưu');
        await p.waitForTimeout(600);
        await input(p, A).fill('750.000');
        const e = await input(p, E).boundingBox(), at = [e.x + 20, e.y + e.height / 2];
        await p.mouse.click(...at);
        await p.waitForTimeout(600);
        const now = await p.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return [el.closest('tr').rowIndex, el.closest('tr').rowIndex !== document.activeElement.closest('tr').rowIndex]; }, at);
        await p.mouse.click(...at);
        const focused = () => p.evaluate(() => document.activeElement.closest('tr')?.rowIndex);
        same([now[1], await focused()], [true, now[0]], 'bấm lại sau 0,6 giây: vào dòng đang nằm dưới con trỏ');
        await p.setViewportSize({ width: 1200, height: 400 });
        await input(p, B).evaluate((el) => el.scrollIntoView({ block: 'center' }));
        const [g, h] = [await input(p, B).boundingBox(), await input(p, D).boundingBox()];
        await p.mouse.click(g.x + 20, g.y + 15);
        await p.evaluate((top) => window.scrollBy({ top, behavior: 'instant' }), h.y - g.y);
        await p.mouse.click(g.x + 20, g.y + 15);
        same(await focused(), 4, 'bấm nhầm ô, cuộn rồi bấm ngay ô khác nằm đúng dưới con trỏ: vào ô sau');
        await p.close();
    },
    async 'điện thoại: không tràn ngang, bấm được nút Lưu'() {
        for (const width of [320, 390, 800]) {
            const p = await open({ width, height: 800 });
            await type(p, A, '150.00.000');
            await p.waitForTimeout(400);
            const out = await p.evaluate(() => [...document.querySelectorAll('#npp-tg-table tbody tr')].flatMap((tr) => {
                const card = tr.getBoundingClientRect(), label = parseFloat(getComputedStyle(tr.querySelector('.npp-tg-cell, td:nth-child(3)'), '::before').width);
                const box = (s) => tr.querySelector(s).getBoundingClientRect(), [i, b, w] = [box('.npp-tg-input'), box('.npp-tg-save'), box('.npp-tg-why')], why = tr.querySelector('.npp-tg-why');
                return [b.right > card.right && 'nút Lưu lố thẻ', i.left < card.left && 'ô nhập lố thẻ', Math.abs(i.top - b.top) > 8 && 'ô và nút khác dòng',
                    w.height && (w.top < b.bottom - 1 || why.scrollWidth > why.clientWidth + 1) && 'câu lý do lấn sang bên',
                    i.top < tr.cells[2].getBoundingClientRect().top + 10 && i.left - card.left < label && 'ô đè lên nhãn'].filter(Boolean);
            }));
            same([await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), out], [0, []], `${width}px`);
            await p.close();
        }
    },
    async 'trang npp.html kê đủ module dùng chung trong importmap'() {
        const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(shell())[1]).imports;
        const files = ['lib', 'components'].flatMap((d) => fs.readdirSync(path.join(APP, 'public/npp', d)).filter((f) => f.endsWith('.js')).map((f) => `/assets/npp/npp/${d}/${f}`));
        same(files.filter((f) => !map[f]), [], 'thiếu tên nào là trình duyệt giữ bản cũ của file đó tới một năm');
    },
};

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    browser = await chromium.launch({ args: ['--no-proxy-server'] });
    const only = process.argv.slice(2);
    for (const [name, run] of Object.entries(TESTS)) {
        if (only.length && !only.some((x) => name.includes(x))) continue;
        console.log(`── ${name}`);
        await run().catch((e) => ok(false, `vỡ giữa chừng: ${String(e).split('\n')[0]}`));
        for (const c of browser.contexts()) {
            for (const p of c.pages()) if (p.errs.length) ok(false, `lỗi JS trên trang: ${p.errs.join(' | ')}`);
            await c.close();
        }
    }
    await browser.close();
    server.close();
    server.closeAllConnections();
    console.log(fails ? `\n${fails} FAIL` : '\nALL PASS');
    process.exit(fails ? 1 : 0);
})();
