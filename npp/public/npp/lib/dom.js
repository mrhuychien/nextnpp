// Tiny DOM/template helpers. No virtual DOM, no diffing — just template literals
// + targeted element manipulation. For SPA-grade UX without React weight.

import { escapeHtml } from './format.js';

/**
 * `html` is a tagged template literal that returns the same string Node.innerHTML
 * would parse. It exists purely as a marker for editor highlighting.
 *
 * Values are NOT escaped automatically. Escape user data via `escapeHtml(...)`.
 *
 * Usage:
 *   const name = "<script>";
 *   container.innerHTML = html`<h1>Hello, ${escapeHtml(name)}!</h1>`;
 */
export function html(strings, ...values) {
    let out = '';
    strings.forEach((str, i) => {
        out += str;
        if (i < values.length) {
            const v = values[i];
            if (Array.isArray(v)) out += v.join('');
            else if (v === null || v === undefined) out += '';
            else out += String(v);
        }
    });
    return out;
}

/** Mount HTML string into a container element. Returns the container. */
export function mount(container, htmlStr) {
    container.innerHTML = htmlStr;
    return container;
}

/** Delegate event listener attached to `root`, fired only on `selector` matches. */
export function on(root, eventType, selector, handler) {
    root.addEventListener(eventType, (e) => {
        const target = e.target.closest(selector);
        if (target && root.contains(target)) {
            handler.call(target, e, target);
        }
    });
}

/** Query helpers scoped to a root (defaults to document). */
export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

// ─── Nạp số liệu vào một vùng của màn ──────────────────────────────────
// Số liệu về SAU khi người dùng đã sang màn khác / đổi kỳ / bấm Làm mới thì phải bỏ: vẽ vào là đè màn
// đang xem hoặc hiện lại số cũ. Shell cho mỗi lượt dựng màn một #npp-view riêng, nên "vùng còn trên
// trang" (isConnected) = "vẫn đang ở màn đó".
const RUNS = new WeakMap();      // vùng → số thứ tự lượt nạp mới nhất

/** Mở lượt nạp mới cho vùng `root` (lượt trước của vùng đó thành cũ). Trả live(): lượt này còn được
 *  ghi lên màn không — hỏi lại sau MỖI await. */
export function newRun(root) {
    const n = (RUNS.get(root) || 0) + 1;
    RUNS.set(root, n);
    return () => root.isConnected && RUNS.get(root) === n;
}

/**
 * Nạp số liệu rồi vẽ vào `root` (phần tử nằm sẵn trong khung, không bị vẽ thay).
 *   get()      → Promise số liệu
 *   draw(d)    vẽ
 *   fail(err)  vẽ ô báo lỗi
 *   keep       lượt "Làm mới": hỏng thì GIỮ những gì đang hiện, ném lỗi cho nút Làm mới báo
 * Trả true = đã vẽ · false = hỏng, đã hiện ô lỗi · null = lượt bị bỏ (đã rời màn / có lượt mới hơn).
 */
export async function loadInto(root, { get, draw, fail, keep = false }) {
    if (!root) return null;                         // gọi lại từ hộp thoại sau khi đã rời màn
    const live = newRun(root);
    try {
        const d = await get();
        if (!live()) return null;
        if (keep) keepTyping(root, () => draw(d));
        else draw(d);
        return true;
    } catch (err) {
        if (!live()) return null;
        if (!keep || isBlank(root)) fail(err);      // chưa có gì để giữ (còn khung xương) → hiện ô lỗi
        if (keep) throw err;
        return false;
    }
}

// Vẽ lại vùng mà ô đang gõ trong đó còn nguyên chữ + con trỏ (khớp ô mới theo id). Ô mới chỉ bấm vào,
// chưa gõ gì thì theo số mới — trả số cũ vào đó là lần lưu sau ghi đè số vừa đổi trên máy chủ.
function keepTyping(root, draw) {
    const old = document.activeElement;
    const typing = old && old.id && old.matches('input, textarea') && root.contains(old);
    const { value, defaultValue, selectionStart, selectionEnd } = old || {};
    draw();
    const now = typing && document.getElementById(old.id);
    if (!now || now === old) return;
    if (value !== defaultValue) now.value = value;
    now.focus({ preventScroll: true });
    // Ô số không cho đọc / đặt con trỏ. Chưa gõ gì thì bôi đen cả số: con trỏ mặc định đứng đầu ô, gõ 7
    // vào ô đang là 2000 sẽ ra 72000. (Đang gõ dở thì con trỏ đã ở cuối nhờ dòng gán value trên.)
    try { now.setSelectionRange(selectionStart, selectionEnd); } catch { if (value === defaultValue) now.select(); }
}

/** Vùng chưa có nội dung: trống hoặc còn khung xương. */
export function isBlank(root) {
    const el = root.firstElementChild;
    return !el || el.classList.contains('npp-skeleton');
}

/** Màn có nhiều phần nạp riêng: đợi MỌI phần xong (nút Làm mới chỉ bật lại khi đã vẽ hết) rồi mới ném
 *  lỗi đầu tiên nếu có. Trả như loadInto: false = có phần hỏng · null = phần chính (đứng đầu) bị bỏ. */
export async function allParts(jobs) {
    const done = await Promise.allSettled(jobs);
    const bad = done.find((x) => x.status === 'rejected');
    if (bad) throw bad.reason;
    if (done[0].value === null) return null;
    return !done.some((x) => x.value === false);
}
