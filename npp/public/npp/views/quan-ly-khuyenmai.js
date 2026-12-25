import { html, loadInto, allParts } from '../lib/dom.js';
import { formatNumber, formatVNDShort, formatDate, escapeHtml, debounce } from '../lib/format.js';
import * as api from '../lib/api.js';
import { banner } from '../components/banner.js';
import { showModal, closeModal, modalRun } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { renderPointsMap } from '../components/map.js';
import { galleryHtml } from '../components/lightbox.js';   // bấm ảnh → xem to (delegated) + lưới nhiều ảnh
import { paged, keepPages } from '../components/data-table.js';
import {
    payoutSectionHtml, bindPayoutSection, payoutKpiHtml, progressTableHtml, payoutListTable,
    payStatusOptions, payOwnerOptions, payOwnerValid, filterPayRows, payErrText, PAY_STATUS,
} from '../components/payout.js';   // trả thưởng 2 lần (salep doc/09)
import { downloadXlsx, fileStamp } from '../components/xlsx.js';   // xuất Excel (salep doc/10)

// Quản lý khuyến mại cấp KÊNH — duyệt tham gia, chương trình, điểm bán, nhân viên (toàn NPP).
// Dữ liệu app salep qua npp.api.promo_admin.* (gate quản lý).
// Sub-tab 💰 Trả thưởng: tiến độ trả thưởng 2 lần mọi NPP (kế toán ghi được) → salep.api.payout (doc/09).
// Xuất Excel (salep doc/10 §3 "/ql-km"): nút "⬇️ Xuất Excel" ở MỌI sub-tab (+ chi tiết 1 chương trình) → file .xlsx
// dựng NGAY trên trình duyệt (components/xlsx.js) từ đúng dữ liệu tab đã tải; nhóm theo NPP trải phẳng thành cột NPP.

function nav(active) {
    const items = [['#/quan-ly', 'ov', '📊 Tổng quan'], ['#/ql-sp', 'sp', '📦 Sản phẩm'], ['#/ql-npp', 'npp', '🔍 Chi tiết NPP'],
                   ['#/ql-target', 'tg', '🎯 Mục tiêu'], ['#/ql-alert', 'al', '🔔 Cần xử lý'], ['#/ql-debt', 'db', '💰 Công nợ'],
                   ['#/ql-tet', 'tet', '🧧 Tết'], ['#/ql-ds', 'ds', '📅 DS tháng'], ['#/ql-km', 'km', '🎁 Khuyến mại'], ['#/ql-bot', 'bot', '🥣 Hàng bột'], ['#/ql-tk', 'tk', '🔑 Tài khoản'], ['#/ql-ht', 'ht', '🛍️ Ẩn/hiện SP'], ['#/ql-ld', 'ld', '🧾 Làm đơn']];
    return `<div class="npp-ql-nav">${items.map(([h, k, l]) =>
        `<a href="${h}" class="${k === active ? 'npp-active' : ''}">${l}</a>`).join('')}</div>`;
}

const STATUS_BADGE = { 'Nháp': 'muted', 'Đang chạy': 'success', 'Kết thúc': 'primary' };
const WF_BADGE = { 'Nháp': 'muted', 'Chờ duyệt': 'warning', 'Đã duyệt': 'success', 'Từ chối': 'danger' };
let _pgStaff = [];   // by_staff của chương trình đang mở (để mở modal điểm bán theo NV)
let _photoMonth = null;   // 'YYYY-MM' đang xem ở tab Ảnh theo tháng (null = tháng này)
let _tab = 'cd';          // sub-tab đang mở — sau khi ghi/xoá trả thưởng chỉ tải lại khi đang ở tab Trả thưởng
const PAGE = 20;          // dòng/trang cho danh sách dài
const SALEP_OLD = 'Cần cập nhật app salep';
const APPROVED = 'Đã duyệt';
const REJECTED = 'Từ chối';
const PAY_ROWS_LIMIT = 5000;   // payout_progress trả tối đa 5000 lượt (khớp salep payout.progress)
const REJECTED_LIMIT = 500;    // rejected_participations trả tối đa 500 lượt (khớp promo_admin limit_page_length)
const XL_ALL = 'ToanKenh';     // phạm vi tên file Excel khi không lọc NPP (salep doc/10 §2)
const PAY_EP = {               // endpoint trả thưởng phía quản lý kênh (components/payout.js nhận làm tham số)
    get: 'npp.api.promo_admin.participation_payouts',
    record: 'npp.api.promo_admin.record_payout',
    remove: 'npp.api.promo_admin.delete_payout',
};
let _pay = null;          // payout_progress đang xem {totals, programs, rows}
let _payProg = '';        // lọc chương trình ('' = tất cả) — server-side
let _payNpp = '';         // lọc NPP (customer, '' = mọi NPP) — server-side
let _payPrograms = [];    // option chương trình (lấy từ lần tải KHÔNG lọc chương trình)
let _payNpps = [];        // option NPP [{v, label, n}] dựng từ rows (lần tải KHÔNG lọc NPP)
let _payf = { status: '', owner: '', q: '' };   // lọc danh sách (client-side)
let _boxSeq = 0;          // mục Trả thưởng trong modal lượt: bỏ kết quả nếu modal đã đổi

// Điều hướng giữa các modal lồng nhau: mỗi hàm mở modal nhận thêm `back` — một
// hàm mở LẠI màn trước. Có back → hiện "← Quay lại"; không có (mở từ trang) →
// "← Quay lại danh sách" = đóng modal, trả về đúng danh sách đang đứng.
function backBar(back) {
    return `<div style="margin:-4px 0 8px;"><a href="javascript:void(0)" id="km-mback" class="npp-link">← ${back ? 'Quay lại' : 'Quay lại danh sách'}</a></div>`;
}
function bindBack(back) {
    const b = document.getElementById('km-mback');
    if (b) b.addEventListener('click', () => (back ? back() : closeModal()));
}

function ymOffset(k) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function errBox(msg) {
    const m = String(msg || '');
    const hint = m.includes(SALEP_OLD) ? escapeHtml(m.slice(m.indexOf(SALEP_OLD)).split(/["\n]/)[0])   // npp mới + salep cũ
        : /salep|module Khuyến/i.test(m) ? 'Site chưa cài module Khuyến mại (salep).'
        : (/Permission|quyền|403|forbidden/i.test(m) ? 'Tài khoản chưa đủ quyền (cần quản lý kênh / Channel Manager).' : escapeHtml(m));
    return `<div class="npp-empty"><div class="npp-empty-icon">🎁</div><div class="npp-empty-title">Chưa tải được dữ liệu</div><div class="npp-text-sm npp-text-muted">${hint}</div></div>`;
}

export async function render({ container }) {
    container.innerHTML = html`
        ${banner({ title: 'Quản lý khuyến mại', subtitle: 'Toàn kênh — duyệt, chương trình, điểm bán, nhân viên' })}
        ${nav('km')}
        <div class="npp-ql-nav" id="km-subtabs">
            <a href="javascript:void(0)" data-t="cd" class="npp-active">🔔 Cần duyệt</a>
            <a href="javascript:void(0)" data-t="ct">🎯 Chương trình</a>
            <a href="javascript:void(0)" data-t="tt">💰 Trả thưởng</a>
            <a href="javascript:void(0)" data-t="anh">📸 Ảnh theo tháng</a>
            <a href="javascript:void(0)" data-t="tc">❌ Từ chối</a>
            <a href="javascript:void(0)" data-t="db">🏪 Điểm bán</a>
            <a href="javascript:void(0)" data-t="nv">👥 Nhân viên</a>
        </div>
        <div id="km-content"><div class="npp-skeleton" style="height:300px;"></div></div>
    `;
    document.querySelectorAll('#km-subtabs a').forEach((a) => a.addEventListener('click', () => switchTab(a.dataset.t)));
    return switchTab('cd');
}

function switchTab(t) {
    _tab = t;
    document.querySelectorAll('#km-subtabs a').forEach((a) => a.classList.toggle('npp-active', a.dataset.t === t));
    return loadTab(t);
}

let _reload = null;       // nạp lại ĐÚNG thứ đang hiện ở #km-content (1 sub-tab, hoặc 1 chương trình đang mở)

/** Nút Làm mới: tab / chương trình đang mở, bộ lọc, trang đang xem, nhóm NPP đang xổ giữ nguyên. */
export const refresh = () => _reload();

const TAB_LOAD = {        // sub-tab → [hỏi máy chủ, vẽ]
    cd:  [() => api.call('npp.api.promo_admin.pending_participations'), renderPending],
    ct:  [() => api.call('npp.api.promo_admin.programs'), renderPrograms],
    tt:  [() => api.call('npp.api.promo_admin.payout_progress', { program: _payProg || undefined, customer: _payNpp || undefined }), renderPayout],
    anh: [() => api.call('npp.api.promo_admin.photo_refresh', { month: _photoMonth }), renderPhoto],
    tc:  [() => api.call('npp.api.promo_admin.rejected_participations'), renderRejected],
    db:  [() => api.call('npp.api.promo_admin.points_by_npp'), renderPoints],
    nv:  [() => api.call('npp.api.promo_admin.staff_by_npp'), renderStaff],
};
function loadTab(t, keep = false) {
    _reload = () => loadTab(t, true);
    const [get, draw] = TAB_LOAD[t];
    return loadContent({ keep, get, draw });
}

// Mọi lượt nạp vào #km-content đi qua đây → lượt cũ (đã sang tab / bộ lọc / chương trình khác) về muộn thì bỏ.
// draw() trả Promise nếu còn phần phụ tải tiếp.
async function loadContent({ keep, get, draw }) {
    const c = document.getElementById('km-content');
    if (c && !keep) c.innerHTML = '<div class="npp-skeleton" style="height:300px;"></div>';
    let more = null;
    const main = await loadInto(c, {
        keep, get,
        draw: (d) => { if (keep) keepPlace(c, () => { more = draw(d); }); else more = draw(d); },
        fail: (err) => { c.innerHTML = errBox(err && err.message); },
    });
    return main ? allParts([main, more]) : main;
}

// Làm mới: danh sách dài vẫn ở trang đang xem, nhóm NPP đang xổ vẫn xổ (khớp theo tên — thứ tự nhóm có thể đổi).
function keepPlace(c, draw) {
    const name = (h) => h.querySelector('h3').textContent.replace(/^[▸▾]\s*/, '');
    const heads = () => [...c.querySelectorAll('.km-grp-head')];
    const open = new Set(heads().filter((h) => !h.nextElementSibling.hidden).map(name));
    keepPages(c, draw);
    heads().forEach((h) => { if (open.has(name(h))) h.click(); });
}

// ─── Cần duyệt ────────────────────────────────────────────────────────────
function renderPending(rows) {
    const c = document.getElementById('km-content');
    if (!rows.length) {
        c.innerHTML = '<div class="npp-empty" id="km-empty"><div class="npp-empty-icon">✅</div><div class="npp-empty-title">Không có điểm bán nào cần duyệt</div><div class="npp-text-sm npp-text-muted">Tất cả lượt tham gia đã được duyệt/từ chối — hoặc chưa có lượt nào.</div></div>';
        // Chẩn đoán: hiển thị tổng lượt + phân bố trạng thái để biết vì sao rỗng.
        const el = document.getElementById('km-empty');
        return api.call('npp.api.promo_admin.state_summary').then((s) => {
            if (!el.isConnected || !s) return;
            const parts = Object.entries(s.by_state || {}).map(([k, v]) => `${escapeHtml(k)}: ${formatNumber(v)}`).join(' · ');
            el.insertAdjacentHTML('beforeend',
                `<div class="npp-text-sm npp-text-muted npp-mt-2">Tổng ${formatNumber(s.total)} lượt tham gia${parts ? ` (${parts})` : ''} · ${formatNumber(s.points)} điểm bán · ${formatNumber(s.programs)} chương trình</div>`);
        }).catch(() => {});
    }
    c.innerHTML = `<div class="npp-card"><div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:6px;">
            <h3 class="npp-font-bold">Điểm bán cần duyệt (${rows.length})</h3>${xlBtn('km-xl-cd', 'danh sách cần duyệt')}</div>
        <div style="overflow-x:auto;"><table class="npp-table npp-mt-2">
            <thead><tr><th>Điểm bán</th><th>NPP</th><th>Chương trình</th><th>Nhân viên</th><th>Trạng thái</th><th>Ngày</th></tr></thead>
            <tbody>${rows.map((r) => `<tr class="km-prow" data-n="${escapeHtml(r.name)}" style="cursor:pointer;">
                <td data-label="Điểm bán"><strong>${escapeHtml(r.point_name)}</strong></td>
                <td data-label="NPP">${escapeHtml(r.npp || '—')}</td>
                <td data-label="Chương trình" class="npp-text-sm">${escapeHtml(r.program_name)}</td>
                <td data-label="Nhân viên" class="npp-text-sm">${escapeHtml(r.staff || '—')}</td>
                <td data-label="Trạng thái"><span class="npp-badge npp-badge-${WF_BADGE[r.workflow_state] || 'muted'}">${escapeHtml(r.workflow_state || '—')}</span></td>
                <td data-label="Ngày" class="npp-text-sm">${r.modified ? formatDate(r.modified) : ''}</td>
            </tr>`).join('')}</tbody></table></div>
        <p class="npp-text-sm npp-text-muted npp-mt-2">Bấm 1 dòng để xem chi tiết + ảnh và Duyệt / Từ chối.</p></div>`;
    c.querySelectorAll('.km-prow').forEach((tr) => tr.addEventListener('click', () => participationModal(tr.dataset.n)));
    bindXl('km-xl-cd', () => ({ base: 'CanDuyet', sheets: [{ name: 'Cần duyệt', columns: partColumns(false), rows }] }));
}

async function participationModal(name, back) {
    showModal({ title: 'Đang tải…', body: '<div class="npp-skeleton" style="height:240px;"></div>' });
    const live = modalRun();
    let d;
    try {
        d = await api.call('npp.api.promo_admin.participation_detail', { name });
        if (!live()) return;             // đã đóng / mở hộp khác trong lúc tải
        const p = d.participation || {}, pt = d.point || {}, pg = d.program || {};
        const pending = !['Đã duyệt', 'Từ chối'].includes(p.workflow_state);  // chưa quyết định → cho Duyệt/Từ chối
        const rejected = p.workflow_state === 'Từ chối';                       // đã từ chối → cho Duyệt lại
        const approved = p.workflow_state === APPROVED;                         // đã duyệt → mục Trả thưởng
        const imgs = galleryHtml(d.image_groups);
        const tok = String(++_boxSeq);
        showModal({
            title: '🏪 ' + escapeHtml(pt.point_name || p.display_point || ''),
            body: html`
                ${backBar(back)}
                <div class="npp-card" style="margin-top:0;">
                    <div class="npp-flex npp-justify-between"><span class="npp-text-muted">Chương trình</span><strong style="text-align:right;">${escapeHtml(pg.program_name || '')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">NPP</span><strong>${escapeHtml(d.npp || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Nhân viên</span><strong>${escapeHtml(d.staff || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Địa chỉ</span><strong style="text-align:right;">${escapeHtml(pt.address_line || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Điện thoại</span><strong>${escapeHtml(pt.phone || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Trạng thái</span><span class="npp-badge npp-badge-${WF_BADGE[p.workflow_state] || 'muted'}">${escapeHtml(p.workflow_state || '')}</span></div>
                    ${(p.latitude && p.longitude) ? `<div class="npp-mt-2"><a href="https://www.google.com/maps?q=${p.latitude},${p.longitude}" target="_blank" rel="noopener" class="npp-link">📍 Mở bản đồ</a></div>` : ''}
                    ${p.reject_reason ? `<div class="npp-mt-2 npp-text-sm" style="color:var(--npp-danger);">Lý do từ chối: ${escapeHtml(p.reject_reason)}</div>` : ''}
                </div>
                <h4 class="npp-font-bold npp-mt-3">Hình ảnh</h4>
                <div class="npp-mt-2">${imgs}</div>
                ${pending ? html`<div class="npp-flex" style="gap:8px;margin-top:12px;">
                    <button id="pa-approve" type="button" class="npp-btn-primary" style="flex:1;padding:10px;">✓ Duyệt</button>
                    <button id="pa-reject" type="button" class="npp-cn-btn" style="flex:1;padding:10px;color:var(--npp-danger);">✕ Từ chối</button>
                </div>` : ''}
                ${rejected ? html`<div class="npp-flex" style="gap:8px;margin-top:12px;">
                    <button id="pa-reapprove" type="button" class="npp-btn-primary" style="flex:1;padding:10px;">✓ Duyệt lại</button>
                </div>` : ''}
                ${approved ? `<div id="km-paybox" class="npp-mt-3" data-tok="${tok}"><div class="npp-skeleton" style="height:120px;"></div></div>` : ''}
                ${p.display_point ? `<div class="npp-mt-2"><a href="javascript:void(0)" id="pa-point" class="npp-link">🏪 Xem chi tiết điểm bán →</a></div>` : ''}`,
        });
        if (pending) {
            document.getElementById('pa-approve').addEventListener('click', () => approveP(name));
            document.getElementById('pa-reject').addEventListener('click', () => rejectP(name));
        }
        if (rejected) document.getElementById('pa-reapprove').addEventListener('click', () => approveP(name));
        bindBack(back);
        const pl = document.getElementById('pa-point');
        // Giữ nguyên chuỗi back: từ chi tiết điểm bán quay lại ĐÚNG modal này.
        if (pl) pl.addEventListener('click', () => pointDetailModal(p.display_point, () => participationModal(name, back)));
        if (approved) loadPayBox(name, tok, pt.point_name || p.display_point || name, () => participationModal(name, back));
    } catch (err) {
        if (!d && !live()) return;       // hỏng sau khi đã đóng hộp
        showModal({ title: '⚠️ Lỗi', body: errBox(err && err.message) });
    }
}

async function approveP(name) {
    const live = modalRun();
    try {
        await api.call('npp.api.promo_admin.approve_participation', { name });
        decided('Đã duyệt', live);
    } catch (err) { showToast('Lỗi: ' + ((err && err.message) || ''), 'error'); }
}

async function rejectP(name) {
    const reason = window.prompt('Lý do từ chối:');
    if (reason === null) return;
    if (!reason.trim()) return showToast('Cần nhập lý do từ chối', 'warning');
    const live = modalRun();
    try {
        await api.call('npp.api.promo_admin.reject_participation', { name, reason });
        decided('Đã từ chối', live);
    } catch (err) { showToast('Lỗi: ' + ((err && err.message) || ''), 'error'); }
}

// Duyệt / từ chối xong → nạp lại ĐÚNG thứ đang xem (sub-tab, hoặc chương trình đang mở), nhóm đang xổ giữ
// nguyên. Lượt nạp lại hỏng thì báo riêng: việc duyệt đã xong rồi. live: xem modalRun().
function decided(msg, live) {
    if (live()) closeModal();         // đã mở hộp khác trong lúc đợi thì để yên hộp đó
    showToast(msg, 'success');
    _reload().catch((err) => showToast('Chưa tải lại được danh sách: ' + ((err && err.message) || ''), 'error'));
}

// ─── Chương trình ─────────────────────────────────────────────────────────
function renderPrograms(rows) {
    const c = document.getElementById('km-content');
    if (!rows.length) {
        c.innerHTML = '<div class="npp-empty"><div class="npp-empty-icon">📭</div><div class="npp-empty-title">Chưa có chương trình</div></div>';
        return;
    }
    c.innerHTML = `<div class="npp-card"><div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:6px;">
            <h3 class="npp-font-bold">Chương trình (${rows.length})</h3>${xlBtn('km-xl-ct', 'danh sách chương trình')}</div>
        <div style="overflow-x:auto;"><table class="npp-table npp-mt-2">
            <thead><tr><th>Chương trình</th><th>Trạng thái</th><th class="npp-text-end">Tham gia</th><th class="npp-text-end">Chờ duyệt</th><th class="npp-text-end">Đã duyệt</th><th class="npp-text-end">NPP</th></tr></thead>
            <tbody>${rows.map((r) => `<tr class="km-progrow" data-p="${escapeHtml(r.program)}" style="cursor:pointer;">
                <td data-label="Chương trình"><strong>${escapeHtml(r.program_name)}</strong></td>
                <td data-label="Trạng thái"><span class="npp-badge npp-badge-${STATUS_BADGE[r.status] || 'muted'}">${escapeHtml(r.status || '—')}</span></td>
                <td data-label="Tham gia" class="npp-text-end">${formatNumber(r.participations)}</td>
                <td data-label="Chờ duyệt" class="npp-text-end">${r.pending ? `<strong style="color:var(--npp-warning);">${formatNumber(r.pending)}</strong>` : '0'}</td>
                <td data-label="Đã duyệt" class="npp-text-end"><strong style="color:var(--npp-success);">${formatNumber(r.approved)}</strong></td>
                <td data-label="NPP" class="npp-text-end">${formatNumber(r.npp_count)}</td>
            </tr>`).join('')}</tbody></table></div>
        <p class="npp-text-sm npp-text-muted npp-mt-2">Bấm 1 chương trình để xem chi tiết theo NPP / nhân viên, độ phủ, độ mở.</p></div>`;
    c.querySelectorAll('.km-progrow').forEach((tr) => tr.addEventListener('click', () => programDetail(tr.dataset.p)));
    bindXl('km-xl-ct', () => ({ base: 'ChuongTrinh', sheets: [{ name: 'Chương trình', columns: programColumns(true), rows }] }));
}

function programDetail(program, keep = false) {
    _reload = () => programDetail(program, true);
    return loadContent({
        keep,
        get: () => api.call('npp.api.promo_admin.program_detail', { program }),
        draw: (d) => drawProgram(program, d),
    });
}

function drawProgram(program, d) {
    const c = document.getElementById('km-content');
    const pg = d.program || {}, cov = d.coverage || {}, t = d.totals || {};
    const pgPts = (d.points || []).map((p) => ({
        lat: p.latitude, lng: p.longitude, color: p.approved ? '#10b981' : '#f59e0b',
        html: `<strong>${escapeHtml(p.name || '')}</strong><br><span style="color:#64748b;">${escapeHtml(p.npp || '')}</span>`
            + `${p.address_line ? `<br>${escapeHtml(p.address_line)}` : ''}<br>${p.approved ? '🟢 Đã duyệt' : '🟠 Chờ duyệt'}`,
    }));
    const pgWithGps = pgPts.filter((p) => p.lat && p.lng).length;
    _pgStaff = d.by_staff || [];
    const partGroups = d.participants_by_npp || [];
    const partsHtml = partGroups.length
        ? `<div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap npp-mt-3" style="gap:6px;">
               <h3 class="npp-font-bold">Điểm bán tham gia (${formatNumber(t.participations || 0)}) — theo NPP</h3>${xlBtn('km-xl-pg', 'danh sách tham gia chương trình')}</div>
           <p class="npp-text-sm npp-text-muted">Bấm NPP để xổ danh sách; bấm 1 điểm để xem chi tiết + ảnh chương trình.</p>`
          + partGroups.map((g, gi) => groupCard('pg' + gi, escapeHtml(g.customer_name), `${g.approved}/${g.items.length} đã duyệt`,
              `<div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Điểm bán</th><th>Nhân viên</th><th class="npp-text-center">Trạng thái</th><th>Ngày</th></tr></thead>
                  <tbody>${g.items.map((x) => `<tr class="km-prow" data-n="${escapeHtml(x.name)}" style="cursor:pointer;"><td data-label="Điểm bán"><strong>${escapeHtml(x.point_name)}</strong></td><td data-label="Nhân viên" class="npp-text-sm">${escapeHtml(x.staff || '—')}</td><td data-label="Trạng thái" class="npp-text-center"><span class="npp-badge npp-badge-${WF_BADGE[x.workflow_state] || 'muted'}">${escapeHtml(x.workflow_state || '—')}</span></td><td data-label="Ngày" class="npp-text-sm">${x.date ? formatDate(x.date) : ''}</td></tr>`).join('')}</tbody></table></div>`)).join('')
        : '';
    c.innerHTML = html`
        <a href="javascript:void(0)" id="km-back" class="npp-link">← Quay lại danh sách chương trình</a>
        <div class="npp-card npp-mt-2">
            <div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:6px;">
                <h3 class="npp-font-bold">${escapeHtml(pg.program_name || '')}</h3>
                <span class="npp-badge npp-badge-${STATUS_BADGE[pg.status] || 'muted'}">${escapeHtml(pg.status || '')}</span>
            </div>
            <div class="npp-text-sm npp-text-muted npp-mt-1">${pg.start_date ? formatDate(pg.start_date) : ''}${pg.end_date ? ' → ' + formatDate(pg.end_date) : ''}${pg.budget ? ' · NS ' + formatVNDShort(pg.budget) : ''}${pg.reward_per_point ? ' · ' + formatNumber(pg.reward_per_point) + 'đ/điểm' : ''}</div>
        </div>
        <div class="npp-kpi-grid npp-mt-3">
            <div class="npp-kpi-card"><div class="npp-kpi-label">Chờ duyệt</div><div class="npp-kpi-value warning">${formatNumber(t.pending || 0)}</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Đã duyệt</div><div class="npp-kpi-value">${formatNumber(t.approved || 0)}</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Độ phủ</div><div class="npp-kpi-value">${(cov.pct || 0).toFixed(0)}%</div><div class="npp-kpi-sub">${cov.approved_points || 0}/${cov.total_active || 0} điểm</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Độ mở (điểm mới)</div><div class="npp-kpi-value">${formatNumber(d.new_points || 0)}</div><div class="npp-kpi-sub">mở trong kỳ CT</div></div>
        </div>
        <div class="npp-card npp-mt-3">
            <div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:6px;">
                <h3 class="npp-font-bold">Bản đồ điểm bán tham gia</h3>
                <span class="npp-text-sm npp-text-muted">${pgWithGps}/${(d.points || []).length} điểm có toạ độ</span>
            </div>
            <div id="km-pgmap" class="npp-map-wrap"></div>
            <div class="npp-map-legend"><span><i style="background:#10b981;"></i>Đã duyệt</span><span><i style="background:#f59e0b;"></i>Chờ duyệt</span></div>
        </div>
        <div class="npp-card npp-mt-3"><h3 class="npp-font-bold">Điểm bán cần duyệt (${(d.pending || []).length})</h3>
            ${(d.pending || []).length ? `<div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Điểm bán</th><th>NPP</th><th>Nhân viên</th><th>Trạng thái</th><th>Ngày</th></tr></thead>
                <tbody>${d.pending.map((x) => `<tr class="km-prow" data-n="${escapeHtml(x.name)}" style="cursor:pointer;"><td data-label="Điểm bán"><strong>${escapeHtml(x.point_name)}</strong></td><td data-label="NPP">${escapeHtml(x.npp || '—')}</td><td data-label="Nhân viên" class="npp-text-sm">${escapeHtml(x.staff || '—')}</td><td data-label="Trạng thái"><span class="npp-badge npp-badge-${WF_BADGE[x.workflow_state] || 'muted'}">${escapeHtml(x.workflow_state || '—')}</span></td><td data-label="Ngày" class="npp-text-sm">${x.modified ? formatDate(x.modified) : ''}</td></tr>`).join('')}</tbody></table></div>`
                : '<div class="npp-text-muted npp-mt-2">Không có lượt cần duyệt 🎉</div>'}
        </div>
        ${partsHtml}
        <div class="npp-grid-2 npp-mt-3">
            <div class="npp-card"><h3 class="npp-font-bold">Tiến độ theo NPP</h3>
                ${(d.by_npp || []).length ? `<div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>NPP</th><th class="npp-text-end">Duyệt/Tham gia</th><th class="npp-text-end">Độ phủ</th></tr></thead>
                    <tbody>${d.by_npp.map((x) => `<tr><td data-label="NPP">${escapeHtml(x.customer_name)}</td><td data-label="Duyệt" class="npp-text-end">${formatNumber(x.approved)}/${formatNumber(x.total)}</td><td data-label="Độ phủ" class="npp-text-end">${x.approved_points}/${x.active_points} (${(x.coverage_pct || 0).toFixed(0)}%)</td></tr>`).join('')}</tbody></table></div>` : '<div class="npp-text-muted npp-mt-2">—</div>'}
            </div>
            <div class="npp-card"><h3 class="npp-font-bold">Tiến độ theo nhân viên</h3>
                <p class="npp-text-sm npp-text-muted">Bấm 1 nhân viên để xem điểm bán của họ trong chương trình.</p>
                ${(d.by_staff || []).length ? `<div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Nhân viên</th><th class="npp-text-end">Đã duyệt</th><th class="npp-text-end">Lượt</th></tr></thead>
                    <tbody>${d.by_staff.map((x, i) => `<tr class="km-staff-row" data-i="${i}" style="cursor:pointer;"><td data-label="Nhân viên"><strong>${escapeHtml(x.full_name)}</strong><div class="npp-text-sm npp-text-muted">${escapeHtml(x.customer_name || '—')}</div></td><td data-label="Đã duyệt" class="npp-text-end"><strong style="color:var(--npp-success);">${formatNumber(x.approved)}</strong></td><td data-label="Lượt" class="npp-text-end">${formatNumber(x.total)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="npp-text-muted npp-mt-2">—</div>'}
            </div>
        </div>`;
    document.getElementById('km-back').addEventListener('click', () => loadTab('ct'));
    bindGroupToggles();
    c.querySelectorAll('.km-prow').forEach((tr) => tr.addEventListener('click', () => participationModal(tr.dataset.n)));
    c.querySelectorAll('.km-staff-row').forEach((tr) => tr.addEventListener('click', () => staffPointsModal(_pgStaff[+tr.dataset.i])));
    bindXl('km-xl-pg', () => exportProgramDetail(program, d));
    renderPointsMap(document.getElementById('km-pgmap'), pgPts);
}

// Danh sách điểm bán của 1 nhân viên trong chương trình đang mở.
function staffPointsModal(s, back) {
    if (!s) return;
    const items = s.items || [];
    showModal({
        title: '👤 ' + escapeHtml(s.full_name || ''),
        body: html`
            ${backBar(back)}
            <div class="npp-text-sm npp-text-muted">${escapeHtml(s.customer_name || '—')} · ${items.length} điểm bán · ${formatNumber(s.approved || 0)} đã duyệt</div>
            ${items.length ? `<div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Điểm bán</th><th class="npp-text-center">Trạng thái</th><th>Ngày</th><th></th></tr></thead>
                <tbody>${items.map((x) => `<tr class="km-prow" data-n="${escapeHtml(x.name)}" style="cursor:pointer;"><td data-label="Điểm bán"><strong>${escapeHtml(x.point_name)}</strong></td><td data-label="Trạng thái" class="npp-text-center"><span class="npp-badge npp-badge-${WF_BADGE[x.workflow_state] || 'muted'}">${escapeHtml(x.workflow_state || '—')}</span></td><td data-label="Ngày" class="npp-text-sm">${x.date ? formatDate(x.date) : ''}</td>
                    <td class="npp-text-center">${x.display_point ? `<button type="button" class="npp-icon-act km-ptbtn" data-p="${escapeHtml(x.display_point)}" title="Chi tiết điểm bán">🏪</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
                <p class="npp-text-sm npp-text-muted npp-mt-2">Bấm 1 dòng để xem lượt tham gia + ảnh chương trình · 🏪 xem chi tiết điểm bán.</p>`
                : '<div class="npp-text-muted npp-mt-2">Nhân viên chưa có điểm bán trong chương trình này.</div>'}`,
    });
    bindBack(back);
    const mount = document.getElementById('npp-modal-mount');
    if (!mount) return;
    const reopen = () => staffPointsModal(s, back);
    mount.querySelectorAll('.km-ptbtn').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation(); pointDetailModal(b.dataset.p, reopen);
    }));
    mount.querySelectorAll('.km-prow').forEach((tr) =>
        tr.addEventListener('click', () => participationModal(tr.dataset.n, reopen)));
}

// Card NPP có thể xổ/thu — mặc định THU GỌN (chỉ thấy tên NPP + số lượng).
function groupCard(idx, title, badge, inner) {
    return `<div class="npp-card npp-mt-2">
        <div class="km-grp-head npp-flex npp-justify-between npp-items-center" data-g="${idx}" style="cursor:pointer;user-select:none;">
            <h3 class="npp-font-bold"><span class="km-chev" style="display:inline-block;width:1.1em;color:var(--npp-text-3);">▸</span> ${title}</h3>
            <span class="npp-badge npp-badge-muted">${badge}</span>
        </div>
        <div class="km-grp-body" id="km-grp-${idx}" hidden>${inner}</div>
    </div>`;
}
function bindGroupToggles() {
    document.querySelectorAll('.km-grp-head').forEach((h) => h.addEventListener('click', () => {
        const body = document.getElementById('km-grp-' + h.dataset.g);
        if (!body) return;
        body.hidden = !body.hidden;
        const chev = h.querySelector('.km-chev');
        if (chev) chev.textContent = body.hidden ? '▸' : '▾';
    }));
}

// ─── Điểm bán theo NPP ────────────────────────────────────────────────────
function renderPoints(d) {
    const c = document.getElementById('km-content');
    const npps = d.npps || [];
    if (!npps.length) {
        c.innerHTML = '<div class="npp-empty"><div class="npp-empty-icon">🏪</div><div class="npp-empty-title">Chưa có điểm bán</div></div>';
        return;
    }
    const allPts = [];
    npps.forEach((g) => (g.points || []).forEach((p) => allPts.push({
        lat: p.latitude, lng: p.longitude, active: !!p.is_active,
        html: `<strong>${escapeHtml(p.point_name || '')}</strong><br><span style="color:#64748b;">${escapeHtml(g.customer_name)}</span>`
            + `${p.address_line ? `<br>${escapeHtml(p.address_line)}` : ''}${p.phone ? `<br>📞 ${escapeHtml(p.phone)}` : ''}`
            + `<br>${p.is_active ? '🟢 Hoạt động' : '⚪ Ngừng'}`,
    })));
    const withGps = allPts.filter((p) => p.lat && p.lng).length;
    c.innerHTML = `<div class="npp-card"><div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:6px;">
            <h3 class="npp-font-bold">Bản đồ điểm bán</h3>
            <span class="npp-text-sm npp-text-muted">${withGps}/${d.total} điểm có toạ độ · ${npps.length} NPP</span></div>
            <div id="km-map" class="npp-map-wrap"></div>
            <div class="npp-map-legend"><span><i style="background:#10b981;"></i>Hoạt động</span><span><i style="background:#94a3b8;"></i>Ngừng</span></div>
        </div>
        <div class="npp-flex npp-justify-between npp-items-center" style="gap:8px;margin:.75rem 0 .5rem;">
            <div class="npp-text-sm npp-text-muted">Tổng ${d.total} điểm bán · ${npps.length} NPP — bấm vào NPP để xổ danh sách, bấm 1 điểm để xem chi tiết</div>
            ${xlBtn('km-xl-db', 'danh sách điểm bán')}</div>` +
        npps.map((g, gi) => groupCard('pt' + gi, escapeHtml(g.customer_name), `${g.active}/${g.count} hoạt động`,
            `<div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Điểm bán</th><th>Địa chỉ</th><th class="npp-text-center">TT</th></tr></thead>
                <tbody>${g.points.map((p) => `<tr class="km-pt-row" data-n="${escapeHtml(p.name)}" style="cursor:pointer;">
                    <td data-label="Điểm bán"><strong>${escapeHtml(p.point_name)}</strong>${p.phone ? `<div class="npp-text-sm npp-text-muted">${escapeHtml(p.phone)}</div>` : ''}</td>
                    <td data-label="Địa chỉ" class="npp-text-sm">${escapeHtml(p.address_line || '—')}</td>
                    <td data-label="TT" class="npp-text-center">${p.is_active ? '🟢' : '⚪'}</td>
                </tr>`).join('')}</tbody></table></div>`)).join('');
    renderPointsMap(document.getElementById('km-map'), allPts);
    bindGroupToggles();
    c.querySelectorAll('.km-pt-row').forEach((tr) => tr.addEventListener('click', () => pointDetailModal(tr.dataset.n)));
    bindXl('km-xl-db', () => ({ base: 'DiemBan', sheets: [{ name: 'Điểm bán', columns: pointColumns(), rows: flatGroups(npps, 'points') }] }));
}

// ─── Nhân viên theo NPP ───────────────────────────────────────────────────
function renderStaff(d) {
    const c = document.getElementById('km-content');
    const npps = d.npps || [];
    if (!npps.length) {
        c.innerHTML = '<div class="npp-empty"><div class="npp-empty-icon">👥</div><div class="npp-empty-title">Chưa có nhân viên</div></div>';
        return;
    }
    c.innerHTML = `<div class="npp-flex npp-justify-between npp-items-center" style="gap:8px;margin-bottom:.5rem;">
            <div class="npp-text-sm npp-text-muted">Tổng ${d.total} nhân viên · ${npps.length} NPP — bấm vào NPP để xổ danh sách, bấm 1 nhân viên để xem chi tiết</div>
            ${xlBtn('km-xl-nv', 'danh sách nhân viên')}</div>` +
        npps.map((g, gi) => groupCard('nv' + gi, escapeHtml(g.customer_name), `${g.staff.length} NV`,
            `<div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Nhân viên</th><th class="npp-text-center">TT</th><th class="npp-text-end">Lượt</th><th class="npp-text-end">Đã duyệt</th></tr></thead>
                <tbody>${g.staff.map((s) => `<tr class="km-nv-row" data-n="${escapeHtml(s.name)}" style="cursor:pointer;">
                    <td data-label="Nhân viên"><strong>${escapeHtml(s.full_name)}</strong>${s.phone ? `<div class="npp-text-sm npp-text-muted">${escapeHtml(s.phone)}</div>` : ''}</td>
                    <td data-label="TT" class="npp-text-center">${s.active ? '🟢' : '⚪'}</td>
                    <td data-label="Lượt" class="npp-text-end">${formatNumber(s.total)}</td>
                    <td data-label="Đã duyệt" class="npp-text-end"><strong style="color:var(--npp-success);">${formatNumber(s.approved)}</strong></td>
                </tr>`).join('')}</tbody></table></div>`)).join('');
    bindGroupToggles();
    c.querySelectorAll('.km-nv-row').forEach((tr) => tr.addEventListener('click', () => staffDetailModal(tr.dataset.n)));
    bindXl('km-xl-nv', () => ({ base: 'NhanVien', sheets: [{ name: 'Nhân viên', columns: staffColumns(), rows: flatGroups(npps, 'staff') }] }));
}

// ─── Modal chi tiết Điểm bán / Nhân viên ──────────────────────────────────
async function pointDetailModal(name, back) {
    showModal({ title: 'Đang tải…', body: '<div class="npp-skeleton" style="height:220px;"></div>' });
    const live = modalRun();
    let d;
    try {
        d = await api.call('npp.api.promo_admin.point_detail', { name });
        if (!live()) return;
        const p = d.point || {}, st = d.stats || {}, acts = d.activity || [];
        const imgGrid = galleryHtml(d.image_groups);
        showModal({
            title: '🏪 ' + escapeHtml(p.point_name || name),
            body: html`
                ${backBar(back)}
                <div class="npp-card" style="margin-top:0;">
                    <div class="npp-flex npp-justify-between"><span class="npp-text-muted">NPP</span><strong style="text-align:right;">${escapeHtml(p.npp || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Địa chỉ</span><strong style="text-align:right;">${escapeHtml(p.address_line || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Điện thoại</span><strong>${escapeHtml(p.phone || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Trạng thái</span><span class="npp-badge npp-badge-${p.is_active ? 'success' : 'muted'}">${p.is_active ? 'Hoạt động' : 'Ngừng'}</span></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Ngày tạo</span><strong>${p.creation ? formatDate(p.creation) : '—'}</strong></div>
                    ${(p.latitude && p.longitude) ? `<div class="npp-mt-2"><a href="https://www.google.com/maps?q=${p.latitude},${p.longitude}" target="_blank" rel="noopener" class="npp-link">📍 Mở bản đồ</a></div>` : ''}
                </div>
                <div class="npp-kpi-grid npp-mt-3">
                    <div class="npp-kpi-card"><div class="npp-kpi-label">Lượt tham gia</div><div class="npp-kpi-value">${formatNumber(st.participations || 0)}</div></div>
                    <div class="npp-kpi-card"><div class="npp-kpi-label">Đã duyệt</div><div class="npp-kpi-value">${formatNumber(st.approved || 0)}</div><div class="npp-kpi-sub">${formatNumber(st.programs || 0)} chương trình</div></div>
                </div>
                <h4 class="npp-font-bold npp-mt-3">Hình ảnh</h4>
                <div class="npp-mt-2">${imgGrid}</div>
                <h4 class="npp-font-bold npp-mt-3">Hoạt động (${acts.length})</h4>
                ${acts.length ? `<div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Chương trình</th><th>Nhân viên</th><th class="npp-text-center">Trạng thái</th><th>Ngày</th></tr></thead>
                    <tbody>${acts.map((a) => `<tr><td data-label="Chương trình">${escapeHtml(a.program || '—')}</td><td data-label="Nhân viên" class="npp-text-sm">${escapeHtml(a.staff || '—')}</td><td data-label="Trạng thái" class="npp-text-center"><span class="npp-badge npp-badge-${WF_BADGE[a.workflow_state] || 'muted'}">${escapeHtml(a.workflow_state || '—')}</span></td><td data-label="Ngày" class="npp-text-sm">${a.date ? formatDate(a.date) : ''}</td></tr>`).join('')}</tbody></table></div>`
                    : '<div class="npp-text-muted npp-mt-2">Chưa có hoạt động</div>'}`,
        });
        bindBack(back);
    } catch (err) {
        if (!d && !live()) return;       // hỏng sau khi đã đóng hộp
        showModal({ title: '⚠️ Lỗi', body: errBox(err && err.message) });
    }
}

async function staffDetailModal(name, back) {
    showModal({ title: 'Đang tải…', body: '<div class="npp-skeleton" style="height:220px;"></div>' });
    const live = modalRun();
    let d;
    try {
        d = await api.call('npp.api.promo_admin.staff_detail', { name });
        if (!live()) return;
        const s = d.staff || {}, st = d.stats || {}, acts = d.activity || [];
        showModal({
            title: '👤 ' + escapeHtml(s.full_name || name),
            body: html`
                ${backBar(back)}
                <div class="npp-card" style="margin-top:0;">
                    <div class="npp-flex npp-justify-between"><span class="npp-text-muted">NPP</span><strong style="text-align:right;">${escapeHtml(s.npp || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Điện thoại</span><strong>${escapeHtml(s.phone || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">CCCD</span><strong>${escapeHtml(s.cccd || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Tài khoản</span><strong style="text-align:right;">${escapeHtml(s.user || '—')}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Trạng thái</span><span class="npp-badge npp-badge-${s.active ? 'success' : 'muted'}">${s.active ? 'Đang hoạt động' : 'Đã khoá'}</span></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Đăng nhập gần nhất</span><strong>${s.last_login ? formatDate(s.last_login) : '—'}</strong></div>
                    <div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Ngày tạo</span><strong>${s.creation ? formatDate(s.creation) : '—'}</strong></div>
                </div>
                <div class="npp-kpi-grid npp-mt-3">
                    <div class="npp-kpi-card"><div class="npp-kpi-label">Lượt tham gia</div><div class="npp-kpi-value">${formatNumber(st.participations || 0)}</div></div>
                    <div class="npp-kpi-card"><div class="npp-kpi-label">Đã duyệt</div><div class="npp-kpi-value">${formatNumber(st.approved || 0)}</div><div class="npp-kpi-sub">${formatNumber(st.points || 0)} điểm bán</div></div>
                </div>
                <h4 class="npp-font-bold npp-mt-3">Hoạt động (${acts.length})</h4>
                ${acts.length ? `<div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Điểm bán</th><th>Chương trình</th><th class="npp-text-center">Trạng thái</th><th>Ngày</th></tr></thead>
                    <tbody>${acts.map((a) => `<tr class="${a.display_point ? 'km-sd-row' : ''}" ${a.display_point ? `data-p="${escapeHtml(a.display_point)}" style="cursor:pointer;"` : ''}><td data-label="Điểm bán"><strong>${escapeHtml(a.point || '—')}</strong></td><td data-label="Chương trình" class="npp-text-sm">${escapeHtml(a.program || '—')}</td><td data-label="Trạng thái" class="npp-text-center"><span class="npp-badge npp-badge-${WF_BADGE[a.workflow_state] || 'muted'}">${escapeHtml(a.workflow_state || '—')}</span></td><td data-label="Ngày" class="npp-text-sm">${a.date ? formatDate(a.date) : ''}</td></tr>`).join('')}</tbody></table></div>
                    <p class="npp-text-sm npp-text-muted npp-mt-2">Bấm 1 điểm bán để xem chi tiết: thông tin, hình ảnh, các chương trình đã tham gia và ảnh từng chương trình.</p>`
                    : '<div class="npp-text-muted npp-mt-2">Chưa có hoạt động</div>'}`,
        });
        bindBack(back);
        const mount = document.getElementById('npp-modal-mount');
        if (mount) mount.querySelectorAll('.km-sd-row').forEach((tr) =>
            tr.addEventListener('click', () => pointDetailModal(tr.dataset.p, () => staffDetailModal(name, back))));
    } catch (err) {
        if (!d && !live()) return;       // hỏng sau khi đã đóng hộp
        showModal({ title: '⚠️ Lỗi', body: errBox(err && err.message) });
    }
}

// ─── Tab 📸 Ảnh trưng bày theo tháng ──────────────────────────────────────
function renderPhoto(d) {
    const c = document.getElementById('km-content');
    const t = d.totals || {};
    const npps = d.npps || [];
    const recent = d.recent || [];
    const opts = [[-1, 'Tháng trước'], [0, 'Tháng này'], [1, 'Tháng sau']]
        .map(([k, lab]) => {
            const v = ymOffset(k);
            return `<option value="${v}" ${v === d.month ? 'selected' : ''}>${lab} (${v.slice(5)}/${v.slice(0, 4)})</option>`;
        }).join('');

    c.innerHTML = `
        <div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:8px;">
            <h3 class="npp-font-bold">📸 Cập nhật ảnh trưng bày — tháng ${escapeHtml(d.month_label || '')}</h3>
            <div class="npp-flex npp-items-center npp-flex-wrap" style="gap:6px;">
                <select id="km-photo-month" class="npp-cn-input">${opts}</select>
                ${npps.length ? xlBtn('km-xl-anh', 'danh sách ảnh trưng bày theo tháng') : ''}
            </div>
        </div>
        ${recent.length ? `<div class="npp-risk-bar npp-mt-2" style="background:#ecfdf5;border-color:#bbf7d0;color:#065f46;">
            <span>🔔 <strong>${recent.length}</strong> điểm bán vừa cập nhật ảnh trưng bày (7 ngày gần đây)</span>
            <a href="javascript:void(0)" id="km-photo-recent" class="npp-link">Xem danh sách →</a></div>` : ''}
        <div class="npp-kpi-grid npp-mt-3">
            <div class="npp-kpi-card"><div class="npp-kpi-label">Đã cập nhật</div>
                <div class="npp-kpi-value" style="color:var(--npp-success);">${formatNumber(t.updated || 0)}</div>
                <div class="npp-kpi-sub">/${formatNumber(t.active_points || 0)} điểm đang hoạt động</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Chưa cập nhật</div>
                <div class="npp-kpi-value warning">${formatNumber(t.pending || 0)}</div>
                <div class="npp-kpi-sub">cần đốc thúc nhân viên</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Tỷ lệ hoàn thành</div>
                <div class="npp-kpi-value">${(t.pct || 0).toFixed(0)}%</div></div>
        </div>
        <p class="npp-text-sm npp-text-muted npp-mt-3">Bấm NPP để xổ danh sách. Mốc tính theo ngày chụp ảnh (captured_on), thiếu thì lấy ngày cập nhật lượt tham gia.</p>
        ${npps.map((g, gi) => groupCard('ph' + gi, escapeHtml(g.customer_name),
            `${g.count_updated} đã · <strong style="color:var(--npp-warning);">${g.count_pending} chưa</strong>`,
            `${g.count_pending ? `<h4 class="npp-font-bold npp-mt-2" style="color:var(--npp-warning);">⚠ Chưa cập nhật (${g.count_pending})</h4>
                <div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Điểm bán</th><th>Địa chỉ</th><th>Ảnh gần nhất</th></tr></thead>
                <tbody>${g.pending.map((p) => `<tr class="km-ph-row" data-n="${escapeHtml(p.point)}" style="cursor:pointer;">
                    <td data-label="Điểm bán"><strong>${escapeHtml(p.point_name)}</strong>${p.phone ? `<div class="npp-text-sm npp-text-muted">${escapeHtml(p.phone)}</div>` : ''}</td>
                    <td data-label="Địa chỉ" class="npp-text-sm">${escapeHtml(p.address_line || '—')}</td>
                    <td data-label="Ảnh gần nhất" class="npp-text-sm">${p.last_shot ? `${formatDate(p.last_shot)} <span class="npp-text-muted">(${p.days_since} ngày)</span>` : '<span style="color:var(--npp-danger);">Chưa có ảnh</span>'}</td>
                </tr>`).join('')}</tbody></table></div>` : ''}
             ${g.count_updated ? `<h4 class="npp-font-bold npp-mt-3" style="color:var(--npp-success);">✅ Đã cập nhật (${g.count_updated})</h4>
                <div style="overflow-x:auto;"><table class="npp-table npp-mt-2"><thead><tr><th>Điểm bán</th><th>Ảnh gần nhất</th></tr></thead>
                <tbody>${g.updated.map((p) => `<tr class="km-ph-row" data-n="${escapeHtml(p.point)}" style="cursor:pointer;">
                    <td data-label="Điểm bán"><strong>${escapeHtml(p.point_name)}</strong></td>
                    <td data-label="Ảnh gần nhất" class="npp-text-sm">${p.last_shot ? formatDate(p.last_shot) : '—'}</td>
                </tr>`).join('')}</tbody></table></div>` : ''}`)).join('')}
    `;
    bindGroupToggles();
    document.getElementById('km-photo-month').addEventListener('change', (e) => {
        _photoMonth = e.target.value; loadTab('anh');
    });
    c.querySelectorAll('.km-ph-row').forEach((tr) => tr.addEventListener('click', () => pointDetailModal(tr.dataset.n)));
    bindXl('km-xl-anh', () => exportPhoto(d));
    const rc = document.getElementById('km-photo-recent');
    if (rc) rc.addEventListener('click', () => recentPhotoModal(recent));
}

// Danh sách điểm bán vừa cập nhật ảnh — bấm 1 dòng để xem chi tiết điểm bán.
function recentPhotoModal(recent) {
    showModal({
        title: '🔔 Ảnh trưng bày vừa cập nhật',
        body: `${backBar(null)}<div style="overflow-x:auto;"><table class="npp-table">
            <thead><tr><th>Điểm bán</th><th>NPP</th><th>Chương trình</th><th>Nhân viên</th><th>Lúc</th></tr></thead>
            <tbody>${(recent || []).map((r) => `<tr class="${r.point ? 'km-rc-row' : ''}" ${r.point ? `data-p="${escapeHtml(r.point)}" style="cursor:pointer;"` : ''}>
                <td data-label="Điểm bán"><strong>${escapeHtml(r.point_name || '')}</strong></td>
                <td data-label="NPP">${escapeHtml(r.npp || '—')}</td>
                <td data-label="Chương trình" class="npp-text-sm">${escapeHtml(r.program || '—')}</td>
                <td data-label="Nhân viên" class="npp-text-sm">${escapeHtml(r.staff || '—')}</td>
                <td data-label="Lúc" class="npp-text-sm">${r.at ? formatDate(r.at) : ''}</td>
            </tr>`).join('')}</tbody></table></div>
            <p class="npp-text-sm npp-text-muted npp-mt-2">Bấm 1 điểm bán để xem chi tiết: thông tin, hình ảnh, chương trình tham gia.</p>`,
    });
    bindBack(null);
    const mount = document.getElementById('npp-modal-mount');
    if (mount) mount.querySelectorAll('.km-rc-row').forEach((tr) =>
        tr.addEventListener('click', () => pointDetailModal(tr.dataset.p, () => recentPhotoModal(recent))));
}

// ─── Tab ❌ Điểm bán bị từ chối ───────────────────────────────────────────
function renderRejected(rows) {
    const c = document.getElementById('km-content');
    if (!rows.length) {
        c.innerHTML = '<div class="npp-empty"><div class="npp-empty-icon">✅</div><div class="npp-empty-title">Không có lượt nào bị từ chối</div></div>';
        return;
    }
    c.innerHTML = `<div class="npp-card">
        <div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:8px;">
            <h3 class="npp-font-bold">❌ Điểm bán bị từ chối</h3>
            <div class="npp-flex npp-items-center" style="gap:6px;">
                <span class="npp-badge npp-badge-danger">${rows.length} lượt</span>${xlBtn('km-xl-tc', 'danh sách bị từ chối')}</div></div>
        <div style="overflow-x:auto;"><table class="npp-table npp-mt-2">
            <thead><tr><th>Điểm bán</th><th>NPP</th><th>Chương trình</th><th>Nhân viên</th><th>Lý do từ chối</th><th>Ngày</th></tr></thead>
            <tbody>${rows.map((r) => `<tr class="km-prow" data-n="${escapeHtml(r.name)}" style="cursor:pointer;">
                <td data-label="Điểm bán"><strong>${escapeHtml(r.point_name)}</strong></td>
                <td data-label="NPP">${escapeHtml(r.npp || '—')}</td>
                <td data-label="Chương trình" class="npp-text-sm">${escapeHtml(r.program_name || '—')}</td>
                <td data-label="Nhân viên" class="npp-text-sm">${escapeHtml(r.staff || '—')}</td>
                <td data-label="Lý do" class="npp-text-sm" style="color:var(--npp-danger);">${escapeHtml(r.reject_reason || '—')}</td>
                <td data-label="Ngày" class="npp-text-sm">${r.modified ? formatDate(r.modified) : ''}</td>
            </tr>`).join('')}</tbody></table></div>
        <p class="npp-text-sm npp-text-muted npp-mt-2">Bấm 1 dòng để xem chi tiết + ảnh, và <strong>duyệt lại</strong> nếu nhân viên đã khắc phục.</p></div>`;
    c.querySelectorAll('.km-prow').forEach((tr) => tr.addEventListener('click', () => participationModal(tr.dataset.n)));
    bindXl('km-xl-tc', () => ({
        // rejected_participations bản cũ KHÔNG trả workflow_state (lọc sẵn = Từ chối; bản bổ sung doc/10 đã trả) → gán lại,
        // nếu không cột Trạng thái duyệt / Lý do từ chối trống trơn với server cũ
        base: 'TuChoi',
        sheets: [{ name: 'Từ chối', columns: partColumns(true), rows: rows.map((r) => ({ ...r, workflow_state: r.workflow_state || REJECTED })) }],
        // rejected_participations trả tối đa REJECTED_LIMIT lượt (mới nhất trước)
        note: rows.length >= REJECTED_LIMIT ? `chỉ gồm ${formatNumber(REJECTED_LIMIT)} lượt từ chối gần nhất` : '',
    }));
}

// ─── Tab 💰 Trả thưởng (2 lần / lượt đã duyệt — salep doc/09) ────────────
// Lọc chương trình + NPP ở server (bảng tiến độ đúng phạm vi lọc); lọc trạng thái / phụ trách / tìm ở client.

// Option NPP từ rows (distributor / distributor_name), kèm số lượt — sắp theo tên
function nppOptionsFrom(rows) {
    const by = new Map();
    (rows || []).forEach((r) => {
        if (!r.distributor) return;
        const e = by.get(r.distributor) || { v: r.distributor, label: r.distributor_name || r.distributor, n: 0 };
        e.n += 1;
        by.set(r.distributor, e);
    });
    return [...by.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'));
}

function renderPayout(got) {
    const c = document.getElementById('km-content');
    const d = _pay = got || {};
    const programs = d.programs || [];
    const rows = d.rows || [];
    if (!_payProg || !_payPrograms.length) _payPrograms = programs;
    if (!_payNpp || !_payNpps.length) _payNpps = nppOptionsFrom(rows);
    if (!payOwnerValid(rows, _payf.owner)) _payf.owner = '';
    const att = (v) => escapeHtml(v).replace(/"/g, '&quot;');
    const progOpts = (_payPrograms.length ? _payPrograms : programs).map((p) =>
        `<option value="${att(p.program)}"${p.program === _payProg ? ' selected' : ''}>${escapeHtml(p.program_name || p.program)}</option>`).join('');
    const nppOpts = _payNpps.map((x) =>
        `<option value="${att(x.v)}"${x.v === _payNpp ? ' selected' : ''}>${escapeHtml(x.label)}${_payNpp ? '' : ` · ${formatNumber(x.n)}`}</option>`).join('');
    const nppName = payNppName();
    const capped = rows.length >= PAY_ROWS_LIMIT
        ? `<div class="npp-note-block npp-note-internal" style="margin:8px 0 0;">ℹ️ Đang hiện ${formatNumber(PAY_ROWS_LIMIT)} lượt đầu — chọn 1 chương trình / NPP để xem đủ.</div>`
        : '';
    c.innerHTML = `
        <div class="npp-card">
            <h3 class="npp-font-bold">💰 Tiến độ trả thưởng${nppName ? ' — ' + escapeHtml(nppName) : ' — toàn kênh'}</h3>
            <div class="npp-ql-filters npp-km-filters npp-mt-3">
                <select id="km-payprog" aria-label="Lọc theo chương trình"><option value="">Tất cả chương trình</option>${progOpts}</select>
                <select id="km-paynpp" aria-label="Lọc theo NPP"><option value="">Tất cả NPP</option>${nppOpts}</select>
            </div>
            <div id="km-payprogress" class="npp-mt-3">${programs.length
                ? `${payoutKpiHtml(d.totals)}<div class="npp-mt-3">${progressTableHtml(programs, d.totals, { selected: _payProg })}</div>
                    ${programs.length > 1 ? '<p class="npp-text-sm npp-text-muted npp-mt-2">Bấm 1 chương trình để xem riêng danh sách điểm bán của chương trình đó.</p>' : ''}`
                : '<div class="npp-empty"><div class="npp-empty-icon">💰</div><div class="npp-empty-title">Chưa có lượt đã duyệt</div><div class="npp-text-sm npp-text-muted">Lượt tham gia được duyệt sẽ hiện ở đây để theo dõi trả thưởng lần 1, lần 2.</div></div>'}</div>
        </div>
        <div class="npp-card npp-mt-3">
            <div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:6px;">
                <h3 class="npp-font-bold">Điểm bán đủ điều kiện (lượt đã duyệt)</h3>
                ${rows.length ? xlBtn('km-xl-tt', 'danh sách trả thưởng') : ''}
            </div>
            <div class="npp-ql-filters npp-km-filters npp-mt-3">
                <select id="km-payst" aria-label="Lọc theo trạng thái trả thưởng">${payStatusOptions(rows, _payf.status)}</select>
                <select id="km-payowner" aria-label="Lọc theo nhân viên phụ trách">${payOwnerOptions(rows, _payf.owner)}</select>
                <input id="km-payq" type="search" class="npp-dh-search npp-km-search" placeholder="Tìm điểm bán, SĐT, NV, NPP…" value="${att(_payf.q)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
            </div>
            <div class="npp-km-result"><span id="km-payinfo"></span><a href="javascript:void(0)" id="km-payclear" class="npp-link" hidden>✕ Xoá lọc</a></div>
            ${capped}
            <div id="km-paylist" class="npp-mt-2"></div>
            <p class="npp-text-sm npp-text-muted npp-mt-2">Bấm 1 dòng để ghi / sửa / xoá trả thưởng (2 lần, kèm ảnh trả thưởng).</p>
        </div>`;
    document.getElementById('km-payprog').addEventListener('change', (e) => { _payProg = e.target.value; loadTab('tt'); });
    document.getElementById('km-paynpp').addEventListener('change', (e) => { _payNpp = e.target.value; loadTab('tt'); });
    document.getElementById('km-payprogress').addEventListener('click', (e) => {
        const tr = e.target.closest('.npp-pay-progrow');
        if (tr && tr.dataset.p && tr.dataset.p !== _payProg) { _payProg = tr.dataset.p; loadTab('tt'); }
    });
    const st = document.getElementById('km-payst');
    const owner = document.getElementById('km-payowner');
    const q = document.getElementById('km-payq');
    st.addEventListener('change', () => { _payf.status = st.value; renderPayList(); });
    owner.addEventListener('change', () => { _payf.owner = owner.value; renderPayList(); });
    q.addEventListener('input', debounce(() => { _payf.q = q.value || ''; renderPayList(); }, 200));
    document.getElementById('km-payclear').addEventListener('click', () => {
        _payf = { status: '', owner: '', q: '' };
        st.value = ''; owner.value = ''; q.value = '';
        renderPayList();
    });
    bindXl('km-xl-tt', exportPayout);
    renderPayList();
}

// Tên NPP đang lọc ở tab Trả thưởng ('' = toàn kênh)
function payNppName() {
    return _payNpp ? ((_payNpps.find((x) => x.v === _payNpp) || {}).label || _payNpp) : '';
}

function renderPayList() {
    const root = document.getElementById('km-paylist');
    if (!root || !_pay) return;
    const all = _pay.rows || [];
    const rows = filterPayRows(all, _payf);
    const info = document.getElementById('km-payinfo');
    if (info) info.textContent = `${formatNumber(rows.length)}/${formatNumber(all.length)} lượt`;
    const clear = document.getElementById('km-payclear');
    if (clear) clear.hidden = !(_payf.status || _payf.owner || _payf.q);
    root.innerHTML = rows.length
        ? paged({
            rows, pageSize: PAGE,
            render: (slice) => payoutListTable(slice, { showNpp: true, showProgram: !_payProg }),
            onDraw: (el) => {
                el.onclick = (e) => {
                    const tr = e.target.closest('.npp-pay-lrow');
                    if (tr) payoutModal(tr.dataset.n);
                };
            },
        })
        : `<div class="npp-empty"><div class="npp-empty-icon">${all.length ? '🔍' : '📭'}</div><div class="npp-empty-title">${all.length ? 'Không có lượt phù hợp' : 'Chưa có lượt đã duyệt'}</div>${all.length ? '<div class="npp-text-sm npp-text-muted">Đổi bộ lọc hoặc bấm "Xoá lọc".</div>' : ''}</div>`;
}

// Sau khi ghi/xoá trả thưởng: đang ở tab Trả thưởng → tải lại ngầm (giữ bộ lọc); tab khác không cần
function payChanged() {
    if (_tab !== 'tt') return;
    loadTab('tt', true).catch((err) => showToast('Lỗi tải lại tiến độ: ' + payErrText(err), 'error'));
}

// Modal trả thưởng của 1 lượt: thông tin + 2 lần (ghi / sửa / xoá — quản lý kênh, kế toán)
async function payoutModal(name, back) {
    if (!name) return;
    showModal({ title: 'Đang tải…', body: '<div class="npp-skeleton" style="height:240px;"></div>' });
    const live = modalRun();   // mở modal khác / đóng / sang màn khác trong lúc tải → bỏ kết quả về muộn
    let d;
    try {
        d = await api.call(PAY_EP.get, { name });
    } catch (err) {
        if (!live()) return;
        showModal({ title: '⚠️ Lỗi', body: `${back ? backBar(back) : ''}${errBox(err && err.message)}` });
        bindBack(back);
        return;
    }
    if (!live()) return;
    const row = ((_pay && _pay.rows) || []).find((r) => r.participation === name) || {};
    const pointName = row.point_name || row.display_point || name;
    const self = () => payoutModal(name, back);
    showModal({
        title: '💰 ' + escapeHtml(pointName),
        body: html`
            ${backBar(back)}
            <div class="npp-card" style="margin-top:0;">
                <div class="npp-flex npp-justify-between" style="gap:10px;"><span class="npp-text-muted">Chương trình</span><strong style="text-align:right;">${escapeHtml(row.program_name || row.promotion_program || '—')}</strong></div>
                <div class="npp-flex npp-justify-between npp-mt-2" style="gap:10px;"><span class="npp-text-muted">NPP</span><strong style="text-align:right;">${escapeHtml(row.distributor_name || row.distributor || '—')}</strong></div>
                <div class="npp-flex npp-justify-between npp-mt-2" style="gap:10px;"><span class="npp-text-muted">Phụ trách</span><strong style="text-align:right;">${escapeHtml(row.staff_name || row.owner || '—')}</strong></div>
                ${row.point_phone ? `<div class="npp-flex npp-justify-between npp-mt-2"><span class="npp-text-muted">Điện thoại</span><strong>${escapeHtml(row.point_phone)}</strong></div>` : ''}
            </div>
            <div id="km-paysec" class="npp-mt-3">${payoutSectionHtml(d, { canRecord: true, canDelete: true })}</div>
            <div class="npp-mt-2"><a href="javascript:void(0)" id="km-paydetail" class="npp-link">🏪 Xem chi tiết lượt tham gia →</a></div>`,
    });
    bindBack(back);
    bindPayoutSection(document.getElementById('km-paysec'), {
        data: d, participation: name, pointName, endpoint: PAY_EP, back: self,
        onDone: (r, alive) => { payChanged(); if (alive) self(); },
    });
    document.getElementById('km-paydetail').addEventListener('click', () => participationModal(name, self));
}

// Mục Trả thưởng trong modal lượt tham gia (chỉ lượt Đã duyệt) — tải lười, bỏ kết quả nếu modal đã đổi
async function loadPayBox(name, tok, pointName, self) {
    const box = () => {
        const b = document.getElementById('km-paybox');
        return b && b.dataset.tok === tok ? b : null;
    };
    try {
        const d = await api.call(PAY_EP.get, { name });
        const b = box();
        if (!b) return;
        b.innerHTML = payoutSectionHtml(d, { canRecord: true, canDelete: true });
        bindPayoutSection(b, {
            data: d, participation: name, pointName, endpoint: PAY_EP, back: self,
            onDone: (r, alive) => { payChanged(); if (alive) self(); },
        });
    } catch (err) {
        const b = box();
        if (!b) return;
        const t = payErrText(err);
        b.innerHTML = t.includes(SALEP_OLD)
            ? `<div class="npp-note-block npp-note-npp">⚠️ ${escapeHtml(t)}</div>`
            : `<div class="npp-text-sm npp-text-muted">Chưa tải được trả thưởng: ${escapeHtml(t)}</div>`;
    }
}

// ─── Xuất Excel (salep doc/10 §3 "/ql-km") ────────────────────────────────
// Mỗi tab gắn nút qua bindXl(id, job): job() đọc ĐÚNG dữ liệu tab vừa vẽ (closure lúc render → không lẫn tab /
// bộ lọc khác) và trả { base, scope?, sheets: [sheet chính, ...sheet phụ], note? } (null = job đã tự báo).
// Danh sách nhóm theo NPP (điểm bán, nhân viên, ảnh theo tháng, tham gia 1 chương trình) trải phẳng thành dòng có
// cột NPP. Phạm vi tên file: ToanKenh, hoặc tên NPP đang lọc (Trả thưởng). Dữ liệu đã do server gate quản lý kênh.
// Cột §3 mà promo_admin chỉ trả từ bản bổ sung doc/10 §4 (SĐT / địa chỉ điểm, toạ độ lượt, số lượt của điểm, CCCD /
// ngày nghỉ / số điểm phụ trách của NV, điểm đã duyệt / độ phủ của danh sách chương trình; địa chỉ điểm của dòng trả
// thưởng — salep payout.progress) đánh dấu `opt` = TÊN KEY: cột có mặt (đúng vị trí §3) khi server trả key đó — giá
// trị rỗng → ô trống; server cũ chưa có key → bỏ cột (không ra cột trống trơn). Có hay không cột theo PHIÊN BẢN
// server, không theo dữ liệu (CCCD chưa ai nhập vẫn ra cột).
function xlBtn(id, what) {
    return `<button id="${id}" type="button" class="npp-cn-btn" style="padding:7px 12px;font-size:.85rem;width:auto;flex:none;" aria-label="Xuất Excel ${escapeHtml(what)}">⬇️ Xuất Excel</button>`;
}
function bindXl(id, job) {
    const b = document.getElementById(id);
    if (b) b.addEventListener('click', () => runExport(b, job));
}
// Bỏ cột opt mà không dòng nào có key (server cũ).
function xlSheet(sh) {
    const rows = sh.rows || [];
    return { name: sh.name, rows, columns: sh.columns.filter((c) => !c.opt || rows.some((r) => c.opt in r)) };
}
// Nút khoá TỐI THIỂU chừng này ms (cùng khuyen-mai.js): file nhỏ dựng xong ~20–150ms, ngắn hơn khoảng cách 2 lần
// chạm của 1 double-tap (50–500ms) → chỉ khoá "khi đang dựng" vẫn ra 2 file.
const XL_LOCK_MS = 800;
/** Chống bấm 2 lần (disable khi đang dựng + tối thiểu XL_LOCK_MS) → dựng + tải; toast "Đã xuất N dòng" (N = số dòng sheet chính). */
async function runExport(btn, job) {
    if (!btn || btn.disabled) return;
    const label = btn.textContent;
    const t0 = Date.now();
    btn.disabled = true;
    btn.textContent = '⏳ Đang xuất…';
    try {
        const j = job();
        if (!j) return;
        const sheets = j.sheets.map(xlSheet);
        const n = sheets[0].rows.length;
        if (!n) { showToast('Không có dòng nào để xuất', 'warning'); return; }
        await downloadXlsx(fileStamp(j.scope || XL_ALL, j.base), sheets);
        if (j.note) showToast(`Đã xuất ${formatNumber(n)} dòng — ${j.note}`, 'warning', 6000);
        else showToast(`Đã xuất ${formatNumber(n)} dòng`, 'success');
    } catch (err) {
        console.error('[ql-km] xuất Excel', err);
        showToast('Lỗi xuất Excel: ' + ((err && err.message) || err), 'error', 5000);
    } finally {
        btn.textContent = label;
        setTimeout(() => { btn.disabled = false; }, Math.max(0, XL_LOCK_MS - (Date.now() - t0)));
    }
}

function xc(header, value, type = 'text', opt = null) { return { header, value, type, opt }; }   // opt = key server (xem trên)
const XC_STT = xc('STT', (r, i) => i + 1, 'int');
const XC_NPP = xc('NPP', (r) => r.npp);
const pctOf = (n, total) => (total ? (Number(n) || 0) / total * 100 : '');   // chưa có mẫu số → ô trống, không 0%
const coord = (v) => (Number(v) ? v : '');                                  // 0 / rỗng = chưa có toạ độ (như bản đồ)

// Nhóm theo NPP → mảng phẳng giữ thứ tự màn hình; mỗi dòng thêm `npp` = tên NPP của nhóm.
function flatGroups(groups, key) {
    const out = [];
    (groups || []).forEach((g) => (g[key] || []).forEach((x) => out.push({ ...x, npp: g.customer_name || g.customer })));
    return out;
}

// Tham gia trưng bày (§3, /ql-km thêm NPP). Nguồn: pending_ / rejected_participations hoặc participants_by_npp —
// SĐT / địa chỉ điểm, toạ độ lượt (của lượt, không phải của điểm) có từ bản bổ sung → opt. withReason: tab Từ chối
// luôn có cột Lý do từ chối; nơi khác theo key reject_reason (chi tiết chương trình có; Cần duyệt không trả → không
// có cột).
function partColumns(withReason) {
    return [
        XC_STT, XC_NPP,
        xc('Mã lượt', (r) => r.name),
        xc('Mã điểm', (r) => r.display_point),
        xc('Điểm bán', (r) => r.point_name || r.display_point),
        xc('SĐT điểm', (r) => r.point_phone, 'text', 'point_phone'),
        xc('Địa chỉ', (r) => r.point_address, 'text', 'point_address'),
        xc('Chương trình', (r) => r.program_name || r.promotion_program),
        xc('NV phụ trách', (r) => r.staff),
        xc('Trạng thái duyệt', (r) => r.workflow_state),
        xc('Lý do từ chối', (r) => (r.workflow_state === REJECTED ? r.reject_reason : ''), 'text', withReason ? null : 'reject_reason'),
        xc('Cập nhật', (r) => r.modified, 'datetime'),
        xc('Vĩ độ', (r) => coord(r.latitude), 'number', 'latitude'),
        xc('Kinh độ', (r) => coord(r.longitude), 'number', 'longitude'),
    ];
}

// Sheet Chương trình (§3). list = bảng tab Chương trình → thêm STT · Mã chương trình đầu, Chờ duyệt · Số NPP như
// màn hình; Thưởng/điểm = reward_per_point (0 = chưa đặt → trống). Điểm đã duyệt / Độ phủ: chi tiết 1 chương trình
// luôn có (coverage), programs() chỉ có từ bản bổ sung → opt.
function programColumns(list) {
    const cols = [
        xc('Chương trình', (p) => p.program_name || p.program),
        xc('Trạng thái', (p) => p.status),
        xc('Bắt đầu', (p) => p.start_date, 'date'),
        xc('Kết thúc', (p) => p.end_date, 'date'),
        xc('Thưởng/điểm', (p) => p.reward_per_point || '', 'int'),   // 0 = chưa đặt mức → trống (như màn hình)
        xc('Lượt tham gia', (p) => p.participations || 0, 'int'),
    ];
    if (list) cols.push(xc('Chờ duyệt', (p) => p.pending || 0, 'int'));
    cols.push(
        xc('Đã duyệt', (p) => p.approved || 0, 'int'),
        xc('Điểm đã duyệt', (p) => p.approved_points, 'int', 'approved_points'),
        xc('Độ phủ %', (p) => p.coverage_pct, 'percent', 'coverage_pct'),
    );
    if (!list) return cols;
    return [XC_STT, xc('Mã chương trình', (p) => p.program), ...cols, xc('Số NPP', (p) => p.npp_count || 0, 'int')];
}

// Điểm bán (§3, /ql-km thêm NPP sau STT) — points_by_npp (key Excel: tax_code, bank_*, creation, staff_name).
// Số lượt tham gia / Lượt đã duyệt (mọi chương trình, như point_detail.stats) có từ bản bổ sung → opt.
function pointColumns() {
    return [
        XC_STT, XC_NPP,
        xc('Mã điểm', (p) => p.name),
        xc('Tên điểm bán', (p) => p.point_name),
        xc('SĐT', (p) => p.phone),
        xc('Địa chỉ', (p) => p.address_line),
        xc('Mã số thuế', (p) => p.tax_code),
        xc('NV phụ trách', (p) => p.staff_name),
        xc('Trạng thái', (p) => (p.is_active ? 'Hoạt động' : 'Ngừng')),
        xc('Số lượt tham gia', (p) => p.participations, 'int', 'participations'),
        xc('Lượt đã duyệt', (p) => p.approved, 'int', 'approved'),
        xc('Chủ TK nhận thưởng', (p) => p.bank_account_name),
        xc('Số TK', (p) => p.bank_account_no),
        xc('Ngân hàng', (p) => p.bank_name),
        xc('Vĩ độ', (p) => coord(p.latitude), 'number'),
        xc('Kinh độ', (p) => coord(p.longitude), 'number'),
        xc('Ngày tạo', (p) => p.creation, 'date'),
    ];
}

// Nhân viên (§3 + NPP) — staff_by_npp: CCCD / ngày nghỉ / số điểm phụ trách (trong NPP của hồ sơ) có từ bản bổ sung
// → opt; Trạng thái "Đã nghỉ" theo resigned (server cũ không có → Hoạt động / Tạm dừng như màn hình).
function staffStatus(s) { return s.resigned ? 'Đã nghỉ' : (s.active ? 'Hoạt động' : 'Tạm dừng'); }
function staffColumns() {
    return [
        XC_STT, XC_NPP,
        xc('Mã NV', (s) => s.name),
        xc('Họ tên', (s) => s.full_name),
        xc('SĐT (đăng nhập)', (s) => s.phone),
        xc('CCCD', (s) => s.cccd, 'text', 'cccd'),
        xc('Trạng thái', staffStatus),
        xc('Ngày nghỉ', (s) => (s.resigned ? s.left_on : ''), 'date', 'left_on'),
        xc('Số điểm phụ trách', (s) => s.points, 'int', 'points'),
        xc('Lượt tham gia', (s) => s.total || 0, 'int'),
        xc('Đã duyệt', (s) => s.approved || 0, 'int'),
        xc('Tỷ lệ duyệt %', (s) => pctOf(s.approved, s.total), 'percent'),
    ];
}

// Trả thưởng — sheet Chi tiết (§3, có NPP) + Tổng hợp. Lần chưa trả → ô ngày / số ảnh trống. Địa chỉ điểm: opt theo key
// point_address (salep payout.progress chưa cập nhật → bỏ cột).
function payColumns(rewardOf) {
    const day = (x) => (x ? x.payout_date : '');
    const pics = (x) => (x ? x.photos || 0 : '');
    return [
        XC_STT,
        xc('Chương trình', (r) => r.program_name || r.promotion_program),
        xc('Mã lượt', (r) => r.participation),
        xc('Mã điểm', (r) => r.display_point),
        xc('Điểm bán', (r) => r.point_name || r.display_point),
        xc('SĐT', (r) => r.point_phone),
        xc('Địa chỉ', (r) => r.point_address, 'text', 'point_address'),
        xc('NV phụ trách', (r) => r.staff_name || r.owner),
        xc('NPP', (r) => r.distributor_name || r.distributor),
        xc('Lần 1 – ngày', (r) => day(r.round_1), 'date'),
        xc('Lần 1 – số ảnh', (r) => pics(r.round_1), 'int'),
        xc('Lần 2 – ngày', (r) => day(r.round_2), 'date'),
        xc('Lần 2 – số ảnh', (r) => pics(r.round_2), 'int'),
        xc('Trạng thái', (r) => PAY_STATUS[r.status] || r.status),
        xc('Thưởng/điểm', rewardOf, 'int'),
        xc('Chủ TK nhận thưởng', (r) => r.point_bank_account_name),
        xc('Số TK', (r) => r.point_bank_account_no),
        xc('Ngân hàng', (r) => r.point_bank_name),
    ];
}
function paySummaryColumns() {
    return [
        xc('Chương trình', (p) => p.program_name || p.program),
        xc('Trạng thái CT', (p) => p.status),
        xc('Đủ điều kiện', (p) => p.eligible || 0, 'int'),
        xc('Đã trả lần 1', (p) => p.paid_1 || 0, 'int'),
        xc('% lần 1', (p) => pctOf(p.paid_1, p.eligible), 'percent'),
        xc('Đã trả lần 2', (p) => p.paid_2 || 0, 'int'),
        xc('% lần 2', (p) => pctOf(p.paid_2, p.eligible), 'percent'),
    ];
}

// Ảnh theo tháng (tháng đang xem): mỗi điểm đang hoạt động 1 dòng, theo NPP như màn hình (Chưa cập nhật trước).
function photoColumns(month) {
    return [
        XC_STT, XC_NPP,
        xc('Mã điểm', (p) => p.point),
        xc('Tên điểm bán', (p) => p.point_name),
        xc('SĐT', (p) => p.phone),
        xc('Địa chỉ', (p) => p.address_line),
        xc(month ? `Trạng thái tháng ${month}` : 'Trạng thái', (p) => (p.updated ? 'Đã cập nhật' : 'Chưa cập nhật')),
        xc('Ảnh gần nhất', (p) => p.last_shot || (p.updated ? '' : 'Chưa có ảnh'), 'date'),
        xc('Số ngày từ ảnh gần nhất', (p) => p.days_since, 'int'),
    ];
}
function exportPhoto(d) {
    const rows = [];
    (d.npps || []).forEach((g) => {
        const npp = g.customer_name || g.customer;
        (g.pending || []).forEach((p) => rows.push({ ...p, npp, updated: false }));
        (g.updated || []).forEach((p) => rows.push({ ...p, npp, updated: true }));
    });
    const month = String(d.month_label || d.month || '');
    return {
        base: 'AnhTheoThang',
        sheets: [{ name: month ? `Ảnh tháng ${month.replace(/\//g, '-')}` : 'Ảnh theo tháng', columns: photoColumns(month), rows }],
    };
}

// Chi tiết 1 chương trình: mọi lượt tham gia (participants_by_npp trải phẳng) + sheet "Chương trình" 1 dòng.
function exportProgramDetail(program, d) {
    const pg = d.program || {}, cov = d.coverage || {}, t = d.totals || {};
    const name = pg.program_name || program;
    const rows = [];
    (d.participants_by_npp || []).forEach((g) => (g.items || []).forEach((x) => rows.push({
        ...x, npp: g.customer_name || g.customer, program_name: name, modified: x.date,
    })));
    const summary = {
        ...pg, program: pg.name || program, program_name: name,
        participations: t.participations || 0, approved: t.approved || 0,
        approved_points: cov.approved_points || 0, coverage_pct: cov.pct || 0,
    };
    return {
        base: 'ThamGiaTrungBay',
        sheets: [
            { name: 'Tham gia trưng bày', columns: partColumns(false), rows },
            { name: 'Chương trình', columns: programColumns(false), rows: [summary] },
        ],
    };
}

// Trả thưởng: Chi tiết = lượt theo ĐỦ bộ lọc (chương trình + NPP ở server; trạng thái / phụ trách / tìm ở client —
// toàn bộ dòng lọc, không chỉ trang đang xem); Tổng hợp = payout_progress.programs (theo NPP đang lọc; đang lọc 1
// chương trình → chỉ chương trình đó). Phạm vi tên file = NPP đang lọc hoặc ToanKenh.
function exportPayout() {
    if (!_pay) { showToast('Dữ liệu trả thưởng chưa tải xong', 'warning'); return null; }
    const all = _pay.rows || [];
    const programs = _pay.programs || [];
    // Thưởng/điểm: key reward_per_point của dòng (salep mới) → thiếu thì lấy theo chương trình
    const reward = new Map();
    [..._payPrograms, ...programs].forEach((p) => { if (p.reward_per_point) reward.set(p.program, p.reward_per_point); });
    return {
        base: 'TraThuong', scope: payNppName() || XL_ALL,
        sheets: [
            { name: 'Chi tiết', columns: payColumns((r) => r.reward_per_point || reward.get(r.promotion_program) || ''), rows: filterPayRows(all, _payf) },
            { name: 'Tổng hợp', columns: paySummaryColumns(), rows: _payProg ? programs.filter((p) => p.program === _payProg) : programs },
        ],
        note: all.length >= PAY_ROWS_LIMIT
            ? `chi tiết chỉ gồm ${formatNumber(PAY_ROWS_LIMIT)} lượt đầu, chọn 1 chương trình / NPP để xuất đủ` : '',
    };
}
