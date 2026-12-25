import { html } from '../lib/dom.js';
import { formatCurrency, formatNumber, formatVNDShort, escapeHtml } from '../lib/format.js';
import * as api from '../lib/api.js';
import { readMoney, readPasted } from '../lib/money.js';
import { written, show, typed } from '../lib/money-field.js';
import { banner } from '../components/banner.js';
import { showToast } from '../components/toast.js';

let _months = 1;
let _pace = 0;   // % tiến độ kỳ vọng (số ngày đã qua / tổng số ngày kỳ)
let _rows = [];                 // các dòng máy chủ trả về, r.tr = dòng trên bảng; [] = chưa tải xong: chưa điền, dán, lưu được
let _revenue = 0;               // doanh số kỳ của cả bảng
let _loads = 0;                 // số thứ tự lượt tải: câu trả lời của lượt cũ về muộn thì bỏ
let _saving = null;             // lượt ghi đang chạy (Promise)
const _drafts = new Map();      // mã NPP → chữ trong ô nhập, chưa lưu; còn nguyên khi lưu NPP khác hay đổi kỳ

function nav(active) {
    const items = [['#/quan-ly', 'ov', '📊 Tổng quan'], ['#/ql-sp', 'sp', '📦 Sản phẩm'], ['#/ql-npp', 'npp', '🔍 Chi tiết NPP'],
                   ['#/ql-target', 'tg', '🎯 Mục tiêu'], ['#/ql-alert', 'al', '🔔 Cần xử lý'],
                   ['#/ql-debt', 'db', '💰 Công nợ'], ['#/ql-tet', 'tet', '🧧 Tết'], ['#/ql-ds', 'ds', '📅 DS tháng'], ['#/ql-km', 'km', '🎁 Khuyến mại'], ['#/ql-bot', 'bot', '🥣 Hàng bột'], ['#/ql-tk', 'tk', '🔑 Tài khoản'], ['#/ql-ht', 'ht', '🛍️ Ẩn/hiện SP'], ['#/ql-ld', 'ld', '🧾 Làm đơn']];
    return `<div class="npp-ql-nav">${items.map(([h, k, l]) =>
        `<a href="${h}" class="${k === active ? 'npp-active' : ''}">${l}</a>`).join('')}</div>`;
}

/** Tô màu % đạt theo nhịp kỳ vọng: ≥ nhịp = xanh, ≥80% nhịp = vàng, còn lại = đỏ. */
function attBadge(pct) {
    if (pct === null || pct === undefined) return '<span class="npp-text-muted">— chưa đặt</span>';
    const ref = _pace || 100;
    const color = pct >= ref ? 'var(--npp-success)' : (pct >= ref * 0.8 ? 'var(--npp-warning)' : 'var(--npp-danger)');
    return `<strong style="color:${color};">${pct.toFixed(0)}%</strong>`;
}

const BTN = 'padding:8px 14px;font-size:.85rem;border:none;border-radius:10px;font-weight:700;cursor:pointer;';
const byId = (id) => document.getElementById(id);

export async function render({ container }) {
    container.innerHTML = html`
        ${banner({ title: 'Mục tiêu doanh số', subtitle: '% hoàn thành theo NPP' })}
        ${nav('tg')}
        <div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:10px;">
            <h3 class="npp-font-bold">Mục tiêu vs Thực tế</h3>
            <select id="npp-tg-period" style="padding:8px 12px;border-radius:10px;border:1px solid var(--npp-border);background:var(--npp-surface);font-weight:600;color:var(--npp-text);">
                <option value="1" selected>Tháng này</option><option value="3">3 tháng</option><option value="6">6 tháng</option><option value="12">12 tháng</option>
            </select>
        </div>
        <div class="npp-kpi-grid" id="npp-tg-totals">
            <div class="npp-skeleton" style="height:90px;"></div><div class="npp-skeleton" style="height:90px;"></div><div class="npp-skeleton" style="height:90px;"></div>
        </div>
        <div class="npp-card npp-mt-3">
            <div class="npp-flex npp-justify-between npp-items-center npp-flex-wrap" style="gap:10px;">
                <p class="npp-text-sm npp-text-muted" style="margin:0;flex:1;min-width:220px;">Nhập <strong>mục tiêu doanh số/tháng</strong> cho từng NPP. % đạt = doanh số kỳ ÷ (mục tiêu tháng × số tháng), tô màu theo <strong>nhịp kỳ vọng</strong>.</p>
                <div class="npp-flex" style="gap:8px;">
                    <button id="npp-tg-fill" type="button" style="${BTN}background:var(--npp-surface-2);color:var(--npp-text);border:1px solid var(--npp-border);">✨ Điền gợi ý</button>
                    <button id="npp-tg-saveall" type="button" style="${BTN}background:var(--npp-season-grad);color:#fff;">💾 Lưu tất cả</button>
                </div>
            </div>
            <details class="npp-mt-2" style="font-size:.85rem;">
                <summary style="cursor:pointer;color:var(--npp-text-muted);">📋 Dán hàng loạt từ Excel/Sheets</summary>
                <p class="npp-text-sm npp-text-muted npp-mt-2" style="margin-bottom:6px;">Mỗi dòng: <code>Tên NPP (hoặc mã)</code> &lt;tab/phẩy&gt; <code>mục tiêu</code>. Viết <code>150.000.000</code>, <code>150 tr</code> hay <code>1,5 tỷ</code> đều được. Bấm “Áp dụng” để điền vào bảng (chưa lưu), kiểm tra rồi “Lưu tất cả”.</p>
                <textarea id="npp-tg-paste" rows="4" placeholder="NPP Hà Nội	150.000.000&#10;NPP Hải Phòng, 90 tr" style="width:100%;padding:8px;border:1px solid var(--npp-border);border-radius:8px;background:var(--npp-surface);color:var(--npp-text);font-family:monospace;font-size:.8rem;"></textarea>
                <button id="npp-tg-apply" type="button" class="npp-mt-2" style="${BTN}background:var(--npp-surface-2);color:var(--npp-text);border:1px solid var(--npp-border);">Áp dụng vào bảng</button>
                <div id="npp-tg-bad" class="npp-tg-why npp-mt-2" aria-live="polite"></div>
            </details>
            <p id="npp-tg-tiny" class="npp-tg-why npp-mt-2"></p>
            <div id="npp-tg-table" class="npp-mt-3"><div class="npp-skeleton" style="height:240px;"></div></div>
        </div>
    `;
    byId('npp-tg-period').addEventListener('change', (e) => load(parseInt(e.target.value, 10) || 1));
    byId('npp-tg-fill').addEventListener('click', fillSuggestions);
    byId('npp-tg-saveall').addEventListener('click', saveAll);
    byId('npp-tg-apply').addEventListener('click', applyPaste);
    byId('npp-tg-table').addEventListener('click', (e) => { if (_stray && e.detail) { e.stopPropagation(); e.preventDefault(); } }, true);
    _drafts.clear();
    return load(1);
}

/** Nút "Làm mới": hỏi lại đúng kỳ đang chọn, số chưa lưu còn nguyên như khi đổi kỳ. Khoá bảng thì ô đang đứng mất con trỏ: rời ô trước
 *  để chốt số đang gõ dở, xong thì quay lại ô đó, trừ khi đã bấm sang chỗ khác. */
export async function refresh() {
    const at = _rows.find((r) => inputOf(r) === document.activeElement);
    if (at) inputOf(at).blur();
    let done;
    try {
        return done = await load(parseInt(byId('npp-tg-period').value, 10) || 1, true);
    } finally {
        const back = at && done !== null && document.activeElement === document.body && _rows.find((r) => r.customer === at.customer);
        if (back) inputOf(back).focus({ preventScroll: true });
    }
}

/** keep: làm mới. Hỏng thì bảng đang hiện dùng tiếp được, lỗi để nút "Làm mới" báo.
 *  → true: đã vẽ · false: hỏng, bảng thành câu lỗi · null: lượt bị bỏ (có lượt mới hơn, đã rời màn). */
async function load(months, keep = false) {
    const old = keep && months === _months && _rows[0]?.tr.isConnected ? _rows : [];   // bảng của kỳ khác, của lần vào màn trước thì không giữ
    const my = ++_loads, table = byId('npp-tg-table'), buttons = ['npp-tg-fill', 'npp-tg-saveall', 'npp-tg-apply'].map(byId);
    const fresh = () => my === _loads && table.isConnected;
    const dim = (el, on) => { el.style.opacity = on ? 0.5 : ''; };
    // Gõ vào bảng sắp bị thay thì số bị cụt, bấm "Lưu" thì bảng mới vẫn hiện mục tiêu cũ. pointerEvents: điện thoại cũ chưa có inert.
    const lockTable = (on) => { table.inert = on; table.style.pointerEvents = on ? 'none' : ''; dim(table, on); };
    const lockButtons = (on) => buttons.forEach((b) => { b.disabled = on; dim(b, on); });   // ba nút làm trên cả danh sách
    lockTable(true);
    lockButtons(true);
    try {
        await _saving?.catch(() => {});   // đọc trước khi ghi xong thì bảng hiện lại mục tiêu cũ
        _rows.forEach((r) => { if (!unsaved(r)) _drafts.delete(r.customer); });   // nháp trùng số đang lưu: giữ lại thì nó đè mục tiêu người khác vừa sửa
        _rows = [];
        _months = months;
        const d = await api.call('npp.api.manager.targets', { months });
        if (!fresh()) return null;
        lockTable(false);
        _pace = d.expected_pace_pct || 0;
        _revenue = d.totals?.revenue || 0;
        _rows = d.rows || [];
        drawTable();
        drawTotals();
        ['npp-tg-totals', 'npp-tg-tiny'].forEach((id) => { byId(id).style.cssText = ''; });
        lockButtons(false);
        return true;
    } catch (err) {
        if (!fresh()) return null;
        lockTable(false);
        _rows = old;
        if (old.length) lockButtons(false);
        else {
            ['npp-tg-totals', 'npp-tg-tiny'].forEach((id) => { byId(id).innerHTML = byId(id).style.cssText = ''; });   // số của kỳ trước
            table.innerHTML = `<div class="npp-empty"><div class="npp-empty-icon">⚠️</div><div>${escapeHtml(err.message)}</div></div>`;
        }
        if (keep) throw err;
        return false;
    }
}

/** Ba thẻ tổng và câu nhắc: tính từ _rows để lưu xong là đổi theo ngay. */
function drawTotals() {
    const target = _rows.reduce((n, r) => n + (r.target || 0), 0);
    const card = '<div class="npp-kpi-card" style="min-width:0;overflow-wrap:anywhere;">';   // "98723404%" không được nong cột: thẻ bên cạnh cao lên
    byId('npp-tg-totals').innerHTML = html`
        ${card}<div class="npp-kpi-label">Tổng mục tiêu</div><div class="npp-kpi-value">${formatVNDShort(target)}</div></div>
        ${card}<div class="npp-kpi-label">Doanh số thực</div><div class="npp-kpi-value">${formatVNDShort(_revenue)}</div></div>
        ${card}<div class="npp-kpi-label">% hoàn thành</div><div class="npp-kpi-value">${target ? (_revenue / target * 100).toFixed(0) + '%' : '—'}</div><div class="npp-kpi-sub">Nhịp kỳ vọng ~${_pace.toFixed(0)}%</div></div>
    `;
    drawTiny(5);
}

/** Câu nhắc, nêu tên n NPP đầu: mục tiêu 150đ là "150.000.000" mà bản trước đọc dấu chấm thành dấu thập phân rồi lưu. */
function drawTiny(n) {
    const tiny = _rows.filter((r) => r.monthly_target && r.monthly_target < 1000).map((r) => r.customer_name);
    byId('npp-tg-tiny').textContent = tiny.length ? `⚠️ ${tiny.length} NPP đang có mục tiêu dưới 1.000đ, nhiều khả năng do bản trước đọc nhầm số: ${
        tiny.slice(0, n).join(', ')}${tiny.length > n ? '…' : ''}. Nhập lại rồi lưu.` : '';
}

function drawTable() {
    const root = byId('npp-tg-table');
    root.innerHTML = html`
        <table class="npp-table">
            <thead><tr><th>NPP</th><th>Tỉnh</th><th>Mục tiêu/tháng</th><th>Gợi ý</th><th class="npp-text-end">Doanh số kỳ</th><th class="npp-text-end" style="min-width:100px;">% đạt</th></tr></thead>
            <tbody>
                ${_rows.map((r) => html`<tr>
                    <td data-label="NPP"><strong>${escapeHtml(r.customer_name)}</strong></td>
                    <td data-label="Tỉnh">${escapeHtml(r.territory || '—')}</td>
                    <td data-label="Mục tiêu/tháng" class="npp-tg-cell">
                        <input type="text" inputmode="decimal" autocomplete="off" placeholder="0" class="npp-tg-input"
                               style="width:130px;padding:6px 8px;border:1px solid var(--npp-border);border-radius:8px;background:var(--npp-surface);color:var(--npp-text);">
                        <button class="npp-tg-save" type="button" style="padding:6px 10px;font-size:.8rem;border:none;border-radius:8px;background:var(--npp-season-grad);color:#fff;font-weight:700;cursor:pointer;">Lưu</button>
                        <div class="npp-tg-why"></div>
                    </td>
                    <td data-label="Gợi ý" style="white-space:nowrap;">
                        ${r.suggested > 0 ? html`<span class="npp-text-muted">${formatVNDShort(r.suggested)}</span> <a href="javascript:void(0)" class="npp-tg-use npp-link npp-text-sm">dùng</a>` : '<span class="npp-text-muted">—</span>'}
                    </td>
                    <td data-label="Doanh số" class="npp-text-end">${formatCurrency(r.revenue)}</td>
                    <td data-label="% đạt" class="npp-text-end npp-tg-pct"></td>
                </tr>`).join('') || '<tr><td colspan="6" class="npp-text-center npp-text-muted">Không có NPP</td></tr>'}
            </tbody>
        </table>
    `;
    root.onmousedown = pressed;
    const lines = root.querySelectorAll('tbody tr');
    _rows.forEach((r, i) => {
        r.tr = lines[i];
        const inp = inputOf(r);
        show(inp, _drafts.get(r.customer) ?? written(r.monthly_target));
        mark(r, remark(readMoney(inp.value)));
        inp.addEventListener('input', (e) => { _drafts.set(r.customer, typed(inp, e)); mark(r, ''); });
        inp.addEventListener('change', () => settle(r));
        r.tr.querySelector('.npp-tg-save').addEventListener('click', () => saveTarget(r));
        r.tr.querySelector('.npp-tg-use')?.addEventListener('click', () => { put(r, r.suggested); inp.focus(); });
    });
}

const inputOf = (r) => r.tr.querySelector('.npp-tg-input');
/** Số đang nằm trong ô: nháp, không có nháp thì mục tiêu đã lưu; null = chữ chưa đọc được. Chữ vẫn y như màn đã viết thì là số đang lưu,
 *  kể cả khi số đó quá nhỏ (150đ): coi là chữ chưa đọc được thì một dòng chưa đụng tới cũng chặn "Lưu tất cả". */
const valueOf = (r) => {
    const text = _drafts.get(r.customer), old = r.monthly_target || 0;
    return text === undefined || text === written(old) ? old : readMoney(text).value;
};
const unsaved = (r) => valueOf(r) !== (r.monthly_target || 0);
/** Câu dưới ô: vì sao chưa đọc được; số đọc được mà quá nhỏ với một mục tiêu tháng thì nói rõ đang hiểu là bao nhiêu (chữ xám, vẫn lưu được). */
const remark = ({ value, why }) => (value > 0 && value < 1e6
    ? `<span class="npp-text-muted">đang hiểu là ${formatNumber(value)} đồng; tính bằng nghìn hay triệu thì thêm "k", "tr"</span>` : escapeHtml(why));

/** Cột % đạt: ô đang có số chưa lưu thì ghi "chưa lưu" thay cho % của mục tiêu cũ. Bọc nhãn thêm một lớp: trên điện thoại ô này là flex, để
 *  nhãn đứng riêng thì dòng cao lên 4px, các NPP bên dưới nhích theo. */
function drawPct(r) {
    r.tr.querySelector('.npp-tg-pct').innerHTML = unsaved(r) ? '<span><span class="npp-badge npp-badge-warning" style="white-space:nowrap;">chưa lưu</span></span>' : attBadge(r.attainment_pct);
}

/** Ghi câu dưới ô và cột % đạt. */
function mark(r, said) {
    r.tr.querySelector('.npp-tg-why').innerHTML = said;
    drawPct(r);
}

// Gõ xong ô này rồi bấm vào dòng dưới: trình duyệt báo "rời ô" ngay lúc nhấn xuống, câu dưới ô hiện ra lúc đó đẩy dòng dưới đi và cú bấm trượt.
// Nên đang nhấn chuột trong bảng thì chờ nhả ra mới vẽ (chạm tay cũng có mousedown, mouseup). Bấm đúp thì câu đó hiện ra giữa hai cú, cú sau
// rơi vào dòng khác: bỏ cú sau, số gõ tiếp vẫn vào ô đã bấm.
let _press = null;
let _first = null;    // cú nhấn đầu
let _stray = false;   // cú đang nhấn là cú sau của bấm đúp, mà thứ bấm ở cú đầu đã bị đẩy đi
function pressed(e) {
    // Hai cú liền nhau, gần như cùng một chỗ trên trang (vừa cuộn trang là chỗ khác). detail: trình duyệt tự đếm số lần bấm; Safari trên iPhone,
    // iPad không đếm lần chạm nên xét thêm lúc bấm.
    const again = _first && Math.hypot(e.pageX - _first.pageX, e.pageY - _first.pageY) < 25 && (e.detail > 1 || e.timeStamp - _first.timeStamp < 500);
    // Thứ đã bấm còn nằm đúng chỗ thì cú này nhắm vào thứ bên cạnh: chạm trượt vào mép ô rồi chạm lại nút "Lưu".
    _stray = !!again && _first.target.isConnected && document.elementFromPoint(_first.clientX, _first.clientY) !== _first.target;
    if (_stray) {
        e.preventDefault();
        if (_first.target === document.activeElement) _first.target.select?.();   // bấm đúp vào ô là để bôi đen cả số
    } else _first = e;
    const up = new Promise((done) => { document.addEventListener('mouseup', done, { once: true, capture: true }); setTimeout(done, 1000); });
    const now = _press = up.then(() => new Promise((done) => setTimeout(done))).then(() => { if (_press === now) _press = null; });
}
const afterPress = (draw) => { if (_press) _press.then(draw); else draw(); };

/** Chốt chữ trong ô: đọc được thì viết lại thành 150.000.000 cho người gõ đối chiếu, không thì nêu lý do dưới ô. → { value, why } */
function settle(r) {
    const inp = inputOf(r), got = readMoney(typed(inp));
    if (got.value !== null) show(inp, written(got.value));
    _drafts.set(r.customer, inp.value);
    afterPress(() => mark(r, remark(got)));
    return got;
}

/** Điền số vào ô của một dòng, chưa lưu. */
function put(r, amount) {
    show(inputOf(r), written(amount));
    settle(r);
}

/** Điền gợi ý (TB 3 tháng × 1.1) vào MỌI ô chưa có mục tiêu (giá trị 0/trống). */
function fillSuggestions() {
    const empty = _rows.filter((r) => valueOf(r) === 0 && r.suggested > 0), n = empty.length;
    empty.forEach((r) => put(r, r.suggested));
    showToast(n ? `Đã điền gợi ý cho ${n} NPP — kiểm tra rồi “Lưu tất cả”` : 'Không còn ô trống nào có gợi ý để điền', 'info');
}

/** Lưu mọi ô khác mục tiêu đang có (set_targets_bulk). Còn ô chưa đọc được số thì chưa lưu gì cả. */
async function saveAll() {
    if (busy()) return;
    const unread = _rows.filter((r) => valueOf(r) === null).map((r) => r.customer_name);
    if (unread.length) {
        showToast(`Chưa lưu: ${unread.length} ô chưa đọc được số (${unread.slice(0, 3).join(', ')}${unread.length > 3 ? '…' : ''})`, 'warning', 6000);
        return;
    }
    const changed = _rows.filter(unsaved).map((r) => ({ customer: r.customer, amount: valueOf(r) }));
    if (!changed.length) { showToast('Không có thay đổi để lưu', 'info'); return; }
    await save(changed, (data) => api.call('npp.api.manager.set_targets_bulk', { data }));
}

async function saveTarget(r) {
    if (busy()) return;
    const { value, why } = settle(r);
    if (value === null) { showToast(`Chưa lưu: ${why}`, 'warning'); return; }
    if (!unsaved(r)) { showToast('Không có thay đổi để lưu', 'info'); return; }
    await save([{ customer: r.customer, amount: value }], ([x]) => api.call('npp.api.manager.set_target', { ...x }));   // bản sao: frappe.call của trang web đổi thẳng số trong args thành chữ
}

/** Mỗi lúc một lượt ghi: hai lượt chồng nhau thì không biết lượt nào tới máy chủ sau. */
function busy() {
    if (_saving) showToast('Đang lưu lượt trước, chờ một chút rồi bấm lại', 'info');
    return !!_saving;
}

/** Ghi [{customer, amount}] rồi báo. */
async function save(list, send) {
    const names = new Map(_rows.map((r) => [r.customer, r.customer_name]));
    const goal = (l) => `mục tiêu ${l.length === 1 ? `của ${names.get(l[0].customer) ?? l[0].customer}` : `${l.length} NPP`}`;
    _saving = send(list);
    try {
        const gone = (await _saving)?.missing || [], done = list.filter((x) => !gone.includes(x.customer));
        const set = done.filter((x) => x.amount), off = done.filter((x) => !x.amount);
        applySaved(done);
        const say = [set.length && `lưu ${goal(set)}`, off.length && `bỏ ${goal(off)}`].filter(Boolean).join(', ');
        showToast(`${say ? `Đã ${say}` : 'Chưa lưu được'}${gone.length ? `, ${gone.length} NPP không còn trên hệ thống` : ''}`, gone.length ? 'warning' : 'success');
    } catch (err) {
        showToast('Lỗi lưu: ' + (err.message || ''), 'error');
    } finally {
        _saving = null;
    }
}

/** Ghi xong thì sửa đúng những dòng đó. Tải lại cả bảng thì các dòng đổi chỗ (máy chủ xếp theo % đạt), ô đang gõ bị cụt. */
function applySaved(done) {
    done.forEach(({ customer, amount }) => {
        if (_drafts.has(customer) && readMoney(_drafts.get(customer)).value === amount) _drafts.delete(customer);
        const r = _rows.find((x) => x.customer === customer);
        if (!r) return;   // bảng đang tải lại
        r.monthly_target = amount;
        r.target = amount * _months;
        r.attainment_pct = r.target ? (r.revenue || 0) / r.target * 100 : null;
        drawPct(r);
    });
    if (!_rows[0]?.tr.isConnected) return;   // đã rời màn, có vào lại thì cũng là bảng khác
    // Bảng nhích lên hay xuống thì cú bấm sang dòng kế bị trượt: thẻ tổng và câu nhắc giữ nguyên chiều cao tới lần tải sau, thiếu chỗ thì bớt tên.
    const totals = byId('npp-tg-totals'), tiny = byId('npp-tg-tiny'), height = (el) => el.getBoundingClientRect().height, was = [totals, tiny].map(height);
    drawTotals();
    for (let n = 4; n >= 0 && height(tiny) > was[1] + 1; n--) drawTiny(n);
    totals.style.minHeight = `${was[0]}px`;
    if (was[1]) tiny.style.cssText = `display:block;min-height:${was[1]}px;`;
}

/** Dán từ Excel/Sheets: mỗi dòng "tên/mã <tab|,> số", khớp theo mã hoặc tên. Dòng không chắc thì liệt kê kèm lý do, không điền. */
function applyPaste() {
    const text = byId('npp-tg-paste').value || '';
    if (!text.trim()) { showToast('Chưa có dữ liệu để dán', 'info'); return; }
    const { hits, bad } = readPasted(text, _rows);
    _rows.forEach((r) => { if (hits.has(r.customer)) put(r, hits.get(r.customer).amount); });
    byId('npp-tg-bad').innerHTML = bad.length ? `<b>${bad.length} dòng chưa điền (ô của các NPP đó giữ nguyên số đang có):</b><ul style="margin:4px 0 0;padding-left:18px;">${
        bad.slice(0, 20).map((b) => `<li>Dòng ${b.line} “${escapeHtml(b.text)}”: ${escapeHtml(b.why)}</li>`).join('')}</ul>${bad.length > 20 ? `và ${bad.length - 20} dòng nữa` : ''}` : '';
    showToast(`Đã điền ${hits.size} NPP vào bảng${bad.length ? `, ${bad.length} dòng chưa điền được` : ''}${hits.size ? ' — kiểm tra rồi “Lưu tất cả”' : ''}`,
        !hits.size ? 'error' : bad.length ? 'warning' : 'success');
}
