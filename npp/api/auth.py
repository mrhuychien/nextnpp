# -*- coding: utf-8 -*-
"""Đăng nhập NPP Portal bằng LINK / QR (không mật khẩu) + giữ phiên đăng nhập.

(Cùng cơ chế với app cusnext — hai app dùng chung `User.custom_portal_login_hash`, nên
tài khoản tạo ở app nào cũng đăng nhập được bằng link của app đó.)

Mô hình:
- Mỗi tài khoản khách có 1 KHOÁ ngẫu nhiên (≈192 bit). Quản trị gửi khách link
  `/npp-login#k=<khoá>` (hoặc QR của link đó). Khoá nằm sau dấu `#` nên KHÔNG lên
  server log / Referer.
- Trang /npp-login lưu khoá vào localStorage của máy khách rồi POST `login_with_key`
  → server tạo phiên như đăng nhập thường. Khi phiên hết hạn (System Settings ›
  session_expiry), /npp tự đưa về /npp-login và đăng nhập lại bằng khoá đã lưu →
  khách KHÔNG phải quét lại ("giữ phiên đăng nhập").
- Lưu trữ: bản mã hoá của khoá ở bảng __Auth (để quản trị xem lại link/QR), và
  SHA-256 ở `User.custom_portal_login_hash` (để tra khi đăng nhập).
- Thu hồi: quản trị bấm "Cấp lại link" → khoá cũ chết + đăng xuất mọi phiên.

Giới hạn an toàn: link CHỈ đăng nhập được tài khoản portal (Website User, không có
role quản trị, đã gán Customer). Tài khoản nội bộ không bao giờ đăng nhập bằng link.
"""

from __future__ import annotations

import hashlib
import secrets

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from frappe.utils.password import (
    get_decrypted_password,
    remove_encrypted_password,
    set_encrypted_password,
)

from ._utils import is_manager

KEY_FIELD = "portal_login_key"            # fieldname trong __Auth (không phải cột của User)
HASH_FIELD = "custom_portal_login_hash"   # Custom Field trên User (npp/fixtures/custom_field.json)
LOGIN_PAGE = "/npp-login"
_BAD_LINK = "Liên kết đăng nhập không hợp lệ hoặc đã bị thu hồi."


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def _require_hash_field() -> None:
    if not frappe.get_meta("User").has_field(HASH_FIELD):
        frappe.throw(_("Thiếu field User.{0} — hãy chạy bench migrate.").format(HASH_FIELD))


def portal_user_block_reason(user: str) -> str | None:
    """None nếu `user` là tài khoản portal hợp lệ để đăng nhập bằng link; ngược lại trả lý do."""
    if not user or user in ("Administrator", "Guest"):
        return "Tài khoản hệ thống."
    row = frappe.db.get_value("User", user, ["enabled", "user_type", "custom_customer"], as_dict=True)
    if not row:
        return "Tài khoản không tồn tại."
    if not row.enabled:
        return "Tài khoản đang bị khoá."
    if row.user_type != "Website User" or is_manager(user):
        return "Tài khoản nội bộ không đăng nhập bằng link."
    if not row.custom_customer:
        return "Tài khoản chưa gán khách hàng."
    return None


def issue_key(user: str) -> str:
    """Cấp khoá MỚI cho user (khoá cũ, nếu có, hết hiệu lực). Trả khoá dạng rõ."""
    _require_hash_field()
    key = secrets.token_urlsafe(24)
    set_encrypted_password("User", user, key, KEY_FIELD)
    frappe.db.set_value("User", user, HASH_FIELD, _hash(key), update_modified=False)
    return key


def current_key(user: str) -> str | None:
    """Khoá đang hiệu lực của user (None nếu chưa cấp / đã thu hồi)."""
    if not frappe.get_meta("User").has_field(HASH_FIELD):
        return None
    stored_hash = frappe.db.get_value("User", user, HASH_FIELD)
    if not stored_hash:
        return None
    key = get_decrypted_password("User", user, KEY_FIELD, raise_exception=False)
    # Bản mã hoá và hash phải khớp nhau (vd đổi encryption_key của site → coi như chưa cấp).
    return key if key and _hash(key) == stored_hash else None


def revoke_key(user: str) -> None:
    """Thu hồi khoá: link/QR cũ không đăng nhập được nữa."""
    remove_encrypted_password("User", user, KEY_FIELD)
    if frappe.get_meta("User").has_field(HASH_FIELD):
        frappe.db.set_value("User", user, HASH_FIELD, None, update_modified=False)


def login_url(key: str, page: str = LOGIN_PAGE) -> str:
    return f"{frappe.utils.get_url(page)}#k={key}"


@frappe.whitelist(allow_guest=True)
def session_info() -> dict:
    """Trang đăng nhập gọi trước khi POST: máy này đang đăng nhập chưa + CSRF token của phiên.

    Phiên đã đăng nhập (vd quản trị bấm thử link ngay trên máy mình) thì Frappe bắt buộc
    POST phải kèm X-Frappe-CSRF-Token; phiên Guest thì không cần (token = None)."""
    if frappe.session.user == "Guest":
        return {"user": "Guest", "csrf_token": None}
    from frappe.sessions import get_csrf_token

    return {"user": frappe.session.user, "csrf_token": get_csrf_token()}


@frappe.whitelist(allow_guest=True, methods=["POST"])
@rate_limit(limit=30, seconds=5 * 60)
def login_with_key(key: str) -> dict:
    """Đăng nhập bằng khoá trong link/QR. Guest gọi được; giới hạn 30 lượt / 5 phút / IP.

    Returns: {"user", "full_name", "home"} — cookie phiên (sid) đặt như đăng nhập thường.
    """
    key = (key or "").strip()
    if not (16 <= len(key) <= 128) or not frappe.get_meta("User").has_field(HASH_FIELD):
        frappe.throw(_(_BAD_LINK), frappe.AuthenticationError)

    users = frappe.get_all("User", filters={HASH_FIELD: _hash(key)}, pluck="name", limit=2)
    if len(users) != 1 or portal_user_block_reason(users[0]):
        frappe.throw(_(_BAD_LINK), frappe.AuthenticationError)

    user = users[0]
    if frappe.session.user != user:
        frappe.local.login_manager.login_as(user)
    return {
        "user": user,
        "full_name": frappe.db.get_value("User", user, "full_name") or user,
        "home": "/npp",
    }
