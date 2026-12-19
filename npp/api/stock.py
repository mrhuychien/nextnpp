# -*- coding: utf-8 -*-
"""Tồn kho cho màn LÀM ĐƠN của quản lý kênh (#/ql-ld) — để báo mã THIẾU HÀNG so với tồn kho.

Tồn = `Bin.actual_qty` (tồn thực tế, theo ĐVT kho của Item), cộng qua các kho:
- site_config `npp_stock_warehouses` (list tên kho) nếu khai — vd chỉ kho thành phẩm;
- không khai → MỌI kho (không phải nhóm, chưa vô hiệu) của công ty xuất hoá đơn.
Chỉ tính sản phẩm có quản lý tồn (`is_stock_item = 1`); sản phẩm không quản lý tồn trả None
(màn hình không hiện tồn, không báo thiếu). Đây là số THAM KHẢO lúc làm đơn: không trừ các đơn
nháp đang chờ, không giữ hàng, và KHÔNG chặn lên đơn.
(Cùng module với cusnext/api/stock.py — khác khoá cấu hình.)
"""

from __future__ import annotations

import frappe
from frappe.utils import flt

CONF_WAREHOUSES = "npp_stock_warehouses"


def warehouses(company: str) -> list[str]:
    """Các kho dùng để tính tồn cho màn Làm đơn (màn hình ghi rõ danh sách này cho người làm đơn)."""
    configured = frappe.conf.get(CONF_WAREHOUSES)
    if configured:
        names = [configured] if isinstance(configured, str) else list(configured)
        valid = [w for w in names if frappe.db.exists("Warehouse", w)]
        if valid:
            return valid
        # Khai sai tên kho → KHÔNG trả rỗng (mọi mã sẽ thành "hết hàng" giả); quay về mọi kho công ty.
    return frappe.get_all("Warehouse", filters={"company": company, "is_group": 0, "disabled": 0},
                          pluck="name", order_by="name asc")


def stock_map(item_codes, company: str) -> dict:
    """{item_code: tồn theo ĐVT kho} cho các mã CÓ quản lý tồn (mã không quản lý tồn không có key).

    Mã quản lý tồn mà chưa từng nhập kho → 0. Tồn âm (xuất trước nhập) coi như 0.
    """
    codes = list(item_codes or [])
    if not codes:
        return {}
    stocked = frappe.get_all("Item", filters={"name": ["in", codes], "is_stock_item": 1}, pluck="name")
    if not stocked:
        return {}
    out = dict.fromkeys(stocked, 0.0)
    whs = warehouses(company)
    if not whs:
        return out
    # Cộng tồn thực tế qua các kho được tính (1 query).
    for r in frappe.db.sql(
        """SELECT item_code, SUM(actual_qty) AS qty
           FROM `tabBin`
           WHERE item_code IN %(items)s AND warehouse IN %(whs)s
           GROUP BY item_code""",
            {"items": tuple(stocked), "whs": tuple(whs)}, as_dict=True):
        out[r["item_code"]] = max(0.0, flt(r["qty"]))
    return out
