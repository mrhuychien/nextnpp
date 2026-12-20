# -*- coding: utf-8 -*-
"""Order (Sales Invoice) creation/update for the NPP portal.

Tạo/sửa đơn ở server thay vì để client gọi get_item_details + frappe.client.insert:
- Đặt theo đơn vị 'Thùng': qty = số thùng; ERPNext tự quy đổi sang stock UOM và
  áp giá theo UOM 'Thùng' của Item (Item cần khai đơn vị 'Thùng' + hệ số quy đổi).
- Giá để ERPNext tự áp theo selling_price_list (gồm pricing rule/khuyến mãi).
- Báo lỗi rõ ràng (customer chưa gán, item không tồn tại, đơn đã chốt...) thay vì
  để client "quay tròn" do promise không settle.
"""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import cint, today

from . import hienthi, stock
from ._utils import is_manager, require_customer, system_context

# Mirror npp/public/npp/views/_config.js — giữ đồng bộ khi đổi.
COMPANY = "Công ty cổ phần Hoàng Giang"
PRICE_LIST = "TỈNH"
CURRENCY = "VND"


def _apply_items(si, items) -> None:
    """Thay TOÀN BỘ dòng hàng của SI bằng `items` = [{item_code, cases}].

    qty = số thùng (cases), uom='Thùng' — ERPNext tự quy đổi + áp giá.
    Throw nếu không có dòng hợp lệ nào.
    """
    if isinstance(items, str):
        items = frappe.parse_json(items)

    si.set("items", [])
    ordered = []
    for row in items or []:
        code = (row.get("item_code") or "").strip()
        cases = cint(row.get("cases"))
        if not code or cases <= 0:
            continue
        item_group = frappe.db.get_value("Item", code, "item_group", as_dict=True)
        if not item_group:
            frappe.throw(_("Sản phẩm không tồn tại: {0}").format(code))
        ordered.append({"item_code": code, "item_group": item_group.item_group})
        si.append("items", {"item_code": code, "qty": cases, "uom": "Thùng"})

    # Sản phẩm đang bị ẨN với NPP này (hienthi.py) → chặn ở server, không chỉ ẩn trên form.
    hidden = hienthi.hidden_codes(si.customer, ordered)
    if hidden:
        frappe.throw(_("Sản phẩm không áp dụng cho NPP này: {0}").format(", ".join(sorted(hidden))))

    if not si.get("items"):
        frappe.throw(_("Đơn hàng trống — số lượng phải lớn hơn 0."))


@frappe.whitelist()
def create_order(items, note: str | None = None) -> dict:
    """Tạo Sales Invoice nháp cho NPP của user hiện tại.

    Args:
        items: JSON string (hoặc list) gồm {"item_code": str, "cases": int}.
               `cases` = số THÙNG người dùng đặt.
        note:  ghi chú NPP (tùy chọn).

    Returns: {"name": <tên SI>, "grand_total": <tổng>}.
    Permission: chỉ tạo cho Customer gắn với user hiện tại (require_customer).
    """
    customer = require_customer()

    si = frappe.new_doc("Sales Invoice")
    si.customer = customer
    si.company = COMPANY
    si.selling_price_list = PRICE_LIST
    si.currency = CURRENCY
    si.posting_date = today()
    si.due_date = today()
    # KHÔNG set "custom_trạng_thái_vận_chuyển" ở đây — field này do hệ thống chính
    # quản lý; giá trị khởi tạo lấy theo default của field (do vận hành cấu hình).
    if note:
        si.set("custom_ghi_chú_npp", note)

    _apply_items(si, items)

    si.insert(ignore_permissions=True)
    return {"name": si.name, "grand_total": si.grand_total}


@frappe.whitelist()
def update_order(invoice, items, note: str | None = None) -> dict:
    """Cập nhật một Sales Invoice NHÁP của NPP hiện tại (sửa số lượng/ghi chú).

    Args:
        invoice: tên Sales Invoice cần sửa (phải còn nháp, docstatus=0).
        items:   JSON list {"item_code", "cases"} — THAY TOÀN BỘ dòng hàng.
        note:    ghi chú NPP mới (None = giữ nguyên; "" = xoá ghi chú).

    Returns: {"name": <tên SI>, "grand_total": <tổng>}.
    Permission: chỉ sửa đơn thuộc Customer của user hiện tại, và còn nháp.
    """
    customer = require_customer()

    if not invoice or not frappe.db.exists("Sales Invoice", invoice):
        frappe.throw(_("Không tìm thấy đơn: {0}").format(invoice or ""))

    si = frappe.get_doc("Sales Invoice", invoice)
    if si.customer != customer:
        frappe.throw(_("Không có quyền sửa đơn này."), frappe.PermissionError)
    if si.docstatus != 0:
        frappe.throw(_("Đơn đã chốt hoặc đã huỷ — không sửa được."))

    _apply_items(si, items)
    if note is not None:
        si.set("custom_ghi_chú_npp", note)

    si.save(ignore_permissions=True)
    return {"name": si.name, "grand_total": si.grand_total}


# ─── QUẢN LÝ KÊNH: làm đơn rồi GÁN cho 1 NPP bất kỳ (#/ql-ld) ────────────
# Màn này không dùng đơn giá → các method dưới đây KHÔNG trả tiền / giá (giá vẫn do ERPNext áp
# theo bảng giá khi lưu đơn). Chỉ gán được cho khách thuộc nhóm NPP.
NOTE_FIELD = "custom_ghi_chú_npp"


def _guard_manager() -> None:
    if frappe.session.user == "Guest":
        frappe.throw(_("Vui lòng đăng nhập."), frappe.PermissionError)
    if not is_manager():
        frappe.throw(_("Chỉ quản lý kênh mới dùng được chức năng này."), frappe.PermissionError)


def _staff_npp(customer: str) -> str:
    """NPP được gán đơn: Customer nhóm NPP, chưa bị vô hiệu."""
    if not customer or not frappe.db.exists(
            "Customer", {"name": customer, "customer_group": hienthi.NPP_GROUP, "disabled": 0}):
        frappe.throw(_("NPP không hợp lệ: {0}").format(customer or ""))
    return customer


def _staff_draft(invoice: str):
    """Đơn NHÁP của 1 NPP (quản lý kênh) — else throw."""
    if not invoice or not frappe.db.exists("Sales Invoice", invoice):
        frappe.throw(_("Không tìm thấy đơn: {0}").format(invoice or ""))
    si = frappe.get_doc("Sales Invoice", invoice)
    if frappe.db.get_value("Customer", si.customer, "customer_group") != hienthi.NPP_GROUP:
        frappe.throw(_("Đơn không thuộc kênh NPP."), frappe.PermissionError)
    if si.docstatus != 0:
        frappe.throw(_("Đơn đã chốt hoặc đã huỷ — không sửa được."))
    return si


def _new_staff_invoice(customer: str, items, note):
    """Sales Invoice nháp cho NPP `customer` — cùng cách dựng với create_order."""
    si = frappe.new_doc("Sales Invoice")
    si.customer = customer
    si.company = COMPANY
    si.selling_price_list = PRICE_LIST
    si.currency = CURRENCY
    si.posting_date = today()
    si.due_date = today()
    if note:
        si.set(NOTE_FIELD, note)
    _apply_items(si, items)
    with system_context() as user:
        si.insert(ignore_permissions=True)
        si.db_set({"owner": user, "modified_by": user}, update_modified=False)   # người làm đơn = user thật
    return si


@frappe.whitelist()
def staff_items(codes, customer: str | None = None) -> dict:
    """Sản phẩm cho màn LÀM ĐƠN của quản lý kênh — KHÔNG có giá, không phụ thuộc quyền DocType
    của người gọi (quản lý chỉ có role Sales Manager không đọc được Item qua frappe.client).

    Chưa chọn NPP: mọi mã đang bán trong `codes`. Đã chọn NPP: bỏ mã đang ẩn với NPP đó.
    Kèm TỒN KHO để màn hình báo mã thiếu hàng (api/stock.py).
    Returns: {"items": [{item_code, item_name, image, item_group, per_case, case_volume, stock_cases}],
              "stock_warehouses": [kho được cộng tồn], "stock_missing": [tên kho khai báo không tìm thấy]}
             per_case = số hộp / thùng (Item.custom_quycach); case_volume = m³ / thùng;
             stock_cases = tồn quy ra THÙNG (theo hệ số quy đổi ĐVT của Item), None nếu không quản lý tồn.
    """
    _guard_manager()
    if customer:
        _staff_npp(customer)
    if isinstance(codes, str):
        codes = frappe.parse_json(codes)
    codes = list(dict.fromkeys(str(c).strip() for c in (codes or []) if c))[:500]
    wh = stock.resolve(COMPANY)
    scope = {"stock_warehouses": wh["warehouses"], "stock_missing": wh["missing"]}
    if not codes:
        return {"items": [], **scope}
    meta = frappe.get_meta("Item")
    # Field của hệ thống chính — có thì dùng (site chưa có → quy cách 1, thể tích 0).
    soft = [f for f in ("custom_quycach", "custom_thể_tích") if meta.has_field(f)]
    rows = frappe.get_all("Item", filters={"name": ["in", codes], "disabled": 0},
                          fields=["name", "item_name", "image", "item_group", *soft])
    if customer:
        hidden = hienthi.hidden_codes(customer, rows)
        rows = [r for r in rows if r["name"] not in hidden]
    names = [r["name"] for r in rows]
    on_hand = stock.stock_map(names, wh["warehouses"])        # tồn theo ĐVT kho
    case_cf = _case_factors(names)                            # 1 thùng = bao nhiêu ĐVT kho
    out = []
    for r in rows:
        per_case = cint(r.get("custom_quycach")) or 1
        cf = case_cf.get(r["name"]) or per_case
        out.append({"item_code": r["name"], "item_name": r["item_name"] or r["name"], "image": r.get("image"),
                    "item_group": r.get("item_group") or "", "per_case": per_case,
                    "case_volume": (r.get("custom_thể_tích") or 0) * per_case / 1_000_000,
                    "stock_cases": (on_hand[r["name"]] / cf) if r["name"] in on_hand else None})
    return {"items": out, **scope}


def _case_factors(item_codes) -> dict:
    """{item_code: số ĐVT kho trong 1 Thùng} theo bảng quy đổi ĐVT của Item (ĐVT kho là Thùng → 1).
    Mã chưa khai quy đổi Thùng không có key (người gọi dùng quy cách thay)."""
    codes = list(item_codes or [])
    if not codes:
        return {}
    out = {r["name"]: 1.0 for r in frappe.get_all(
        "Item", filters={"name": ["in", codes], "stock_uom": "Thùng"}, fields=["name"])}
    for r in frappe.get_all("UOM Conversion Detail",
                            filters={"parenttype": "Item", "parent": ["in", codes], "uom": "Thùng"},
                            fields=["parent", "conversion_factor"]):
        if r["conversion_factor"] and r["parent"] not in out:
            out[r["parent"]] = float(r["conversion_factor"])
    return out



@frappe.whitelist(methods=["POST"])
def staff_save_order(customer: str, items, note: str | None = None, invoice: str | None = None) -> dict:
    """Quản lý kênh làm đơn và gán cho NPP `customer`; có `invoice` = sửa đơn nháp đó.

    Sửa mà ĐỔI NPP: tạo đơn nháp mới cho NPP mới rồi xoá đơn cũ (cùng 1 giao dịch) — không sửa
    trường customer tại chỗ, vì tên / địa chỉ / hạn thanh toán của đơn cũ suy từ NPP cũ.

    Args:
        items: JSON list {"item_code", "cases"} — thay toàn bộ dòng hàng.
    Returns: {"name", "customer", "customer_name", "replaced": <tên đơn cũ bị thay> | None,
              "short": [dòng vượt tồn kho lúc lưu — xem _shortages]}
    """
    _guard_manager()
    customer = _staff_npp(customer)
    replaced = None
    old = _staff_draft(invoice) if invoice else None
    if old and old.customer == customer:
        _apply_items(old, items)
        if note is not None:
            old.set(NOTE_FIELD, note)
        with system_context() as user:
            old.save(ignore_permissions=True)
            old.db_set("modified_by", user, update_modified=False)
        si = old
    else:
        si = _new_staff_invoice(customer, items, note)
        if old:
            replaced = old.name
            with system_context():
                frappe.delete_doc("Sales Invoice", old.name, ignore_permissions=True)
    return {"name": si.name, "customer": si.customer, "customer_name": si.customer_name,
            "replaced": replaced, "short": _shortages(si)}


def _shortages(si) -> list[dict]:
    """Dòng của đơn VƯỢT tồn kho tại lúc lưu (chỉ báo, không chặn) — tính theo thùng.

    Returns: [{item_code, item_name, uom, qty, stock, short}]  stock = tồn quy ra thùng, làm tròn xuống.
    """
    need: dict = {}
    for d in si.items:
        n = need.setdefault(d.item_code, {"item_name": d.item_name, "uom": d.uom, "qty": 0.0,
                                          "stock_qty": 0.0, "cf": float(d.conversion_factor or 1) or 1.0})
        n["qty"] += float(d.qty or 0)
        n["stock_qty"] += float(d.stock_qty or 0)
    on_hand = stock.stock_map(list(need), stock.resolve(si.company)["warehouses"])
    out = []
    for code, n in need.items():
        if code in on_hand and n["stock_qty"] > on_hand[code] + 1e-6:
            have = int((on_hand[code] + 1e-6) // n["cf"])
            out.append({"item_code": code, "item_name": n["item_name"], "uom": n["uom"],
                        "qty": n["qty"], "stock": have, "short": n["qty"] - have})
    return out


@frappe.whitelist()
def staff_get_order(name: str) -> dict:
    """Đơn nháp để quản lý kênh sửa ở màn Làm đơn — không trả giá.

    Returns: {"name", "customer", "customer_name", "note", "items": [{item_code, item_name, cases}]}
    """
    _guard_manager()
    si = _staff_draft(name)
    return {
        "name": si.name, "customer": si.customer, "customer_name": si.customer_name,
        "note": si.get(NOTE_FIELD) if si.meta.has_field(NOTE_FIELD) else None,
        "items": [{"item_code": d.item_code, "item_name": d.item_name, "cases": cint(d.qty)} for d in si.items],
    }


@frappe.whitelist(methods=["POST"])
def staff_delete_order(invoice: str) -> dict:
    """Quản lý kênh xoá 1 đơn NHÁP của NPP."""
    _guard_manager()
    si = _staff_draft(invoice)
    with system_context():
        frappe.delete_doc("Sales Invoice", si.name, ignore_permissions=True)
    return {"name": invoice}

