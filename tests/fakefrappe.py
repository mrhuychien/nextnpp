# -*- coding: utf-8 -*-
"""Bộ giả Frappe TỐI THIỂU để chạy code API thật mà không cần bench (kiểm luồng quyền /
đăng nhập link, ghi mục tiêu). Chỉ giả những gì auth.py + accounts.py + phần ghi của manager.py dùng; SQL báo cáo KHÔNG giả
(những phần đó phải thử trên site thật — xem tests/smoke.md).

Dùng: `import fakefrappe; fakefrappe.install(app_dir)` TRƯỚC khi import module của app.
"""

import json
import sys
import types


class _Dict(dict):
    __getattr__ = dict.get

    def __setattr__(self, k, v):
        self[k] = v


class ValidationError(Exception):
    http_status_code = 417


class PermissionError(Exception):  # noqa: A001 — trùng tên có chủ đích (frappe.PermissionError)
    http_status_code = 403


class AuthenticationError(Exception):
    http_status_code = 401


class Meta:
    def __init__(self, fields):
        self.fields = set(fields)

    def has_field(self, f):
        return f in self.fields


class Doc:
    """Document giả: thuộc tính tự do, insert() ghi vào kho."""

    def __init__(self, state, doctype):
        object.__setattr__(self, "_s", state)
        object.__setattr__(self, "doctype", doctype)
        object.__setattr__(self, "flags", _Dict())
        object.__setattr__(self, "_d", {})

    def __getattr__(self, k):
        return self._d.get(k)

    def __setattr__(self, k, v):
        self._d[k] = v

    def set(self, k, v):
        self._d[k] = v

    def get(self, k, default=None):
        return self._d.get(k, default)

    def add_roles(self, *roles):
        """User.add_roles: ghi Has Role; role có desk_access → Frappe đổi user_type thành System User."""
        for r in roles:
            self._s.docs["Has Role"][f"{self._d['name']}|{r}"] = {"parenttype": "User", "parent": self._d["name"], "role": r}
            self._s.roles.setdefault(self._d["name"], set()).add(r)
            if self._s.docs["Role"].get(r, {}).get("desk_access"):
                self._s.docs["User"][self._d["name"]]["user_type"] = "System User"

    def insert(self, ignore_permissions=False):
        self._s.inserts.append((self.doctype, ignore_permissions))
        if self.doctype == "User":
            name = self._d["email"]
            # Frappe thật DROP IM LẶNG key không có trong meta (gotcha #18) → giả đúng như vậy.
            row = {k: v for k, v in self._d.items() if k in self._s.meta["User"].fields}
            row.setdefault("full_name", row.get("first_name"))
        else:
            self._s.seq += 1
            name = f"{self.doctype[:3].upper()}-{self._s.seq:04d}"
            row = dict(self._d)
        if name in self._s.docs.setdefault(self.doctype, {}):
            raise ValidationError(f"Duplicate {self.doctype} {name}")
        self._s.docs[self.doctype][name] = row
        self._d["name"] = name
        return self


class State:
    def __init__(self):
        self.docs = {"User": {}, "Customer": {}, "Customer Group": {}, "Territory": {}, "Role": {}, "Has Role": {}}
        self.meta = {
            "User": Meta(["email", "first_name", "full_name", "enabled", "user_type", "mobile_no", "username",
                          "send_welcome_email", "custom_customer", "custom_portal_login_hash"]),
        }
        self.roles = {}          # user → set(role)
        self.auth = {}           # (doctype, name, fieldname) → password (đã "mã hoá")
        self.session_user = "Guest"
        self.logins = []         # user đã login_as
        self.cleared = []        # user bị clear_sessions
        self.inserts = []
        self.seq = 0


def _match(row, name, filters):
    if isinstance(filters, str):
        return name == filters
    for k, v in (filters or {}).items():
        val = name if k == "name" else row.get(k)
        if isinstance(v, (list, tuple)) and len(v) == 2 and v[0] == "in":
            if val not in v[1]:
                return False
        elif val != v:
            return False
    return True


def install(app_parent: str) -> State:
    s = State()
    f = types.ModuleType("frappe")
    f.ValidationError, f.PermissionError, f.AuthenticationError = ValidationError, PermissionError, AuthenticationError
    f._dict = _Dict
    f._ = lambda x, *a, **k: x
    f.conf = _Dict()
    class _Session:
        user = property(lambda _self: s.session_user)

    f.session = _Session()

    def throw(msg, exc=ValidationError, **_k):
        raise exc(msg)

    def whitelist(allow_guest=False, methods=None, **_k):
        def deco(fn):
            fn.allow_guest, fn.methods = allow_guest, methods
            return fn
        return deco

    f.throw, f.whitelist = throw, whitelist
    f.get_roles = lambda user=None: list(s.roles.get(user or s.session_user, set()))
    f.get_meta = lambda dt: s.meta.get(dt) or Meta([])
    f.new_doc = lambda dt: Doc(s, dt)
    f.scrub = lambda t: t.replace(" ", "_").replace("-", "_").lower()
    f.clear_cache = lambda **_k: None
    f.log_error = lambda *a, **k: None
    f.get_traceback = lambda: ""
    f.parse_json = lambda v: json.loads(v) if isinstance(v, str) else v

    def get_all(dt, filters=None, fields=None, pluck=None, limit=None, **_k):
        rows = [{**r, "name": n} for n, r in s.docs.get(dt, {}).items() if _match(r, n, filters)]
        rows = rows[:limit] if limit else rows
        if fields:
            return [_Dict({k: r.get(k) for k in fields}) for r in rows]
        return [r.get(pluck or "name") for r in rows]

    f.get_all = get_all

    db = types.SimpleNamespace()

    def exists(dt, filters=None):
        for n, r in s.docs.get(dt, {}).items():
            if _match(r, n, filters):
                return n
        return None

    def get_value(dt, filters, fieldname="name", as_dict=False):
        n = exists(dt, filters)
        if not n:
            return None
        r = {**s.docs[dt][n], "name": n}
        if isinstance(fieldname, (list, tuple)):
            vals = _Dict({k: r.get(k) for k in fieldname})
            return vals if as_dict else tuple(vals.values())
        return r.get(fieldname)

    def set_value(dt, name, field, value=None, **_k):
        s.docs[dt][name].update(field if isinstance(field, dict) else {field: value})

    db.exists, db.get_value, db.set_value = exists, get_value, set_value
    db.get_default = lambda k: None
    f.db = db

    def login_as(user):
        s.logins.append(user)
        s.session_user = user

    f.local = types.SimpleNamespace(login_manager=types.SimpleNamespace(login_as=login_as))

    utils = types.ModuleType("frappe.utils")
    utils.cint = lambda v: int(v or 0) if str(v or 0).lstrip("-").isdigit() else 0
    utils.get_url = lambda path="": "https://erp.test" + path

    def flt(v):
        try:
            return float(str(v or 0).replace(",", ""))
        except ValueError:
            return 0.0

    utils.flt = flt
    # manager.py import các hàm ngày này cho phần báo cáo (không thử ở đây)
    for name in ("add_days", "add_months", "date_diff", "get_first_day", "get_last_day", "getdate"):
        setattr(utils, name, None)
    f.utils = utils

    pw = types.ModuleType("frappe.utils.password")
    pw.set_encrypted_password = lambda dt, n, p, fn="password": s.auth.__setitem__((dt, n, fn), "enc:" + p)
    pw.remove_encrypted_password = lambda dt, n, fn="password": s.auth.pop((dt, n, fn), None)

    def get_decrypted_password(dt, n, fn="password", raise_exception=True):
        v = s.auth.get((dt, n, fn))
        if v is None and raise_exception:
            raise ValidationError("Password not found")
        return v[4:] if v else None

    pw.get_decrypted_password = get_decrypted_password

    rl = types.ModuleType("frappe.rate_limiter")
    rl.rate_limit = lambda **_k: (lambda fn: fn)

    sess = types.ModuleType("frappe.sessions")
    sess.clear_sessions = lambda user=None, **_k: s.cleared.append(user)
    sess.get_csrf_token = lambda: "csrf-token"

    sys.modules.update({"frappe": f, "frappe.utils": utils, "frappe.utils.password": pw,
                        "frappe.rate_limiter": rl, "frappe.sessions": sess})
    if app_parent not in sys.path:
        sys.path.insert(0, app_parent)
    return s
