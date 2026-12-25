#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kiểm phần GHI mục tiêu doanh số NPP (set_target, set_targets_bulk) trên code thật với Frappe giả, không cần bench.

    python3 -B tests/target_check.py            # thoát 0 = đạt
Màn hình (đọc số gõ / dán) kiểm ở tests/target_ui.js.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fakefrappe  # noqa: E402

APP = os.environ.get("NPP_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s = fakefrappe.install(APP)

import frappe  # noqa: E402

from npp.api import manager  # noqa: E402

A, B = "NPP Thử Nghiệm A", "KH-0002"
OLD = {A: 100e6, B: 50e6}
fails = 0


def ok(cond, msg):
    global fails
    print(("PASS " if cond else "FAIL ") + msg)
    fails += 0 if cond else 1


def refused(fn, *args, exc=frappe.ValidationError):
    """Câu báo lỗi khi bị từ chối; ghi được thì None; lỗi khác loại cần thì "!<loại>"."""
    try:
        fn(*args)
    except Exception as e:
        return str(e) if isinstance(e, exc) else f"!{type(e).__name__}"


def stored():
    return {c: r["custom_monthly_target"] for c, r in s.docs["Customer"].items()}


def reset():
    s.docs["Customer"] = {c: {"customer_name": c, "custom_monthly_target": v} for c, v in OLD.items()}


s.roles.update({"ql@x.vn": {"Sales Manager"}, "npp@x.vn": {"NPP"}})
s.session_user = "ql@x.vn"

# ── ghi đúng: số đồng nguyên vẹn; 0 = bỏ mục tiêu ────────────────────────
for sent, want in ((150_000_000, 150e6), ("150000000", 150e6), ("150000000.0", 150e6), (1_000, 1e3), (0, 0), ("0", 0)):
    reset()
    got = manager.set_target(B, sent)
    ok(got == {"customer": B, "monthly_target": want} and stored() == {**OLD, B: want}, f"set_target nhận {sent!r} → {want:g}")
    reset()
    got = manager.set_targets_bulk(json.dumps([{"customer": B, "amount": sent}]))
    ok(got["updated"] == 1 and stored() == {**OLD, B: want}, f"set_targets_bulk nhận {sent!r} → {want:g}")

# ── số sai: báo lỗi bằng câu chữ, mục tiêu đang có còn nguyên ────────────
for sent in (150, "150", 1.5, "98", 999, "150.000.000", "150,000,000", "abc", "", None, -1, "-5000000", "nan", "inf", 10**12, True, False, []):
    reset()
    one = refused(manager.set_target, B, sent)
    many = refused(manager.set_targets_bulk, [{"customer": A, "amount": 70e6}, {"customer": B, "amount": sent}])
    ok(all(m and m.startswith(f"Mục tiêu của {B}: ") for m in (one, many)) and stored() == OLD, f"từ chối {sent!r}, không ghi gì: {one} / {many}")
ok("Tải lại trang" in (refused(manager.set_target, B, 150) or ""), "150đ (trang mở từ bản trước đọc nhầm 150.000.000): bảo tải lại trang")

# ── hàng loạt: khách không còn thì kể ra, các dòng khác vẫn ghi ──────────
reset()
got = manager.set_targets_bulk([{"customer": A, "amount": 70e6}, {"customer": "NPP Không Có", "amount": 5e6}, {"customer": f" {B} ", "amount": 0}, {"amount": 5e6}])
ok(got == {"updated": 2, "missing": ["NPP Không Có"]} and stored() == {A: 70e6, B: 0}, f"kể khách không còn trên hệ thống: {got}")
ok(manager.set_targets_bulk([]) == {"updated": 0, "missing": []} and stored() == {A: 70e6, B: 0}, "danh sách rỗng: không ghi gì")
ok("NPP Không Có" in (refused(manager.set_target, "NPP Không Có", 5e6) or ""), "set_target: khách không tồn tại")

# ── quyền: chỉ quản lý ───────────────────────────────────────────────────
reset()
for user in ("npp@x.vn", "Guest"):
    s.session_user = user
    said = [refused(fn, *a, exc=frappe.PermissionError) for fn, a in ((manager.set_target, (B, 70e6)), (manager.set_targets_bulk, ([{"customer": B, "amount": 70e6}],)))]
    ok(all(m and m[0] != "!" for m in said) and stored() == OLD, f"{user}: không ghi được")

print(f"\n{fails} FAIL" if fails else "\nALL PASS")
sys.exit(1 if fails else 0)
