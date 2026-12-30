# Thử npp trên bench Frappe + ERPNext v16 THẬT

Dùng chung bench và dữ liệu mẫu với cusnext — cách dựng: `cusnext/tests/bench/README.md`
(seed + `reset.sh` ở đó; seed của cusnext tự tạo 2 thứ dưới đây khi site có cài npp). npp cần trên site thử:

- Field `Item.custom_quycach` (Int) — trên site thật do ERP chính quản lý, không nằm trong fixtures npp.
- User `npp-test@example.com` / `Npp@123456xyz`, `custom_customer = "NPP Hải Dương"`, có role đọc được
  Item / Item Price / Sales Invoice / Account (vd `Sales User` + `Accounts User` +
  `Sales Master Manager`) — form `/npp` đọc dữ liệu bằng quyền DocType của role.

```bash
<cusnext>/tests/bench/reset.sh <db_name>
env/bin/python <nextnpp>/tests/bench/real_check.py     # ~50 bước HTTP: tài khoản NPP + ẩn / hiện + làm đơn
<cusnext>/tests/bench/reset.sh <db_name>
node <nextnpp>/tests/bench/real_ui.js                  # trình duyệt: quản lý gạt công tắc → form của NPP
<cusnext>/tests/bench/reset.sh <db_name>
node <nextnpp>/tests/bench/real_ui_lamdon.js           # trình duyệt: quản lý làm đơn → gán NPP → sửa / đổi NPP / xoá
<cusnext>/tests/bench/reset.sh <db_name>
node <nextnpp>/tests/bench/real_ui_tonkho.js           # trình duyệt: tồn kho trên thẻ, đặt vượt tồn → báo thiếu hàng
<cusnext>/tests/bench/reset.sh <db_name>
node <nextnpp>/tests/bench/real_ui_motlan.js           # trình duyệt: mở trang mỗi API gọi đúng 1 lần; chuyển màn, lùi / tiến, F5
<cusnext>/tests/bench/reset.sh <db_name>
node <nextnpp>/tests/bench/real_ui_roiman.js           # trình duyệt: rời màn lúc còn đang tải / đang lưu / còn mở hộp thoại → màn mới, hộp mới còn nguyên (soát mọi màn)
<cusnext>/tests/bench/reset.sh <db_name>
node <nextnpp>/tests/bench/real_ui_lammoi.js           # trình duyệt: nút Làm mới hỏi lại đúng màn, giữ giỏ / ô đang gõ (soát mọi màn)
<cusnext>/tests/bench/reset.sh <db_name>
node <nextnpp>/tests/bench/real_ui_giucho.js           # trình duyệt: lưu 1 mục tiêu, đổi kỳ, duyệt 1 lượt khuyến mại → chỗ đang làm dở còn nguyên
```

`ui_chung.js` là đồ nghề chung của ba bài cuối (giữ lại / sửa / làm hỏng một lượt gọi API). Ba bài đó không cần app
salep: màn khuyến mại chạy trên số liệu giả.

Cách khai kho tính tồn (cả `npp_stock_warehouses`) được thử chung ở `<cusnext>/tests/bench/stock_config_check.py`.
