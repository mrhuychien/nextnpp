# NPP Portal

B2B portal cho nhà phân phối (NPP) của Công ty Cổ phần Hoàng Giang.

## Cài đặt

```bash
cd ~/frappe-bench
bench get-app npp git@github.com:mrhuychien/nextnpp.git
bench --site <site-name> install-app npp
bench restart
```

## Truy cập

```
https://<your-site>/npp
```

## Tài khoản NPP: đăng nhập bằng link / QR

Quản lý kênh (role `Sales Manager` / `Accounts Manager` / `System Manager`) vào `/npp#/ql-tk`:

- **Tạo tài khoản cho NPP có sẵn** (Customer nhóm `NPP`) hoặc **Tạo NPP mới** (tạo Customer +
  tài khoản một bước). Mỗi tài khoản có link `https://<site>/npp-login#k=<khoá>` và mã QR.
- NPP mở link / quét QR là vào thẳng `/npp`, không mật khẩu. Máy đã mở link **tự giữ đăng
  nhập**: phiên hết hạn thì `/npp` tự đăng nhập lại bằng khoá đã lưu.
- Tài khoản NPP đang dùng mật khẩu vẫn chạy như cũ; có thể bấm "Link / QR" để cấp thêm link.
- "Cấp lại link" vô hiệu link cũ + đăng xuất mọi thiết bị; "Khoá" đăng xuất ngay; "Gán NPP"
  chuyển tài khoản sang NPP khác.
- Link chỉ dùng được cho tài khoản portal (Website User, không role quản lý, đã gán NPP).
- **Role của tài khoản mới**: `/npp` đọc Item / Sales Invoice bằng quyền role, nên tài khoản mới
  được cấp **đúng bộ role phổ biến nhất của các tài khoản NPP đang chạy** (không bao giờ gồm role
  quản lý, role vào Desk, `Sales Staff`). Muốn chỉ định: `site_config.json` →
  `"npp_account_roles": ["NPP", "Customer"]`. Form tạo hiện trước role sẽ cấp.

Cơ chế dùng chung với app [cusnext](https://github.com/mrhuychien/cusnext) (portal mọi kênh):
cùng field `User.custom_portal_login_hash`, chạy chung site được.

## Ẩn / hiện sản phẩm trên form đặt hàng

Quản lý kênh vào `/npp#/ql-ht` (mục "🛍️ Ẩn/hiện SP" trên thanh quản lý):

- Chọn **Cả kênh NPP** hoặc **1 NPP**, rồi gạt công tắc từng sản phẩm hoặc cả nhóm sản phẩm.
  Mặc định hiện hết; cài cho 1 NPP đè cài của kênh; cài theo sản phẩm đè cài theo nhóm.
- Có hiệu lực ngay lần NPP mở form đặt hàng kế tiếp. Ẩn là chặn thật: `orders.create_order` /
  `update_order` từ chối mã đang ẩn.
- Công tắc "Cả nhóm" theo **Item Group trên ERP** của từng mã (không theo tab) — mã nằm nhóm khác
  thì tắt riêng mã đó.
- **Dùng chung bộ luật với app [cusnext](https://github.com/mrhuychien/cusnext)** (DocType
  `Cus Product Visibility`): ẩn cho NPP A ở đây thì `/cus` của A cũng ẩn, và ngược lại. Vì vậy chức
  năng này **cần cusnext cài trên cùng site**; chưa cài thì màn cài đặt báo rõ và form đặt hàng
  chạy như cũ (không ẩn gì). Qua `/npp` chỉ cài được cho kênh NPP / khách nhóm NPP.

## Làm đơn và gán cho NPP bất kỳ

Quản lý kênh vào `/npp#/ql-ld` (mục "🧾 Làm đơn" trên thanh quản lý) để nhập đơn thay NPP (NPP gọi
điện, nhắn Zalo…). Giao diện là form đặt hàng (2 tab, đặt theo thùng, bàn phím số, bảng xác nhận)
cộng thẻ **"Gán đơn cho NPP"**; **không hiện đơn giá hay tiền** — thẻ sản phẩm ghi quy cách, tổng
ghi "thùng · m³".

- Chọn hàng trước hay chọn NPP trước đều được; bấm "Lên đơn hàng" khi chưa có NPP thì hỏi NPP.
- Chọn NPP xong, mã đang bị ẩn với NPP đó (`#/ql-ht`) tự rời form và giỏ, có báo.
- Đơn tạo ra là Sales Invoice nháp của NPP được gán (NPP thấy trong Đơn hàng của mình); giá do
  ERPNext áp khi lưu. `owner` của đơn là người làm đơn.
- "Sửa đơn" ngay tại màn này. **Đổi NPP khi sửa** = tạo đơn mới cho NPP mới và xoá đơn cũ trong một
  lần lưu (đơn có số mới).
- Server (`npp.api.orders.staff_*`) chỉ cho role quản lý, chỉ gán cho khách nhóm NPP, không trả về
  giá, và không phụ thuộc quyền DocType của người làm đơn.

**Tồn kho và mã thiếu hàng.** Mỗi thẻ sản phẩm ghi tồn quy ra thùng nguyên ("Tồn 7 thùng", "Hết hàng").
Mã đặt vượt tồn được viền đỏ, ghi "thiếu N", và liệt kê ở khối **"Thiếu hàng so với tồn kho"** trên form,
trong bảng xác nhận (có cột Tồn kho), và trong hộp thoại sau khi lưu (server tính lại lúc lưu).

- **Chỉ báo, không chặn**: đơn vượt tồn vẫn lưu được. Nội dung đơn để sao chép không chứa cảnh báo.
- Tồn = tồn thực tế (`Bin.actual_qty`) **chỉ ở kho thành phẩm "Thành phẩm - HGC"** — form ghi rõ
  đang tính theo kho nào. Tên kho được khớp không phân biệt hoa thường, dấu, khoảng trắng và `-` / `_`.
  Đổi kho: `site_config.json` → `"npp_stock_warehouses": ["Tên kho 1", "Tên kho 2"]` (kho nhóm = cộng các kho
  con; `"*"` = mọi kho của công ty) rồi `bench restart`.
- Không tìm thấy kho trên ERP → form báo đỏ "Không tìm thấy kho …", **không hiện số tồn** (không
  báo "Hết hàng" giả, cũng không lặng lẽ cộng kho khác).
- HG"]` rồi `bench restart`.
- Quy ra thùng theo hệ số quy đổi ĐVT "Thùng" của Item (chưa khai thì dùng quy cách). Tồn lẻ dưới
  1 thùng tính là hết hàng. Không trừ số đang nằm trong các đơn nháp khác, không giữ hàng.
- Sản phẩm không quản lý tồn (`is_stock_item = 0`) không hiện tồn, không báo thiếu.

## Tech stack

- **Backend**: Frappe Framework v16, ERPNext v16
- **Frontend**: Vanilla JS + ES Modules (no build step)
- **Auth**: Frappe session (mật khẩu hoặc link/QR), `User.custom_customer` mapping
- **Routing**: Hash-based SPA router (`/npp#/dat-hang`, `/npp#/don-hang/:name`, ...)

## Cấu trúc app

```
npp/
├── api/        # Whitelisted Python methods (Phase 5)
├── public/npp/ # Frontend ES modules
├── www/        # Web Page route /npp
├── fixtures/   # Custom Field auto-loaded on install
└── hooks.py    # Frappe hooks (redirects, fixtures)
```

## Customize

- Đổi tên Company / Price List: sửa `npp/public/npp/views/_config.js`
- Đổi list SP truyền thống/Tết: sửa `_config.js` → `ITEM_GROUPS`
- Đổi tên custom field Sales Invoice: sửa `_config.js` → `SI_FIELDS`
  (đồng thời sửa fixture `npp/fixtures/custom_field.json` + `bench migrate`)

## Dev workflow

```bash
# Sửa file frontend
vim apps/npp/npp/public/npp/views/dashboard.js
# Hard refresh trình duyệt (Cmd+Shift+R)

# Sửa file backend
vim apps/npp/npp/api/dashboard.py
bench restart   # cần restart để Python module reload

# Build production assets (optional, hiện chưa cần)
bench build --app npp
```

## Troubleshooting

| Lỗi | Khắc phục |
|---|---|
| 404 `/assets/npp/npp/shell.js` | `bench build --app npp` |
| `frappe.call` báo 403 | Kiểm tra User → Customer link |
| Pricing Rule không apply | Check `applicable_for = "Customer"` + `pr_detail.customer` đúng |
| Static asset cache | Hard refresh hoặc đổi `?v=` query trong npp.html |

## License

MIT — private app.
