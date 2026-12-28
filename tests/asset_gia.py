# -*- coding: utf-8 -*-
"""Phần của Frappe / werkzeug mà npp/asset_renderer.py và npp/www/npp.py cần, cho các bộ kiểm chạy ngoài bench.

    import asset_gia
    fr, AR = asset_gia.cai()                 # frappe giả (fakefrappe.py) + BẢN THẬT của npp/asset_renderer.py
    r = asset_gia.tra("/npp-assets/…/shell.js", {"If-None-Match": …})
    ctx = asset_gia.context("npp@x")         # get_context thật của npp/www/npp.py cho một người trong NGUOI

`tra` đi đúng đường của Frappe (website/path_resolver.py): lấy tên lớp ở `page_renderer` trong hooks.py THẬT, lớp nào nhận địa
chỉ thì lớp đó trả lời, không lớp nào nhận thì None (Frappe đi tiếp tới các trang www). Đổi tên lớp mà quên hooks.py là mọi
tệp 404 ở đây, y như trên site.

werkzeug: máy có thật thì dùng bản thật; không có thì bản thay thế dưới đây, chỉ đủ phần asset_renderer.py dùng tới.
"""

import importlib
import importlib.util
import os
import runpy
import sys
import types

import fakefrappe

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(REPO, "npp")

# user → (vai trò, NPP gắn với tài khoản). Quản lý thường không gắn NPP nào.
NGUOI = {
    "npp@x": ([], "KH-0001"),
    "ql@x": (["Sales Manager"], None),
}


class Dau(dict):
    """Header: tên không phân biệt hoa thường."""

    def _khoa(self, k):
        return next((x for x in self if x.lower() == k.lower()), k)

    def __getitem__(self, k):
        return super().__getitem__(self._khoa(k))

    def __setitem__(self, k, v):
        super().__setitem__(self._khoa(k), v)

    def get(self, k, mac_dinh=None):
        return super().get(self._khoa(k), mac_dinh)


class Response:
    def __init__(self, response=b"", status=200, headers=None, mimetype=None):
        self.data = response if isinstance(response, bytes) else str(response).encode("utf-8")
        self.status_code = status
        self.headers = Dau({"Content-Type": f"{mimetype or 'text/plain'}; charset=utf-8"})
        for k, v in (headers or {}).items():
            self.headers[k] = v

    def set_etag(self, etag, weak=False):
        self.headers["ETag"] = f'{"W/" if weak else ""}"{etag}"'

    def make_conditional(self, request):
        gui = [x.strip().removeprefix("W/") for x in (request.headers.get("If-None-Match") or "").split(",")]
        if self.status_code == 200 and self.headers["ETag"].removeprefix("W/") in gui:
            self.status_code = 304
        return self

    def get_app_iter(self, _environ):
        return [] if self.status_code == 304 else [self.data]


class KhoNho:
    """frappe.cache — chỉ phần xoá / đặt / đọc một khoá."""

    def __init__(self):
        self.du = {}

    def set_value(self, k, v):
        self.du[k] = v

    def get_value(self, k):
        return self.du.get(k)

    def delete_value(self, ds):
        for k in [ds] if isinstance(ds, str) else ds:
            self.du.pop(k, None)


def hook(ten, *_a, **_k):
    """Danh sách khai ở hooks.py thật — như frappe.get_hooks(ten)."""
    return list(getattr(importlib.import_module("npp.hooks"), ten, None) or [])


def _mo_dun(ten, **thuoc_tinh):
    m = types.ModuleType(ten)
    vars(m).update(thuoc_tinh)
    sys.modules[ten] = m
    return m


class BaseRenderer:  # website/page_renderers/base_renderer.py
    def __init__(self, path=None, http_status_code=None):
        self.path = path.strip("/ ")
        self.http_status_code = http_status_code or 200


_kho = None


def cai():
    """Dựng frappe giả + hooks.py thật → (frappe, module npp.asset_renderer bản thật)."""
    global _kho
    if "werkzeug" not in sys.modules and importlib.util.find_spec("werkzeug") is None:
        _mo_dun("werkzeug", __path__=[])
        _mo_dun("werkzeug.wrappers", Response=Response)
    _kho = fakefrappe.install(REPO)
    fr = sys.modules["frappe"]
    fr.Redirect, fr.cache, fr.get_hooks = type("Redirect", (Exception,), {}), KhoNho(), hook
    fr.local.flags, fr.local.request = types.SimpleNamespace(), None
    fr.utils.now = lambda: "2026-12-01 08:00:00"
    for ten in ("frappe.website", "frappe.website.page_renderers"):
        _mo_dun(ten)
    _mo_dun("frappe.website.page_renderers.base_renderer", BaseRenderer=BaseRenderer)
    _kho.docs["Customer"]["KH-0001"] = {"customer_name": "NPP Thử Nghiệm Số Một"}
    for user, (vai, khach) in NGUOI.items():
        _kho.docs["User"][user] = {"first_name": "Thử", "full_name": "Người Thử", "custom_customer": khach}
        _kho.roles[user] = set(vai)
    return fr, importlib.import_module("npp.asset_renderer")


def context(user):
    """get_context thật của www/npp.py khi `user` đang đăng nhập → context đưa cho npp.html."""
    _kho.session_user = user
    ctx = {}
    runpy.run_path(os.path.join(APP, "www", "npp.py"))["get_context"](ctx)
    return ctx


def tra(duong, dau=None):
    """Trả lời một yêu cầu GET như Frappe → Response, hoặc None khi không renderer nào trong hooks.py nhận địa chỉ này."""
    fr = sys.modules["frappe"]
    fr.local.request = types.SimpleNamespace(method="GET", path=duong, headers=Dau(dau or {}), environ={
        "REQUEST_METHOD": "GET", **({"HTTP_IF_NONE_MATCH": dau["If-None-Match"]} if "If-None-Match" in (dau or {}) else {})})
    for ten in hook("page_renderer"):
        mo_dun, lop = ten.rsplit(".", 1)
        r = getattr(sys.modules[mo_dun], lop)(duong)
        if r.can_render():
            return r.render()
    return None


def than(r):
    """Thân thật sự gửi đi (werkzeug bỏ thân của trả lời 304 ở bước này, `r.data` thì vẫn còn)."""
    return b"".join(r.get_app_iter({"REQUEST_METHOD": "GET"}))
