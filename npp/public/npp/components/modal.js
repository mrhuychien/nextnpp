import { html } from '../lib/dom.js';

let closeHandler = null;
let seq = 0;             // tăng mỗi lần mở / đóng hộp — xem modalRun()

/** Gọi NGAY SAU showModal('Đang tải…'): trả live() = hộp đó còn đang mở (chưa đóng, chưa bị hộp khác
 *  thay). Số liệu về muộn mà live() là false thì bỏ — không bật hộp lên lại trên màn đang xem. */
export function modalRun() {
    const n = seq;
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
