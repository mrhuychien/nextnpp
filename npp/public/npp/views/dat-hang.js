import { html, loadInto, allParts } from '../lib/dom.js';
import { formatNumber, escapeHtml, debounce } from '../lib/format.js';
import * as api from '../lib/api.js';
import { showToast } from '../components/toast.js';
import { showLoading, hideLoading } from '../components/loading.js';
import { showModal, closeModal, modalRun } from '../components/modal.js';
import { openNumpad } from '../components/numpad.js';
// _config.js nạp ĐỘNG kèm ?v= để bust cache 'immutable' của /assets — đổi tên
// field/config có hiệu lực chỉ với F5, không cần hard-refresh.
let PRICE_LIST, ITEM_GROUPS, ITEM_FIELDS, SI_FIELDS, ZALO_PHONE, cleanItemName;
async function loadConfig() {
    const v = encodeURIComponent(window.NPP_CONTEXT?.assetVersion || '');
    const cfg = await import(v ? `./_config.js?v=${v}` : './_config.js');
    ({ PRICE_LIST, ITEM_GROUPS, ITEM_FIELDS, SI_FIELDS, ZALO_PHONE, cleanItemName } = cfg);
}

const QTY = {};   // item_code → qty (số thùng)
let activeTab = 'traditional';
let itemsCache = {};  // item_code → item doc
let pricesCache = {}; // item_code → rate
let containerEl = null;    // khung của lượt dựng gần nhất — tìm phần tử TRONG khung này, không theo id toàn trang
                           // (màn Làm đơn của quản lý dùng cùng id npp-dh-*)
let filterTerm = '';       // chữ đang lọc trên lưới (lưới vẽ lại lúc Làm mới thì lọc lại y như vậy)
let editingOrder = null;   // tên SI đang sửa (null = tạo đơn mới)
let HIDDEN = new Set();     // mã đang bị ẨN với NPP này (quản lý cài ở #/ql-ht) — không hiện, không đặt được

// Mã của 1 tab sau khi bỏ mã bị ẩn; tab hết mã thì không hiện.
const codesOf = (tabKey) => ITEM_GROUPS[tabKey].items.filter((c) => !HIDDEN.has(c));
const visibleTabs = () => Object.keys(ITEM_GROUPS).filter((k) => codesOf(k).length);
const cartCodes = () => Object.keys(QTY).filter((c) => QTY[c]);

// Hỏi server mã nào đang ẩn với NPP này. Tải MỚI mỗi lần mở form (cài đặt có hiệu lực ngay).
async function fetchHidden() {
    const all = [...new Set(Object.values(ITEM_GROUPS).flatMap((g) => g.items))];
    return new Set(await api.call('npp.api.hienthi.hidden_for_me', { codes: JSON.stringify(all) }) || []);
}

function setHidden(hidden) {
    HIDDEN = hidden;
    // Bỏ khỏi giỏ những mã vừa bị ẩn (giỏ sống qua các lần đổi trang).
    Object.keys(QTY).forEach((c) => { if (HIDDEN.has(c)) delete QTY[c]; });
}
let editNote = '';         // ghi chú prefill khi sửa

const NO_PRODUCTS = `<div class="npp-empty"><div class="npp-empty-icon">📭</div>
            <div class="npp-empty-title">Chưa có sản phẩm</div>
            <div class="npp-text-sm">Hiện chưa có sản phẩm nào để đặt. Vui lòng liên hệ quản lý kênh.</div></div>`;

export async function render({ container, query }, keep = false) {
    await loadConfig();   // nạp _config.js (versioned) trước khi dùng
    const hidden = await fetchHidden().catch((err) => {
        if (keep) throw err;      // lượt Làm mới: báo hỏng, giữ danh sách ẩn đang có
        return new Set();         // lỗi / site chưa có chức năng → coi như không ẩn gì: form vẫn chạy, server vẫn chặn khi tạo đơn
    });
    if (!container.isConnected) return null;     // đã sang màn khác trong lúc đợi
    containerEl = container;
    setHidden(hidden);

    // Edit-mode: /dat-hang?edit=<tên SI nháp> — prefill số lượng để cập nhật.
    const editName = (query && query.edit) || null;
    let filled = true;
    if (editName) {
        if (editingOrder !== editName) filled = await prefillFromOrder(editName, container);
        if (!container.isConnected) return null;
    } else if (editingOrder) {
        leaveEdit();
    }

    const tabs = visibleTabs();
    if (!tabs.length) {
        container.innerHTML = NO_PRODUCTS;
        return filled;
    }
    if (!tabs.includes(activeTab)) activeTab = tabs[0];

    container.innerHTML = html`
        ${editingOrder ? html`<div class="npp-card" style="margin-bottom:12px;border-left:3px solid var(--npp-season-1);">
            <i class="fas fa-pen"></i> Đang sửa đơn <strong>${escapeHtml(editingOrder)}</strong> —
            chỉnh số lượng rồi bấm <strong>Cập nhật đơn</strong>.
        </div>` : ''}
        <div class="npp-dh-tabs"></div>
        <div class="npp-dh-search-wrap">
            <i class="fas fa-search"></i>
            <input id="npp-dh-search" class="npp-dh-search" placeholder="Tìm sản phẩm..." />
        </div>
        <div class="npp-dh-grid" id="npp-dh-grid"></div>
        <div class="npp-dh-summary" id="npp-dh-summary" hidden></div>
        <button class="npp-dh-cta" id="npp-dh-cta" type="button">
            ${editingOrder ? '<i class="fas fa-save"></i> Cập nhật đơn' : '<i class="fas fa-paper-plane"></i> Lên đơn hàng'}
        </button>
    `;

    drawTabs(tabs);

    // Search
    const search = document.getElementById('npp-dh-search');
    search.addEventListener('input', debounce((e) => { if (search.isConnected) filterCards(e.target.value); }, 250));

    // CTA
    document.getElementById('npp-dh-cta').addEventListener('click', openOrderReview);

    // Increment/decrement (delegated)
    document.getElementById('npp-dh-grid').addEventListener('click', (e) => {
        const btn = e.target.closest('.npp-qty-btn');
        if (!btn) return;
        const card = btn.closest('.npp-product-card');
        const code = card.dataset.code;
        const input = card.querySelector('.npp-qty-input');
        let v = parseInt(input.value, 10) || 0;
        v = btn.dataset.action === 'inc' ? Math.min(999, v + 1) : Math.max(0, v - 1);
        input.value = v; QTY[code] = v;
        updateSummary();
    });
    document.getElementById('npp-dh-grid').addEventListener('input', (e) => {
        const input = e.target.closest('.npp-qty-input');
        if (!input) return;
        const card = input.closest('.npp-product-card');
        const code = card.dataset.code;
        const raw = input.value;
        if (raw === '') { QTY[code] = 0; updateSummary(); return; }  // đang gõ dở — ĐỪNG ép về 0
        const v = Math.min(999, Math.max(0, parseInt(raw, 10) || 0));
        if (String(v) !== raw) input.value = v;   // chỉ ghi đè khi thật sự phải kẹp giá trị
        QTY[code] = v;
        updateSummary();
    });
    // Chạm vào ô số lượng → mở BÀN PHÍM SỐ riêng (không dùng bàn phím hệ thống).
    document.getElementById('npp-dh-grid').addEventListener('click', (e) => {
        const input = e.target.closest('.npp-qty-input');
        if (!input) return;
        const card = input.closest('.npp-product-card');
        const code = card.dataset.code;
        const item = itemsCache[code] || {};
        const quycach = parseInt(item[ITEM_FIELDS.quycach], 10) || 1;
        const rate = (pricesCache[code] || 0) * quycach;
        input.blur();
        openNumpad({
            title: cleanItemName(item.item_name || code),
            subtitle: rate ? `${formatNumber(rate)}đ / thùng` : '',
            value: QTY[code] || 0,
            onChange: (n) => setQty(code, n),
            onDone: (n) => setQty(code, n),
        });
    });

    return allParts([loadGroup(activeTab), filled]);
}

/** Nút Làm mới: hỏi lại mã ẩn, sản phẩm, giá. Giỏ, tab, ô tìm giữ nguyên (khung không dựng lại). */
export async function refresh({ container, query }) {
    // Dựng lại từ đầu khi chưa có form để giữ: màn "Chưa có sản phẩm", hoặc đơn cần sửa lần trước không tải được.
    const lostEdit = query?.edit && editingOrder !== query.edit && !cartCodes().length;
    if (!container.querySelector('#npp-dh-grid') || lostEdit) return render({ container, query }, true);
    const hidden = await fetchHidden();
    if (!container.isConnected) return null;
    setHidden(hidden);
    const tabs = visibleTabs();
    if (!tabs.length) { container.innerHTML = NO_PRODUCTS; return true; }
    if (!tabs.includes(activeTab)) activeTab = tabs[0];
    drawTabs(tabs);
    updateSummary();              // giỏ có thể vừa mất mã bị ẩn
    return loadGroup(activeTab, true);
}

// Rời chế độ sửa → reset giỏ để không tạo nhầm đơn mới từ đơn cũ.
function leaveEdit() {
    editingOrder = null;
    editNote = '';
    Object.keys(QTY).forEach((k) => delete QTY[k]);
}

// Trả false = không tải được đơn. `container` rời trang trong lúc đợi (đã sang màn khác) → không đụng tới giỏ: mở
// lại màn này là giỏ như trước khi bấm Sửa, mở lại đúng đơn đó là tải lại đơn.
async function prefillFromOrder(name, container) {
    let doc;
    try {
        doc = await api.get('Sales Invoice', name);
    } catch (err) {
        if (!container.isConnected) return false;
        showToast('Không tải được đơn để sửa: ' + (err.message || ''), 'error');
        if (editingOrder) leaveEdit();      // đang sửa đơn khác → giỏ là của đơn đó, đừng để thành đơn mới
        return false;
    }
    if (!container.isConnected) return false;
    const lines = doc.items || [];
    const codes = [...new Set(lines.map((l) => l.item_code).filter(Boolean))];

    // Nạp chi tiết + giá cho MỌI item của đơn (kể cả khác tab) để submit không sót.
    if (codes.length) {
        try {
            const { items, rates } = await fetchItems(codes);
            Object.assign(itemsCache, items);
            Object.assign(pricesCache, rates);
        } catch { /* lỗi giá/chi tiết không chặn việc prefill số lượng */ }
    }
    if (!container.isConnected) return false;

    // QTY = số thùng từ các dòng đơn (đơn đặt theo uom 'Thùng').
    editingOrder = name;
    Object.keys(QTY).forEach((k) => delete QTY[k]);
    lines.forEach((l) => { if (!HIDDEN.has(l.item_code)) QTY[l.item_code] = (QTY[l.item_code] || 0) + (parseInt(l.qty, 10) || 0); });
    const dropped = [...new Set(lines.map((l) => l.item_code).filter((c) => HIDDEN.has(c)))];
    if (dropped.length) showToast(`Sản phẩm không còn bán cho quý NPP, đã bỏ khỏi đơn: ${dropped.join(', ')}`, 'warning', 6000);
    editNote = doc[SI_FIELDS.note_npp] || '';
    return true;
}

// keep = lượt Làm mới: lưới đang hiện giữ nguyên tới khi có số mới; hỏi thêm các mã đang nằm trong giỏ (kể cả của
// tab khác) để tổng tiền tính theo giá mới.
function loadGroup(tabKey, keep = false) {
    const grid = containerEl.querySelector('#npp-dh-grid');
    if (!keep) {
        filterTerm = '';
        grid.innerHTML = '<div class="npp-skeleton" style="height:300px;"></div>';
    }
    const codes = codesOf(tabKey);
    const ask = keep ? [...new Set([...codes, ...cartCodes()])] : codes;
    return loadInto(grid, {
        keep,
        get: () => fetchItems(ask),
        draw: ({ items, rates }) => {
            // Ghi đè cả cụm: mã / giá không còn trên server thì cũng bỏ khỏi bộ nhớ.
            ask.forEach((c) => { delete itemsCache[c]; delete pricesCache[c]; });
            Object.assign(itemsCache, items);
            Object.assign(pricesCache, rates);
            renderGrid(codes);
            if (keep) filterCards(filterTerm);
        },
        fail: (err) => { grid.innerHTML = `<div class="npp-empty"><div class="npp-empty-icon">⚠️</div><div>${escapeHtml(err.message)}</div></div>`; },
    });
}

/** Sản phẩm + giá của `codes`, hỏi mới từ server: { items: {mã: doc}, rates: {mã: đơn giá} }. */
async function fetchItems(codes) {
    const [items, prices] = await Promise.all([
        api.list('Item', {
            fields: [
                'item_code', 'item_name', 'image', 'standard_rate',
                'item_group',
                ITEM_FIELDS.quycach, ITEM_FIELDS.the_tich,
            ],
            filters: [['item_code', 'in', codes]],
            order_by: 'item_code asc',
            limit: 999,
        }),
        api.list('Item Price', {
            fields: ['item_code', 'price_list_rate'],
            filters: [['item_code', 'in', codes], ['price_list', '=', PRICE_LIST]],
            order_by: 'modified desc',
            limit: 999,
        }),
    ]);
    const rates = {};
    // Giá: sửa gần nhất đứng đầu → lấy dòng đầu của mỗi mã
    prices.forEach((p) => {
        if (!(p.item_code in rates)) rates[p.item_code] = p.price_list_rate;
    });
    // Fallback to standard_rate
    items.forEach((it) => {
        if (!(it.item_code in rates) && it.standard_rate) rates[it.item_code] = it.standard_rate;
    });
    return { items: Object.fromEntries(items.map((it) => [it.item_code, it])), rates };
}

function renderGrid(codes) {
    const grid = containerEl.querySelector('#npp-dh-grid');
    grid.innerHTML = codes.map((code) => {
        const item = itemsCache[code];
        if (!item) return `<div class="npp-product-card"><p>Lỗi: ${escapeHtml(code)}</p></div>`;
        const quycach = parseInt(item[ITEM_FIELDS.quycach], 10) || 1;
        const price = pricesCache[code] || 0;
        const rateBox = price * quycach;
        const name = cleanItemName(item.item_name);
        const qty = QTY[code] || 0;
        const img = item.image || '/assets/frappe/images/fallback-thumbnail.gif';
        return html`
            <div class="npp-product-card" data-code="${escapeHtml(code)}">
                <div class="npp-product-img" style="background-image:url('${escapeHtml(img)}');"></div>
                <h6>${escapeHtml(name)}</h6>
                <div class="npp-product-price">${formatNumber(rateBox)}đ /thùng (${quycach} hộp)</div>
                <div class="npp-qty-control">
                    <button class="npp-qty-btn" data-action="dec" type="button">−</button>
                    <input class="npp-qty-input" type="text" inputmode="none" readonly size="1" value="${qty}">
                    <button class="npp-qty-btn" data-action="inc" type="button">+</button>
                </div>
            </div>`;
    }).join('');
    updateSummary();
}

function drawTabs(tabs) {
    const bar = containerEl.querySelector('.npp-dh-tabs');
    bar.innerHTML = tabs.map((key) => html`
        <button class="npp-dh-tab ${key === activeTab ? 'npp-active' : ''}" data-tab="${key}" type="button">
            ${ITEM_GROUPS[key].icon} ${ITEM_GROUPS[key].label}
        </button>`).join('');
    bar.querySelectorAll('.npp-dh-tab').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
}

function switchTab(key) {
    activeTab = key;
    containerEl.querySelectorAll('.npp-dh-tab').forEach((b) => b.classList.toggle('npp-active', b.dataset.tab === key));
    loadGroup(key);
}

// Ghi số lượng từ bàn phím số. Tìm lại ô theo mã: lưới có thể vừa được vẽ lại (Làm mới) trong lúc đang bấm số.
function setQty(code, n) {
    QTY[code] = n;
    const card = [...containerEl.querySelectorAll('.npp-product-card')].find((c) => c.dataset.code === code);
    if (card) card.querySelector('.npp-qty-input').value = n;
    updateSummary();
}

function filterCards(term) {
    filterTerm = term;
    term = term.toLowerCase().trim();
    containerEl.querySelectorAll('.npp-product-card').forEach((card) => {
        card.style.display = card.textContent.toLowerCase().includes(term) ? '' : 'none';
    });
}

function calcTotals() {
    let qty = 0, amount = 0, volume = 0;
    for (const [code, q] of Object.entries(QTY)) {
        if (!q) continue;
        const item = itemsCache[code];
        if (!item) continue;
        const price = pricesCache[code] || 0;   // SP 0đ vẫn đặt được — giá cuối do server áp theo bảng giá/KM
        const quycach = parseInt(item[ITEM_FIELDS.quycach], 10) || 1;
        qty += q;
        amount += q * price * quycach;
        volume += (parseFloat(item[ITEM_FIELDS.the_tich]) || 0) * quycach * q / 1_000_000;
    }
    return { qty, amount, volume };
}

function updateSummary() {
    const sum = containerEl.querySelector('#npp-dh-summary');
    if (!sum) return;
    const { qty, amount, volume } = calcTotals();
    if (qty <= 0) { sum.hidden = true; return; }
    sum.hidden = false;
    sum.innerHTML = html`<strong>${qty}</strong> thùng · <strong>${formatNumber(amount)}đ</strong> · <strong>${volume.toFixed(2)} m³</strong>`;
}

function buildRows() {
    const rows = [];
    for (const [code, q] of Object.entries(QTY)) {
        if (!q) continue;
        const item = itemsCache[code];
        if (!item) continue;
        const price = pricesCache[code] || 0;   // SP 0đ vẫn đặt được — giá cuối do server áp theo bảng giá/KM
        const quycach = parseInt(item[ITEM_FIELDS.quycach], 10) || 1;
        rows.push({ code, name: cleanItemName(item.item_name), qty: q, rate: price * quycach, amount: q * price * quycach });
    }
    return rows;
}

// ─── Bước 2: review đơn — sửa số lượng ngay, tổng tiền cập nhật realtime ───
function openOrderReview() {
    if (calcTotals().qty === 0) return showToast('Chọn ít nhất 1 sản phẩm', 'warning');
    const rows = buildRows();
    const t = calcTotals();

    const body = html`
        <table class="npp-table" id="npp-review-table">
            <thead><tr>
                <th>Sản phẩm</th>
                <th class="npp-text-center">SL thùng</th>
                <th class="npp-text-end">Giá/thùng</th>
                <th class="npp-text-end">Tiền</th>
            </tr></thead>
            <tbody>
                ${rows.map((r) => html`<tr data-code="${escapeHtml(r.code)}" data-rate="${r.rate}">
                    <td data-label="Sản phẩm">${escapeHtml(r.name)}</td>
                    <td data-label="SL thùng" class="npp-text-center">
                        <div class="npp-qty-control">
                            <button class="npp-qty-btn" data-act="dec" type="button">−</button>
                            <input class="npp-qty-input npp-review-qty" type="text" inputmode="none" readonly size="1" value="${r.qty}">
                            <button class="npp-qty-btn" data-act="inc" type="button">+</button>
                        </div>
                    </td>
                    <td data-label="Giá/thùng" class="npp-text-end">${formatNumber(r.rate)}đ</td>
                    <td data-label="Tiền" class="npp-text-end npp-review-amt">${formatNumber(r.amount)}đ</td>
                </tr>`).join('')}
            </tbody>
        </table>
        <div class="npp-card npp-mt-3 npp-flex npp-justify-between">
            <span>Tổng (giá niêm yết):</span>
            <strong id="npp-review-total">${t.qty} thùng · ${formatNumber(t.amount)}đ · ${t.volume.toFixed(2)} m³</strong>
        </div>
        <div class="npp-mt-3">
            <label for="npp-dh-note" class="npp-text-sm npp-font-bold">Ghi chú (tuỳ chọn)</label>
            <textarea id="npp-dh-note" class="npp-textarea npp-mt-2" rows="2"
                      placeholder="VD: Giao trước 9h sáng, ưu tiên hàng Tết..."></textarea>
        </div>
        <p class="npp-text-sm npp-text-muted npp-mt-2 npp-text-center">
            * Giá cuối sẽ tự động áp khuyến mãi còn hiệu lực
        </p>
    `;
    const footer = html`<button class="npp-btn-primary" id="npp-dh-confirm" type="button">
        <i class="fas fa-check"></i> ${editingOrder ? 'Cập nhật đơn' : 'Gửi đơn hàng'}
    </button>`;
    showModal({ title: editingOrder ? `Cập nhật đơn ${escapeHtml(editingOrder)}` : 'Xác nhận đơn hàng', body, footer });

    const noteEl = document.getElementById('npp-dh-note');
    if (noteEl && editNote) noteEl.value = editNote;

    // Sửa SL ngay trong bảng review → cập nhật QTY + tổng tiền theo thời gian thực.
    const table = document.getElementById('npp-review-table');
    table.addEventListener('click', (e) => {
        const btn = e.target.closest('.npp-qty-btn');
        if (!btn) return;
        const input = btn.parentElement.querySelector('.npp-review-qty');
        let v = parseInt(input.value, 10) || 0;
        v = btn.dataset.act === 'inc' ? Math.min(999, v + 1) : Math.max(0, v - 1);
        input.value = v;
        recomputeReview();
    });
    table.addEventListener('input', (e) => {
        if (!e.target.classList.contains('npp-review-qty')) return;
        const raw = e.target.value;
        if (raw === '') { recomputeReview(); return; }   // đang gõ dở — giữ ô trống
        const v = Math.min(999, Math.max(0, parseInt(raw, 10) || 0));
        if (String(v) !== raw) e.target.value = v;
        recomputeReview();
    });
    // Chạm vào ô SL trong bảng review → mở bàn phím số riêng.
    table.addEventListener('click', (e) => {
        const input = e.target.closest('.npp-review-qty');
        if (!input) return;
        const tr = input.closest('tr');
        const code = tr.dataset.code;
        const rate = parseFloat(tr.dataset.rate) || 0;
        input.blur();
        openNumpad({
            title: cleanItemName((itemsCache[code] || {}).item_name || code),
            subtitle: rate ? `${formatNumber(rate)}đ / thùng` : '',
            value: parseInt(input.value, 10) || 0,
            onChange: (n) => { input.value = n; recomputeReview(); },
            onDone: (n) => { input.value = n; recomputeReview(); },
        });
    });

    document.getElementById('npp-dh-confirm').addEventListener('click', () => {
        const finalRows = buildRows();
        if (finalRows.length === 0) return showToast('Chọn ít nhất 1 sản phẩm', 'warning');
        submitOrder(finalRows);
    });
}

function recomputeReview() {
    const table = document.getElementById('npp-review-table');
    if (!table) return;
    table.querySelectorAll('tbody tr').forEach((tr) => {
        const code = tr.dataset.code;
        const rate = parseFloat(tr.dataset.rate) || 0;
        const q = parseInt(tr.querySelector('.npp-review-qty').value, 10) || 0;
        QTY[code] = q;
        tr.querySelector('.npp-review-amt').textContent = formatNumber(q * rate) + 'đ';
    });
    const t = calcTotals();
    const totalEl = document.getElementById('npp-review-total');
    if (totalEl) totalEl.textContent = `${t.qty} thùng · ${formatNumber(t.amount)}đ · ${t.volume.toFixed(2)} m³`;
    updateSummary();
}

// ─── Bước 3: gửi đơn → modal thành công (Zalo / quản lý / sửa / xóa) ──────
async function submitOrder(rows) {
    const isEdit = !!editingOrder;
    showLoading(isEdit ? 'Đang cập nhật đơn...' : 'Đang tạo đơn...');
    try {
        const noteEl = document.getElementById('npp-dh-note');
        const note = noteEl ? noteEl.value.trim() : '';
        const totals = calcTotals();   // chốt tổng TRƯỚC khi xoá giỏ
        const payload = rows.map((r) => ({ item_code: r.code, cases: r.qty }));
        const inv = isEdit
            ? await api.call('npp.api.orders.update_order', { invoice: editingOrder, items: JSON.stringify(payload), note })
            : await api.call('npp.api.orders.create_order', { items: JSON.stringify(payload), note });

        const wasEdit = isEdit;
        editingOrder = null;
        editNote = '';
        Object.keys(QTY).forEach((k) => delete QTY[k]);   // clear cart
        updateSummary();
        showToast(wasEdit ? `Đã cập nhật đơn ${inv.name}` : `Đã tạo đơn ${inv.name}`, 'success');
        showSuccessModal(inv.name, rows, totals);
    } catch (err) {
        showToast('Lỗi: ' + (err.message || (isEdit ? 'Không cập nhật được đơn' : 'Không tạo được đơn')), 'error');
    } finally {
        hideLoading();   // LUÔN tắt spinner
    }
}

function showSuccessModal(name, rows, totals) {
    const msg = buildZaloMessage(name, rows, totals);
    const body = html`
        <pre class="npp-zalo-msg" style="white-space:pre-wrap;font-family:monospace;background:var(--npp-surface-2);border:1px solid var(--npp-border);padding:12px;border-radius:10px;max-height:280px;overflow:auto;font-size:.82rem;line-height:1.5;">${escapeHtml(msg)}</pre>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px;">
            <button class="npp-btn-primary" id="npp-su-zalo" type="button"><i class="fab fa-whatsapp"></i> Sao chép &amp; gửi Zalo</button>
            <button class="npp-btn-primary" id="npp-su-manage" type="button"><i class="fas fa-list"></i> Quản lý đơn</button>
            <button class="npp-btn-primary" id="npp-su-edit" type="button"><i class="fas fa-pen"></i> Sửa đơn</button>
            <button class="npp-btn-danger" id="npp-su-delete" type="button"><i class="fas fa-trash"></i> Xóa đơn</button>
        </div>
    `;
    showModal({ title: '✅ Đặt hàng thành công', body });
    document.getElementById('npp-su-zalo').addEventListener('click', () => copyZalo(msg));
    document.getElementById('npp-su-manage').addEventListener('click', () => { closeModal(); location.hash = '#/don-hang'; });
    document.getElementById('npp-su-edit').addEventListener('click', () => { closeModal(); location.hash = '#/dat-hang?edit=' + encodeURIComponent(name); });
    document.getElementById('npp-su-delete').addEventListener('click', () => deleteAndClose(name));
}

function categoryLabelOf(code) {
    for (const g of Object.values(ITEM_GROUPS)) {
        if ((g.items || []).includes(code)) return (g.item_group_name || g.label || 'Khác');
    }
    // Mã đã bỏ khỏi tab nhưng còn trong đơn nháp cũ → theo nhóm hàng trên ERP
    return (itemsCache[code] && itemsCache[code].item_group) || 'Khác';
}

function buildZaloMessage(name, rows, totals) {
    const today = new Date().toLocaleDateString('vi-VN');
    const ctx = window.NPP_CONTEXT || {};
    const dist = ctx.customerName || ctx.customer || '';
    const groups = {};
    let counter = 1;
    rows.forEach((r) => {
        if (!r.qty) return;
        const label = categoryLabelOf(r.code).toUpperCase();
        (groups[label] = groups[label] || []).push(`${counter++}. ${r.name}: ${r.qty} thùng`);
    });
    let msg = `📦 ĐƠN ĐẶT HÀNG\nNgày: ${today}\nNhà Phân Phối: ${dist}\n-----------------------------------`;
    for (const [label, lines] of Object.entries(groups)) {
        msg += `\n${label}:\n${lines.join('\n')}\n-----------------------------------`;
    }
    msg += `\nTỔNG THÙNG: ${totals.qty} thùng\nTHỂ TÍCH: ${totals.volume.toFixed(2)} m³\nTỔNG TIỀN: ${formatNumber(totals.amount)} VNĐ\n\nĐơn hàng: ${name}`;
    return msg;
}

function copyZalo(msg) {
    const done = () => {
        showToast('Đã sao chép — mở Zalo...', 'success');
        if (ZALO_PHONE) window.open(`https://zalo.me/${ZALO_PHONE}`, '_blank');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(msg).then(done).catch(() => showToast('Lỗi sao chép', 'error'));
    } else {
        const ta = document.createElement('textarea');
        ta.value = msg;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); done(); }
        catch { showToast('Lỗi sao chép', 'error'); }
        finally { document.body.removeChild(ta); }
    }
}

async function deleteAndClose(name) {
    if (!confirm(`Xóa đơn ${name}?`)) return;
    showLoading('Đang xóa đơn...');
    const live = modalRun();
    try {
        await api.remove('Sales Invoice', name);
        if (live()) { closeModal(); location.hash = '#/don-hang'; }   // đã bấm Lùi trong lúc đợi thì đứng yên ở đó
        showToast('Đã xóa đơn', 'success');
    } catch (err) {
        showToast('Lỗi xóa: ' + (err.message || ''), 'error');
    } finally {
        hideLoading();
    }
}
