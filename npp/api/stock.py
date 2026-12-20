# -*- coding: utf-8 -*-
"""Tồn kho cho màn LÀM ĐƠN của quản lý kênh (#/ql-ld) — để báo mã THIẾU HÀNG so với tồn kho.

Tồn = `Bin.actual_qty` (tồn thực tế, theo ĐVT kho của Item), CHỈ cộng ở kho thành phẩm:
- mặc định `DEFAULT_WAREHOUSES` = "Thành phẩm - HGC" (chốt với chủ app ngày 20/12/2026);
- site_config `npp_stock_warehouses` (tên kho hoặc list tên kho) thay được danh sách này;
  giá trị "*" = mọi kho của công ty.
Tên kho được khớp KHÔNG phân biệt hoa thường, dấu tiếng Việt, khoảng trắng và ký tự `-` / `_`
("thành phẩm _ hgc" = "Thành phẩm - HGC"). Kho NHÓM → cộng mọi kho con. Không tìm thấy kho nào
→ KHÔNG hiện tồn (màn hình báo tên kho không tìm thấy) — tránh cả mọi mã "hết hàng" giả lẫn việc
lặng lẽ cộng nhầm kho khác.

Chỉ tính sản phẩm có quản lý tồn (`is_stock_item = 1`); sản phẩm không quản lý tồn không có số
(màn hình không hiện tồn, không báo thiếu). Đây là số THAM KHẢO lúc làm đơn: không trừ các đơn
nháp đang chờ, không giữ hàng, và KHÔNG chặn lên đơn.
(Cùng module với cusnext/api/stock.py — khác khoá cấu hình.)
"""

from __future__ import annotations

import re
import unicodedata

import frappe
from frappe.utils import flt

CONF_WAREHOUSES = "npp_stock_warehouses"
DEFAULT_WAREHOUSES = ["Thành phẩm - HGC"]
ALL = "*"


def _norm(name) -> str:
    """Khoá so tên kho: bỏ dấu, chữ thường, mọi ký tự khác chữ / số coi là 1 khoảng trắng."""
    s = unicodedata.normalize("NFD", str(name or "")).replace("đ", "d").replace("Đ", "D")
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    return " ".join(re.sub(r"[^a-z0-9]+", " ", s).split())


def wanted() -> list[str]:
    """Tên kho người dùng muốn tính tồn (site_config, else mặc định)."""
    conf = frappe.conf.get(CONF_WAREHOUSES)
    if conf:
        return [conf] if isinstance(conf, str) else [str(x) for x in conf if x]
    return list(DEFAULT_WAREHOUSES)


def resolve(company: str) -> dict:
    """Kho dùng để cộng tồn.

    Returns: {"warehouses": [kho lá được cộng], "missing": [tên khai báo không tìm thấy trên ERP]}
    """
    names = wanted()
    if names == [ALL]:
        return {"warehouses": frappe.get_all(
            "Warehouse", filters={"company": company, "is_group": 0, "disabled": 0},
            pluck="name", order_by="name asc"), "missing": []}
    rows = frappe.get_all("Warehouse", fields=["name", "is_group", "lft", "rgt"], order_by="name asc")
    exact = {r["name"]: r for r in rows}
    by_norm: dict = {}
    for r in rows:
        by_norm.setdefault(_norm(r["name"]), r)
    leaves, missing = [], []
    for n in names:
        w = exact.get(n) or by_norm.get(_norm(n))
        if not w:
            missing.append(n)
        elif w["is_group"]:
            leaves += [r["name"] for r in rows
                       if not r["is_group"] and r["lft"] > w["lft"] and r["rgt"] < w["rgt"]]
        else:
            leaves.append(w["name"])
    return {"warehouses": list(dict.fromkeys(leaves)), "missing": missing}


def stock_map(item_codes, warehouses) -> dict:
    """{item_code: tồn theo ĐVT kho} cho các mã CÓ quản lý tồn, cộng qua `warehouses`.

    Mã quản lý tồn mà chưa có hàng ở các kho đó → 0. Tồn âm (xuất trước nhập) coi như 0.
    `warehouses` rỗng (không tìm thấy kho) → {} : không mã nào có số tồn.
    """
    codes = list(item_codes or [])
    whs = list(warehouses or [])
    if not codes or not whs:
        return {}
    stocked = frappe.get_all("Item", filters={"name": ["in", codes], "is_stock_item": 1}, pluck="name")
    if not stocked:
        return {}
    out = dict.fromkeys(stocked, 0.0)
    # Cộng tồn thực tế qua các kho được tính (1 query).
    for r in frappe.db.sql(
        """SELECT item_code, SUM(actual_qty) AS qty
           FROM `tabBin`
           WHERE item_code IN %(items)s AND warehouse IN %(whs)s
           GROUP BY item_code""",
            {"items": tuple(stocked), "whs": tuple(whs)}, as_dict=True):
        out[r["item_code"]] = max(0.0, flt(r["qty"]))
    return out
