# -*- coding: utf-8 -*-
"""Máy chủ THỬ cho tests/may_cu_ui.js: trang /npp thật, không cần bench.

  · GET  /npp?u=<người>      → render CHÍNH npp/www/npp.html với context của CHÍNH npp/www/npp.py (người trong asset_gia.NGUOI,
                               mặc định npp@x); "templates/web.html" là khung rỗng có phần CSS nền và frappe.call của Frappe
  · GET  /npp-assets/…       → npp/asset_renderer.py thật, qua `page_renderer` trong hooks.py
  · GET  /assets/npp/…       → tệp trong npp/public, giữ một năm như nginx của bench
  · GET  /files/…            → một ảnh nhỏ, chụp dọc (cao hơn rộng) như ảnh điện thoại
  · POST /api/method/…       → câu trả lời mẫu dưới đây (người, điểm bán, số tiền đều bịa): bài này soi KHUNG và cách nạp tệp,
                               không soi số liệu

Đứng ở bản chép nào thì phục vụ mã của bản chép đó: may_cu_ui.js chép npp/ và tests/ ra thư mục tạm rồi sửa mã ngay trong đó
để giả một lần cập nhật.

    python3 -B tests/may_cu_server.py [cổng]
"""

import json
import os
import re
import sys
import threading
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import jinja2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asset_gia  # noqa: E402

FR, _AR = asset_gia.cai()

# Khung web.html của Frappe rút gọn: phần CSS nền (website.bundle.css) mà portal dựa vào, chỗ của biểu tượng Font Awesome (tải từ
# CDN, ở đây không có), frappe.call của trang web (website/js/website.js)
KHUNG = """<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">
<style>*, ::before, ::after { box-sizing: border-box; } body { margin: 0; line-height: 1.5; } p, ul, dl { margin: 0 0 1rem; }
h1, h2, h3, h4, h5, h6 { margin: 0 0 .5rem; line-height: 1.2; } h6 { font-size: 1rem; } table { border-collapse: collapse; } img { vertical-align: middle; }
label { display: inline-block; margin-bottom: .5rem; } button, input, select, textarea { margin: 0; font: inherit; } a { text-decoration: none; }
input[type=checkbox] { width: 14px !important; height: 14px; margin-right: 5px !important; } [hidden] { display: none !important; }
.fas, .fab { display: inline-block; width: 1em; height: 1em; }</style>
<script>window.frappe = { call({ method, args = {}, callback, error }) {
  const b = new URLSearchParams(), hong = [];
  Object.entries(args).forEach(([k, v]) => { if (v != null) b.append(k, typeof v === 'string' ? v : JSON.stringify(v)); });
  fetch('/api/method/' + method, { method: 'POST', body: b }).then(async (r) => {
    const d = await r.json();
    if (r.ok) callback(d); else { if (r.status === 417) error(d); hong.forEach((f) => f({ status: r.status, responseJSON: d })); }
  }).catch(() => hong.forEach((f) => f({ status: 0, statusText: 'mất mạng' })));
  return { fail(f) { hong.push(f); } };
} };</script>
<title>{% block title %}{% endblock %}</title>{% block head_include %}{% endblock %}</head>
<body>{% block page_content %}{% endblock %}</body></html>"""
ENV = jinja2.Environment(
    loader=jinja2.ChoiceLoader([jinja2.DictLoader({"templates/web.html": KHUNG}), jinja2.FileSystemLoader(os.path.join(asset_gia.APP, "www"))]),
    undefined=jinja2.DebugUndefined, autoescape=True)
PUBLIC = os.path.join(asset_gia.APP, "public")
KIEU = {".js": "application/javascript", ".css": "text/css", ".png": "image/png"}
SVG = b'<svg xmlns="http://www.w3.org/2000/svg" width="60" height="80"><rect width="60" height="80" fill="#9cf"/></svg>'


# ── câu trả lời mẫu ──
def anh(n):
    return [{"url": f"/files/anh{i}.svg"} for i in range(n)]


def ngay(lui):
    return (date.today() - timedelta(days=lui)).isoformat()


GIO = "2026-11-20 08:30:15.123456"      # giờ Frappe trả về: có dấu cách và phần lẻ của giây
DIEM_NHOM = [{"label": "Ảnh trưng bày", "images": anh(3)}, {"label": "Ảnh mặt tiền", "images": anh(1)}]
KHACH = [{"customer": f"KH-000{i}", "customer_name": ten, "territory": f"Vùng {i}"} for i, ten in enumerate(
    ("NPP Thử Nghiệm Số Một", "NPP Thử Nghiệm Số Hai có tên gọi khá dài", "NPP Ba", "NPP Bốn", "NPP Năm", "NPP Sáu"), 1)]
THANG = [f"2026-{m:02d}" for m in range(1, 13)]
MA = ("BXRM", "BXSD", "SDKD", "KNPQ")
TT = ("Chờ duyệt", "Đã duyệt", "Từ chối", "Nháp")
CT = [{"program": f"CT-{i}", "name": f"CT-{i}", "program_name": ten, "status": tt, "start_date": "2026-01-01", "end_date": "2026-12-31", "reward_per_point": 200000, "budget": 5e7,
       "coverage_pct": 35.5, "approved_points": 7, "participations": 12, "approved": 7, "pending": 3, "npp_count": 4, "eligible": 8, "paid_1": 5, "paid_2": 2, "pct_1": 62.5, "pct_2": 25.0}
      for i, (ten, tt) in enumerate((("Trưng bày mùa thử nghiệm cho cửa hàng nhỏ", "Đang chạy"), ("Chương trình cũ", "Kết thúc"), ("Chương trình sắp tới", "Nháp")), 1)]
NV = [{"name": f"NV-{i}", "full_name": ten, "customer_name": KHACH[i % 2]["customer_name"], "phone": f"091000000{i}", "user": f"nv{i}@x", "cccd": f"00{i}", "active": i != 3 and i != 5,
       "resigned": i == 3, "left_on": "2026-08-01" if i == 3 else None, "points": 3 + i, "total": 5 + i, "approved": 2, "is_self": i == 1}
      for i, ten in enumerate(("Người Thử A", "Người Thử B có tên khá dài", "Người Thử C", "Người Thử D", "Người Thử E", "Người Thử F"), 1)]


def diem(i):
    kind, nv = ("staff", "npp", "other", "staff")[i % 4], NV[i % 3]
    return {"name": f"DTB-{i}", "point_name": f"Cửa hàng Mẫu số {i}", "npp": KHACH[i % 2]["customer_name"], "phone": f"090000000{i}", "address_line": f"{i} đường Mẫu, phường Thử, thành phố Mẫu",
            "is_active": i % 5 != 2, "participated": i % 2 == 1, "participations": i, "approved": i // 2, "owner": nv["user"], "owner_kind": kind, "staff": nv["name"] if kind == "staff" else None,
            "staff_name": nv["full_name"] if kind == "staff" else None, "staff_left": i % 7 == 3, "latitude": 21 + i / 100, "longitude": 105.8, "creation": GIO}


def luot(i):
    d, ct = diem(i % 8 + 1), CT[i % 2]
    return {"name": f"LTG-{i}", "display_point": d["name"], "point_name": d["point_name"], "point_phone": d["phone"], "npp": d["npp"], "promotion_program": ct["name"], "program_name": ct["program_name"],
            "program_active": i % 2 == 0, "workflow_state": TT[i % 4], "reject_reason": "Ảnh mờ, chụp lại" if i % 4 == 2 else None, "modified": GIO, "owner_kind": d["owner_kind"],
            "staff": d["staff_name"], "staff_name": d["staff_name"], "staff_left": d["staff_left"], "latitude": d["latitude"], "longitude": d["longitude"]}


DIEM, LUOT = [diem(i) for i in range(1, 27)], [luot(i) for i in range(12)]      # 26 điểm: bảng 20 dòng một trang có nút sang trang


def tra_thuong(ten="LTG-1", so=None):
    """Hai lần trả thưởng của một lượt: đã trả `so` lần."""
    so = int(ten.split("-")[1]) // 4 if so is None else so
    return {"eligible": True, "reward_per_point": 200000, "rounds": [{"round": n, "paid": n <= so, **({
        "payout_date": f"2026-0{n + 4}-10", "recorded_by_label": "Người Thử A", "recorded_on": GIO, "note": "MA-GIAO-DICH-" + "0123456789" * 4, "photos": anh(3)} if n <= so else {})} for n in (1, 2)]}


def tien_do(**_a):
    lan = {"payout_date": "2026-05-10", "photos": 2}
    rows = [{"participation": r["name"], **{k: r[k] for k in ("display_point", "point_name", "point_phone", "promotion_program", "program_name", "staff_name")}, "distributor": KHACH[i % 2]["customer"],
             "distributor_name": r["npp"], "owner": "nv1@x", "status": ("none", "r1", "done")[i % 3], "round_1": lan if i % 3 else None, "round_2": lan if i % 3 == 2 else None} for i, r in enumerate(LUOT)]
    return {"totals": {"eligible": 12, "paid_1": 8, "paid_2": 4}, "programs": CT[:2], "rows": rows}


def chi_tiet_luot(name, **_a):
    r = LUOT[int(name.split("-")[1])]
    return {"participation": r, "point": diem(int(r["display_point"].split("-")[1])), "program": CT[0], "npp": r["npp"], "staff": r["staff"], "image_groups": DIEM_NHOM}


def chi_tiet_diem(point=None, name=None, **_a):
    return {"point": diem(int((point or name).split("-")[1])), "stats": {"participations": 3, "approved": 1, "programs": 2}, "image_groups": DIEM_NHOM,
            "activity": [{**r, "program": r["program_name"], "date": GIO} for r in LUOT[:3]]}


def hoa_don(i):
    return {"name": f"HD-2026-{i:05d}", "posting_date": ngay(i * 5), "due_date": ngay(i * 5 - 30), "days_diff": (3, 0, -4)[i % 3], "outstanding_amount": 12500000 * i, "grand_total": 25000000 * i,
            "outstanding": 12500000 * i, "invoice": f"HD-2026-{i:05d}", "days_overdue": i, "net_total": 24000000, "discount_amount": 500000, "status": ("Unpaid", "Overdue", "Paid", "Draft")[i % 4],
            "docstatus": int(i % 4 != 3), "customer": KHACH[0]["customer"], "customer_name": KHACH[0]["customer_name"], "custom_trạng_thái_vận_chuyển": (None, "Đang giao", "Đã giao")[i % 3],
            "custom_hình_thức_vận_chuyển": "Xe công ty", "custom_chuyến_xe": "Chuyến 7" if i % 3 else None, "custom_xe": "00A-000.00", "custom_tên_lái_xe": "Người Lái", "custom_điện_thoại_lái_xe": "0900000000",
            "custom_ghi_chú_npp": "Giao buổi sáng", "custom_ghi_chú_giao_hàng": "Gọi trước 30 phút",
            "items": [{"item_code": m, "item_name": f"Bánh mẫu {m}", "qty": 4, "uom": "Thùng", "rate": 250000, "amount": 1000000} for m in MA]}


HD = [hoa_don(i) for i in range(1, 7)]
LOAI = ("Sales Invoice", "Payment Entry", "Journal Entry")


def so_no(**_a):
    ky = {"total": 45000000, "invoices": HD[:3], "chot_date": ngay(-5), "due_date": ngay(-10)}
    return {"policy": {"level": "warn", "label": "Trễ hạn 2 ngày", "reward_month": "11/2026", "reward_full": 3000000, "reward_factor": 0.5, "reward_effective": 1500000, "completed": False},
            "policy_text": {"title": "Chính sách thanh toán", "lines": ["Thanh toán trong cửa sổ ngày 5–10 hàng tháng.", "Trễ hạn thì giảm thưởng."]},
            "tet": {"active": True, "year": 2026, "count": 2, "total_amount": 8123456789, "payment50": 5000000, "half": 4061728394, "current_balance": 4066728394, "invoices": HD[:2]},
            "current_balance": 45000000, "transaction_count": 9, "schedule": {"this_cycle": ky, "next_cycle": ky},
            "summary": {"in_term_amount": 25000000, "in_term_count": 2, "in_term_invoices": HD[:2], "need_to_pay_amount": 20000000, "need_to_pay_count": 1, "need_to_pay_invoices": HD[2:3]},
            "ledger": [{"posting_date": ngay(i), "voucher_type": LOAI[i % 3], "voucher_no": f"CT-GOC-2026-{i:04d}", "account": "131 - Phải thu khách hàng - X", "debit": 1000000 * (i % 3 != 1),
                        "credit": 1000000 * (i % 3 == 1), "running_balance": 45000000, "remarks": "Giao dịch thử nghiệm"} for i in range(9)]}


def chung_tu(voucher_type, voucher_no, **_a):
    but = [{"posting_date": ngay(2), "account": "131 - Phải thu - X", "debit": 1000000, "credit": 0}, {"posting_date": ngay(2), "account": "511 - Doanh thu - X", "debit": 0, "credit": 1000000}]
    if voucher_type == "Sales Invoice":
        return {"voucher_type": voucher_type, "invoice": {**HD[0], "name": voucher_no}, "items": HD[0]["items"], "taxes": [{"description": "VAT 8%", "tax_amount": 1920000}],
                "attachments": [{"file_url": "/files/hop-dong.pdf", "file_name": "hop-dong.pdf"}, {"file_url": "/files/anh1.svg", "file_name": "anh1.svg"}]}
    if voucher_type == "Payment Entry":
        return {"voucher_type": voucher_type, "payment": {"name": voucher_no, "posting_date": ngay(1), "paid_amount": 1000000, "reference_no": "CK 0001"}, "gl": but,
                "references": [{"reference_name": h["name"], "reference_doctype": "Sales Invoice", "allocated_amount": 500000} for h in HD[:2]]}
    return {"voucher_type": voucher_type, "voucher_no": voucher_no, "gl": but}


def lich_su(staff="NV-2", **_a):
    s = next(x for x in NV if x["name"] == staff)
    return {"staff": {**s, "handover_label": "NPP (chưa giao)", "last_login": GIO}, "stats": {"active_points": 5, "pending": 2, "participations": 40, "active_participations": 6}, "points": DIEM[:9],
            "participations": LUOT, "transfers": [{"creation": GIO, "display_point": f"DTB-{i}", "point_name": f"Cửa hàng Mẫu số {i}", "direction": "in" if i % 2 else "out", "counterpart_label": "Người Thử C",
                                                   "participations_moved": i, "reason": "Gán lại", "note": "chia lại tuyến" if i % 2 else None, "by_label": "Người Thử A"} for i in range(1, 5)]}


def ct_chi_tiet(**_a):
    nhom = [{**k, "approved": 1, "total": 3, "pct": 40, "coverage_pct": 40, "active_points": 9, "items": LUOT[i * 3:i * 3 + 3]} for i, k in enumerate(KHACH[:3])]
    return {"program": CT[0], "coverage": {"pct": 35.5, "approved_points": 7, "total_active": 20}, "totals": {"pending": 3, "approved": 7, "participations": 12}, "new_points": 4,
            "points": DIEM[:6], "pending": [r for r in LUOT if r["workflow_state"] == "Chờ duyệt"], "participants_by_npp": nhom, "by_npp": nhom, "by_staff": [{**s, "items": LUOT[:4]} for s in NV[:3]]}


def anh_thang(month="2026-12", **_a):
    chua = [{**d, "point": d["name"], "last_shot": GIO if i % 2 else None, "days_since": 40 if i % 2 else None} for i, d in enumerate(DIEM[:3])]
    return {"month": month, "month_label": "tháng này", "totals": {"updated": 5, "active_points": 20, "pending": 15, "pct": 25},
            "npps": [{**k, "count_updated": 2, "count_pending": 3, "pending": chua, "updated": chua[:2]} for k in KHACH[:3]],
            "recent": [{"point": d["name"], "point_name": d["point_name"], "npp": d["npp"], "program": CT[0]["program_name"], "staff": "Người Thử A", "at": GIO} for d in DIEM[:4]]}


def san(i, **them):
    return {"item_code": MA[i % 4], "item_name": f"Bánh mẫu loại {i}", "item_group": f"Nhóm {i % 3}", "revenue": 9e7 / (i + 1), "qty": 500 - 40 * i, "amount": 9e7 / (i + 1), "buyers": 5 - i % 5, "total_npp": 6,
            "coverage_pct": 90 - i * 10, "missing": i, "growth_pct": 12.5 * (1 if i % 2 else -1), "delta": 1e6 * (1 if i % 2 else -1), "prev_revenue": 8e7, "pct_of_total": 20.0, "margin_pct": 30.0,
            "last_sold": ngay(40), "days_since": 40, "channel_revenue": 5e7, **them}


SAN = [san(i) for i in range(8)]
TUOI = {"current": 3e7, "d1_30": 2e7, "d31_60": 1e7, "d61_90": 5e6, "over_90": 2e6}
NHOM_DS = [{"item_group": f"Nhóm hàng {i}", "revenue": 9e7 / (i + 1), "amount": 9e7 / (i + 1), "qty": 300, "buyers": 4, "total_npp": 6, "coverage_pct": 66.0} for i in range(4)]
DS_THANG = [{"month": m, "qty": 100 + i * 10, "revenue": 5e7 + i * 3e6, "revenue_ly": 4e7 + i * 3e6} for i, m in enumerate(THANG)]


def tong_quan(months="12", **_a):
    return {"months": int(months), "policy": {}, "customers": [
        {**k, "rank": "ABC"[i % 3], "revenue": 2e8 / (i + 1), "debt": 4e7, "required_payment": 1e7 * i, "segment": ("active", "at_risk", "dormant", "new")[i % 4], "avg_cycle": 12, "days_since": 5 * i,
         "overdue_reorder": i % 3 == 1, "is_new": i == 3} for i, k in enumerate(KHACH)],
        "totals": {"revenue": 9e8, "run_rate": 1e9, "qty": 5000, "orders": 60, "aov": 1.5e7, "active": 4, "npp_count": 6, "dormant": 1, "new": 1, "debt": 2e8, "dso": 35, "required_payment": 6e7},
        "growth": {"growth_pct": 12.3, "yoy_pct": -4.5}, "risk": {"overdue": 5e7, "over_90": 2e6, "dso": 35}, "segments": {"active": 3, "at_risk": 1, "dormant": 1, "new": 1},
        "concentration": {"top5_pct": 80, "top10_pct": 100, "npp_for_80": 4}, "monthly": DS_THANG, "by_group": NHOM_DS}


def npp_chi_tiet(customer, months="12", **_a):
    k = next((x for x in KHACH if x["customer"] == customer), KHACH[0])
    return {"months": int(months), "profile": {**k, "since": "2024-01-10", "rank": "A", "segment": "active", "orders_all": 60, "last_order": ngay(3), "days_since": 3, "avg_cycle": 12, "next_expected": ngay(-9),
                                               "overdue_reorder": False},
            "sales": {"revenue": 2e8, "growth_pct": 12.0, "yoy_pct": -3.0, "qty": 900, "orders": 20, "aov": 1e7, "skus": 14, "groups_bought": 3, "monthly": DS_THANG},
            "finance": {"debt": 4e7, "dso": 30, "overdue": 1e7, "buckets": TUOI, "credit_usage_pct": 85, "credit_limit": 5e7, "margin_pct": 30.5, "gross_profit": 6e7, "open_invoices": HD[:3],
                        "payments": [{"name": f"TT-{i}", "posting_date": ngay(i * 9), "amount": 1e7} for i in range(1, 4)]},
            "target": {"attainment_pct": 80, "monthly_target": 2e7, "expected_pace_pct": 90}, "products": SAN, "products_not_bought": SAN[:4],
            "item_groups": {"total_groups": 4, "by_group": NHOM_DS, "coverage_pct": 75, "bought": 3, "not_bought": ["Nhóm hàng 9", "Nhóm hàng 8"]},
            "recommendations": [{"level": lv, "icon": "🔔", "title": f"Khuyến nghị {i}", "detail": "Gọi điện nhắc đặt thêm hàng trong tuần này."} for i, lv in enumerate(("danger", "warning", "info", "success"))]}


def cong_no(**_a):
    rows = [{**k, "debt": 5e7, "overdue": 1e7 * (i % 3), "days_overdue": i * 7, "days_late": i, "level": ("ok", "grace", "warn", "critical")[i % 4], "label": "Trễ hạn", "usage_pct": 60 + i * 15,
             "credit_limit": 6e7, "outstanding": 5e7, "reward_full": 3e6, "reward_factor": 0.5, "reward_effective": 1.5e6} for i, k in enumerate(KHACH)]
    return {"buckets": TUOI, "totals": {"debt": 3e8, "overdue": 6e7, "npp_with_debt": 6, "current": 2.4e8, "dso": 33, "unbilled": 1e7}, "credit": rows, "aging_gl": {"buckets": TUOI, "total": 6.7e7, "truncated": False},
            "schedule": {"cutoff": ngay(-5), "window_end": ngay(-10), "in_window": False, "days_to_window": 5, "days_to_due": 10}, "rows": rows,
            "policy": {"action_needed": 3, "warn": 1, "critical": 2, "penalty_total": 4.5e6, "reward_month": "11/2026", "alerts": rows[1:4], "completed": rows[4:]}}


def so_ke(customer, **_a):
    viec = [{"code": c, "sev": s, "days": 12, "amount": 1e6} for c, s in (("missing_einvoice", "red"), ("overdue", "red"), ("in_term", "yellow"), ("unmatched_payment", "yellow"))]
    return {"customer_name": KHACH[0]["customer_name"], "opening": 1e7, "total_debit": 5e7, "total_credit": 3e7, "closing": 3e7, "truncated": True,
            "rows": [{"posting_date": ngay(i * 3), "voucher_no": f"HD-2026-{i:05d}", "voucher_type": LOAI[i % 3], "debit": 1e7 * (i % 3 != 1), "credit": 1e7 * (i % 3 == 1), "balance": 3e7, "todos": viec[:i]} for i in range(5)],
            "drafts": [{"posting_date": ngay(1), "voucher_no": "PN-1", "voucher_type": "Journal Entry", "credit": 2e6, "todos": [{"code": "draft_je", "sev": "yellow", "days": 3, "amount": 2e6}]}]}


def muc_tieu(months="1", **_a):
    rows = [{**k, "monthly_target": 2e7 * (i % 3), "target": 2e7 * (i % 3), "revenue": 1.5e7, "suggested": 1.8e7, "attainment_pct": 75.0 / (i % 3) if i % 3 else None} for i, k in enumerate(KHACH)]
    return {"months": int(months), "rows": rows, "expected_pace_pct": 50, "totals": {"target": 1.2e8, "revenue": 9e7, "attainment_pct": 75}}


def tai_khoan(i):
    k = KHACH[i % 6]
    return {"user": f"tai-khoan-{i}@portal.thu", "full_name": f"Người dùng {i}", "enabled": int(i % 4 != 3), "has_link": int(i % 3 != 2), "customer": k["customer"] if i % 5 else None,
            "customer_name": k["customer_name"] if i % 5 else None, "mobile_no": f"09000000{i:02d}", "last_active": GIO if i % 2 else None}


LINK = {"user": "tai-khoan-1@portal.thu", "login_url": "https://erp.test/npp-login#k=" + "0123456789abcdef" * 4, "full_name": "Người dùng 1", "customer_name": KHACH[0]["customer_name"], "roles": ["Khách NPP"]}


def cai_dat(party_type, party, codes, **_a):
    ds = json.loads(codes)
    return {"party_type": party_type, "party_name": KHACH[0]["customer_name"], "own_rules": 3, "groups": [{"item_group": "Hàng truyền thống", "visible": True, "source": "channel"}],
            "items": [{"item_code": m, "item_name": f"Bánh đậu mẫu {m}", "item_group": "Hàng truyền thống" if i < 44 else "Hàng Tết", "visible": i % 5 != 3, "source": ("default", "own", "group", "channel")[i % 4]} for i, m in enumerate(ds)]}


def lam_don(codes, **_a):
    return {"items": [{"item_code": m, "item_name": f"Bánh đậu mẫu {m}", "image": "/files/anh1.svg", "per_case": 20, "case_volume": 0.02, "stock_cases": i % 4 * 5, "item_group": "Hàng truyền thống"}
                      for i, m in enumerate(json.loads(codes))], "stock_warehouses": ["Kho thử"], "stock_missing": []}


def danh_sach(doctype, filters="[]", **_a):
    ma = next((f[2] for f in json.loads(filters) if f[0] == "item_code" and f[1] == "in"), [])
    return {"Item": [{"item_code": m, "item_name": f"Bánh đậu mẫu {m}", "image": "/files/anh1.svg", "standard_rate": 12000, "item_group": "Hàng truyền thống", "custom_quycach": 20, "custom_thể_tích": 900} for m in ma],
            "Item Price": [{"item_code": m, "price_list_rate": 12500} for m in ma], "Sales Invoice": HD}[doctype]


def bot(months="6", **_a):
    rows = [{**k, "by_code": {m: 10 * (i + 1) for m in MA[:3]}, "total_qty": 30 * (i + 1), "total_amount": 5e6 * (i + 1)} for i, k in enumerate(KHACH[:4])]
    return {"codes": MA[:3], "code_names": {m: f"Bột mẫu {m}" for m in MA[:3]}, "rows": rows, "totals": {"npp_bought": 4, "npp_total": 6, "total_qty": 300, "total_amount": 5e7, "by_code_qty": {m: 100 for m in MA[:3]}},
            "by_month": [{"month": m, "by_code": {x: 20 for x in MA[:3]}, "total": 60} for m in THANG[:6]], "not_bought": [{**k, "revenue": 1e7} for k in KHACH[4:]], "start": "2026-07-01"}


TRANG = {
    "dashboard.summary": lambda **_a: {"outstanding_total": 45000000, "overdue_count": 2, "draft_count": 1, "shipping_count": 2, "month_count": 5, "promo_count": 2, "month_revenue": 8e7, "month_qty": 420},
    "outstanding.ledger_detail": so_no,
    "outstanding.voucher_detail": chung_tu,
    "analytics.kpi": lambda months, **_a: {"months": int(months), "revenue": 12345678901, "qty": 123456, "order_count": 1234, "avg_order_value": 1234567890, "growth_pct": 8.5},
    "analytics.sales_by_month": lambda **_a: DS_THANG,
    "analytics.sales_by_item_group": lambda **_a: NHOM_DS,
    "analytics.top_items": lambda **_a: SAN,
    "promo.npp_overview": lambda **_a: {"customer": "KH-0001", "self_is_staff": False, "staff": NV, "points": DIEM, "programs": CT, "totals": {
        "participations": 12, "approved": 7, "active_points": 20, "participated_points": 13, "points": 26, "programs": 3, "running": 1, "unassigned_points": 6, "staff": 6, "staff_left": 1}},
    "promo.npp_participations": lambda **_a: LUOT,
    "promo.npp_participation_detail": chi_tiet_luot,
    "promo.npp_point_detail": chi_tiet_diem,
    "promo.participation_payouts": lambda name, **_a: tra_thuong(name),
    "promo.payout_progress": tien_do,
    "promo.staff_history": lich_su,
    "promo.record_payout": lambda participation, **_a: tra_thuong(participation, 1),
    "promo.assign_points": lambda **_a: {"moved": 1, "participations": 2, "skipped": 1},
    "promo.create_staff": lambda **_a: {"username": "nv-moi@x", "password": "mat-khau-thu"},
    "promo.reset_staff_password": lambda **_a: {"username": "nv1@x", "password": "mat-khau-thu"},
    "promo_admin.pending_participations": lambda **_a: [r for r in LUOT if r["workflow_state"] == "Chờ duyệt"],
    "promo_admin.rejected_participations": lambda **_a: [r for r in LUOT if r["workflow_state"] == "Từ chối"],
    "promo_admin.participation_detail": chi_tiet_luot,
    "promo_admin.participation_payouts": lambda name, **_a: tra_thuong(name),
    "promo_admin.payout_progress": tien_do,
    "promo_admin.programs": lambda **_a: CT,
    "promo_admin.program_detail": ct_chi_tiet,
    "promo_admin.photo_refresh": anh_thang,
    "promo_admin.points_by_npp": lambda **_a: {"total": 12, "npps": [{**k, "active": 5, "count": 6, "points": DIEM[i * 6:i * 6 + 6]} for i, k in enumerate(KHACH[:3])]},
    "promo_admin.staff_by_npp": lambda **_a: {"total": 6, "npps": [{**k, "staff": NV[i * 3:i * 3 + 3]} for i, k in enumerate(KHACH[:2])]},
    "promo_admin.point_detail": chi_tiet_diem,
    "promo_admin.staff_detail": lambda name, **_a: {"staff": {**NV[0], "npp": KHACH[0]["customer_name"], "last_login": GIO, "creation": GIO}, "stats": {"participations": 6, "approved": 2, "points": 4},
                                                    "activity": [{**r, "point": r["point_name"], "program": r["program_name"], "date": GIO} for r in LUOT[:4]]},
    "manager.npp_list": lambda **_a: KHACH,
    "manager.overview": tong_quan,
    "manager.npp_detail": npp_chi_tiet,
    "manager.products": lambda **_a: {"groups": NHOM_DS, "top": SAN, "movers": {"up_abs": SAN[:3], "up_pct": SAN[2:5], "down": SAN[4:7], "new": SAN[6:]}, "coverage": SAN},
    "manager.slow_skus": lambda **_a: SAN[:4],
    "manager.catalog_depth": lambda **_a: {"thin": 2, "rows": [{**k, "sku_count": 3 + i, "revenue": 1e7, "thin": i < 2} for i, k in enumerate(KHACH)]},
    "manager.white_space": lambda **_a: [{**k, "revenue": 1e7} for k in KHACH[:3]],
    "manager.sku_white_space": lambda **_a: [{**k, "revenue": 1e7} for k in KHACH[:3]],
    "manager.receivables": cong_no,
    "manager.debt_ledger": so_ke,
    "manager.action_center": lambda **_a: {"rows": [{**k, "segment": "at_risk", "health": 80 - i * 12, "risk_value": 1e7, "overdue": 5e6 * (i % 2), "action": "Gọi điện nhắc đặt hàng"} for i, k in enumerate(KHACH)]},
    "manager.tet_tracking": lambda **_a: {"coverage_pct": 66, "buyers": 4, "total_npp": 6, "tet_year": 2027, "this_revenue": 2e8, "yoy_pct": 15.0, "ly_revenue": 1.7e8, "forecast": 3e8,
                                          "weekly": [{"week": f"Tuần {i}", "revenue": 1e7 * i} for i in range(1, 9)], "not_buying": [{**k, "revenue": 1e7} for k in KHACH[:3]]},
    "manager.sales_matrix": lambda **_a: {"months": [{"key": m, "label": f"T{int(m[5:])}"} for m in THANG], "fiscal_year": "2026", "fy_start": "2026-01-01",
                                          "rows": [{**k, "monthly": {m: 1e7 for m in THANG}, "total": 1.2e8} for k in KHACH], "totals": {"grand_total": 7.2e8, "monthly": {m: 6e7 for m in THANG}}},
    "manager.powder_report": bot,
    "manager.targets": muc_tieu,
    "accounts.list_accounts": lambda start="0", limit="30", **_a: {"total": 75, "rows": [tai_khoan(i) for i in range(int(start), min(75, int(start) + int(limit)))]},
    "accounts.new_account_roles": lambda **_a: ["Khách NPP"],
    "accounts.territories": lambda **_a: ["Miền Bắc", "Miền Nam"],
    "accounts.search_customers": lambda **_a: [{**k, "accounts": i, "customer_group": "NPP"} for i, k in enumerate(KHACH)],
    "accounts.create_customer": lambda **_a: {**KHACH[0], "account": LINK},
    **{f"accounts.{x}": lambda **_a: LINK for x in ("login_link", "reset_login_link", "create_account")},
    "hienthi.status": lambda **_a: {"ready": True, "channel": "NPP"},
    "hienthi.targets": lambda **_a: [{"party_type": "Customer Group", "party": "NPP", "party_name": "NPP", "hidden": 3, "shown": 0}] + [
        {"party_type": "Customer", "party": k["customer"], "party_name": k["customer_name"], "hidden": 2, "shown": 1} for k in KHACH[:3]],
    "hienthi.get_settings": cai_dat,
    "hienthi.hidden_for_me": lambda **_a: ["LX"],
    "orders.create_order": lambda **_a: HD[2],
    "orders.update_order": lambda **_a: HD[2],
    "orders.staff_items": lam_don,
    "orders.staff_get_order": lambda **_a: {**KHACH[1], "note": "Giao buổi sáng", "items": [{"item_code": m, "cases": 7} for m in MA]},
    "orders.staff_save_order": lambda **_a: {"name": "HD-2026-00009", "customer_name": KHACH[0]["customer_name"], "replaced": None, "short": [
        {"item_code": m, "item_name": f"Bánh mẫu {m}", "qty": 9, "stock": 5, "short": 4} for m in MA[:2]]},
}


def tra_loi(method, a):
    if method == "frappe.client.get_list":
        return danh_sach(**a)
    if method == "frappe.client.get":
        i = int(re.sub(r"\D", "", a["name"])[-2:] or 1)
        return hoa_don(max(1, min(i, 6)))
    ham = TRANG.get(method.removeprefix("npp.api."))
    return ham(**a) if ham else {"name": "tep", "file_url": "/files/anh1.svg"}


KHOA = threading.Lock()                 # frappe giả nhớ người đang đăng nhập ở một biến chung: mỗi lúc chỉ trả lời một yêu cầu


class H(BaseHTTPRequestHandler):
    """Nhận nhiều kết nối một lúc: Chromium hay mở sẵn kết nối rồi để đó, máy chủ một luồng sẽ đứng chờ nó."""

    protocol_version = "HTTP/1.1"

    def log_message(self, *_a):
        pass

    def _tra(self, ma, than, dau):
        self.send_response(ma)
        for k, v in dau.items():
            if k.lower() != "content-length":
                self.send_header(k, v)
        self.send_header("Content-Length", str(len(than)))
        self.end_headers()
        self.wfile.write(than)

    def do_GET(self):
        u = urlparse(self.path)
        p = u.path
        if p == "/npp":
            with KHOA:
                ctx = asset_gia.context(parse_qs(u.query).get("u", ["npp@x"])[0])
                s = ENV.get_template("npp.html").render(frappe=FR, **ctx)
            # iPhone dưới iOS 16.4 không hiểu import map: trang còn dùng thì ở đây coi như không có
            s = s.replace('type="importmap"', 'type="khong-hieu"')
            return self._tra(200, s.encode(), {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"})
        if p.startswith("/files/"):
            return self._tra(200, SVG, {"Content-Type": "image/svg+xml", "Cache-Control": "max-age=60"})
        with KHOA:
            r = asset_gia.tra(p, {"If-None-Match": self.headers["If-None-Match"]} if self.headers.get("If-None-Match") else {})
        if r is not None:
            return self._tra(r.status_code, asset_gia.than(r), dict(r.headers.items()))
        t = os.path.normpath(os.path.join(PUBLIC, p.removeprefix("/assets/npp/")))
        if p.startswith("/assets/npp/") and t.startswith(PUBLIC + os.sep) and os.path.isfile(t):
            with open(t, "rb") as f:
                return self._tra(200, f.read(), {"Content-Type": KIEU.get(os.path.splitext(t)[1], "application/octet-stream"), "Cache-Control": "max-age=31536000"})
        return self._tra(404, b"404", {"Content-Type": "text/plain", "Cache-Control": "no-store"})

    def do_POST(self):
        than = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        a = {} if "multipart" in (self.headers.get("Content-Type") or "") else {k: v[0] for k, v in parse_qs(than.decode(), keep_blank_values=True).items()}
        a.pop("cmd", None)
        kq = tra_loi(urlparse(self.path).path.removeprefix("/api/method/"), a)
        self._tra(200, json.dumps({"message": kq}).encode(), {"Content-Type": "application/json", "Cache-Control": "no-store"})


if __name__ == "__main__":
    s = ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 0), H)
    s.daemon_threads = True
    print(f"may_cu_server: http://127.0.0.1:{s.server_address[1]}", flush=True)
    s.serve_forever()
