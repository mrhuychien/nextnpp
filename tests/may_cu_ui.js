// /npp trên iPhone cũ: Chromium thật, giả Safari đời cũ bằng cách bỏ đi những thứ Safari đó chưa có. Phần không cần trình duyệt ở
// tests/may_cu_check.py. Trang là bản thật; máy chủ và câu trả lời mẫu ở tests/may_cu_server.py. Không cần bench.
//
//   noi      iOS 13 – 14.4 (chưa có inset, gap của flex, aspect-ratio): hộp thoại, bàn phím số, ảnh phóng to, lớp "Đang xử lý" phủ kín
//            màn, nằm trọn trong màn và chạm được; nền trang phủ kín; khung ảnh sản phẩm vẫn 4:3
//   khe      … mọi màn ở 390, 320 (iPhone SE đời đầu), 1024 px (iPad ngang): hai ô liền nhau không dính nhau, không tràn ngang hơn máy
//            mới, giờ Frappe trả về vẫn đọc được
//   bieudo   … không đọc được Chart.js 4: chừng đó biểu đồ vẫn vẽ ra, bằng Chart.js 3. Cần mạng (hai thư viện là bản thật ở CDN);
//            CDN không trả lời thì bỏ qua nhóm này và nói rõ
//   cuon     iOS 13 – 15.4: nhảy tới đâu thì chỗ đó không nằm khuất sau thanh tiêu đề; bấm Làm mới không kéo trang đi chỗ khác
//   capnhat  iOS dưới 16.4 (chưa có import map): cập nhật xong thì lần mở ĐẦU đã là bản mới, từ shell tới lib/, components/, CSS; chưa
//            cập nhật gì thì mở lại không tải lại tệp nào; tab mở từ trước lần cập nhật vẫn chạy
//   quacu    iOS dưới 13.4 không đọc được mã của portal: báo đúng lý do
//
//     NODE_PATH=$(npm root -g) node tests/may_cu_ui.js     (cần playwright + chromium; thoát 0 = đạt)
//     MAY_CU_NHOM=noi,khe node tests/…                     chỉ chạy các nhóm đó (dùng khi thử phá)
const { chromium, request } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.resolve(__dirname, '..');
const CHON = (process.env.MAY_CU_NHOM || '').split(',').filter(Boolean);
const J = (x) => JSON.stringify(x);
const ngu = (ms) => new Promise((r) => { setTimeout(r, ms); });
let hong = 0;
const boQua = [];
const ok = (dk, ten, ct = '') => {
    if (!dk) hong++;
    console.log(`${dk ? 'PASS' : 'FAIL'} ${ten}${ct !== '' && !dk ? ` — ${String(ct).slice(0, 1200)}` : ''}`);
};

// ── Máy chủ trên BẢN CHÉP của app: nhóm capnhat sửa mã ngay trong đó ──
const TAM = fs.mkdtempSync(path.join(os.tmpdir(), 'npp-maycu-')), mayChu = [];
process.on('exit', () => { mayChu.forEach((p) => p.kill()); fs.rmSync(TAM, { recursive: true, force: true }); });
['SIGINT', 'SIGTERM'].forEach((s) => process.on(s, () => process.exit(1)));
/** Bật máy chủ trên thư mục `app` (cổng 0: tự chọn) → { p, goc }. */
function bat(app, cong) {
    const p = spawn('python3', ['-B', path.join(app, 'tests/may_cu_server.py'), String(cong)], { stdio: ['ignore', 'pipe', 'pipe'] });
    mayChu.push(p);
    let log = '';
    p.stderr.on('data', (d) => { log += d; });
    return new Promise((xong, loi) => {
        p.stdout.on('data', (d) => { const m = /http:\/\/127\.0\.0\.1:\d+/.exec(log += d); if (m) xong({ p, goc: m[0] }); });
        p.on('exit', () => loi(new Error(`máy chủ thử dừng — ${log.slice(-600)}`)));
    });
}
async function moMayChu(ten) {
    const app = path.join(TAM, ten);
    ['npp', 'tests'].forEach((d) => fs.cpSync(path.join(REPO, d), path.join(app, d), { recursive: true, filter: (t) => !t.includes('__pycache__') }));
    const { p, goc } = await bat(app, 0);
    /** Như `bench restart`: mã Python nạp lại, địa chỉ giữ nguyên. */
    const khoiDongLai = async () => {
        p.kill();
        await new Promise((r) => { p.on('exit', r); });
        await bat(app, new URL(goc).port);
    };
    return { goc, app, khoiDongLai };
}

// ── Safari cũ ──
/** CSS như Safari dưới 14.5 đọc: khối @supports not dành cho máy cũ thì có hiệu lực; khai báo máy đó không hiểu thì bỏ. */
const cssCu = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@supports (not )?\((?:margin-inline: 0|overflow-wrap: anywhere|aspect-ratio: 1)\)/g, (_, khong) => `@supports (color: ${khong ? 'red' : 'khong-co'})`)
    .replace(/(?<=[{;]\s*)(?:inset(?:-inline|-block)?\s*:[^;}]*|aspect-ratio\s*:[^;}]*|overflow-wrap:\s*anywhere|scroll-margin-top\s*:[^;}]*|appearance\s*:[^;}]*|[\w-]+\s*:[^;{}]*\d[dsl]v[hw]\b[^;}]*);?/g, '');

/** Chạy trước mọi mã của trang. Khung flex nào hiện ra cũng bị gỡ gap (khung lưới thì không: máy đó hiểu), nhớ lại khe định đặt;
 *  không có scrollMarginTop; scrollIntoView gặp vật tuỳ chọn thì hiểu là "kéo lên mép trên, không trượt" (iOS 13); focus lờ đi
 *  preventScroll; Date không đọc được "ngày giờ" cách nhau bằng dấu cách; phần trên trang đổi chiều cao thì trang không tự neo. */
const mayCu = () => {
    window.__khe = new Map();
    const go = () => {
        if (!document.head) return;
        if (!document.getElementById('bo-gap')) {
            const st = document.createElement('style');
            st.id = 'bo-gap';
            st.textContent = '*, *::before, *::after { transition: none !important; overflow-anchor: none !important; } [data-bo-gap] { row-gap: 0 !important; column-gap: 0 !important; }';
            document.head.append(st);
        }
        document.querySelectorAll('body *:not([data-bo-gap])').forEach((e) => {
            const s = getComputedStyle(e);
            if (!/flex/.test(s.display) || !(parseFloat(s.rowGap) || parseFloat(s.columnGap))) return;
            window.__khe.set(e, [parseFloat(s.rowGap) || 0, parseFloat(s.columnGap) || 0]);
            e.setAttribute('data-bo-gap', '');
        });
    };
    new MutationObserver(go).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
    window.addEventListener('load', go);
    const style = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'style');
    Object.defineProperty(HTMLElement.prototype, 'style', { ...style, get() {
        const o = style.get.call(this);
        return this !== document.documentElement ? o : new Proxy(o, { has: (x, t) => t !== 'scrollMarginTop' && t in x,
            get: (x, t) => (typeof x[t] === 'function' ? x[t].bind(x) : x[t]), set: (x, t, v) => { x[t] = v; return true; } });
    } });
    const cuon = Element.prototype.scrollIntoView, tro = HTMLElement.prototype.focus;
    Element.prototype.scrollIntoView = function scrollIntoView(x) { cuon.call(this, x === undefined || !!x); };
    HTMLElement.prototype.focus = function focus() { tro.call(this); };
    window.Date = new Proxy(Date, { construct: (t, a, m) => Reflect.construct(t, a.length === 1 && typeof a[0] === 'string' && /^\d{4}-\d\d-\d\d \d/.test(a[0]) ? [NaN] : a, m) });
};
/** Các cặp ô liền nhau mà dính nhau, trong những khung flex có đặt khe từ 4px. */
const doKhe = () => {
    /** Phần nhìn thấy của một ô. Khung tự xuống dòng, không nền không viền: chỉ là khoảng các ô con của nó chiếm (ô con mang sẵn lề).
     *  Chữ trong thẻ <small>: không tính lề trong của nó. */
    const hop = (n) => {
        if (n.nodeType !== 1) { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); }
        const s = getComputedStyle(n), r = n.getBoundingClientRect(), tron = s.borderTopStyle === 'none' && s.backgroundColor === 'rgba(0, 0, 0, 0)';
        if (n.tagName === 'SMALL' && tron) return { left: r.left + parseFloat(s.paddingLeft), right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        if (!/flex/.test(s.display) || s.flexWrap === 'nowrap' || !tron) return r;
        const con = [...n.children].map(hop).filter((c) => c.width && c.height);
        if (!con.length) return r;
        const [left, top] = ['left', 'top'].map((k) => Math.min(...con.map((c) => c[k])));
        const [right, bottom] = ['right', 'bottom'].map((k) => Math.max(...con.map((c) => c[k])));
        return { left, top, right, bottom, width: right - left, height: bottom - top };
    };
    const hien = (n) => (n.nodeType === 3 ? n.data.trim() : n.nodeType === 1 && getComputedStyle(n).display !== 'none' && !/absolute|fixed|sticky/.test(getComputedStyle(n).position));
    const ten = (n) => (n.nodeType === 3 ? `"${n.data.trim().slice(0, 14)}"` : `${n.tagName.toLowerCase()}.${n.className}`);
    const thuTu = (n) => (n.nodeType === 1 ? Number(getComputedStyle(n).order) : 0);        // xếp theo thứ tự hiện ra, không theo HTML
    const dinh = new Set();
    let cap = 0;
    [...window.__khe].forEach(([e, [dong, ngangGap]]) => {
        const s = getComputedStyle(e), cot = /column/.test(s.flexDirection);
        if (!e.isConnected || !e.getClientRects().length || !/flex/.test(s.display) || (cot ? dong : ngangGap) < 4) return;
        const con = [...e.childNodes].filter(hien).sort((a, b) => thuTu(a) - thuTu(b)).map((n) => [n, hop(n)]).filter(([, r]) => r.width && r.height);
        for (let i = 1; i < con.length; i++) {
            const [a, x] = con[i - 1], [b, y] = con[i], ngang = !cot && y.top < x.bottom - 1 && y.left >= x.left;
            if (!cot && !ngang && dong < 4) continue;                   // đã xuống dòng, mà khung này không đặt khe giữa hai dòng
            cap++;
            if ((ngang ? y.left - x.right : y.top - x.bottom) < 3) dinh.add(`${e.className || e.tagName}: ${ten(a)} | ${ten(b)}`);
        }
    });
    return { dinh: [...dinh], cap, tran: document.documentElement.scrollWidth - innerWidth };
};

let trinhDuyet;
/** Chart.js thật ở CDN: tải một lần cho cả lượt, CDN từ chối thì thử lại. */
const CDN = new Map();
const layCdn = (url) => {
    if (!CDN.has(url)) CDN.set(url, (async () => {
        const c = await request.newContext();
        for (let i = 0; ; i++) {
            const t = await c.get(url, { timeout: 15000 }).catch((e) => e);
            if (t.ok?.()) return { contentType: 'text/javascript', body: await t.body() };
            if (i > 4) throw new Error(`không tải được ${url}: ${t.message || t.status()}`);
            await ngu(500);
        }
    })());
    return CDN.get(url);
};
const CHART_GIA = 'window.Chart = class { destroy() {} update() {} resize() {} };';      // cho các nhóm không soi biểu đồ
/** Mở #<man> bằng tài khoản `u`. cu: như Safari dưới 14.5. chart(route, url): trả lời thay CDN của Chart.js. */
async function mo(goc, man, { u = 'npp@x', rong = 390, cao = 664, cu = true, truoc = null, chart = null, cho = true } = {}) {
    const ctx = await trinhDuyet.newContext({ viewport: { width: rong, height: cao }, isMobile: true, hasTouch: true });
    ctx.setDefaultTimeout(15000);
    const p = await ctx.newPage(), loi = [];
    p.on('pageerror', (e) => loi.push(e.message));
    p.on('dialog', (d) => d.accept());
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => {
        if (!/\/chart\.js@/.test(r.request().url())) return r.abort();
        return chart ? chart(r, r.request().url()) : r.fulfill({ contentType: 'text/javascript', body: CHART_GIA });
    });
    if (cu) {
        await ctx.addInitScript(mayCu);
        await ctx.route((x) => x.href.startsWith(goc) && x.pathname.endsWith('.css'), async (r) => {
            const t = await r.fetch();
            await r.fulfill({ response: t, body: cssCu(await t.text()) });
        });
    }
    if (truoc) await truoc(p);
    await p.goto(`${goc}/npp?u=${u}#${man}`);
    if (cho) await veXong(p);
    return { ctx, p, loi };
}
/** Chờ màn vẽ xong: không còn thấy khung xám chờ tải nào (tab đang ẩn thì chưa tải). */
async function veXong(p) {
    await p.waitForFunction(() => document.querySelector('#npp-view > *') && ![...document.querySelectorAll('.npp-skeleton')].some((e) => e.getClientRects().length));
    await ngu(200);
}
async function bam(p, ds) {
    for (const s of ds) {
        await p.locator(s).first().evaluate((e) => e.click());
        await ngu(80);
    }
}

// ── noi ──
/** Nền phủ kín màn; bảng nằm trọn trong màn; cuộn từ cuối lên đầu bảng, nút nào hiện ra cũng chạm trúng chính nó. */
const xemHop = ([selNen, selBang]) => {
    const hop = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
    const nen = document.querySelector(selNen), bang = nen && nen.querySelector(selBang);
    if (!bang || !nen.getClientRects().length) return { loi: 'không có hộp thoại' };
    const [l, t, r, b] = hop(bang), thay = new Set(), truot = [];
    const cuon = [bang, ...bang.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY));      // cả bảng, danh sách trong bảng
    const sau = Math.max(...cuon.map((e) => e.scrollHeight - e.clientHeight), 0);
    for (let y = sau; y > -150; y -= 150) {
        cuon.forEach((e) => { e.scrollTop = y; });
        bang.querySelectorAll('button').forEach((e) => {
            const o = hop(e), x = (o[0] + o[2]) / 2, giua = (o[1] + o[3]) / 2, khung = [bang, ...cuon].filter((c) => c.contains(e)).map(hop);
            if (o[3] === o[1] || khung.some(([, tren, , duoi]) => giua <= tren || giua >= duoi)) return;      // đang nằm ngoài phần thấy được
            if (khung.every(([, tren, , duoi]) => o[1] >= tren && o[3] <= duoi)) thay.add(e);                 // chỉ đếm nút hiện trọn
            if (!e.contains(document.elementFromPoint(x, giua))) truot.push(e.textContent.trim().slice(0, 30) || e.className);
        });
    }
    return { nen: hop(nen).join() === [0, 0, innerWidth, innerHeight].join(), trong: l >= 0 && t >= 0 && r <= innerWidth && b <= innerHeight && r - l > Math.min(innerWidth * 0.7, 350) && b - t > 80,
        nut: thay.size, truot, hop: [hop(nen), [l, t, r, b]] };
};
const dungHop = (k, it) => !k.loi && k.nen && k.trong && k.nut >= it && !k.truot.length;
const HOP_THOAI = ['#npp-modal-mount.npp-show', '.npp-modal-content'], DONG = '#npp-modal-close', THEM = (i) => `.npp-product-card:nth-child(${i}) [data-action="inc"]`;
const HOP = [        // tên, tài khoản, màn, bấm gì để mở, [nền, bảng], bấm gì để đóng, ít nhất mấy nút, ít nhất mấy cặp ô
    ['Chọn giao diện theo mùa', 'npp@x', '/', ['#npp-btn-season'], HOP_THOAI, DONG, 5, 15],
    ['Xem lại đơn', 'npp@x', '/dat-hang', [THEM(1), THEM(3), '#npp-dh-cta'], HOP_THOAI, DONG, 6, 240],
    ['Đã tạo đơn', 'npp@x', '/dat-hang', [THEM(1), '#npp-dh-cta', '#npp-dh-confirm'], HOP_THOAI, DONG, 5, 240],
    ['bàn phím số', 'npp@x', '/dat-hang', ['.npp-qty-input'], ['#npp-numpad', '.npp-numpad'], '[data-k="close"]', 18, 240],
    ['chi tiết nhân viên', 'npp@x', '/khuyen-mai?t=nv', ['.npp-km-staffrow'], HOP_THOAI, DONG, 10, 15],
    ['Nghỉ việc', 'npp@x', '/khuyen-mai?t=nv', ['.npp-km-staffrow:nth-of-type(2)', '#sm-off'], HOP_THOAI, DONG, 3, 18],
    ['Trả thưởng', 'npp@x', '/khuyen-mai?t=tt', ['.npp-pay-lrow:nth-of-type(6)', '[data-pay-act="edit"]'], HOP_THOAI, DONG, 7, 20],
    ['Duyệt lượt tham gia', 'ql@x', '/ql-km', ['.km-prow'], HOP_THOAI, DONG, 3, 20],
    ['Link & QR đăng nhập', 'ql@x', '/ql-tk', ['.npp-acc-row [data-act="link"]'], HOP_THOAI, DONG, 3, 100],
    ['Chọn NPP', 'ql@x', '/ql-ld', ['#npp-ld-pick'], HOP_THOAI, DONG, 6, 300],
];
async function nhomNoi({ goc }, rong, cao) {
    const tag = `[iOS 13 – 14.4, ${rong} × ${cao}]`, viec = HOP.slice();
    await Promise.all([0, 1].map(async () => {
        for (let v = viec.shift(); v; v = viec.shift()) {
            const [ten, u, man, mon, sel, dong, it, itCap] = v;
            const { ctx, p, loi } = await mo(goc, man, { u, rong, cao });
            await bam(p, mon);
            await p.waitForSelector(sel.join(' ')).catch(() => {});
            await ngu(400);                                 // hộp thoại trượt vào xong mới đo
            let k = await p.evaluate(xemHop, sel);
            ok(dungHop(k, it), `${tag} "${ten}": nền phủ kín, bảng nằm trọn trong màn hình, chạm được`, J(k));
            k = await p.evaluate(doKhe);
            ok(!k.dinh.length && k.cap >= itCap, `${tag} … các ô không dính nhau`, J(k));
            await bam(p, [dong]);
            k = await p.evaluate(xemHop, sel);
            ok(k.loi === 'không có hộp thoại' && !loi.length, `${tag} … bấm đóng thì đóng, không lỗi JS`, J([k, loi]));
            await ctx.close();
        }
    }));
    const co = (s) => { const r = (typeof s === 'string' ? document.querySelector(s) : s).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); };
    const { ctx, p } = await mo(goc, '/dat-hang', { rong, cao });
    let k = await p.evaluate(() => {
        const nen = getComputedStyle(document.getElementById('npp-app'), '::before');
        const o = [...document.querySelectorAll('.npp-product-img')].map((e) => e.getBoundingClientRect());
        return { nen: [parseFloat(nen.width), parseFloat(nen.height)], so: o.length, lech: o.filter((r) => r.width < 60 || Math.abs(r.width * 0.75 - r.height) > 1).map((r) => [r.width, r.height]) };
    });
    ok(J(k.nen) === J([rong, cao]), `${tag} nền màu mùa của trang phủ kín màn hình`, J(k.nen));
    ok(k.so >= 3 && !k.lech.length, `${tag} Đặt hàng: khung ảnh sản phẩm nào cũng 4:3, không bẹp mất`, J(k));
    await p.evaluate(() => { document.getElementById('npp-loading-mount').hidden = false; });
    await ngu(100);
    k = await p.evaluate((f) => {
        const [quay, chu] = document.getElementById('npp-loading-mount').children;       // vòng đang xoay: đo khung chưa xoay của nó
        return { nen: new Function(`return ${f}`)()('#npp-loading-mount'), khe: chu.offsetTop - quay.offsetTop - quay.offsetHeight, tren: document.elementFromPoint(5, 5).id };
    }, co.toString());
    ok(J(k.nen) === J([0, 0, rong, cao]) && k.tren === 'npp-loading-mount' && k.khe > 10, `${tag} lớp "Đang xử lý" phủ kín màn, chữ không dính vòng quay`, J(k));
    await ctx.close();
    const anh = await mo(goc, '/ql-km', { u: 'ql@x', rong, cao });
    await bam(anh.p, ['.km-prow']);
    await veXong(anh.p);
    await bam(anh.p, ['img.npp-zoomable']);
    await ngu(200);
    k = await anh.p.evaluate((f) => {
        const hop = new Function(`return ${f}`)(), nut = document.querySelector('.npp-lightbox-close'), n = nut.getBoundingClientRect();
        return { to: hop('#npp-lightbox'), anh: hop('#npp-lightbox img'), nut: nut.contains(document.elementFromPoint(n.left + n.width / 2, n.top + n.height / 2)), tren: document.elementFromPoint(20, innerHeight / 2).id };
    }, co.toString());
    ok(J(k.to) === J([0, 0, rong, cao]) && k.nut && k.tren === 'npp-lightbox' && k.anh[0] >= 0 && k.anh[1] >= 0 && k.anh[0] + k.anh[2] <= rong && k.anh[1] + k.anh[3] <= cao, `${tag} chạm ảnh thì ảnh to phủ kín màn, nút ✕ chạm được`, J(k));
    await anh.ctx.close();
    const chon = await mo(goc, '/khuyen-mai?t=db', { rong, cao });
    await bam(chon.p, ['.npp-km-chkcell input']);
    k = await chon.p.evaluate((f) => {
        const hop = new Function(`return ${f}`)(), thanh = document.getElementById('npp-km-bulk'), nut = [...thanh.querySelectorAll('button')];
        return { thanh: hop(thanh), menu: hop('#npp-bottom-nav'), nut: nut.map(hop), trung: nut.every((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }) };
    }, co.toString());
    ok(k.nut.length === 4 && k.trung && k.thanh[1] + k.thanh[3] <= k.menu[1] + 1 && k.nut.every(([x, y, w, h]) => x >= 0 && x + w <= rong && y >= k.thanh[1] && y + h <= k.menu[1] && h >= (rong < 768 ? 44 : 30)),
        `${tag} chọn điểm bán: thanh thao tác nằm trên menu dưới, đủ bốn nút chạm được`, J(k));
    await chon.ctx.close();
}

// ── khe ──
const MAN = [        // [màn, bấm thêm gì trước khi đo, tài khoản]
    ['/'], ['/dat-hang'], ['/dat-hang?edit=HD-2026-00004'], ['/don-hang'], ['/don-hang/HD-2026-00001'], ['/don-hang/HD-2026-00003'], ['/cong-no'], ['/cong-no', ['#npp-cn-card-due']],
    ['/khuyen-mai?t=nv'], ['/khuyen-mai?t=db', ['.npp-km-chkcell input']], ['/khuyen-mai?t=ct'], ['/khuyen-mai?t=tt'], ['/khuyen-mai?t=bc'], ['/thong-ke'],
    ...['/quan-ly', '/ql-sp', '/ql-npp', '/ql-npp?c=KH-0001', '/ql-target', '/ql-alert', '/ql-debt', '/ql-tet', '/ql-ds', '/ql-km', '/ql-bot', '/ql-tk', '/ql-ht', '/ql-ht?c=KH-0001', '/ql-ld', '/ql-ld?edit=HD-2026-00004'].map((m) => [m, [], 'ql@x']),
    ['/ql-debt', ['#db-tabs [data-tab="ke"]'], 'ql@x'], ...['ct', 'tt', 'anh', 'tc', 'db', 'nv'].map((t) => ['/ql-km', [`#km-subtabs [data-t="${t}"]`], 'ql@x']),
];
const GIO_THO = /\d{4}-\d\d-\d\d \d\d:\d\d:\d\d|Invalid Date|\bNaN\b/;        // giờ Frappe trả về mà máy cũ không đọc nổi thì hiện nguyên chuỗi
async function nhomKhe({ goc }) {
    const tag = '[iOS 13 – 14.4]', dinh = {}, tran = {}, loiJs = [], it = [], gio = [];
    let cap = 0;
    const viec = [390, 320, 1024].flatMap((rong) => MAN.map((m) => [m, rong]));
    await Promise.all([0, 1, 2].map(async () => {
        for (let v = viec.shift(); v; v = viec.shift()) {
            const [[m, mon = [], u], rong] = v, ten = `${m}${mon.length ? ` → ${mon}` : ''} @${rong}`;
            const { ctx, p, loi } = await mo(goc, m, { rong, u });
            await bam(p, mon);
            if (mon.length) await veXong(p);
            const k = await p.evaluate(doKhe);
            const { hu, chu } = await p.evaluate(() => ({ hu: [...document.querySelectorAll('.npp-empty-title')].map((e) => e.textContent).find((x) => /Lỗi|Không tải được/.test(x)) || '', chu: document.getElementById('npp-view').innerText }));
            cap += k.cap;
            if (k.dinh.length) dinh[ten] = k.dinh;
            if (chu.length < 150) it.push(`${ten}: ${chu}`);
            if (loi.length || hu) loiJs.push(`${ten}: ${loi.join(' | ')} ${hu}`);
            if (GIO_THO.test(chu)) gio.push(`${ten}: ${GIO_THO.exec(chu)[0]}`);
            await ctx.close();
            if (k.tran <= 0) continue;
            const moi = await mo(goc, m, { rong, u, cu: false });        // tràn: có phải máy mới cũng tràn đúng chừng đó
            await bam(moi.p, mon);
            const t = await moi.p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
            if (k.tran > t + 1) tran[ten] = [k.tran, t];
            await moi.ctx.close();
        }
    }));
    ok(cap > 6000 && !Object.keys(dinh).length, `${tag} ${MAN.length} màn × ba cỡ máy, ${cap} cặp ô liền nhau: không cặp nào dính nhau`, J([cap, dinh]));
    ok(!it.length && !loiJs.length, `${tag} … màn nào cũng vẽ ra đủ khối để đo, không lỗi JS`, J([it, loiJs]));
    ok(!Object.keys(tran).length, `${tag} … không màn nào tràn ngang hơn máy mới`, J(tran));
    ok(!gio.length, `${tag} … giờ Frappe trả về ("ngày giờ" cách nhau bằng dấu cách) vẫn hiện thành ngày tháng`, J(gio));
}

// ── bieudo ──
/** Thư viện đời mấy; màn có báo hỏng không; từng biểu đồ: [id, số dãy số, số nhãn, đã hiện hình chưa (tâm một cột / miếng / điểm có màu đặc)]. */
const xemBieuDo = () => ({
    doi: parseInt(window.Chart?.version, 10) || 0, hong: /Không tải được Chart/.test(document.getElementById('npp-view').textContent),
    ds: [...document.querySelectorAll('#npp-view canvas')].map((c) => {
        const x = window.Chart?.getChart(c), ti = x?.currentDevicePixelRatio, g = c.getContext('2d');
        return x ? [c.id, x.data.datasets.length, x.data.labels.length, x.getSortedVisibleDatasetMetas().some((m) => m.data.some((e) => {
            const p = e.getCenterPoint();
            return g.getImageData(Math.round(p.x * ti), Math.round(p.y * ti), 1, 1).data[3] > 100;
        }))] : [c.id, 'trống'];
    }),
});
async function nhomBieuDo({ goc }) {
    const tag = '[iOS 13.4 – 14.4]', kq = { cu: {}, moi: {} };
    const MAN_BD = [['/thong-ke', 'npp@x', 3], ['/quan-ly', 'ql@x', 3], ['/ql-npp?c=KH-0001', 'ql@x', 2], ['/ql-sp', 'ql@x', 1], ['/ql-tet', 'ql@x', 1]];
    const thu = await Promise.all(['4.4.0/dist/chart.umd.js', '3.9.1/dist/chart.min.js'].map((x) => layCdn(`https://cdn.jsdelivr.net/npm/chart.js@${x}`).then(() => '', (e) => e.message)));
    if (thu.some(Boolean)) { boQua.push('bieudo'); console.log(`BỎ QUA nhóm bieudo, không kết luận gì về biểu đồ — ${thu.filter(Boolean).join('; ')}`); return; }
    const viec = MAN_BD.flatMap((m) => [[m, 'cu'], [m, 'moi']]);
    await Promise.all([0, 1].map(async () => {
        for (let v = viec.shift(); v; v = viec.shift()) {
            const [[m, u, so], may] = v, xin = [];
            const { ctx, p, loi } = await mo(goc, m, { u, cu: may === 'cu', cho: false, chart: async (r, url) => {
                xin.push(url);
                // Safari dưới 14.5 gặp thuộc tính lớp của bản 4: tệp tải xong, báo lỗi cú pháp, không chạy dòng nào
                await r.fulfill(may === 'cu' && /chart\.js@4/.test(url) ? { contentType: 'text/javascript', body: 'class A { static x = }' } : await layCdn(url)).catch(() => {});
            } });
            const xem = () => p.evaluate(xemBieuDo);
            let k = await xem();
            for (const t0 = Date.now(); Date.now() - t0 < 10000 && !k.hong && !(k.ds.length === so && k.ds.every((x) => x[3])); k = await xem()) await ngu(150);
            kq[may][m] = { ...k, xin: xin.map((x) => /@([\d.]+)/.exec(x)[1]), loi: loi.filter((x) => may === 'moi' || !/Unexpected token/.test(x)) };
            await ctx.close();
        }
    }));
    const sai = (may, ham) => MAN_BD.filter(([m, , so]) => !ham(kq[may][m], so, m)).map(([m]) => [m, kq[may][m], kq.moi[m].ds]);
    let x = sai('moi', (k, so) => k.doi === 4 && J(k.xin) === '["4.4.0"]' && !k.hong && !k.loi.length && k.ds.length === so && k.ds.every((c) => c[3]));
    ok(!x.length, `${tag} máy mới: 10 biểu đồ ở ${MAN_BD.length} màn vẽ bằng Chart.js 4, không tải thêm bản 3`, J(x));
    x = sai('cu', (k, so, m) => k.doi === 3 && J(k.xin) === '["4.4.0","3.9.1"]' && !k.hong && !k.loi.length && J(k.ds) === J(kq.moi[m].ds));
    ok(!x.length, `${tag} máy không đọc được Chart.js 4: chừng đó biểu đồ vẫn vẽ ra bằng bản 3, đủ dãy số`, J(x));
}

// ── cuon ──
/** Mép trên của `sel` so với mép dưới của thanh tiêu đề (px): âm là đang khuất sau thanh. */
const ho = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().top - document.getElementById('npp-header').getBoundingClientRect().bottom);
async function nhomCuon({ goc }) {
    const tag = '[iOS 13 – 15.4]';
    const thay = (k) => k >= 0 && k < 400;        // hiện ra dưới thanh, còn nằm trong màn
    const nhay = async (man, mon, dich, viec, truocKhi = null) => {
        const { ctx, p, loi } = await mo(goc, man);
        await bam(p, mon.slice(0, -1));
        const nut = p.locator(mon[mon.length - 1]).first();
        await nut.evaluate((e) => { e.scrollIntoView(false); });      // đang đứng ở chỗ có nút đó
        if (truocKhi) await truocKhi(p);
        await nut.evaluate((e) => e.click());
        await ngu(500);
        const k = await p.evaluate(ho, dich);
        ok(thay(k) && !loi.length, `${tag} ${viec}`, J([k, loi]));
        await ctx.close();
    };
    await nhay('/khuyen-mai?t=db', ['#npp-km-ptlist [data-pt-next]'], '#npp-km-ptlist .npp-paged', 'điểm bán: bấm "Sau ›" ở cuối bảng thì đầu trang sau hiện ra, không nằm khuất sau thanh tiêu đề');
    await nhay('/khuyen-mai?t=nv', ['.npp-km-staffrow:nth-of-type(2)', '#sm-off', '#ob-go'], '#npp-km-ptcard', 'cho nhân viên nghỉ việc xong: danh sách điểm bán chờ chia lại hiện ra dưới thanh tiêu đề');
    await nhay('/khuyen-mai?t=ct', ['.npp-km-progfilter:nth-of-type(1)'], '#npp-km-parts', 'chọn một chương trình thì danh sách lượt của nó hiện ra dưới thanh tiêu đề');

    // Đang gõ ô tìm kiếm rồi cuộn xuống đọc, bấm Làm mới: con trỏ trở về ô đó mà trang đứng yên
    const { ctx, p } = await mo(goc, '/ql-debt', { u: 'ql@x' });
    await bam(p, ['#db-tabs [data-tab="ke"]']);
    await p.focus('#db-search');
    await p.evaluate(() => { window.__o = document.getElementById('db-search'); window.scrollTo(0, 900); });
    const y = await p.evaluate(() => scrollY);
    await bam(p, ['#npp-btn-refresh']);
    await ngu(400);
    const k = await p.evaluate(() => ({ y: scrollY, o: document.activeElement.id, moi: document.getElementById('db-search') !== window.__o }));
    ok(y === 900 && Math.abs(k.y - y) < 2 && k.o === 'db-search' && k.moi, `${tag} đang gõ ô tìm mà bấm Làm mới: con trỏ trở về ô đó, trang không bị kéo về theo`, J([y, k]));
    await p.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 900); document.getElementById('db-search').focus(); });
    ok(await p.evaluate(() => scrollY) < y - 100, `${tag} … còn đặt con trỏ bình thường thì trang vẫn cuộn tới ô như cũ`);
    await ctx.close();
}

// ── capnhat ──
// KHÔNG chặn đường nào ở đây: route() của Playwright tắt bộ nhớ đệm HTTP, thứ đang cần thử. Địa chỉ ngoài 127.0.0.1 bị trình duyệt từ
// chối ngay từ bước tìm tên.
const MAN_DAU = ['/khuyen-mai?t=nv', 'views/khuyen-mai.js'];        // màn mở ra lúc đầu: dùng nhiều lib/, components/ nhất
const MAN_KHAC = ['/cong-no', 'views/cong-no.js'];                  // màn mà tab cũ chưa mở bao giờ
async function nhomCapNhat() {
    const tag = '[không có import map]';
    const { goc, app, khoiDongLai } = await moMayChu('cap-nhat');
    const b = await chromium.launch({ args: ['--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });
    const ctx = await b.newContext({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true });
    ctx.setDefaultTimeout(15000);
    const moTab = async () => {
        const M = { p: await ctx.newPage(), loi: [], tep: [] };
        M.p.on('pageerror', (e) => M.loi.push(e.message));
        M.p.on('response', (r) => { if (/\.(js|css)(\?|$)/.test(r.url()) && r.url().startsWith(goc)) M.tep.push([r.url().slice(goc.length), r.headers()['cache-control']]); });
        await M.p.goto(`${goc}/npp#${MAN_DAU[0]}`);
        await veXong(M.p).catch(() => {});
        return M;
    };
    /** Trang đang chạy bản nào: các tệp bản mới đã tự ghi tên, chữ lấy từ lib/ mới, CSS, màn báo hỏng, đã vẽ ra chưa. */
    const ban = (M) => M.p.evaluate(() => ({
        moi: [...new Set(window.__moi || [])].sort(), chu: window.__chuMoi || '', css: getComputedStyle(document.documentElement).getPropertyValue('--ban-moi').trim(),
        ve: !!document.querySelector('#npp-view .npp-card'), loi: [...document.querySelectorAll('.npp-empty-title')].map((e) => e.textContent).filter((s) => /Lỗi|quá cũ/.test(s)).join(),
    }));
    const taiLai = (M) => M.p.evaluate(() => performance.getEntriesByType('resource').filter((x) => /assets\/.+\.(js|css)/.test(x.name) && x.transferSize > 0).map((x) => new URL(x.name).pathname));
    const sua = (tep, ham) => { const t = path.join(app, 'npp/public/npp', tep); fs.writeFileSync(t, ham(fs.readFileSync(t, 'utf8'))); };

    const A = await moTab();                                        // tab này để mở suốt lần cập nhật
    const banA = await ban(A);
    ok(banA.ve && !A.loi.length && !banA.loi && !(await A.p.$('script[type="importmap"]')), `${tag} trình duyệt không có import map vẫn mở được`, J([banA, A.loi]));
    if (!banA.ve) { await b.close(); return; }                      // không mở nổi thì các phép dưới chỉ là chờ hết giờ
    const DAU = /^\/npp-assets\/([0-9a-f]{12})\//;
    ok(A.tep.length > 15 && new Set(A.tep.map(([x]) => (DAU.exec(x) || [0, x])[1])).size === 1, `${tag} mọi tệp ở cùng một địa chỉ mang phiên bản`, J(A.tep.map(([x]) => x)));
    let N = await moTab();
    let lai = await taiLai(N);
    ok(!lai.length && N.tep.length > 15, `${tag} chưa cập nhật gì, mở lại không tải lại tệp nào`, J(lai));
    await N.p.close();

    // Bản mới: màn đang mở dùng một thứ lib/ vừa có thêm (bản cũ của lib/ mà còn nằm trong máy thì màn hỏng ngay)
    const CAN = [...new Set(A.tep.map(([x]) => x.replace(/^.*?\/(?=(?:lib|components|views)\/|shell\.)/, '').replace(/\?.*/, '')).filter((x) => x.endsWith('.js')))].sort();
    [...CAN, MAN_KHAC[1]].forEach((t) => sua(t, (s) => `${s}\n(window.__moi = window.__moi || []).push('${t}');\n`));
    sua('lib/format.js', (s) => `${s}export const CHU_MOI = 'chữ của bản mới';\n`);
    sua(MAN_DAU[1], (s) => `import { CHU_MOI } from '../lib/format.js';\n${s}window.__chuMoi = CHU_MOI;\n`);
    sua('shell.css', (s) => `${s}\n:root { --ban-moi: 1; }\n`);
    await khoiDongLai();

    N = await moTab();
    let k = await ban(N);
    ok(CAN.length > 15 && J(k.moi) === J(CAN) && k.chu === 'chữ của bản mới' && k.ve && !k.loi && !N.loi.length, `${tag} cập nhật xong, lần mở ĐẦU: cả ${CAN.length} tệp của shell, lib/, components/, màn đang mở đều là bản mới`, J([k, CAN.filter((x) => !k.moi.includes(x)), N.loi]));
    ok(k.css === '1', `${tag} … cả CSS`, J(k));
    await N.p.close();

    // Tab mở từ trước: sang một màn chưa mở bao giờ
    A.tep.length = 0;
    await A.p.evaluate((h) => { window.location.hash = h; }, MAN_KHAC[0]);
    await A.p.waitForFunction((t) => (window.__moi || []).includes(t), MAN_KHAC[1]).catch(() => {});
    await veXong(A.p).catch(() => {});
    k = await ban(A);
    ok(J(k.moi) === J([MAN_KHAC[1]]) && k.ve && !k.loi && !A.loi.length, `${tag} tab mở từ trước lần cập nhật sang màn chưa mở bao giờ vẫn chạy, tệp của màn đó là bản mới`, J([k, A.loi]));
    ok(A.tep.some(([x]) => x.endsWith(MAN_KHAC[1])) && A.tep.every(([, c]) => c === 'no-cache'), `${tag} … tệp đó không bị giữ lại dưới địa chỉ của phiên bản cũ`, J(A.tep));
    N = await moTab();
    lai = await taiLai(N);
    k = await ban(N);
    ok(J(k.moi) === J(CAN) && !N.loi.length && !lai.length, `${tag} mở lại lần nữa: vẫn bản mới, không tải lại tệp nào`, J([k, lai]));
    await b.close();
}

// ── quacu ──
async function nhomQuaCu({ goc }) {
    /** Trình duyệt không chạy được shell.js. khongHieu: vì chưa có cú pháp đó; không thì vì tệp hỏng. */
    const xem = async (khongHieu) => {
        const { ctx, p } = await mo(goc, '/', { cho: false, truoc: async (t) => {
            await t.route((x) => x.pathname.endsWith('/shell.js'), (r) => r.fulfill({ contentType: 'text/javascript', body: 'let x = ;' }));
            if (khongHieu) await t.addInitScript(() => {
                const F = window.Function;
                window.Function = function Gia(...a) {
                    if (/\?\.|\?\?/.test(a.join())) throw new SyntaxError('Unexpected token');
                    return new F(...a);
                };
            });
        } });
        const kq = await p.evaluate(() => {
            const e = document.querySelector('#npp-view .npp-empty-title'), r = e && e.getBoundingClientRect();
            return { chu: document.getElementById('npp-view').innerText, thay: !!r && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) };
        });
        await ctx.close();
        return kq;
    };
    const [cu, hu] = await Promise.all([xem(true), xem(false)]);
    ok(/quá cũ/.test(cu.chu) && cu.chu.includes('iOS 13.4 trở lên') && !/tải lại|đệm/i.test(cu.chu) && cu.thay, '[iOS dưới 13.4] nói máy quá cũ, cần iOS 13.4, thấy ngay giữa trang', J(cu));
    ok(!/quá cũ|iOS/.test(hu.chu), '[máy đọc được mã mà tệp hỏng] không đổ tại máy cũ', J(hu));
}

// ── chạy ──
(async () => {
    trinhDuyet = await chromium.launch({ args: ['--no-sandbox'] });
    try {
        const co = (n) => !CHON.length || CHON.includes(n);
        const S = ['noi', 'khe', 'bieudo', 'cuon', 'quacu'].some(co) ? await moMayChu('chung') : null;
        const viec = [
            ...(co('khe') ? [['khe', () => nhomKhe(S)]] : []),
            ...(co('noi') ? [[390, 664], [320, 454], [1024, 690]].map((c) => ['noi', () => nhomNoi(S, ...c)]) : []),
            ...(co('capnhat') ? [['capnhat', nhomCapNhat]] : []),
            ...(co('bieudo') ? [['bieudo', () => nhomBieuDo(S)]] : []),
            ...(co('cuon') ? [['cuon', () => nhomCuon(S)]] : []),
            ...(co('quacu') ? [['quacu', () => nhomQuaCu(S)]] : []),
        ];
        await Promise.all([0, 1].map(async () => {
            for (let v = viec.shift(); v; v = viec.shift()) {
                const [ten, chay] = v;
                await chay().catch((e) => ok(false, `nhóm ${ten} chạy hết`, e.stack));
            }
        }));
    } finally {
        await trinhDuyet.close();
    }
    console.log((hong ? `KẾT QUẢ: ${hong} FAIL` : 'KẾT QUẢ: ĐẠT') + (boQua.length ? ` (bỏ qua: ${boQua.join(', ')})` : ''));
    process.exit(hong ? 1 : 0);
})();
