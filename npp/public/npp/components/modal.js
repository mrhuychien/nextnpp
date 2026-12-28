import { html } from '../lib/dom.js';

let closeHandler = null;
let seq = 0;             // tăng mỗi lần mở / đóng hộp, đổi màn — xem modalRun()

// Đổi màn (bấm link, nút Lùi / Tiến của trình duyệt) thì hộp của màn cũ đóng theo, không che màn mới.
window.addEventListener('hashchange', closeModal);

/** Gọi ngay trước khi hỏi máy chủ số liệu của một hộp (sau showModal('Đang tải…') nếu có), hoặc ngay trước
 *  khi LƯU từ hộp đang mở. Trả live() = từ lúc đó chưa đóng / mở hộp nào khác, chưa đổi màn. live() là false
 *  thì hộp đang mở (nếu có) không phải của mình: bỏ số liệu về muộn, không closeModal(), không mở lại hộp cũ,
 *  và không gọi modalRun() nữa (hộp kia mà đang tải thì sẽ kẹt ở "Đang tải…"). Riêng hộp báo KẾT QUẢ vừa lưu
 *  (đơn đã tạo, mật khẩu chỉ hiện 1 lần) thì cứ mở, dù đã sang màn khác. */
export function modalRun() {
    const n = ++seq;
    return () => n === seq;
}

export function showModal({ title, body, footer = '' }) {
    const root = document.getElementById('npp-modal-mount');
    if (!root) return;
    seq += 1;
    root.innerHTML = html`
        <div class="npp-modal-content" role="dialog" aria-modal="true">
            <div class="npp-modal-header npp-flex npp-items-center npp-justify-between">
                <h3 class="npp-text-lg npp-font-bold">${title}</h3>
                <button class="npp-icon-btn" id="npp-modal-close" type="button" aria-label="Đóng">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            <div class="npp-modal-body npp-mt-3">${body}</div>
            ${footer ? html`<div class="npp-modal-footer npp-mt-4">${footer}</div>` : ''}
        </div>
    `;
    root.classList.add('npp-show');
    document.getElementById('npp-modal-close').onclick = closeModal;
    root.onclick = (e) => { if (e.target === root) closeModal(); };
}

export function setModalCloseHandler(fn) { closeHandler = fn; }

export function closeModal() {
    const root = document.getElementById('npp-modal-mount');
    if (!root) return;
    seq += 1;
    root.classList.remove('npp-show');
    root.innerHTML = '';
    if (closeHandler) { try { closeHandler(); } catch {} closeHandler = null; }
}
