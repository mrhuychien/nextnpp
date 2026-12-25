import { html, loadInto, newRun } from '../lib/dom.js';
import { formatCurrency, formatNumber, formatVNDShort, formatDate, escapeHtml } from '../lib/format.js';
import * as api from '../lib/api.js';
import { banner } from '../components/banner.js';

let chartLib = null, charts = [], _months = 12;
let _list = null;        // danh sách NPP cho ô chọn — nhớ suốt phiên, nút Làm mới hỏi lại
let _cur = '';           // NPP đang xem ('' = chưa chọn)

async function loadChartLib() {
    if (chartLib) return chartLib;
    return new Promise((resolve, reject) => {
        if (window.Chart) { chartLib = window.Chart; return resolve(chartLib); }
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.js';
        s.onload = () => { chartLib = window.Chart; resolve(chartLib); };
        s.onerror = () => reject(new Error('Không tải được Chart.js'));
        document.head.appendChild(s);
    });
}

function nav(active) {
    const items = [['#/quan-ly', 'ov', '📊 Tổng quan'], ['#/ql-sp', 'sp', '📦 Sản phẩm'],
                   ['#/ql-npp', 'npp', '🔍 Chi tiết NPP'], ['#/ql-target', 'tg', '🎯 Mục tiêu'],
                   ['#/ql-alert', 'al', '🔔 Cần xử lý'], ['#/ql-debt', 'db', '💰 Công nợ'],
                   ['#/ql-tet', 'tet', '🧧 Tết'], ['#/ql-ds', 'ds', '📅 DS tháng'], ['#/ql-km', 'km', '🎁 Khuyến mại'], ['#/ql-bot', 'bot', '🥣 Hàng bột'], ['#/ql-tk', 'tk', '🔑 Tài khoản'], ['#/ql-ht', 'ht', '🛍️ Ẩn/hiện SP'], ['#/ql-ld', 'ld', '🧾 Làm đơn']];
    return `<div class="npp-ql-nav">${items.map(([h, k, l]) =>
        `<a href="${h}" class="${k === active ? 'npp-active' : ''}">${l}</a>`).join('')}</div>`;
}

const RANK_BADGE = { A: 'success', B: 'primary', C: 'muted' };
const SEG_BADGE = { 'Mới': 'primary', 'Tăng trưởng': 'success', 'Ổn định': 'muted', 'Suy giảm': 'warning', 'Ngủ đông': 'warning', 'Mất': 'danger', 'Chưa mua': 'muted' };
const REC_BORDER = { danger: 'var(--npp-danger)', warning: 'var(--npp-warning)', primary: 'var(--npp-primary, #3b82f6)', muted: 'var(--npp-border)', success: 'var(--npp-success)' };

function pct(v) {
    if (v === null || v === undefined) return '<span class="npp-text-muted">—</span>';
    const up = v >= 0;
    return `<span style="color:${up ? 'var(--npp-success)' : 'var(--npp-danger)'};font-weight:800;">${up ? '▲' : '▼'} ${Math.abs(v).toFixed(1)}%</span>`;
}
function marginColor(v) {
    if (v === null || v === undefined) return 'var(--npp-text-muted)';
    return v >= 20 ? 'var(--npp-success)' : (v >= 10 ? 'var(--npp-warning)' : 'var(--npp-danger)');
}

export async function render({ container, query }) {
    const sel = (query && query.c) || '';
    container.innerHTML = html`
        ${banner({ title: 'Phân tích chi tiết NPP', subtitle: 'Chọn 1 NPP — soi kinh doanh, tài chính, sản phẩm, nhóm hàng' })}
        ${nav('npp')}
        <div class="npp-ql-filters npp-mt-2">
            <select id="npp-d-pick" style="min-width:240px;flex:1;padding:9px 12px;border-radius:10px;border:1px solid var(--npp-border);background:var(--npp-surface);font-weight:600;color:var(--npp-text);">
                <option value="">— Chọn NPP —</option>
            </select>
            <select id="npp-d-period" style="padding:9px 12px;border-radius:10px;border:1px solid var(--npp-border);background:var(--npp-surface);font-weight:600;color:var(--npp-text);">
                <option value="3">3 tháng</option><option value="6">6 tháng</option><option value="12" selected>12 tháng</option>
            </select>
        </div>
        <div id="npp-d-body" class="npp-mt-3"></div>
    `;
    const pick = document.getElementById('npp-d-pick');
    const period = document.getElementById('npp-d-period');
    const body = document.getElementById('npp-d-body');
    const listed = await loadInto(body, {
        get: () => _list || api.call('npp.api.manager.npp_list'),
        draw: (list) => { _list = list || []; fillPick(sel); },
        fail: (err) => { body.innerHTML = errBox(err.message); },
    });
    if (!listed) return listed;
    period.value = String(_months);
    pick.addEventListener('change', () => { syncHash(pick.value); loadDetail(pick.value); });
    period.addEventListener('change', () => { _months = parseInt(period.value, 10) || 12; loadDetail(pick.value); });
    return loadDetail(sel);
}

/** Nút Làm mới: hỏi lại danh sách NPP rồi chi tiết NPP đang xem. NPP đó vừa bị rút khỏi danh sách → về màn chọn. */
export async function refresh({ container, query }) {
    if (!_list) return render({ container, query });     // lần mở trước chưa tải được danh sách
    const list = await api.call('npp.api.manager.npp_list') || [];
    if (!container.isConnected) return null;
    const gone = _list.some((r) => r.customer === _cur) && !list.some((r) => r.customer === _cur);
    _list = list;
    if (gone) { _cur = ''; syncHash(''); }
    fillPick(_cur);
    return loadDetail(_cur, true);
}

function fillPick(sel) {
    const pick = document.getElementById('npp-d-pick');
    pick.innerHTML = '<option value="">— Chọn NPP —</option>' + _list.map((r) =>
        `<option value="${escapeHtml(r.customer)}">${escapeHtml(r.customer_name)}${r.territory ? ' · ' + escapeHtml(r.territory) : ''}</option>`).join('');
    pick.value = sel;
}

function syncHash(c) {
    const h = c ? `#/ql-npp?c=${encodeURIComponent(c)}` : '#/ql-npp';
    history.replaceState(null, '', h);   // sync URL, không re-render
}
function emptyState() {
    document.getElementById('npp-d-body').innerHTML =
        '<div class="npp-empty"><div class="npp-empty-icon">🔍</div><div class="npp-empty-title">Chọn một NPP để phân tích</div><div class="npp-text-sm npp-text-muted">Dùng ô chọn phía trên.</div></div>';
}
function errBox(msg) {
    return `<div class="npp-empty"><div class="npp-empty-icon">⚠️</div><div>${escapeHtml(msg || 'Lỗi')}</div></div>`;
}

async function loadDetail(customer, keep = false) {
    const body = document.getElementById('npp-d-body');
    _cur = customer;
    if (!customer) { newRun(body); emptyState(); return true; }     // newRun: bỏ lượt của NPP vừa bỏ chọn
    if (!keep) body.innerHTML = '<div class="npp-skeleton" style="height:320px;"></div>';
    return loadInto(body, {
        keep,
        get: async () => [await loadChartLib(), await api.call('npp.api.manager.npp_detail', { customer, months: _months })],
        draw: ([Chart, d]) => {
            charts.forEach((c) => c.destroy()); charts = [];
            renderAll(d);
            renderTrend(Chart, d.sales.monthly || []);
            renderGroupChart(Chart, d.item_groups.by_group || []);
        },
        fail: (err) => { body.innerHTML = errBox(err.message); },
    });
}

function renderAll(d) {
    const p = d.profile, s = d.sales, f = d.finance, t = d.target, g = d.item_groups;
    const monthsLbl = d.months === 1 ? 'tháng này' : `${d.months} tháng`;
    document.getElementById('npp-d-body').innerHTML = html`
        <!-- Hồ sơ -->
        <div class="npp-card">
            <div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:8px;">
                <div>
                    <h2 style="margin:0;font-size:1.25rem;font-weight:800;">${escapeHtml(p.customer_name)}</h2>
                    <div class="npp-text-sm npp-text-muted">${escapeHtml(p.customer)} · ${escapeHtml(p.territory || '—')}${p.since ? ' · NPP từ ' + formatDate(p.since) : ''}</div>
                </div>
                <div class="npp-flex" style="gap:6px;">
                    <span class="npp-badge npp-badge-${RANK_BADGE[p.rank] || 'muted'}">Hạng ${p.rank}</span>
                    <span class="npp-badge npp-badge-${SEG_BADGE[p.segment] || 'muted'}">${escapeHtml(p.segment)}</span>
                </div>
            </div>
            <div class="npp-flex npp-flex-wrap npp-text-sm npp-mt-2" style="gap:14px;color:var(--npp-text-muted);">
                <span>🛒 ${p.orders_all} đơn (toàn thời gian)</span>
                <span>🕒 Đặt gần nhất: ${p.last_order ? formatDate(p.last_order) : '—'}${p.days_since != null ? ` (${p.days_since} ngày trước)` : ''}</span>
                <span>🔁 Chu kỳ TB: ${p.avg_cycle ? p.avg_cycle + ' ngày' : '—'}</span>
                <span>📅 Dự kiến đặt tới: ${p.next_expected ? formatDate(p.next_expected) : '—'}${p.overdue_reorder ? ' ⏰ quá hạn' : ''}</span>
            </div>
        </div>

        <!-- Khuyến nghị -->
        <div class="npp-card npp-mt-3">
            <h3 class="npp-font-bold">💡 Khuyến nghị thị trường</h3>
            <div class="npp-mt-2" style="display:flex;flex-direction:column;gap:8px;">
                ${(d.recommendations || []).map((r) => `
                    <div style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--npp-border);border-left:4px solid ${REC_BORDER[r.level] || 'var(--npp-border)'};border-radius:10px;background:var(--npp-surface-2);">
                        <span style="font-size:1.1rem;line-height:1.2;">${r.icon || '•'}</span>
                        <div><strong>${escapeHtml(r.title)}</strong><div class="npp-text-sm npp-text-muted">${escapeHtml(r.detail)}</div></div>
                    </div>`).join('')}
            </div>
        </div>

        <!-- Kinh doanh -->
        <h3 class="npp-font-bold npp-mt-3">Kinh doanh (${monthsLbl})</h3>
        <div class="npp-kpi-grid">
            <div class="npp-kpi-card"><div class="npp-kpi-label">Doanh số</div><div class="npp-kpi-value">${formatVNDShort(s.revenue || 0)}</div>
                <div class="npp-kpi-sub">${pct(s.growth_pct)} vs kỳ trước · ${pct(s.yoy_pct)} vs năm trước</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Sản lượng</div><div class="npp-kpi-value">${formatNumber(s.qty || 0)} <span style="font-size:.8rem;font-weight:600;">thùng</span></div>
                <div class="npp-kpi-sub">${formatNumber(s.orders || 0)} đơn · TB/đơn ${formatVNDShort(s.aov || 0)}</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Độ đa dạng</div><div class="npp-kpi-value">${s.skus || 0} <span style="font-size:.8rem;font-weight:600;">SKU</span></div>
                <div class="npp-kpi-sub">${s.groups_bought || 0}/${g.total_groups || 0} nhóm hàng</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Mục tiêu</div>
                <div class="npp-kpi-value">${t.attainment_pct == null ? '—' : t.attainment_pct.toFixed(0) + '%'}</div>
                <div class="npp-kpi-sub">${t.monthly_target ? formatVNDShort(t.monthly_target) + '/tháng · nhịp ~' + (t.expected_pace_pct || 0).toFixed(0) + '%' : 'Chưa đặt mục tiêu'}</div></div>
        </div>
        <div class="npp-card npp-mt-3"><h3 class="npp-font-bold">Xu hướng doanh số &amp; sản lượng (12 tháng)</h3>
            <div class="npp-chart-wrap"><canvas id="npp-d-trend"></canvas></div></div>

        <!-- Tài chính -->
        <h3 class="npp-font-bold npp-mt-3">Tài chính</h3>
        <div class="npp-kpi-grid">
            <div class="npp-kpi-card"><div class="npp-kpi-label">Tổng công nợ</div><div class="npp-kpi-value ${f.debt > 0 ? 'danger' : ''}">${formatVNDShort(f.debt || 0)}</div>
                <div class="npp-kpi-sub">DSO ~${f.dso == null ? '—' : Math.round(f.dso)} ngày</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Nợ quá hạn</div><div class="npp-kpi-value ${f.overdue > 0 ? 'danger' : ''}">${formatVNDShort(f.overdue || 0)}</div>
                <div class="npp-kpi-sub">>90 ngày: ${formatVNDShort((f.buckets || {}).over_90 || 0)}</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Hạn mức tín dụng</div>
                <div class="npp-kpi-value ${f.credit_usage_pct >= 100 ? 'danger' : (f.credit_usage_pct >= 80 ? 'warning' : '')}">${f.credit_usage_pct == null ? '—' : f.credit_usage_pct.toFixed(0) + '%'}</div>
                <div class="npp-kpi-sub">${f.credit_limit ? 'Hạn mức ' + formatVNDShort(f.credit_limit) : 'Chưa đặt hạn mức'}</div></div>
            <div class="npp-kpi-card"><div class="npp-kpi-label">Biên lợi nhuận (${monthsLbl})</div>
                <div class="npp-kpi-value" style="color:${marginColor(f.margin_pct)};">${f.margin_pct == null ? '—' : f.margin_pct.toFixed(1) + '%'}</div>
                <div class="npp-kpi-sub">LN gộp ${formatVNDShort(f.gross_profit || 0)}</div></div>
        </div>
        ${f.debt > 0 ? html`<div class="npp-card npp-mt-3"><h3 class="npp-font-bold">Tuổi nợ</h3>
            <table class="npp-table npp-mt-2"><tbody>
                ${[['Trong hạn', 'current'], ['1–30 ngày', 'd1_30'], ['31–60 ngày', 'd31_60'], ['61–90 ngày', 'd61_90'], ['> 90 ngày', 'over_90']].map(([lbl, k]) =>
                    `<tr><td>${lbl}</td><td class="npp-text-end"><strong style="color:${k === 'over_90' ? 'var(--npp-danger)' : (k === 'current' ? 'var(--npp-success)' : 'var(--npp-text)')};">${formatCurrency((f.buckets || {})[k] || 0)}</strong></td></tr>`).join('')}
            </tbody></table></div>` : ''}

        <!-- Lịch thanh toán & các khoản thu -->
        <div class="npp-card npp-mt-3"><h3 class="npp-font-bold">Lịch thanh toán (hoá đơn còn nợ)</h3>
            ${(f.open_invoices && f.open_invoices.length) ? html`<div style="overflow-x:auto;"><table class="npp-table npp-mt-2">
                <thead><tr><th>Hoá đơn</th><th>Ngày</th><th>Hạn TT</th><th class="npp-text-end">Còn nợ</th><th class="npp-text-end">Quá hạn</th></tr></thead>
                <tbody>${f.open_invoices.map((r) => `<tr>
                    <td data-label="Hoá đơn">${escapeHtml(r.invoice)}</td>
                    <td data-label="Ngày">${formatDate(r.posting_date)}</td>
                    <td data-label="Hạn TT">${r.due_date ? formatDate(r.due_date) : '—'}</td>
                    <td data-label="Còn nợ" class="npp-text-end">${formatCurrency(r.outstanding)}</td>
                    <td data-label="Quá hạn" class="npp-text-end">${r.days_overdue > 0 ? `<strong style="color:var(--npp-danger);">${r.days_overdue} ngày</strong>` : '<span class="npp-text-muted">trong hạn</span>'}</td>
                </tr>`).join('')}</tbody></table></div>` : '<p class="npp-text-muted npp-mt-2">🎉 Không còn hoá đơn nợ.</p>'}
        </div>
        <div class="npp-card npp-mt-3"><h3 class="npp-font-bold">Các khoản đã thanh toán (gần đây)</h3>
            ${(f.payments && f.payments.length) ? html`<table class="npp-table npp-mt-2">
                <thead><tr><th>Phiếu thu</th><th>Ngày</th><th class="npp-text-end">Số tiền</th></tr></thead>
                <tbody>${f.payments.map((r) => `<tr>
                    <td data-label="Phiếu thu">${escapeHtml(r.name)}</td>
                    <td data-label="Ngày">${formatDate(r.posting_date)}</td>
                    <td data-label="Số tiền" class="npp-text-end" style="color:var(--npp-success);font-weight:700;">${formatCurrency(r.amount)}</td>
                </tr>`).join('')}</tbody></table>` : '<p class="npp-text-muted npp-mt-2">Chưa ghi nhận khoản thu (Payment Entry) nào.</p>'}
        </div>

        <!-- Nhóm hàng -->
        <h3 class="npp-font-bold npp-mt-3">Nhóm hàng</h3>
        <div class="npp-grid-2">
            <div class="npp-card"><h3 class="npp-font-bold">Cơ cấu nhóm hàng</h3>
                <div class="npp-chart-wrap"><canvas id="npp-d-group"></canvas></div></div>
            <div class="npp-card">
                <h3 class="npp-font-bold">Độ phủ danh mục</h3>
                <div class="npp-kpi-value npp-mt-2">${(g.coverage_pct || 0).toFixed(0)}% <span style="font-size:.85rem;font-weight:600;color:var(--npp-text-muted);">(${g.bought || 0}/${g.total_groups || 0} nhóm)</span></div>
                <p class="npp-text-sm npp-text-muted npp-mt-3">${g.not_bought && g.not_bought.length ? 'Nhóm hàng CHƯA nhập (cơ hội cross-sell):' : '🎉 Đã nhập đủ các nhóm hàng đang bán.'}</p>
                <div class="npp-flex npp-flex-wrap npp-mt-2" style="gap:6px;">
                    ${(g.not_bought || []).map((x) => `<span class="npp-badge npp-badge-warning">${escapeHtml(x)}</span>`).join('')}
                </div>
            </div>
        </div>

        <!-- Sản phẩm: đang tăng / đang giảm / chưa nhập -->
        <div class="npp-grid-2 npp-mt-3">
            <div class="npp-card"><h3 class="npp-font-bold">📈 Mã hàng đang tăng</h3><div class="npp-mt-2">${moverList(d.products, 'up')}</div></div>
            <div class="npp-card"><h3 class="npp-font-bold">📉 Mã hàng đang giảm</h3><div class="npp-mt-2">${moverList(d.products, 'down')}</div></div>
        </div>
        <div class="npp-card npp-mt-3"><h3 class="npp-font-bold">🧩 Mã hàng CHƯA nhập (kênh đang bán) — cơ hội thúc đẩy</h3>
            ${(d.products_not_bought && d.products_not_bought.length) ? html`<div style="overflow-x:auto;"><table class="npp-table npp-mt-2">
                <thead><tr><th>SKU</th><th class="npp-text-end">Đang bán ở</th><th class="npp-text-end">DS kênh (12T)</th></tr></thead>
                <tbody>${d.products_not_bought.map((r) => `<tr>
                    <td data-label="SKU">${escapeHtml(r.item_name)}<div class="npp-text-sm npp-text-muted">${escapeHtml(r.item_code)}</div></td>
                    <td data-label="Đang bán ở" class="npp-text-end">${r.buyers}/${r.total_npp} NPP</td>
                    <td data-label="DS kênh" class="npp-text-end">${formatCurrency(r.channel_revenue)}</td>
                </tr>`).join('')}</tbody></table></div>` : '<p class="npp-text-muted npp-mt-2">🎉 NPP đã nhập mọi mã hàng kênh đang bán.</p>'}
        </div>

        <!-- Sản phẩm -->
        <div class="npp-card npp-mt-3"><h3 class="npp-font-bold">Sản phẩm (top theo doanh số)</h3>
            <table class="npp-table npp-mt-2">
                <thead><tr><th>SKU</th><th>Nhóm</th><th class="npp-text-end">Doanh số</th><th class="npp-text-end">% DS</th><th class="npp-text-end">Biên LN</th><th class="npp-text-end">+/- kỳ trước</th></tr></thead>
                <tbody>
                    ${(d.products || []).map((r) => html`<tr>
                        <td data-label="SKU"><strong>${escapeHtml(r.item_name)}</strong><div class="npp-text-sm npp-text-muted">${escapeHtml(r.item_code)} · ${formatNumber(r.qty)} thùng</div></td>
                        <td data-label="Nhóm">${escapeHtml(r.item_group || '—')}</td>
                        <td data-label="Doanh số" class="npp-text-end">${formatCurrency(r.revenue)}</td>
                        <td data-label="% DS" class="npp-text-end">${(r.pct_of_total || 0).toFixed(1)}%</td>
                        <td data-label="Biên LN" class="npp-text-end"><span style="color:${marginColor(r.margin_pct)};font-weight:700;">${r.margin_pct == null ? '—' : r.margin_pct.toFixed(0) + '%'}</span></td>
                        <td data-label="+/-" class="npp-text-end">${pct(r.growth_pct)}</td>
                    </tr>`).join('') || '<tr><td colspan="6" class="npp-text-center npp-text-muted">Chưa có doanh số trong kỳ</td></tr>'}
                </tbody>
            </table>
        </div>
    `;
}

function moverList(products, dir) {
    let rows = (products || []).filter((x) => (dir === 'up' ? x.delta > 0 : x.delta < 0));
    rows = rows.sort((a, b) => (dir === 'up' ? b.delta - a.delta : a.delta - b.delta)).slice(0, 10);
    if (!rows.length) return '<div class="npp-text-muted npp-text-sm">Không có</div>';
    return rows.map((x) => {
        const up = x.delta >= 0;
        const pctTxt = x.growth_pct == null ? (x.prev_revenue ? '' : 'mới') : (up ? '▲' : '▼') + Math.abs(x.growth_pct).toFixed(0) + '%';
        return `<div class="npp-flex npp-justify-between npp-text-sm" style="padding:6px 0;border-bottom:1px solid var(--npp-border);gap:8px;">
            <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(x.item_name)}</span>
            <span style="color:${up ? 'var(--npp-success)' : 'var(--npp-danger)'};font-weight:700;white-space:nowrap;">${up ? '+' : ''}${formatVNDShort(x.delta)}${pctTxt ? ' · ' + pctTxt : ''}</span></div>`;
    }).join('');
}

function renderTrend(Chart, m) {
    const el = document.getElementById('npp-d-trend');
    if (!el) return;
    charts.push(new Chart(el, {
        data: {
            labels: m.map((x) => x.month),
            datasets: [
                { type: 'bar', label: 'Số thùng', data: m.map((x) => x.qty), backgroundColor: 'rgba(16,185,129,0.45)', yAxisID: 'y1', order: 3 },
                { type: 'line', label: 'Doanh số', data: m.map((x) => x.revenue), borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.12)', tension: 0.3, fill: true, yAxisID: 'y', order: 1 },
                { type: 'line', label: 'Cùng kỳ năm trước', data: m.map((x) => x.revenue_ly || 0), borderColor: '#94a3b8', borderDash: [5, 5], tension: 0.3, fill: false, yAxisID: 'y', order: 2 },
            ],
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => c.dataset.yAxisID === 'y' ? `${c.dataset.label}: ${formatCurrency(c.parsed.y)}` : `Thùng: ${formatNumber(c.parsed.y)}` } } },
            scales: { y: { position: 'left', ticks: { callback: (v) => formatVNDShort(v) } }, y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { callback: (v) => formatNumber(v) } } },
        },
    }));
}

function renderGroupChart(Chart, grp) {
    const el = document.getElementById('npp-d-group');
    if (!el) return;
    if (!grp.length) { const w = el.closest('.npp-chart-wrap'); if (w) w.innerHTML = '<div class="npp-text-muted npp-text-center" style="padding:2rem;">Chưa có doanh số trong kỳ</div>'; return; }
    charts.push(new Chart(el, {
        type: 'doughnut',
        data: { labels: grp.map((x) => x.item_group), datasets: [{ data: grp.map((x) => x.revenue), backgroundColor: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'] }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.label}: ${formatCurrency(c.parsed)}` } } } },
    }));
}
