// Giao diện QUẢN LÝ TÀI KHOẢN NPP (trang #/ql-tk): modal link/QR đăng nhập, tạo tài khoản cho
// NPP có sẵn, tạo NPP mới, chọn NPP. Port từ app cusnext (components/account-ui.js) — khác:
// khoá về kênh NPP (không chọn kênh) + tài khoản mới được cấp role như tài khoản NPP đang có.
// Quyền thật do server kiểm (npp.api.accounts.* → guard_manager).

import { html } from '../lib/dom.js';
import { escapeHtml, debounce } from '../lib/format.js';
import * as api from '../lib/api.js';
import { showModal, closeModal, modalRun } from './modal.js';
import { showToast } from './toast.js';
import { renderQR } from './qr.js';

const ACC = 'npp.api.accounts.';
const acc = (name, args) => api.call(ACC + name, args);
const val = (id) => (document.getElementById(id)?.value || '').trim();
/** Bỏ các khoá rỗng (null/undefined/'') trước khi gửi. */
const clean = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => v !== null && v !== undefined && v !== ''));
const rolesNote = (roles) => (roles && roles.length
    ? `Quyền được cấp: <strong>${roles.map(escapeHtml).join(', ')}</strong> (như các tài khoản NPP đang dùng).`
    : '⚠️ Chưa xác định được role cho tài khoản NPP — tài khoản mới có thể chưa đặt hàng được. Khai <code>npp_account_roles</code> trong site_config.');

async function copy(text) {
    try {
        if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch { /* rơi xuống cách cũ */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
}

/** Khoá nút trong lúc chạy `fn` (chống bấm 2 lần), báo lỗi bằng toast. */
async function busy(btn, label, fn) {
    if (!btn || btn.disabled) return;
    const old = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `⏳ ${label}`;
    try {
        return await fn();
    } catch (err) {
        showToast(err.message || 'Có lỗi xảy ra', 'error', 6000);
    } finally {
        if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; }
    }
}

// ─── Modal link + QR đăng nhập ────────────────────────────────────────────
/**
 * @param {{user, login_url, full_name?, customer_name?}} a  kết quả create_account / login_link
 * @param {function} [onChange]  gọi sau khi cấp lại link
 */
export function showLoginLink(a, onChange) {
    const who = [a.full_name, a.customer_name].filter(Boolean).join(' — ') || a.user;
    const body = html`
        <div class="npp-text-center">
            <div class="npp-font-bold">${escapeHtml(who)}</div>
            <div class="npp-text-sm npp-text-muted">${escapeHtml(a.user)}</div>
            <div id="npp-acc-qr" class="npp-qr-box"></div>
            <p class="npp-text-sm npp-text-muted">
                NPP <strong>quét mã QR</strong> hoặc <strong>mở link</strong> là vào thẳng, không cần mật khẩu.
                Máy đã mở link sẽ <strong>tự giữ đăng nhập</strong> cho các lần sau.
            </p>
        </div>
        <input id="npp-acc-url" class="npp-cn-input npp-w-full" readonly value="${escapeHtml(a.login_url)}" aria-label="Link đăng nhập">
        <div class="npp-btn-grid npp-mt-3">
            <button class="npp-btn-primary" id="npp-acc-copy" type="button"><i class="fas fa-copy"></i> Sao chép link</button>
            <button class="npp-btn-primary" id="npp-acc-share" type="button"><i class="fas fa-share-nodes"></i> Chia sẻ</button>
        </div>
        <div class="npp-callout npp-mt-3">
            ⚠️ Link này <strong>tương đương mật khẩu</strong> — chỉ gửi đúng người. Lộ link hoặc NPP đổi máy:
            bấm <strong>Cấp lại link</strong> để vô hiệu link cũ và đăng xuất mọi thiết bị.
        </div>
        ${a.roles ? `<p class="npp-text-sm npp-text-muted npp-mt-2">${rolesNote(a.roles)}</p>` : ''}
        <button class="npp-cn-btn npp-w-full npp-mt-3" id="npp-acc-reset" type="button"><i class="fas fa-rotate"></i> Cấp lại link (vô hiệu link cũ)</button>
    `;
    showModal({ title: '🔑 Link &amp; QR đăng nhập', body });
    renderQR(document.getElementById('npp-acc-qr'), a.login_url, 210);

    document.getElementById('npp-acc-url').addEventListener('focus', (e) => e.target.select());
    document.getElementById('npp-acc-copy').addEventListener('click', async () => {
        const ok = await copy(a.login_url);
        showToast(ok ? 'Đã sao chép link đăng nhập' : 'Không sao chép được — hãy chọn và sao chép thủ công', ok ? 'success' : 'error');
    });
    const shareBtn = document.getElementById('npp-acc-share');
    if (!navigator.share) shareBtn.hidden = true;
    shareBtn.addEventListener('click', () => {
        navigator.share({ title: 'Link đăng nhập NPP Portal', text: `Link đăng nhập của ${who}`, url: a.login_url }).catch(() => {});
    });
    document.getElementById('npp-acc-reset').addEventListener('click', (e) => {
        if (!confirm('Cấp lại link? Link/QR cũ sẽ hết hiệu lực và tài khoản bị đăng xuất khỏi mọi thiết bị.')) return;
        busy(e.currentTarget, 'Đang cấp lại…', async () => {
            const fresh = await acc('reset_login_link', { user: a.user });
            showToast('Đã cấp link mới', 'success');
            showLoginLink({ ...a, ...fresh }, onChange);
            if (onChange) onChange();
        });
    });
}

/** Lấy link hiện tại của 1 tài khoản rồi mở modal. */
export async function openLoginLink(account, onChange) {
    const live = modalRun();
    try {
        const link = await acc('login_link', { user: account.user });
        if (live()) showLoginLink({ ...account, ...link }, onChange);
    } catch (err) {
        if (live()) showToast(err.message, 'error', 6000);
    }
}

// ─── Tạo tài khoản cho khách CÓ SẴN ───────────────────────────────────────
/**
 * @param {{customer, customer_name}} c
 * @param {function} [onDone]  gọi sau khi tạo xong (để tải lại danh sách)
 */
export function openCreateAccount(c, onDone) {
    const body = html`
        <div class="npp-callout">NPP: <strong>${escapeHtml(c.customer_name || c.customer)}</strong>
            <span class="npp-text-sm npp-text-muted">(${escapeHtml(c.customer)})</span></div>
        <label class="npp-cn-flabel npp-mt-3" for="npp-na-name">Tên người dùng</label>
        <input id="npp-na-name" class="npp-cn-input npp-w-full" value="${escapeHtml(c.customer_name || '')}" placeholder="VD: Chị Lan (kế toán)">
        <label class="npp-cn-flabel npp-mt-3" for="npp-na-phone">Số điện thoại (tuỳ chọn)</label>
        <input id="npp-na-phone" class="npp-cn-input npp-w-full" inputmode="tel" placeholder="09xxxxxxxx">
        <p class="npp-text-sm npp-text-muted npp-mt-2">Tài khoản đăng nhập bằng link / mã QR — không cần mật khẩu.
            Một NPP có thể có nhiều tài khoản (mỗi người một link).</p>
        <p class="npp-text-sm npp-text-muted npp-mt-2" id="npp-na-roles"></p>
    `;
    const footer = '<button class="npp-btn-primary" id="npp-na-save" type="button"><i class="fas fa-user-plus"></i> Tạo tài khoản</button>';
    showModal({ title: 'Tạo tài khoản đăng nhập', body, footer });
    loadRolesNote('npp-na-roles');
    document.getElementById('npp-na-save').addEventListener('click', (e) => {
        busy(e.currentTarget, 'Đang tạo…', async () => {
            const a = await acc('create_account', clean({
                customer: c.customer, full_name: val('npp-na-name'), phone: val('npp-na-phone') }));
            showToast('Đã tạo tài khoản', 'success');
            if (onDone) onDone(a);
            showLoginLink(a, onDone);
        });
    });
}

// ─── Tạo NPP mới (+ tài khoản) ────────────────────────────────────────────
async function loadRolesNote(id) {
    try {
        const roles = await acc('new_account_roles');
        const el = document.getElementById(id);
        if (el) el.innerHTML = rolesNote(roles);
    } catch { /* ghi chú phụ — lỗi thì bỏ qua */ }
}

/**
 * Tạo Customer mới trong nhóm NPP (server ép nhóm) + tài khoản đăng nhập.
 * @param {function} [onDone]
 */
export async function openCreateCustomer(onDone) {
    const live = modalRun();
    let territories = [];
    try {
        territories = await acc('territories');
    } catch (err) {
        if (live()) showToast(err.message, 'error', 6000);
        return;
    }
    if (!live()) return;
    const body = html`
        <label class="npp-cn-flabel" for="npp-nc-name">Tên NPP *</label>
        <input id="npp-nc-name" class="npp-cn-input npp-w-full" placeholder="VD: NPP Hải Dương — Anh Tuấn">
        <div class="npp-form-2 npp-mt-3">
            <div><label class="npp-cn-flabel" for="npp-nc-terr">Khu vực (tỉnh)</label>
                <select id="npp-nc-terr" class="npp-cn-input npp-w-full">
                    <option value="">— Không chọn —</option>
                    ${territories.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
                </select></div>
            <div><label class="npp-cn-flabel" for="npp-nc-phone">Số điện thoại</label>
                <input id="npp-nc-phone" class="npp-cn-input npp-w-full" inputmode="tel" placeholder="09xxxxxxxx"></div>
        </div>
        <div class="npp-form-2 npp-mt-3">
            <div><label class="npp-cn-flabel" for="npp-nc-tax">Mã số thuế</label>
                <input id="npp-nc-tax" class="npp-cn-input npp-w-full" inputmode="numeric"></div>
            <div><label class="npp-cn-flabel" for="npp-nc-addr">Địa chỉ</label>
                <input id="npp-nc-addr" class="npp-cn-input npp-w-full" placeholder="Số nhà, đường, phường/xã"></div>
        </div>
        <label class="npp-check npp-mt-3"><input type="checkbox" id="npp-nc-acc" checked> Tạo luôn tài khoản đăng nhập (link / QR)</label>
        <p class="npp-text-sm npp-text-muted npp-mt-2">NPP được tạo thẳng trên ERPNext (Customer, nhóm NPP).</p>
        <p class="npp-text-sm npp-text-muted npp-mt-2" id="npp-nc-roles"></p>
    `;
    const footer = '<button class="npp-btn-primary" id="npp-nc-save" type="button"><i class="fas fa-plus"></i> Tạo NPP</button>';
    showModal({ title: 'Tạo NPP mới', body, footer });
    loadRolesNote('npp-nc-roles');
    document.getElementById('npp-nc-save').addEventListener('click', (e) => {
        const customer_name = val('npp-nc-name');
        if (!customer_name) return showToast('Nhập tên NPP', 'warning');
        busy(e.currentTarget, 'Đang tạo…', async () => {
            const still = modalRun();
            const r = await acc('create_customer', clean({
                customer_name, territory: val('npp-nc-terr'), phone: val('npp-nc-phone'),
                tax_id: val('npp-nc-tax'), address: val('npp-nc-addr'),
                with_account: document.getElementById('npp-nc-acc').checked ? 1 : 0 }));
            showToast(`Đã tạo NPP ${r.customer_name}`, 'success');
            if (onDone) onDone(r);
            if (r.account) showLoginLink({ ...r.account, full_name: r.customer_name, customer_name: r.customer_name }, onDone);
            else if (still()) closeModal();
        });
    });
}

// ─── Chọn NPP có sẵn ───────────────────────────────────────────────
/**
 * @param {{title?: string}} opts
 * @param {function} onPick  ({customer, customer_name, customer_group, accounts}) => void
 */
export function pickCustomer(opts, onPick) {
    const body = html`
        <input id="npp-pk-q" class="npp-cn-input npp-w-full" placeholder="Tìm theo tên, mã NPP, mã số thuế…" autocomplete="off">
        <div id="npp-pk-list" class="npp-pick-list npp-mt-3"><div class="npp-skeleton" style="height:120px;"></div></div>
    `;
    showModal({ title: opts.title || 'Chọn NPP', body });
    const list = document.getElementById('npp-pk-list');
    let rows = [], seq = 0;
    async function search(q) {
        const mine = ++seq;
        try {
            const r = await acc('search_customers', clean({ q, limit: 30 }));
            if (mine !== seq) return;     // kết quả cũ về muộn → bỏ
            rows = r;
            list.innerHTML = rows.length ? rows.map((c, i) => html`
                <button type="button" class="npp-pick-row" data-i="${i}">
                    <span><strong>${escapeHtml(c.customer_name)}</strong>
                        <span class="npp-text-sm npp-text-muted">${escapeHtml(c.customer)}${c.territory ? ' · ' + escapeHtml(c.territory) : ''}</span></span>
                    <span class="npp-pick-meta">
                        ${c.accounts ? `<span class="npp-badge npp-badge-success">${c.accounts} TK</span>` : ''}
                    </span>
                </button>`).join('')
                : '<div class="npp-text-sm npp-text-muted">Không tìm thấy NPP. Có thể tạo NPP mới.</div>';
        } catch (err) {
            if (mine === seq) list.innerHTML = `<div class="npp-text-sm npp-text-muted">${escapeHtml(err.message)}</div>`;
        }
    }
    list.addEventListener('click', (e) => {
        const b = e.target.closest('.npp-pick-row');
        if (b) onPick(rows[parseInt(b.dataset.i, 10)]);
    });
    document.getElementById('npp-pk-q').addEventListener('input', debounce((e) => search(e.target.value.trim()), 250));
    search('');
}

// ─── Thao tác trên 1 tài khoản ────────────────────────────────────────────
export async function setAccountActive(account, active) {
    if (!active && !confirm(`Khoá tài khoản ${account.full_name || account.user}? Tài khoản sẽ bị đăng xuất ngay.`)) return false;
    try {
        await acc('set_active', { user: account.user, active: active ? 1 : 0 });
        showToast(active ? 'Đã mở khoá tài khoản' : 'Đã khoá tài khoản', 'success');
        return true;
    } catch (err) {
        showToast(err.message, 'error', 6000);
        return false;
    }
}

/** Gán tài khoản sang khách khác (chọn khách có sẵn). */
export function reassignAccount(account, onDone) {
    pickCustomer({ title: `Gán "${account.full_name || account.user}" cho NPP…` }, async (c) => {
        if (c.customer === account.customer) return closeModal();
        if (!confirm(`Chuyển tài khoản sang NPP "${c.customer_name}"? Tài khoản sẽ thấy dữ liệu của NPP mới.`)) return;
        const live = modalRun();
        try {
            await acc('assign_customer', { user: account.user, customer: c.customer });
            if (live()) closeModal();
            showToast('Đã gán NPP cho tài khoản', 'success');
            if (onDone) onDone();
        } catch (err) {
            showToast(err.message, 'error', 6000);
        }
    });
}

/** HTML danh sách tài khoản (thẻ) + nút thao tác. Gắn sự kiện bằng bindAccountList(). */
export function accountListHtml(rows, { showCustomer = true } = {}) {
    return rows.map((a, i) => html`
        <div class="npp-card npp-acc-row ${a.enabled ? '' : 'npp-acc-off'}" data-i="${i}">
            <div class="npp-acc-main">
                <div class="npp-font-bold">${escapeHtml(a.full_name || a.user)}
                    ${a.enabled ? '' : '<span class="npp-badge npp-badge-danger">Đã khoá</span>'}
                    ${a.has_link ? '' : '<span class="npp-badge npp-badge-muted">Chưa cấp link</span>'}</div>
                ${showCustomer ? html`<div class="npp-text-sm"><a class="npp-link" href="#/ql-npp?c=${encodeURIComponent(a.customer)}">${escapeHtml(a.customer_name)}</a></div>` : ''}
                <div class="npp-text-sm npp-text-muted">${escapeHtml(a.mobile_no || a.user)}
                    · ${a.last_active ? 'Hoạt động: ' + escapeHtml(String(a.last_active).slice(0, 16)) : 'Chưa đăng nhập'}</div>
            </div>
            <div class="npp-acc-acts">
                <button type="button" class="npp-cn-btn" data-act="link" ${a.enabled ? '' : 'disabled'}><i class="fas fa-qrcode"></i> Link / QR</button>
                <button type="button" class="npp-cn-btn" data-act="assign"><i class="fas fa-right-left"></i> Gán NPP</button>
                <button type="button" class="npp-cn-btn" data-act="toggle">${a.enabled
                    ? '<i class="fas fa-lock"></i> Khoá' : '<i class="fas fa-lock-open"></i> Mở khoá'}</button>
            </div>
        </div>`).join('');
}

/** Gắn sự kiện cho danh sách do accountListHtml() dựng. `reload` = tải lại danh sách. */
export function bindAccountList(root, rows, reload) {
    root.onclick = async (e) => {
        const btn = e.target.closest('button[data-act]');
        if (!btn) return;
        const a = rows[parseInt(btn.closest('.npp-acc-row').dataset.i, 10)];
        if (btn.dataset.act === 'link') openLoginLink(a, reload);
        else if (btn.dataset.act === 'assign') reassignAccount(a, reload);
        else if (btn.dataset.act === 'toggle' && await setAccountActive(a, !a.enabled)) reload();
    };
}
