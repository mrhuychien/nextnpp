// QUẢN LÝ KÊNH — tài khoản đăng nhập của NPP: tạo (cho NPP có sẵn / NPP mới), xem lại
// link + QR, cấp lại link, khoá/mở, gán sang NPP khác. Quyền do server kiểm
// (npp.api.accounts.* → role quản lý).

import { html, loadInto } from '../lib/dom.js';
import { formatNumber, debounce } from '../lib/format.js';
import * as api from '../lib/api.js';
import { banner } from '../components/banner.js';
import { emptyState } from '../components/empty-state.js';
import {
    accountListHtml, bindAccountList, openCreateAccount, openCreateCustomer, pickCustomer,
} from '../components/account-ui.js';

const PAGE = 30;
let state = { q: '', customer: '', start: 0 };

function navBar(active) {
    const items = [['#/quan-ly', 'ov', '📊 Tổng quan'], ['#/ql-sp', 'sp', '📦 Sản phẩm'], ['#/ql-npp', 'npp', '🔍 Chi tiết NPP'],
                   ['#/ql-target', 'tg', '🎯 Mục tiêu'], ['#/ql-alert', 'al', '🔔 Cần xử lý'],
                   ['#/ql-debt', 'db', '💰 Công nợ'], ['#/ql-tet', 'tet', '🧧 Tết'], ['#/ql-ds', 'ds', '📅 DS tháng'], ['#/ql-km', 'km', '🎁 Khuyến mại'], ['#/ql-bot', 'bot', '🥣 Hàng bột'], ['#/ql-tk', 'tk', '🔑 Tài khoản'], ['#/ql-ht', 'ht', '🛍️ Ẩn/hiện SP'], ['#/ql-ld', 'ld', '🧾 Làm đơn']];
    return `<div class="npp-ql-nav">${items.map(([h, k, l]) =>
        `<a href="${h}" class="${k === active ? 'npp-active' : ''}">${l}</a>`).join('')}</div>`;
}

export async function render({ container, query }) {
    state = { q: '', customer: (query && query.c) || '', start: 0 };   // ?c=<NPP> → chỉ tài khoản của NPP đó
    container.innerHTML = html`
        ${banner({ title: 'Tài khoản NPP', subtitle: 'Đăng nhập bằng link / mã QR — không cần mật khẩu' })}
        ${navBar('tk')}
        <div class="npp-btn-grid">
            <button class="npp-btn-primary" id="npp-tk-new" type="button"><i class="fas fa-user-plus"></i> Tạo tài khoản cho NPP có sẵn</button>
            <button class="npp-btn-primary" id="npp-tk-newcus" type="button"><i class="fas fa-building-circle-check"></i> Tạo NPP mới</button>
        </div>
        ${state.customer ? html`<div class="npp-callout npp-mt-3">Đang lọc tài khoản của 1 NPP.
            <a class="npp-link" href="#/ql-tk">Xem tất cả</a></div>` : ''}
        <div class="npp-ql-filters npp-mt-3">
            <input id="npp-tk-q" class="npp-dh-search" placeholder="Tìm tên, SĐT, NPP…" autocomplete="off">
        </div>
        <div id="npp-tk-count" class="npp-text-sm npp-text-muted npp-mt-2"></div>
        <div id="npp-tk-list" class="npp-mt-2"><div class="npp-skeleton" style="height:240px;"></div></div>
        <div id="npp-tk-pager" class="npp-pager"></div>
    `;
    document.getElementById('npp-tk-q').addEventListener('input', debounce((e) => {
        state.q = e.target.value.trim(); state.start = 0; load();
    }, 300));
    document.getElementById('npp-tk-new').addEventListener('click', () => {
        pickCustomer({ title: 'Tạo tài khoản cho NPP…' }, (c) => openCreateAccount(c, () => load()));
    });
    document.getElementById('npp-tk-newcus').addEventListener('click', () => openCreateCustomer(() => load()));
    return load();
}

/** Nút Làm mới: chữ đang tìm + trang đang xem giữ nguyên. */
export const refresh = () => load(true);

function load(keep = false) {
    const root = document.getElementById('npp-tk-list');
    const pager = document.getElementById('npp-tk-pager');
    return loadInto(root, {
        keep,
        get: () => {
            const args = { start: state.start, limit: PAGE };
            if (state.q) args.q = state.q;
            if (state.customer) args.customer = state.customer;
            return api.call('npp.api.accounts.list_accounts', args);
        },
        draw: (d) => {
            document.getElementById('npp-tk-count').textContent = `${formatNumber(d.total)} tài khoản`;
            if (!d.rows.length) {
                root.innerHTML = emptyState({ icon: '🔑', title: 'Chưa có tài khoản nào',
                    message: 'Bấm "Tạo tài khoản cho NPP có sẵn" hoặc "Tạo NPP mới".' });
                pager.innerHTML = '';
                return;
            }
            root.innerHTML = accountListHtml(d.rows);
            bindAccountList(root, d.rows, () => load());
            const page = Math.floor(state.start / PAGE) + 1, pages = Math.ceil(d.total / PAGE);
            pager.innerHTML = pages > 1 ? html`
            <button class="npp-pager-btn" data-go="${state.start - PAGE}" ${state.start <= 0 ? 'disabled' : ''} type="button">‹ Trước</button>
            <span class="npp-pager-info">${page} / ${pages}</span>
            <button class="npp-pager-btn" data-go="${state.start + PAGE}" ${page >= pages ? 'disabled' : ''} type="button">Sau ›</button>` : '';
            pager.querySelectorAll('button[data-go]').forEach((b) => b.addEventListener('click', () => {
                state.start = Math.max(0, parseInt(b.dataset.go, 10) || 0);
                load();
                window.scrollTo(0, 0);
            }));
        },
        fail: (err) => { root.innerHTML = emptyState({ icon: '⚠️', title: 'Không tải được tài khoản', message: err.message }); },
    });
}
