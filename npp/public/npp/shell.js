import * as router from './lib/router.js';
import { showToast } from './components/toast.js';
import { initSeason, openSeasonPicker } from './components/season-picker.js';
import { highlightActiveRoute } from './components/bottom-nav.js';
import * as store from './lib/store.js';
import { isBlank } from './lib/dom.js';

// ─── 1. Sanity check ───────────────────────────────────────────────────
if (!window.NPP_CONTEXT) {
    console.error('[NPP] window.NPP_CONTEXT missing — check www/npp.html');
}

// ─── 1b. Safari cũ: hai việc trình duyệt chưa làm được thì làm thay ở đây, các màn cứ viết như thường ───
// Dưới iOS 14.5 chưa có scroll-margin-top (dưới 14 còn coi block: 'center' là 'start'): cuộn tới khối nào thì đầu khối
// đó nằm khuất sau thanh tiêu đề.
if (!('scrollMarginTop' in document.documentElement.style)) {
    const goc = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (...a) {
        goc.apply(this, a);
        const dau = this.getBoundingClientRect().top, thanh = document.getElementById('npp-header').getBoundingClientRect().bottom;
        if (dau > -2 && dau < thanh) window.scrollBy(0, dau - thanh - 8);   // 8: như scroll-margin-top trong shell.css
    };
}
// Dưới iOS 15.5 chưa hiểu preventScroll: trả con trỏ về ô nào là trang bị kéo theo về ô đó.
let hieuPreventScroll = false;
document.createElement('i').focus({ get preventScroll() { hieuPreventScroll = true; return true; } });
if (!hieuPreventScroll) {
    const goc = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (o) {
        const { scrollX: x, scrollY: y } = window;
        goc.call(this, o);
        if (o?.preventScroll) window.scrollTo(x, y);
    };
}

// ─── 2. Season ─────────────────────────────────────────────────────────
initSeason();
document.getElementById('npp-btn-season')?.addEventListener('click', openSeasonPicker);

// ─── 3. Header refresh button ─────────────────────────────────────────
// Hỏi lại máy chủ cho màn đang đứng, không tải lại trang: giỏ hàng, bộ lọc, ô đang gõ còn nguyên.
// Nút tắt tới khi số mới đã VẼ xong (không phải khi lượt gọi đầu về); hỏng thì giữ màn cũ và báo.
const btnRefresh = document.getElementById('npp-btn-refresh');
let refreshing = null;               // lượt làm mới đang chạy (sang màn khác thì bỏ — xem setBeforeNavigate)
function setRefreshing(job) {
    refreshing = job;
    if (!btnRefresh) return;
    btnRefresh.disabled = !!job;
    btnRefresh.setAttribute('aria-busy', job ? 'true' : 'false');
}
btnRefresh?.addEventListener('click', async () => {
    if (!current || refreshing) return;
    const job = {};
    setRefreshing(job);
    store.invalidate();
    let done = false, why = '';
    try { done = await reloadCurrent(); } catch (err) { console.error(err); why = err.message; }
    if (refreshing !== job) return;  // đã sang màn khác: màn đó tự nạp số mới, không báo gì
    setRefreshing(null);
    if (done === null) return;       // màn này vừa có lượt nạp mới hơn (đổi kỳ, đổi bộ lọc)
    if (done !== false) showToast('Đã làm mới dữ liệu', 'info');
    else showToast('Chưa làm mới được dữ liệu' + (why ? `: ${why}` : ''), 'error');
});

// ─── 4. Header back button ────────────────────────────────────────────
document.getElementById('npp-btn-back')?.addEventListener('click', () => {
    history.length > 1 ? history.back() : router.navigate('/');
});

// ─── 5. Lazy-load views (code-split per route) ─────────────────────────
// Phiên bản nằm trong ĐƯỜNG DẪN (/npp-assets/<phiên bản>/shell.js — npp/asset_renderer.py) nên mọi import, tĩnh hay
// động, viết TƯƠNG ĐỐI là tự mang theo phiên bản. Đừng gắn thêm ?v=: một module sẽ chạy thành hai bản.
const VIEW_MODULES = {
    '/'           : () => import('./views/dashboard.js'),
    '/dat-hang'   : () => import('./views/dat-hang.js'),
    '/don-hang'   : () => import('./views/don-hang.js'),
    '/cong-no'    : () => import('./views/cong-no.js'),
    '/khuyen-mai' : () => import('./views/khuyen-mai.js'),
    '/thong-ke'   : () => import('./views/thong-ke.js'),
    '/quan-ly'    : () => import('./views/quan-ly.js'),
    '/ql-sp'      : () => import('./views/quan-ly-sanpham.js'),
    '/ql-npp'     : () => import('./views/quan-ly-npp.js'),
    '/ql-target'  : () => import('./views/quan-ly-target.js'),
    '/ql-alert'   : () => import('./views/quan-ly-alert.js'),
    '/ql-debt'    : () => import('./views/quan-ly-debt.js'),
    '/ql-tet'     : () => import('./views/quan-ly-tet.js'),
    '/ql-ds'      : () => import('./views/quan-ly-doanhso.js'),
    '/ql-km'      : () => import('./views/quan-ly-khuyenmai.js'),
    '/ql-bot'     : () => import('./views/quan-ly-bot.js'),
    '/ql-tk'      : () => import('./views/quan-ly-taikhoan.js'),
    '/ql-ht'      : () => import('./views/quan-ly-hienthi.js'),
    '/ql-ld'      : () => import('./views/quan-ly-lamdon.js'),
};

let current = null;                  // lượt dựng màn đang đứng: { routeKey, ctx, viewEl, mod, failed }

// Mỗi lượt dựng có phần tử #npp-view RIÊNG. Màn trước còn đợi số liệu thì giữ phần tử đã rời trang:
// ghi muộn vào đó không đụng tới màn đang xem, và view hỏi container.isConnected là biết mình còn trên
// màn hay không (kể cả khi dựng lại chính màn đó, vd ?c=A → ?c=B). Sang màn khác rồi thì lỗi của lượt
// cũ cũng bỏ — không ghi "Lỗi tải trang" đè lên màn mới.
// Trả true = đã dựng xong · false = màn báo lỗi · null = lượt bị bỏ.
async function renderRoute(routeKey, ctx) {
    const old = document.getElementById('npp-view');
    const viewEl = old.cloneNode(false);
    viewEl.innerHTML = '<div class="npp-skeleton" style="height:200px;"></div>';
    old.replaceWith(viewEl);
    const run = { routeKey, ctx, viewEl, mod: null, failed: false };
    current = run;
    try {
        const mod = await VIEW_MODULES[routeKey]();
        if (run !== current) return null;
        if (typeof mod.render !== 'function') throw new Error(`View ${routeKey} missing render()`);
        run.mod = mod;
        const done = await mod.render({ container: viewEl, ...ctx });
        return run !== current || done === null ? null : done !== false;
    } catch (err) {
        if (run !== current) return null;
        console.error(err);
        run.failed = true;
        viewEl.innerHTML = `<div class="npp-empty"><div class="npp-empty-icon">⚠️</div>
            <div class="npp-empty-title">Lỗi tải trang</div>
            <div class="npp-text-sm">${err.message}</div></div>`;
        return false;
    }
}

// Nút Làm mới: khung màn đã dựng thì view tự nạp lại tại chỗ (refresh() của view giữ bộ lọc, ô đang gõ);
// khung chưa có (đang mở dở, hoặc đang là màn "Lỗi tải trang") thì dựng lại từ đầu.
function reloadCurrent() {
    const { routeKey, viewEl, mod, failed } = current;
    const ctx = { ...current.ctx, query: router.currentRoute().query };   // view có thể đã đổi ?query bằng replaceState
    if (failed || !mod?.refresh || isBlank(viewEl)) return renderRoute(routeKey, ctx);
    return mod.refresh({ container: viewEl, ...ctx });
}

// ─── 6. Routes ─────────────────────────────────────────────────────────
router.add('/',                        ({ query }) => { highlightActiveRoute('/');           return renderRoute('/',           { query }); });
router.add('/dat-hang',                ({ query }) => { highlightActiveRoute('/dat-hang');   return renderRoute('/dat-hang',   { query }); });
router.add('/don-hang',                ({ query }) => { highlightActiveRoute('/don-hang');   return renderRoute('/don-hang',   { query, params: {} }); });
router.add('/don-hang/:name',          ({ params, query }) => { highlightActiveRoute('/don-hang'); return renderRoute('/don-hang',   { query, params }); });
router.add('/cong-no',                 ({ query }) => { highlightActiveRoute('/cong-no');    return renderRoute('/cong-no',    { query }); });
router.add('/khuyen-mai',              ({ query }) => { highlightActiveRoute('/khuyen-mai'); return renderRoute('/khuyen-mai', { query }); });
router.add('/thong-ke',                ({ query }) => { highlightActiveRoute('/thong-ke');   return renderRoute('/thong-ke',   { query }); });
router.add('/quan-ly',                 ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/quan-ly',    { query }); });
router.add('/ql-sp',                   ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-sp',      { query }); });
router.add('/ql-npp',                  ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-npp',     { query }); });
router.add('/ql-target',               ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-target',  { query }); });
router.add('/ql-alert',                ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-alert',   { query }); });
router.add('/ql-debt',                 ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-debt',    { query }); });
router.add('/ql-tet',                  ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-tet',     { query }); });
router.add('/ql-ds',                   ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-ds',      { query }); });
router.add('/ql-km',                   ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-km',      { query }); });
router.add('/ql-bot',                  ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-bot',     { query }); });
router.add('/ql-tk',                   ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-tk',      { query }); });
router.add('/ql-ht',                   ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-ht',      { query }); });
router.add('/ql-ld',                   ({ query }) => { highlightActiveRoute('/quan-ly');    return renderRoute('/ql-ld',      { query }); });

// ─── 7. Header title sync ──────────────────────────────────────────────
const TITLES = {
    '/'           : 'Trang chủ',
    '/dat-hang'   : 'Đặt hàng',
    '/don-hang'   : 'Đơn hàng',
    '/cong-no'    : 'Công nợ',
    '/khuyen-mai' : 'Khuyến mãi',
    '/thong-ke'   : 'Thống kê',
    '/quan-ly'    : 'Quản lý NPP',
    '/ql-sp'      : 'Phân tích sản phẩm',
    '/ql-npp'     : 'Chi tiết NPP',
    '/ql-target'  : 'Mục tiêu',
    '/ql-alert'   : 'Cần xử lý',
    '/ql-debt'    : 'Công nợ',
    '/ql-tet'     : 'Theo dõi Tết',
    '/ql-ds'      : 'Doanh số tháng',
    '/ql-km'      : 'Khuyến mại',
    '/ql-bot'     : 'Hàng bột',
    '/ql-tk'      : 'Tài khoản NPP',
    '/ql-ht'      : 'Ẩn / hiện sản phẩm',
    '/ql-ld'      : 'Làm đơn',
};

router.setBeforeNavigate(({ path }) => {
    setRefreshing(null);
    const seg = '/' + (path.split('/')[1] || '');
    document.getElementById('npp-header-title').textContent = TITLES[seg] || 'NPP Portal';
    const isDetail = path !== '/' && path.split('/').length > 2;
    const backBtn  = document.getElementById('npp-btn-back');
    if (backBtn) backBtn.hidden = !isDetail;
});

// ─── 8. Manager entry (chỉ hiện cho role quản lý) ──────────────────────
if (window.NPP_CONTEXT?.isManager) {
    const actions = document.querySelector('.npp-header-actions');
    if (actions && !document.getElementById('npp-btn-manager')) {
        const btn = document.createElement('button');
        btn.id = 'npp-btn-manager';
        btn.className = 'npp-icon-btn';
        btn.type = 'button';
        btn.title = 'Quản lý NPP';
        btn.setAttribute('aria-label', 'Quản lý NPP');
        btn.innerHTML = '<i class="fas fa-users"></i>';
        btn.addEventListener('click', () => { location.hash = '#/quan-ly'; });
        actions.insertBefore(btn, actions.firstChild);
    }
    // Quản lý không gắn NPP riêng → vào thẳng trang tổng quan. Dùng replaceState, KHÔNG gán
    // location.hash: gán thì hashchange tới sau router.start() → trang tổng quan dựng 2 lần.
    if (!window.NPP_CONTEXT.customer && ['', '#', '#/'].includes(location.hash)) {
        history.replaceState(null, '', '#/quan-ly');
    }
}

// ─── 8b. Tài khoản / Đăng xuất (cạnh nút đổi màu giao diện) ────────────
(function setupAccount() {
    const actions = document.querySelector('.npp-header-actions');
    if (!actions || document.getElementById('npp-btn-account')) return;
    const ctx = window.NPP_CONTEXT || {};
    const isGuest = !ctx.user || ctx.user === 'Guest';
    const esc = (s) => { const d = document.createElement('div'); d.textContent = String(s == null ? '' : s); return d.innerHTML; };

    const btn = document.createElement('button');
    btn.id = 'npp-btn-account';
    btn.className = 'npp-icon-btn';
    btn.type = 'button';
    btn.title = isGuest ? 'Đăng nhập' : 'Tài khoản';
    btn.setAttribute('aria-label', btn.title);
    btn.innerHTML = '<i class="fas fa-circle-user"></i>';
    actions.appendChild(btn);  // cạnh nút đổi mùa/giao diện

    if (isGuest) {
        btn.addEventListener('click', () => { location.href = '/login'; });
        return;
    }

    const menu = document.createElement('div');
    menu.id = 'npp-account-menu';
    menu.className = 'npp-acct-menu';
    menu.hidden = true;
    menu.innerHTML = `
        <div class="npp-acct-name"><i class="fas fa-user"></i> ${esc(ctx.userFullName || ctx.user)}</div>
        ${ctx.customerName ? `<div class="npp-acct-sub">${esc(ctx.customerName)}</div>` : ''}
        <button type="button" id="npp-acct-logout" class="npp-acct-logout"><i class="fas fa-right-from-bracket"></i> Đăng xuất</button>`;
    document.body.appendChild(menu);

    btn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
    document.addEventListener('click', (e) => { if (!menu.hidden && e.target !== btn && !menu.contains(e.target)) menu.hidden = true; });
    menu.querySelector('#npp-acct-logout').addEventListener('click', () => {
        // Tài khoản đăng nhập bằng link/QR: xoá khoá "giữ phiên" trên máy — không xoá thì
        // /npp-login sẽ tự đăng nhập lại ngay sau khi đăng xuất.
        let hasKey = false;
        try { hasKey = !!localStorage.getItem('npp_login_key'); } catch (e) { /* storage bị chặn */ }
        if (hasKey && !confirm('Đăng xuất khỏi máy này? Lần sau cần mở lại link hoặc quét lại mã QR để vào.')) return;
        try { localStorage.removeItem('npp_login_key'); } catch (e) { /* storage bị chặn */ }
        try {
            if (window.frappe?.call) { window.frappe.call({ method: 'logout', callback: () => { location.href = '/login'; } }); return; }
        } catch (e) { /* ignore */ }
        location.href = '/api/method/logout';
    });
})();

// ─── 9. Start ──────────────────────────────────────────────────────────
router.start();

// Expose minimal debug surface
window.NPP = { store, router, showToast };
