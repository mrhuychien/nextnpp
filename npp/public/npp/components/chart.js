// Chart.js: nạp một lần từ CDN, dùng chung cho mọi màn có biểu đồ.

const SRC = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.js';
// iOS dưới 14.5 không đọc được bản 4 (viết bằng thuộc tính lớp): tệp tải về đủ mà window.Chart vẫn trống. Máy đó dùng bản
// cuối của đời 3; tuỳ chọn nào bản 4 đổi tên thì biểu đồ khai cả hai tên (border.display và grid.drawBorder).
const SRC_OLD = 'https://cdn.jsdelivr.net/npm/chart.js@3.9.1/dist/chart.min.js';

let loading = null;

const loadScript = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Không tải được Chart.js'));
    document.head.appendChild(s);
});

export function loadChartLib() {
    if (!loading) {
        loading = (async () => {
            if (!window.Chart) await loadScript(SRC);
            if (!window.Chart) await loadScript(SRC_OLD);
            if (!window.Chart) throw new Error('Không tải được Chart.js');
            return window.Chart;
        })().catch((err) => { loading = null; throw err; });   // mất mạng: lần sau tải lại
    }
    return loading;
}
