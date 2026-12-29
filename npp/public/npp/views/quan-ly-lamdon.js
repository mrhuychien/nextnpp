// QUẢN LÝ KÊNH — LÀM ĐƠN rồi GÁN cho 1 NPP bất kỳ. Giao diện như form đặt hàng (2 tab, đặt theo
// thùng, bàn phím số, xác nhận), thêm phần chọn NPP và KHÔNG hiện đơn giá / tiền.
// Chọn hàng trước hay chọn NPP trước đều được. Chọn NPP xong thì mã đang bị ẩn với NPP đó
// (#/ql-ht) tự rời khỏi form và giỏ. Giá do ERPNext áp khi lưu đơn.
// TỒN KHO: mỗi thẻ ghi số tồn (quy ra thùng); mã hết hàng / đặt vượt tồn được đánh dấu và liệt kê ở
// khối "Thiếu hàng so với tồn kho" — CHỈ BÁO, không chặn lên đơn (npp/api/stock.py).
// Server: npp.api.orders.staff_items / staff_save_order / staff_get_order / staff_delete_order
// (role quản lý; không dùng frappe.client nên không phụ thuộc quyền DocType của người làm đơn).
// (Bản npp của cusnext/public/cus/views/lam-don.js.)

import { html, loadInto, newRun } from '../lib/dom.js';
import { formatNumber, escapeHtml, debounce } from '../lib/format.js';
import * as api from '../lib/api.js';
import { showToast } from '../components/toast.js';
import { showLoading, hideLoading } from '../components/loading.js';
import { showModal, closeModal, modalRun } from '../components/modal.js';
import { openNumpad } from '../components/numpad.js';
import { emptyState } from '../components/empty-state.js';
import { pickCustomer } from '../components/account-ui.js';
import { ITEM_GROUPS, cleanItemName } from './_config.js';

const MAX_QTY = 999;
const O = 'npp.api.orders.';
const ALL_CODES = [...new Set(Object.values(ITEM_GROUPS).flatMap((g) => g.items))];

// Trạng thái — sống qua các lần đổi route (rời trang rồi quay lại vẫn còn giỏ + NPP đang chọn).
const QTY = {};          // item_code → số thùng
let ITEMS = {};          // item_code → sản phẩm đặt được (staff_items: đã bỏ mã ẩn với NPP đang chọn)
let picked = null;       // NPP được gán: { customer, customer_name }
let activeTab = null;
let editing = null;      // tên đơn nháp đang sửa
let editCustomer = null; // NPP của đơn đang sửa (để báo khi đổi NPP)
let note = '';
let containerEl = null;  // khung của lượt dựng gần nhất
let stockWarehouses = [];  // các kho được cộng tồn (server trả) — ghi rõ trên form
let stockMissing = [];     // tên kho khai báo mà ERP không có (server trả) — báo trên form

function navBar(active) {
    const items = [['#/quan-ly', 'ov', '📊 Tổng quan'], ['#/ql-sp', 'sp', '📦 Sản phẩm'], ['#/ql-npp', 'npp', '🔍 Chi tiết NPP'],
                   ['#/ql-target', 'tg', '🎯 Mục tiêu'], ['#/ql-alert', 'al', '🔔 Cần xử lý'],
                   ['#/ql-debt', 'db', '💰 Công nợ'], ['#/ql-tet', 'tet', '🧧 Tết'], ['#/ql-ds', 'ds', '📅 DS tháng'], ['#/ql-km', 'km', '🎁 Khuyến mại'], ['#/ql-bot', 'bot', '🥣 Hàng bột'], ['#/ql-tk', 'tk', '🔑 Tài khoản'], ['#/ql-ht', 'ht', '🛍️ Ẩn/hiện SP'], ['#/ql-ld', 'ld', '🧾 Làm đơn']];
    return `<div class="npp-ql-nav">${items.map(([h, k, l]) =>
        `<a href="${h}" class="${k === active ? 'npp-active' : ''}">${l}</a>`).join('')}</div>`;
}

// Tìm phần tử TRONG khung của màn này, không theo id toàn trang: đã sang màn khác thì các lượt về muộn chỉ ghi vào
// khung cũ (form đặt hàng của NPP dùng cùng id npp-dh-*).
const $in = (id) => containerEl.querySelector('#' + id);
/** Thẻ của 1 mã trên lưới — tìm lại mỗi lần: lưới có thể vừa được vẽ lại (Làm mới) trong lúc đang bấm số. */
const cardOf = (code) => containerEl.querySelector(`#npp-dh-grid .npp-product-card[data-code="${CSS.escape(code)}"]`);
const cssUrl = (u) => encodeURI(String(u)).replace(/['"()\\]/g, (ch) => '%' + ch.charCodeAt(0).toString(16));
const clearCart = () => { Object.keys(QTY).forEach((k) => delete QTY[k]); };
const usable = (code) => !!ITEMS[code];
const codesOf = (tabKey) => ITEM_GROUPS[tabKey].items.filter(usable);
const visibleTabs = () => Object.keys(ITEM_GROUPS).filter((k) => codesOf(k).length);
const perCase = (it) => it.per_case || 1;
const caseVolume = (it) => it.case_volume || 0;
/** "24 hộp / thùng" — quy cách thay cho dòng giá của form đặt hàng. */
const packLabel = (it) => `${formatNumber(perCase(it))} hộp / thùng`;

// ─── Tồn kho (stock_cases = tồn quy ra thùng; null = sản phẩm không quản lý tồn) ─────────────
/** Số thùng NGUYÊN còn trong kho, hoặc null nếu không quản lý tồn. */
const stockOf = (it) => (it?.stock_cases == null ? null : Math.max(0, Math.floor(it.stock_cases + 1e-9)));
/** Số thùng đặt VƯỢT tồn của 1 mã (0 = đủ hàng / không quản lý tồn). */
function shortOf(code) {
    const it = ITEMS[code];
    const have = it ? stockOf(it) : null;
    return have == null ? 0 : Math.max(0, (QTY[code] || 0) - have);
}
/** Dòng tồn kho trên thẻ / bảng: { text, cls } — cls: '' | 'npp-ld-out' (hết hàng) | 'npp-ld-short' (đặt vượt tồn). */
function stockInfo(code) {
    const have = stockOf(ITEMS[code]);
    if (have == null) return { text: '', cls: '' };
    const short = shortOf(code);
    if (short > 0) return { text: `Tồn ${formatNumber(have)} thùng · thiếu ${formatNumber(short)}`, cls: 'npp-ld-short' };
    if (have === 0) return { text: 'Hết hàng', cls: 'npp-ld-out' };
    return { text: `Tồn ${formatNumber(have)} thùng`, cls: '' };
}
/** Các mã trong giỏ đang đặt vượt tồn: [{code, name, qty, have, short}]. */
function shortRows() {
    return Object.keys(QTY).filter((c) => QTY[c] && usable(c) && shortOf(c) > 0).map((c) => ({
        code: c, name: cleanItemName(ITEMS[c].item_name || c), qty: QTY[c], have: stockOf(ITEMS[c]), short: shortOf(c) }));
}
/** Khối cảnh báo "Thiếu hàng so với tồn kho" ('' nếu giỏ đủ hàng). */
function shortBlock(rows = shortRows()) {
    if (!rows.length) return '';
    return html`<div class="npp-ld-shortbox">
        <div class="npp-font-bold">⚠️ Thiếu hàng so với tồn kho (${formatNumber(rows.length)} mã)</div>
        <ul>${rows.map((r) => html`<li><strong>${escapeHtml(r.name)}</strong> <span class="npp-text-muted">${escapeHtml(r.code)}</span>
            — đặt ${formatNumber(r.qty)}, tồn ${formatNumber(r.have)}, <strong>thiếu ${formatNumber(r.short)} thùng</strong></li>`).join('')}</ul>
    </div>`;
}
/** Ghi chú phạm vi tồn kho: tồn đang cộng ở kho nào (để số trên form đối chiếu được với ERP).
 *  Không tìm thấy kho nào → báo đỏ, form không hiện số tồn (server không trả số). */
function stockNote() {
    const lost = stockMissing.length ? `Không tìm thấy kho ${stockMissing.join(', ')} trên ERP` : '';
    if (!stockWarehouses.length) {
        if (!lost) return '';
        return html`<div class="npp-ld-stocknote npp-ld-stockwarn" id="npp-ld-stocknote">
            ⚠️ ${escapeHtml(lost)} — chưa tính được tồn kho. Báo quản trị hệ thống kiểm tra tên kho.</div>`;
    }
    if (!Object.values(ITEMS).some((it) => it.stock_cases != null)) return '';
    const n = stockWarehouses.length;
    const names = n <= 3 ? stockWarehouses.join(', ') : `${stockWarehouses.slice(0, 3).join(', ')}… (${formatNumber(n)} kho)`;
    return html`<div class="npp-ld-stocknote" id="npp-ld-stocknote" title="${escapeHtml(stockWarehouses.join(', '))}">
        <i class="fas fa-warehouse"></i> Tồn kho tính theo: ${escapeHtml(names)} · chỉ để báo thiếu hàng, không chặn lên đơn${lost
        ? html`<span class="npp-ld-stockwarn"> · ⚠️ ${escapeHtml(lost)}</span>` : ''}</div>`;
}
/** Vẽ lại dòng tồn + viền cảnh báo của 1 thẻ sản phẩm sau khi đổi số lượng. */
function paintStock(code) {
    const card = cardOf(code);
    if (!card) return;
    const info = stockInfo(code);
    card.classList.toggle('npp-ld-card-short', info.cls === 'npp-ld-short');
    const el = card.querySelector('.npp-ld-stock');
    if (el) { el.textContent = info.text; el.className = 'npp-ld-stock ' + info.cls; }
}

function resetAll() {
    clearCart();
    picked = null; editing = null; editCustomer = null; note = ''; activeTab = null;
}

export async function render({ container, query }) {
    containerEl = container;
    container.innerHTML = navBar('ld') + '<div class="npp-skeleton" style="height:320px;"></div>';

    // Sửa đơn nháp: #/ql-ld?edit=<đơn> → nạp NPP + giỏ + ghi chú của đơn (1 lần cho mỗi đơn).
    const editName = (query && query.edit) || null;
    if (editName) {
        if (editing !== editName && !(await loadOrder(editName, newRun(container)))) return null;
    } else if (editing) {             // rời chế độ sửa → không tạo nhầm đơn mới từ đơn cũ
        resetAll();
    }
    return loadItems();
}

/** Nút Làm mới: hỏi lại sản phẩm + tồn kho. Giỏ, NPP đang chọn, ghi chú, tab, ô tìm giữ nguyên. */
export function refresh({ container, query }) {
    if (!$in('npp-ld-pick')) return render({ container, query });   // form chưa dựng được (đang tải / lần trước hỏng)
    return loadItems(true);
}

// live() = false: đã sang màn khác trong lúc đợi → không đụng tới giỏ, không kéo người dùng quay lại đây.
async function loadOrder(name, live) {
    try {
        const doc = await api.call(O + 'staff_get_order', { name });
        if (!live()) return false;
        clearCart();
        doc.items.forEach((l) => { QTY[l.item_code] = (QTY[l.item_code] || 0) + (parseInt(l.cases, 10) || 0); });
        picked = { customer: doc.customer, customer_name: doc.customer_name };
        editing = name; editCustomer = doc.customer; note = doc.note || ''; activeTab = null;
        return true;
    } catch (err) {
        if (!live()) return false;
        resetAll();
        showToast('Không mở được đơn để sửa: ' + (err.message || ''), 'error', 6000);
        location.hash = '#/ql-ld';
        return false;
    }
}

/** Tải sản phẩm theo NPP đang chọn (chưa chọn = mọi mã), không lấy giá, rồi vẽ lại. Mã không hợp lệ rời giỏ. */
function loadItems(keep = false) {
    const root = containerEl;
    return loadInto(root, {
        keep,
        get: () => {
            // Mã của đơn đang sửa nằm ngoài danh sách tab (mã cũ) vẫn phải tải để gửi không sót.
            const codes = [...new Set([...ALL_CODES, ...Object.keys(QTY)])];
            const args = { codes: JSON.stringify(codes) };
            if (picked) args.customer = picked.customer;
            return api.call(O + 'staff_items', args);
        },
        draw: (cat) => {
            ITEMS = Object.fromEntries(cat.items.map((it) => [it.item_code, it]));
            stockWarehouses = cat.stock_warehouses || [];
            stockMissing = cat.stock_missing || [];
            const dropped = Object.keys(QTY).filter((c) => QTY[c] && !usable(c));
            dropped.forEach((c) => delete QTY[c]);
            if (dropped.length) {
                showToast(`${picked ? 'Không bán cho NPP này' : 'Sản phẩm không còn bán'}, đã bỏ khỏi đơn: ${dropped.join(', ')}`, 'warning', 7000);
            }
            draw(keep);
        },
        fail: (err) => {
            root.innerHTML = navBar('ld') + emptyState({ icon: '⚠️', title: 'Không tải được sản phẩm', message: err.message });
        },
    });
}

function customerCard() {
    if (!picked) {
        return html`<div class="npp-card npp-ld-customer">
            <div class="npp-ld-who">
                <div class="npp-cn-flabel">Gán đơn cho NPP</div>
                <div class="npp-text-muted">Chưa chọn NPP — có thể chọn hàng trước, gán NPP sau.</div>
            </div>
            <button class="npp-btn-primary npp-ld-pick" id="npp-ld-pick" type="button"><i class="fas fa-user-plus"></i> Chọn NPP</button>
        </div>`;
    }
    return html`<div class="npp-card npp-ld-customer npp-ld-picked">
        <div class="npp-ld-who">
            <div class="npp-cn-flabel">Gán đơn cho NPP</div>
            <div class="npp-font-bold" id="npp-ld-name">${escapeHtml(picked.customer_name)}</div>
            <div class="npp-text-sm npp-text-muted">${escapeHtml(picked.customer)}</div>
        </div>
        <button class="npp-cn-btn npp-ld-pick" id="npp-ld-pick" type="button"><i class="fas fa-right-left"></i> Đổi NPP</button>
    </div>`;
}

/** Vẽ cả form. keepSearch = lượt Làm mới: chữ trong ô tìm còn nguyên. */
function draw(keepSearch = false) {
    const term = (keepSearch && $in('npp-dh-search')?.value) || '';
    const tabs = visibleTabs();
    // Chưa có tab đang chọn (mới vào / vừa nạp đơn để sửa) → mở tab ĐANG CÓ HÀNG trong giỏ trước.
    if (!tabs.includes(activeTab)) activeTab = tabs.find((k) => codesOf(k).some((c) => QTY[c])) || tabs[0] || null;
    containerEl.innerHTML = html`
        ${navBar('ld')}
        ${editing ? html`<div class="npp-card" style="margin-bottom:12px;border-left:3px solid var(--npp-season-1);">
            <i class="fas fa-pen"></i> Đang sửa đơn <strong>${escapeHtml(editing)}</strong>.
            Đổi NPP = chuyển đơn sang NPP khác (đơn sẽ được cấp số mới).
            <a class="npp-link" href="#/ql-ld">Bỏ sửa, làm đơn mới</a>
        </div>` : ''}
        ${customerCard()}
        ${stockNote()}
        <div id="npp-ld-shortlist" class="npp-mt-3"></div>
        ${tabs.length ? html`
            <div class="npp-dh-tabs npp-mt-3">
                ${tabs.map((key) => html`
                    <button class="npp-dh-tab ${key === activeTab ? 'npp-active' : ''}" data-tab="${key}" type="button">
                        ${ITEM_GROUPS[key].icon} ${ITEM_GROUPS[key].label}
                    </button>`).join('')}
            </div>
            <div class="npp-dh-search-wrap">
                <i class="fas fa-search"></i>
                <input id="npp-dh-search" class="npp-dh-search" placeholder="Tìm sản phẩm..." />
            </div>
            <div class="npp-dh-grid" id="npp-dh-grid"></div>
            <div class="npp-dh-summary" id="npp-dh-summary" hidden></div>
            <button class="npp-dh-cta" id="npp-dh-cta" type="button">
                ${editing ? '<i class="fas fa-save"></i> Cập nhật đơn' : '<i class="fas fa-paper-plane"></i> Lên đơn hàng'}
            </button>`
            : emptyState({ icon: '📭', title: 'Không có sản phẩm',
                message: picked ? 'Mọi sản phẩm đang bị ẩn với NPP này (xem Ẩn/hiện SP).' : 'Chưa có sản phẩm nào đang bán.' })}
    `;
    $in('npp-ld-pick').addEventListener('click', () => choose());
    if (!tabs.length) return;

    containerEl.querySelectorAll('.npp-dh-tab').forEach((btn) => btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        containerEl.querySelectorAll('.npp-dh-tab').forEach((b) => b.classList.toggle('npp-active', b === btn));
        renderGrid();
    }));
    const search = $in('npp-dh-search');
    search.value = term;              // renderGrid() lọc lại theo chữ này
    search.addEventListener('input', debounce((e) => { if (search.isConnected) filterCards(e.target.value); }, 250));
    $in('npp-dh-cta').addEventListener('click', openReview);

    $in('npp-dh-grid').addEventListener('click', (e) => {
        const card = e.target.closest('.npp-product-card');
        if (!card) return;
        const code = card.dataset.code;
        const btn = e.target.closest('.npp-qty-btn');
        if (btn) return setQty(code, (QTY[code] || 0) + (btn.dataset.action === 'inc' ? 1 : -1));
        const input = e.target.closest('.npp-qty-input');
        if (input) {
            const it = ITEMS[code];
            input.blur();
            openNumpad({
                title: cleanItemName(it.item_name || code), subtitle: packLabel(it), value: QTY[code] || 0,
                onChange: (n) => setQty(code, n), onDone: (n) => setQty(code, n),
            });
        }
    });
    renderGrid();
}

/** Mở ô chọn NPP; `then` chạy sau khi đã gán NPP và tải lại mã ẩn / hiện theo NPP đó. */
function choose(then) {
    pickCustomer({ title: 'Gán đơn cho NPP…' }, async (c) => {
        closeModal();
        picked = { customer: c.customer, customer_name: c.customer_name };
        const live = modalRun();
        const done = await loadItems();
        if (done && then && live()) then();     // tải hỏng, đã sang màn khác / mở hộp khác → không mở bảng xác nhận
    });
}

function setQty(code, v) {
    v = Math.min(MAX_QTY, Math.max(0, parseInt(v, 10) || 0));
    QTY[code] = v;
    const card = cardOf(code);
    if (card) card.querySelector('.npp-qty-input').value = v;
    paintStock(code);
    updateSummary();
}

function renderGrid() {
    const grid = $in('npp-dh-grid');
    grid.innerHTML = codesOf(activeTab).map((code) => {
        const it = ITEMS[code];
        const st = stockInfo(code);
        return html`
            <div class="npp-product-card ${st.cls === 'npp-ld-short' ? 'npp-ld-card-short' : ''}" data-code="${escapeHtml(code)}">
                <div class="npp-product-img" ${it.image ? `style="background-image:url('${cssUrl(it.image)}');"` : ''}></div>
                <h6>${escapeHtml(cleanItemName(it.item_name || code))}</h6>
                <div class="npp-product-price">${escapeHtml(packLabel(it))}</div>
                <div class="npp-ld-stock ${st.cls}">${escapeHtml(st.text)}</div>
                <div class="npp-qty-control">
                    <button class="npp-qty-btn" data-action="dec" type="button" aria-label="Giảm">−</button>
                    <input class="npp-qty-input" type="text" inputmode="none" readonly size="1" value="${QTY[code] || 0}" aria-label="Số lượng">
                    <button class="npp-qty-btn" data-action="inc" type="button" aria-label="Tăng">+</button>
                </div>
            </div>`;
    }).join('');
    const search = $in('npp-dh-search');
    if (search && search.value) filterCards(search.value);
    updateSummary();
}

function filterCards(term) {
    term = term.toLowerCase().trim();
    containerEl.querySelectorAll('#npp-dh-grid .npp-product-card').forEach((card) => {
        card.style.display = card.textContent.toLowerCase().includes(term) ? '' : 'none';
    });
}

// Giỏ gồm MỌI tab (kể cả mã cũ của đơn đang sửa không còn nằm trong tab nào).
function buildRows() {
    const rows = [];
    for (const [code, q] of Object.entries(QTY)) {
        if (!q || !usable(code)) continue;
        const it = ITEMS[code];
        rows.push({ code, name: cleanItemName(it.item_name || code), qty: q, volume: q * caseVolume(it) });
    }
    return rows;
}

function calcTotals(rows = buildRows()) {
    return { qty: rows.reduce((s, r) => s + r.qty, 0), volume: rows.reduce((s, r) => s + r.volume, 0) };
}

const totalText = (t) => `${t.qty} thùng · ${t.volume.toFixed(2)} m³`;

function updateSummary() {
    const sum = $in('npp-dh-summary');
    if (!sum) return;
    const short = shortRows();
    const box = $in('npp-ld-shortlist');
    if (box) box.innerHTML = shortBlock(short);
    const t = calcTotals();
    if (t.qty <= 0) { sum.hidden = true; return; }
    sum.hidden = false;
    sum.innerHTML = html`<strong>${t.qty}</strong> thùng · <strong>${t.volume.toFixed(2)} m³</strong>${picked
        ? ` · ${escapeHtml(picked.customer_name)}` : ' · <span class="npp-ld-warn">chưa gán NPP</span>'}${short.length
        ? ` · <span class="npp-ld-warn">⚠️ thiếu ${formatNumber(short.length)} mã</span>` : ''}`;
}

// ─── Xác nhận: NPP được gán + sửa số lượng ngay trong bảng ────────────────
function openReview() {
    if (!buildRows().length) return showToast('Chọn ít nhất 1 sản phẩm', 'warning');
    if (!picked) {                         // làm giỏ trước → tới đây mới bắt chọn NPP
        showToast('Chọn NPP để gán đơn', 'info');
        return choose(() => { if (buildRows().length) openReview(); });
    }
    const rows = buildRows();
    const moving = editing && editCustomer && editCustomer !== picked.customer;
    const body = html`
        <div class="npp-card npp-ld-customer npp-ld-picked">
            <div class="npp-ld-who">
                <div class="npp-cn-flabel">Gán đơn cho NPP</div>
                <div class="npp-font-bold" id="npp-ld-review-name">${escapeHtml(picked.customer_name)}</div>
                <div class="npp-text-sm npp-text-muted">${escapeHtml(picked.customer)}</div>
            </div>
            <button class="npp-cn-btn npp-ld-pick" id="npp-ld-repick" type="button"><i class="fas fa-right-left"></i> Đổi NPP</button>
        </div>
        ${moving ? '<div class="npp-callout npp-mt-3">Đơn đang sửa thuộc NPP khác — lưu sẽ <strong>chuyển đơn sang NPP này</strong> và cấp số đơn mới.</div>' : ''}
        <div id="npp-ld-review-short" class="npp-mt-3">${shortBlock()}</div>
        <table class="npp-table npp-mt-3" id="npp-review-table">
            <thead><tr><th>Sản phẩm</th><th class="npp-text-center">Tồn kho</th><th class="npp-text-center">SL thùng</th></tr></thead>
            <tbody>
                ${rows.map((r) => html`<tr data-code="${escapeHtml(r.code)}">
                    <td data-label="Sản phẩm">${escapeHtml(r.name)}</td>
                    <td data-label="Tồn kho" class="npp-text-center"><span class="npp-ld-stock npp-review-stock ${stockInfo(r.code).cls}">${escapeHtml(stockInfo(r.code).text || '—')}</span></td>
                    <td data-label="SL thùng" class="npp-text-center">
                        <div class="npp-qty-control">
                            <button class="npp-qty-btn" data-act="dec" type="button">−</button>
                            <input class="npp-qty-input npp-review-qty" type="text" inputmode="none" readonly size="1" value="${r.qty}">
                            <button class="npp-qty-btn" data-act="inc" type="button">+</button>
                        </div>
                    </td>
                </tr>`).join('')}
            </tbody>
        </table>
        <div class="npp-card npp-mt-3 npp-flex npp-justify-between">
            <span>Tổng:</span>
            <strong id="npp-review-total">${totalText(calcTotals(rows))}</strong>
        </div>
        <div class="npp-mt-3">
            <label for="npp-dh-note" class="npp-text-sm npp-font-bold">Ghi chú (tuỳ chọn)</label>
            <textarea id="npp-dh-note" class="npp-textarea npp-mt-2" rows="2"
                      placeholder="VD: Giao trước 9h sáng, NPP đặt qua điện thoại..."></textarea>
        </div>
    `;
    const footer = html`<button class="npp-btn-primary" id="npp-dh-confirm" type="button">
        <i class="fas fa-check"></i> ${editing ? 'Cập nhật đơn' : 'Tạo đơn cho NPP này'}
    </button>`;
    showModal({ title: editing ? `Cập nhật đơn ${escapeHtml(editing)}` : 'Xác nhận đơn hàng', body, footer });

    const noteEl = document.getElementById('npp-dh-note');
    noteEl.value = note;
    noteEl.addEventListener('input', () => { note = noteEl.value; });   // đổi NPP rồi mở lại không mất ghi chú
    document.getElementById('npp-ld-repick').addEventListener('click', () => choose(() => { if (buildRows().length) openReview(); }));

    const table = document.getElementById('npp-review-table');
    const sync = (tr, v) => {
        const code = tr.dataset.code;
        setQty(code, v);
        tr.querySelector('.npp-review-qty').value = QTY[code];
        const info = stockInfo(code);
        const stEl = tr.querySelector('.npp-review-stock');
        stEl.textContent = info.text || '—'; stEl.className = 'npp-ld-stock npp-review-stock ' + info.cls;
        document.getElementById('npp-ld-review-short').innerHTML = shortBlock();
        document.getElementById('npp-review-total').textContent = totalText(calcTotals());
    };
    table.addEventListener('click', (e) => {
        const tr = e.target.closest('tr[data-code]');
        if (!tr) return;
        const code = tr.dataset.code;
        const btn = e.target.closest('.npp-qty-btn');
        if (btn) return sync(tr, (QTY[code] || 0) + (btn.dataset.act === 'inc' ? 1 : -1));
        const input = e.target.closest('.npp-review-qty');
        if (!input) return;
        const it = ITEMS[code];
        input.blur();
        openNumpad({
            title: cleanItemName(it.item_name || code), subtitle: packLabel(it), value: QTY[code] || 0,
            onChange: (n) => sync(tr, n), onDone: (n) => sync(tr, n),
        });
    });
    document.getElementById('npp-dh-confirm').addEventListener('click', (e) => {
        const finalRows = buildRows();
        if (!finalRows.length) return showToast('Chọn ít nhất 1 sản phẩm', 'warning');
        submit(finalRows, e.currentTarget);
    });
}

async function submit(rows, btn) {
    if (btn.disabled) return;       // chống bấm 2 lần → 2 đơn
    btn.disabled = true;
    const isEdit = !!editing;
    showLoading(isEdit ? 'Đang cập nhật đơn...' : 'Đang tạo đơn...');
    try {
        const who = { ...picked };
        const totals = calcTotals(rows);
        const args = { customer: who.customer, note: note.trim(),
                       items: JSON.stringify(rows.map((r) => ({ item_code: r.code, cases: r.qty }))) };
        if (editing) args.invoice = editing;
        const saved = await api.call(O + 'staff_save_order', args);
        resetAll();
        showToast(isEdit ? `Đã cập nhật đơn ${saved.name}` : `Đã tạo đơn ${saved.name} cho ${saved.customer_name}`, 'success');
        draw();                           // form về trạng thái trống phía sau hộp thoại
        if (isEdit && containerEl.isConnected && location.hash.includes('edit=')) history.replaceState(null, '', '#/ql-ld');
        showSuccess(saved, who, rows, totals);
    } catch (err) {
        btn.disabled = false;
        showToast('Lỗi: ' + (err.message || 'Không lưu được đơn'), 'error', 7000);
    } finally {
        hideLoading();
    }
}

function categoryLabelOf(code) {
    for (const g of Object.values(ITEM_GROUPS)) {
        if ((g.items || []).includes(code)) return (g.item_group_name || g.label || 'Khác');
    }
    return (ITEMS[code] && ITEMS[code].item_group) || 'Khác';
}

/** Nội dung đơn — cùng mẫu tin Zalo của form đặt hàng, KHÔNG có tiền. */
function buildMessage(saved, rows, totals) {
    const groups = {};
    let n = 1;
    rows.forEach((r) => {
        const label = categoryLabelOf(r.code).toUpperCase();
        (groups[label] = groups[label] || []).push(`${n++}. ${r.name}: ${r.qty} thùng`);
    });
    const line = '-----------------------------------';
    let msg = `📦 ĐƠN ĐẶT HÀNG\nNgày: ${new Date().toLocaleDateString('vi-VN')}\nNhà Phân Phối: ${saved.customer_name}\n${line}`;
    for (const [label, lines] of Object.entries(groups)) msg += `\n${label}:\n${lines.join('\n')}\n${line}`;
    msg += `\nTỔNG THÙNG: ${totals.qty} thùng\nTHỂ TÍCH: ${totals.volume.toFixed(2)} m³\n\nĐơn hàng: ${saved.name}`;
    return msg;
}

function showSuccess(saved, who, rows, totals) {
    const msg = buildMessage(saved, rows, totals);
    const body = html`
        ${saved.replaced ? `<div class="npp-callout">Đơn cũ <strong>${escapeHtml(saved.replaced)}</strong> đã được thay bằng đơn này (đổi NPP).</div>` : ''}
        ${(saved.short || []).length ? html`<div class="npp-ld-shortbox" id="npp-ld-saved-short" style="margin:${saved.replaced ? '12px' : '0'} 0 12px;">
            <div class="npp-font-bold">⚠️ Đơn có ${formatNumber(saved.short.length)} mã thiếu hàng so với tồn kho</div>
            <ul>${saved.short.map((r) => html`<li><strong>${escapeHtml(cleanItemName(r.item_name || r.item_code))}</strong> <span class="npp-text-muted">${escapeHtml(r.item_code)}</span>
                — đặt ${formatNumber(r.qty)}, tồn ${formatNumber(r.stock)}, <strong>thiếu ${formatNumber(r.short)} thùng</strong></li>`).join('')}</ul>
        </div>` : ''}
        <pre class="npp-zalo-msg" style="white-space:pre-wrap;font-family:monospace;background:var(--npp-surface-2);border:1px solid var(--npp-border);padding:12px;border-radius:10px;max-height:280px;overflow:auto;font-size:.82rem;line-height:1.5;${saved.replaced ? 'margin-top:12px;' : ''}">${escapeHtml(msg)}</pre>
        <div class="npp-btn-grid npp-mt-3">
            <button class="npp-btn-primary" id="npp-ld-copy" type="button"><i class="fas fa-copy"></i> Sao chép đơn</button>
            <button class="npp-btn-primary" id="npp-ld-new" type="button"><i class="fas fa-plus"></i> Làm đơn khác</button>
            <button class="npp-btn-primary" id="npp-ld-edit" type="button"><i class="fas fa-pen"></i> Sửa đơn</button>
            <button class="npp-btn-danger" id="npp-ld-delete" type="button"><i class="fas fa-trash"></i> Xóa đơn</button>
        </div>
    `;
    showModal({ title: `✅ Đã lên đơn cho ${escapeHtml(who.customer_name)}`, body });
    document.getElementById('npp-ld-copy').addEventListener('click', async () => {
        let ok = false;
        try {
            if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(msg); ok = true; }
        } catch (e) { /* rơi xuống cách cũ */ }
        if (!ok) {
            const ta = document.createElement('textarea');
            ta.value = msg;
            document.body.appendChild(ta);
            ta.select();
            try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
            ta.remove();
        }
        showToast(ok ? 'Đã sao chép nội dung đơn' : 'Lỗi sao chép', ok ? 'success' : 'error');
    });
    document.getElementById('npp-ld-new').addEventListener('click', () => closeModal());
    document.getElementById('npp-ld-edit').addEventListener('click', () => {
        closeModal(); location.hash = '#/ql-ld?edit=' + encodeURIComponent(saved.name);
    });
    document.getElementById('npp-ld-delete').addEventListener('click', async () => {
        if (!confirm(`Xóa đơn ${saved.name}?`)) return;
        showLoading('Đang xóa đơn...');
        const live = modalRun();
        try {
            await api.call(O + 'staff_delete_order', { invoice: saved.name });
            if (live()) closeModal();
            showToast('Đã xóa đơn', 'success');
        } catch (err) {
            showToast('Lỗi xóa: ' + (err.message || ''), 'error');
        } finally {
            hideLoading();
        }
    });
}
