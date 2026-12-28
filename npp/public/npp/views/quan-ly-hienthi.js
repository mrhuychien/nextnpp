// QUẢN LÝ KÊNH — ẨN / HIỆN sản phẩm, nhóm sản phẩm trên form đặt hàng /npp: cho CẢ KÊNH NPP
// hoặc cho TỪNG NPP. Danh sách sản phẩm = đúng danh sách của form đặt hàng (views/_config.js).
// Bộ luật dùng chung với app cusnext (ẩn ở đây thì /cus cũng ẩn) — server: npp.api.hienthi.

import { html, loadInto, allParts } from '../lib/dom.js';
import { formatNumber, escapeHtml } from '../lib/format.js';
import * as api from '../lib/api.js';
import { banner } from '../components/banner.js';
import { emptyState } from '../components/empty-state.js';
import { showToast } from '../components/toast.js';
import { closeModal } from '../components/modal.js';
import { pickCustomer } from '../components/account-ui.js';
import { ITEM_GROUPS, cleanItemName } from './_config.js';

const GROUP = 'Customer Group', CUSTOMER = 'Customer';
const M = 'npp.api.hienthi.';
const ALL_CODES = [...new Set(Object.values(ITEM_GROUPS).flatMap((g) => g.items))];
const SOURCE_NOTE = { channel: 'theo kênh', group: 'theo nhóm sản phẩm', own: 'cài riêng', default: '' };
let channel = 'NPP';     // tên nhóm khách NPP (server trả ở status)
let target = null;       // { party_type, party }
let data = null;         // get_settings()

function navBar(active) {
    const items = [['#/quan-ly', 'ov', '📊 Tổng quan'], ['#/ql-sp', 'sp', '📦 Sản phẩm'], ['#/ql-npp', 'npp', '🔍 Chi tiết NPP'],
                   ['#/ql-target', 'tg', '🎯 Mục tiêu'], ['#/ql-alert', 'al', '🔔 Cần xử lý'],
                   ['#/ql-debt', 'db', '💰 Công nợ'], ['#/ql-tet', 'tet', '🧧 Tết'], ['#/ql-ds', 'ds', '📅 DS tháng'], ['#/ql-km', 'km', '🎁 Khuyến mại'], ['#/ql-bot', 'bot', '🥣 Hàng bột'], ['#/ql-tk', 'tk', '🔑 Tài khoản'], ['#/ql-ht', 'ht', '🛍️ Ẩn/hiện SP'], ['#/ql-ld', 'ld', '🧾 Làm đơn']];
    return `<div class="npp-ql-nav">${items.map(([h, k, l]) =>
        `<a href="${h}" class="${k === active ? 'npp-active' : ''}">${l}</a>`).join('')}</div>`;
}

export async function render({ container, query }) {
    data = null;
    container.innerHTML = html`
        ${banner({ title: 'Ẩn / hiện sản phẩm', subtitle: 'Sản phẩm trên form đặt hàng — cho cả kênh NPP hoặc từng NPP' })}
        ${navBar('ht')}
        <div id="npp-ht-top"><div class="npp-skeleton" style="height:120px;"></div></div>
        <div id="npp-ht-body" class="npp-mt-3"></div>
    `;
    const top = document.getElementById('npp-ht-top');
    let st;
    const got = await loadInto(top, {
        get: () => api.call(M + 'status'),
        draw: (d) => { st = d; },
        fail: (err) => { top.innerHTML = emptyState({ icon: '⚠️', title: 'Không mở được cài đặt', message: err.message }); },
    });
    if (!got) return got;
    if (!st.ready) {
        top.innerHTML = emptyState({
            icon: '🧩', title: 'Chưa dùng được trên site này',
            message: 'Chức năng ẩn / hiện dùng chung bộ luật với app cusnext. Cần cài cusnext trên site (bench install-app cusnext) rồi chạy bench migrate.' });
        return true;
    }
    channel = st.channel || 'NPP';
    // ?c=<NPP> → cài cho 1 NPP; mặc định (hoặc ?k=1) → cả kênh.
    target = query && query.c ? { party_type: CUSTOMER, party: query.c } : { party_type: GROUP, party: channel };
    const isAll = target.party_type === GROUP;

    top.innerHTML = html`
        <div class="npp-card">
            <div class="npp-cn-flabel">Cài đặt cho</div>
            <div class="npp-btn-grid npp-mt-2">
                <a class="npp-cn-btn npp-ht-pick ${isAll ? 'npp-active' : ''}" href="#/ql-ht">🏷️ Cả kênh NPP</a>
                <button class="npp-cn-btn npp-ht-pick ${isAll ? '' : 'npp-active'}" id="npp-ht-pick" type="button">👤 Chọn 1 NPP…</button>
            </div>
            <div id="npp-ht-targets" class="npp-mt-3"></div>
        </div>`;
    document.getElementById('npp-ht-pick').addEventListener('click', () => {
        pickCustomer({ title: 'Cài ẩn / hiện cho NPP…' }, (c) => {
            closeModal();
            location.hash = '#/ql-ht?c=' + encodeURIComponent(c.customer);
        });
    });
    return allParts([loadSettings(), loadTargets()]);
}

/** Nút Làm mới. Lần mở trước chưa qua được bước kiểm cusnext (lỗi / chưa cài) → dựng lại từ đầu. */
export function refresh({ container, query }) {
    if (!document.getElementById('npp-ht-targets')) return render({ container, query });
    return allParts([loadSettings(true), loadTargets(true)]);
}

function loadTargets(keep = false) {
    const root = document.getElementById('npp-ht-targets');
    return loadInto(root, {
        keep,
        get: () => api.call(M + 'targets'),
        draw: (rows) => {
            if (!rows.length) { root.innerHTML = ''; return; }
            root.innerHTML = html`
            <div class="npp-cn-flabel">Đang có cài đặt riêng</div>
            <div class="npp-chip-row npp-mt-2">
                ${rows.map((t) => html`<a class="npp-chip" href="#/ql-ht${t.party_type === GROUP ? '' : '?c=' + encodeURIComponent(t.party)}">
                    ${t.party_type === GROUP ? '🏷️ Cả kênh NPP' : '👤 ' + escapeHtml(t.party_name)}
                    <span class="npp-text-muted">${t.hidden ? `ẩn ${formatNumber(t.hidden)}` : ''}${t.hidden && t.shown ? ' · ' : ''}${t.shown ? `mở ${formatNumber(t.shown)}` : ''}</span>
                </a>`).join('')}
            </div>`;
        },
        fail: () => { /* danh sách phụ — lỗi thì bỏ qua */ },
    });
}

function loadSettings(keep = false) {
    const root = document.getElementById('npp-ht-body');
    return loadInto(root, {
        keep,
        get: () => api.call(M + 'get_settings', { ...target, codes: JSON.stringify(ALL_CODES) }),
        draw: (d) => { data = d; draw(); },
        fail: (err) => { root.innerHTML = emptyState({ icon: '⚠️', title: 'Không tải được cài đặt', message: err.message }); },
    });
}

function switchHtml(scopeType, scope, row) {
    return html`
        <span class="npp-ht-note ${row.source === 'own' ? 'npp-ht-own' : ''}">${SOURCE_NOTE[row.source] || ''}</span>
        <button type="button" class="npp-switch ${row.visible ? 'npp-on' : ''}" role="switch" aria-checked="${row.visible ? 'true' : 'false'}"
                data-st="${scopeType}" data-s="${escapeHtml(scope)}" aria-label="${row.visible ? 'Đang hiện' : 'Đang ẩn'}">
            <span></span>
        </button>`;
}

function draw() {
    const root = document.getElementById('npp-ht-body');
    const byCode = Object.fromEntries(data.items.map((i) => [i.item_code, i]));
    const byGroup = Object.fromEntries(data.groups.map((g) => [g.item_group, g]));
    const isCustomer = data.party_type === CUSTOMER;
    const hiddenCount = data.items.filter((i) => !i.visible).length;

    root.innerHTML = html`
        <div class="npp-card">
            <div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap npp-gap-2">
                <div>
                    <div class="npp-font-bold">${isCustomer ? '👤 ' + escapeHtml(data.party_name) : '🏷️ Cả kênh NPP'}</div>
                    <div class="npp-text-sm npp-text-muted">
                        ${isCustomer ? 'Riêng NPP này' : 'Áp dụng cho mọi NPP'}
                        · đang ẩn <strong>${formatNumber(hiddenCount)}</strong> / ${formatNumber(data.items.length)} sản phẩm
                    </div>
                </div>
                <button class="npp-cn-btn" id="npp-ht-reset" type="button" ${data.own_rules ? '' : 'disabled'}><i class="fas fa-rotate-left"></i> Xoá cài đặt riêng (${formatNumber(data.own_rules)})</button>
            </div>
            <p class="npp-text-sm npp-text-muted npp-mt-2">
                Gạt tắt = <strong>ẩn</strong> khỏi form đặt hàng, có hiệu lực ngay lần NPP mở form kế tiếp (NPP cũng không đặt được qua đường khác).
                ${isCustomer ? 'Cài ở đây <strong>đè</strong> cài đặt của cả kênh.' : 'Từng NPP có thể được cài riêng để đè cài đặt này.'}
                Cài theo sản phẩm đè cài theo nhóm sản phẩm.
            </p>
        </div>
        ${Object.values(ITEM_GROUPS).map((tab) => {
            const items = tab.items.map((c) => byCode[c]).filter(Boolean);
            if (!items.length) return '';
            // Nhóm sản phẩm (ERP) của các mã trong tab — thường đúng 1 nhóm = cả tab.
            const groups = [...new Set(items.map((i) => i.item_group).filter(Boolean))];
            return html`<div class="npp-card npp-mt-3">
                <h3 class="npp-font-bold">${tab.icon} ${escapeHtml(tab.label)}</h3>
                ${groups.map((g) => html`<div class="npp-ht-row npp-ht-group">
                    <div class="npp-ht-name"><strong>Cả nhóm: ${escapeHtml(g)}</strong>
                        <span class="npp-text-sm npp-text-muted">${formatNumber(items.filter((i) => i.item_group === g).length)} sản phẩm</span></div>
                    ${switchHtml('Item Group', g, byGroup[g] || { visible: true, source: 'default' })}
                </div>`).join('')}
                ${items.map((i) => html`<div class="npp-ht-row ${i.visible ? '' : 'npp-ht-off'}">
                    <div class="npp-ht-name">${escapeHtml(cleanItemName(i.item_name))}
                        <span class="npp-text-sm npp-text-muted">${escapeHtml(i.item_code)}</span></div>
                    ${switchHtml('Item', i.item_code, i)}
                </div>`).join('')}
            </div>`;
        }).join('')}
    `;

    root.querySelectorAll('.npp-switch').forEach((btn) => btn.addEventListener('click', () => toggle(btn)));
    document.getElementById('npp-ht-reset').addEventListener('click', async (e) => {
        if (!confirm(`Xoá toàn bộ cài đặt riêng của ${isCustomer ? '"' + data.party_name + '"' : 'cả kênh NPP'}? Sản phẩm sẽ hiển thị theo ${isCustomer ? 'cài đặt của kênh' : 'mặc định (hiện hết)'}.`)) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
            await api.call(M + 'clear_rules', { ...target });
            afterChange('Đã xoá cài đặt riêng');
        } catch (err) {
            showToast(err.message, 'error', 6000);
            btn.disabled = false;
        }
    });
}

async function toggle(btn) {
    if (btn.disabled) return;
    const visible = !btn.classList.contains('npp-on');
    btn.disabled = true;
    try {
        await api.call(M + 'set_rule', { ...target, scope_type: btn.dataset.st, scope: btn.dataset.s, visible: visible ? 1 : 0 });
        afterChange(visible ? 'Đã hiện' : 'Đã ẩn');
    } catch (err) {
        showToast(err.message, 'error', 6000);
        btn.disabled = false;
    }
}

// Sau mỗi thay đổi: tải lại bảng từ server (1 thay đổi ở nhóm làm đổi trạng thái nhiều dòng).
async function afterChange(message) {
    showToast(message, 'success', 1500);
    const y = window.scrollY;
    if (await loadSettings() === null) return;     // đã sang màn khác → không cuộn màn đó
    window.scrollTo(0, y);
    loadTargets();
}
