# -*- coding: utf-8 -*-
"""ẨN / HIỆN sản phẩm, nhóm sản phẩm trên form đặt hàng /npp — cho cả kênh NPP hoặc từng NPP.

MỘT bộ luật dùng chung với app cusnext (DocType `Cus Product Visibility` + thứ tự ưu tiên ở
`cusnext/api/_visibility_core.py`): ẩn 1 sản phẩm cho NPP A thì A không thấy / không đặt được
ở CẢ /npp lẫn /cus. Vì vậy npp KHÔNG có bảng luật riêng (2 bảng = 2 nơi cài trái nhau):
- đọc luật: gọi `cusnext.api.visibility.hidden_codes()`; site chưa cài cusnext → coi như không
  có luật (form đặt hàng chạy như cũ, không lỗi).
- cài luật: các method dưới đây kiểm quyền quản lý kênh + KHOÁ phạm vi về nhóm NPP, rồi giao
  cho cusnext ghi vào bảng của chính nó (npp không ghi bảng của app khác — shipping-gotchas #22).
"""

from __future__ import annotations

import frappe
from frappe import _

from ._utils import is_manager, require_customer

NPP_GROUP = "NPP"          # = manager.NPP_GROUP — giữ đồng bộ khi đổi
CORE_APP = "cusnext"
PARTY_GROUP, PARTY_CUSTOMER = "Customer Group", "Customer"


def _core(required: bool = True):
    """Module `cusnext.api.visibility` nếu site đã cài cusnext (+ đã migrate), else None / throw."""
    ready = CORE_APP in frappe.get_installed_apps()
    if ready:
        try:
            from cusnext.api import visibility
        except ImportError:
            ready = False
    if ready and frappe.db.table_exists(visibility.DOCTYPE):
        return visibility
    if required:
        frappe.throw(_("Chức năng ẩn / hiện sản phẩm dùng chung bộ luật với app cusnext — hãy cài "
                       "cusnext trên site này (bench install-app cusnext) rồi chạy bench migrate."))
    return None


def hidden_codes(customer: str, items) -> set:
    """Tập mã bị ẨN với NPP `customer`. items: [{item_code, item_group}]. Chưa cài cusnext → rỗng."""
    core = _core(required=False)
    return core.hidden_codes(customer, items) if core else set()


def _guard() -> None:
    if frappe.session.user == "Guest":
        frappe.throw(_("Vui lòng đăng nhập."), frappe.PermissionError)
    if not is_manager():
        frappe.throw(_("Chỉ quản lý kênh mới dùng được chức năng này."), frappe.PermissionError)


def _assert_scope(party_type: str, party: str) -> None:
    """Chỉ cài cho CẢ KÊNH NPP hoặc 1 khách thuộc nhóm NPP — không đụng kênh khác qua /npp."""
    if party_type == PARTY_GROUP and party == NPP_GROUP:
        return
    if party_type == PARTY_CUSTOMER and party and frappe.db.exists(
            "Customer", {"name": party, "customer_group": NPP_GROUP}):
        return
    frappe.throw(_("Chỉ cài được cho kênh NPP hoặc 1 NPP: {0}").format(party or ""), frappe.PermissionError)


# ─── NPP: form đặt hàng hỏi "mã nào đang ẩn với tôi" ─────────────────────
@frappe.whitelist()
def hidden_for_me(codes, customer: str | None = None) -> list[str]:
    """Các mã trong `codes` đang bị ẩn với NPP của user hiện tại (quản lý truyền `customer`).
    Form đặt hàng lọc theo danh sách này; server vẫn chặn lại khi tạo đơn (orders._apply_items)."""
    customer = require_customer(customer)
    if isinstance(codes, str):
        codes = frappe.parse_json(codes)
    codes = [str(c) for c in (codes or []) if c][:500]
    if not codes or not _core(required=False):
        return []
    items = frappe.get_all("Item", filters={"name": ["in", codes]}, fields=["name", "item_group"])
    return sorted(hidden_codes(customer, items))


# ─── Quản lý kênh: cài đặt ───────────────────────────────────────────────
@frappe.whitelist()
def status() -> dict:
    """Màn cài đặt hỏi trước: site đã sẵn sàng cho chức năng này chưa."""
    _guard()
    return {"ready": bool(_core(required=False)), "channel": NPP_GROUP}


@frappe.whitelist()
def get_settings(party_type: str, party: str, codes) -> dict:
    """Bảng ẩn / hiện của kênh NPP hoặc 1 NPP — xem cusnext.api.visibility.get_settings."""
    _guard()
    _assert_scope(party_type, party)
    return _core().get_settings(party_type, party, codes)


@frappe.whitelist(methods=["POST"])
def set_rule(party_type: str, party: str, scope_type: str, scope: str, visible) -> dict:
    """Đặt 1 sản phẩm / nhóm sản phẩm thành hiện hoặc ẩn cho kênh NPP / 1 NPP."""
    _guard()
    _assert_scope(party_type, party)
    return _core().set_rule(party_type, party, scope_type, scope, visible)


@frappe.whitelist(methods=["POST"])
def clear_rules(party_type: str, party: str) -> dict:
    """Xoá mọi cài đặt riêng của kênh NPP / 1 NPP."""
    _guard()
    _assert_scope(party_type, party)
    return _core().clear_rules(party_type, party)


@frappe.whitelist()
def targets() -> list[dict]:
    """Kênh NPP / các NPP đang có cài đặt riêng (bỏ đối tượng của kênh khác)."""
    _guard()
    core = _core(required=False)
    if not core:
        return []
    rows = core.targets()
    npp = set(frappe.get_all("Customer", filters={"customer_group": NPP_GROUP}, pluck="name"))
    return [r for r in rows
            if (r["party_type"] == PARTY_GROUP and r["party"] == NPP_GROUP)
            or (r["party_type"] == PARTY_CUSTOMER and r["party"] in npp)]
