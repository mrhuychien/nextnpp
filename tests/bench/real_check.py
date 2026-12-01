#!/usr/bin/env python3
"""Thử API THẬT của npp qua HTTP trên bench (Frappe + ERPNext v16 + MariaDB thật, có cài cusnext):
tài khoản NPP (link/QR) + ẩn / hiện sản phẩm (bộ luật dùng chung với cusnext).

    env/bin/python <repo>/tests/bench/real_check.py [http://127.0.0.1:8000]
Cần dữ liệu mẫu của cusnext/tests/bench/seed.py + user NPP thử (xem README của thư mục đó):
  npp-test@example.com / Npp@123456xyz — custom_customer = "NPP Hải Dương", có role đọc được
  Item / Item Price / Sales Invoice / Account (như tài khoản NPP thật trên site đang chạy).
"""
import json
import sys

import requests

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
fails = 0
CODES = ["BXSD", "BXRM", "LX", "H15", "KNPQ", "TVV"]
NPP = "NPP Hải Dương"


def ok(cond, msg):
    global fails
    print(("PASS " if cond else "FAIL ") + msg)
    fails += 0 if cond else 1


class Client:
    def __init__(self):
        self.s = requests.Session()
        self.s.trust_env = False
        self.csrf = None

    def login(self, usr, pwd):
        r = self.s.post(BASE + "/api/method/login", data={"usr": usr, "pwd": pwd})
        assert r.status_code == 200, r.text[:200]
        return self

    def call(self, method, http="POST", **args):
        data = {k: (v if isinstance(v, str) else json.dumps(v)) for k, v in args.items()}
        headers = {"Accept": "application/json", **({"X-Frappe-CSRF-Token": self.csrf} if self.csrf else {})}
        url = f"{BASE}/api/method/{method}"
        r = self.s.get(url, params=data, headers=headers) if http == "GET" else self.s.post(url, data=data, headers=headers)
        try:
            j = r.json()
        except Exception:
            return r.status_code, r.text[:300]
        if r.status_code == 200:
            return 200, j.get("message")
        msg = ""
        try:
            msg = "; ".join(json.loads(x).get("message", "") for x in json.loads(j.get("_server_messages", "[]")))
        except Exception:
            pass
        tb = ""
        try:
            tb = json.loads(j["exc"])[0][-700:]
        except Exception:
            pass
        return r.status_code, {"msg": msg, "exc": j.get("exception"), "tb": tb}

    def must(self, method, **args):
        st, r = self.call(method, **args)
        if st != 200:
            print("   ✗", method, st, r)
        return st, r


def main():
    ql = Client().login("ql@example.com", "Ql@123456xyz")
    npp = Client().login("npp-test@example.com", "Npp@123456xyz")
    A, H = "npp.api.accounts.", "npp.api.hienthi."

    print("── tài khoản NPP ──")
    st, roles = ql.must(A + "new_account_roles", http="GET")
    ok(st == 200 and isinstance(roles, list), f"new_account_roles: {roles}")
    st, found = ql.must(A + "search_customers", q="")
    ok(st == 200 and [c["customer"] for c in found] == [NPP], "search_customers chỉ thấy khách nhóm NPP")
    st, r = ql.call(A + "create_account", customer="Siêu thị A")
    ok(st != 200, f"tạo tài khoản cho khách ngoài kênh NPP bị chặn: {st}")
    st, acc = ql.must(A + "create_account", customer=NPP, full_name="Anh Tuấn", phone="0933 111 222")
    ok(st == 200 and "/npp-login#k=" in acc["login_url"], f"create_account: {acc.get('user') if st == 200 else st}")
    kh = Client()
    key = acc["login_url"].split("#k=")[1] if st == 200 else ""
    st, r = kh.must("npp.api.auth.login_with_key", key=key)
    ok(st == 200 and r["home"] == "/npp", "login_with_key")
    p = kh.s.get(BASE + "/npp")
    ok(p.status_code == 200 and "NPP_CONTEXT" in p.text, f"/npp render cho tài khoản mới: {p.status_code}")
    g = Client().s.get(BASE + "/npp", allow_redirects=False)
    ok(g.status_code in (301, 302) and g.headers["Location"].endswith("/npp-login"), "/npp Guest → /npp-login")
    st, r = ql.must(A + "reset_login_link", user=acc["user"])
    st, r = Client().call("npp.api.auth.login_with_key", key=key)
    ok(st == 401, f"khoá cũ sau khi cấp lại → {st}")

    print("── ẩn / hiện ──")
    st, s = ql.must(H + "status", http="GET")
    ok(st == 200 and s == {"ready": True, "channel": "NPP"}, f"status: {s}")
    st, r = npp.must(H + "hidden_for_me", codes=CODES)
    ok(st == 200 and r == [], f"ban đầu không ẩn gì: {r}")
    st, s0 = ql.must(H + "get_settings", party_type="Customer Group", party="NPP", codes=CODES)
    ok(st == 200 and len(s0["items"]) == 5 and all(i["visible"] for i in s0["items"]), "get_settings cả kênh NPP: 5 mã, hiện hết")
    for pt, p in (("Customer Group", "MT"), ("Customer", "Siêu thị A"), ("Customer Group", "All Customer Groups")):
        st, r = ql.call(H + "set_rule", party_type=pt, party=p, scope_type="Item", scope="LX", visible=0)
        ok(st == 403, f"/npp không cài được cho đối tượng ngoài kênh NPP ({p}) → {st}")
        st, r = ql.call(H + "get_settings", party_type=pt, party=p, codes=CODES)
        ok(st == 403, f"/npp không xem được cài đặt của đối tượng ngoài kênh NPP ({p}) → {st}")
    st, r = npp.call(H + "set_rule", party_type="Customer Group", party="NPP", scope_type="Item", scope="LX", visible=0)
    ok(st == 403, f"NPP gọi set_rule → {st}")
    st, r = npp.call(H + "status", http="GET")
    ok(st == 403, f"NPP gọi status → {st}")

    st, r = ql.must(H + "set_rule", party_type="Customer Group", party="NPP", scope_type="Item Group", scope="Hàng Tết", visible=0)
    ok(st == 200 and r == {"visible": False, "stored": True}, f"ẩn nhóm Hàng Tết cho cả kênh NPP: {r}")
    st, r = npp.must(H + "hidden_for_me", codes=CODES)
    ok(st == 200 and r == ["KNPQ", "TVV"], f"NPP: mã đang ẩn = {r}")
    st, r = npp.call("npp.api.orders.create_order", items=[{"item_code": "TVV", "cases": 1}])
    ok(st != 200 and "không áp dụng" in (r.get("msg") or ""), f"NPP đặt mã bị ẩn qua API → {st} {r.get('msg') if isinstance(r, dict) else r}")
    st, o = npp.must("npp.api.orders.create_order", items=[{"item_code": "LX", "cases": 2}], note="thử")
    ok(st == 200 and o.get("name"), f"NPP đặt mã không bị ẩn: {o}")
    st, r = ql.must(H + "set_rule", party_type="Customer", party=NPP, scope_type="Item", scope="TVV", visible=1)
    st, r = ql.must(H + "set_rule", party_type="Customer", party=NPP, scope_type="Item", scope="LX", visible=0)
    st, r = npp.must(H + "hidden_for_me", codes=CODES)
    ok(st == 200 and r == ["KNPQ", "LX"], f"cài riêng cho 1 NPP (mở TVV, ẩn LX): mã đang ẩn = {r}")
    if o and o.get("name"):
        st, r = npp.call("npp.api.orders.update_order", invoice=o["name"], items=[{"item_code": "LX", "cases": 3}])
        ok(st != 200 and "không áp dụng" in (r.get("msg") or ""), f"sửa đơn nháp sang mã vừa bị ẩn → {st}")
        st, r = npp.must("npp.api.orders.update_order", invoice=o["name"], items=[{"item_code": "TVV", "cases": 1}])
        ok(st == 200, "sửa đơn nháp sang mã được mở riêng")
    st, sN = ql.must(H + "get_settings", party_type="Customer", party=NPP, codes=CODES)
    if st == 200:
        by = {i["item_code"]: (i["visible"], i["source"]) for i in sN["items"]}
        ok(by == {"BXSD": (True, "default"), "LX": (False, "own"), "H15": (True, "default"),
                  "KNPQ": (False, "channel"), "TVV": (True, "own")}, f"nguồn ở cấp NPP: {by}")
    st, t = ql.must(H + "targets", http="GET")
    ok(st == 200 and [(x["party_type"], x["party"]) for x in t] == [("Customer Group", "NPP"), ("Customer", NPP)], f"targets: {t}")

    print("── một bộ luật cho cả /npp và /cus ──")
    st, cat = ql.must("cusnext.api.catalog.items", codes=CODES, customer=NPP)
    ok(st == 200 and {i["item_code"] for i in cat["items"]} == {"BXSD", "H15", "TVV"}, f"/cus của NPP đó cũng ẩn KNPQ, LX: {sorted(i['item_code'] for i in cat['items']) if st == 200 else st}")
    st, r = ql.must("cusnext.api.visibility.set_rule", party_type="Customer Group", party="MT", scope_type="Item", scope="BXSD", visible=0)
    st, t = ql.must(H + "targets", http="GET")
    ok(st == 200 and all(x["party"] != "MT" for x in t), "/npp không liệt kê cài đặt của kênh khác")
    st, r = npp.must(H + "hidden_for_me", codes=CODES)
    ok(st == 200 and r == ["KNPQ", "LX"], "cài đặt của kênh MT không ảnh hưởng NPP")

    st, r = ql.must(H + "clear_rules", party_type="Customer", party=NPP)
    ok(st == 200 and r == {"deleted": 2}, f"clear_rules 1 NPP: {r}")
    st, r = ql.must(H + "clear_rules", party_type="Customer Group", party="NPP")
    ok(st == 200 and r == {"deleted": 1}, f"clear_rules cả kênh: {r}")
    st, r = npp.must(H + "hidden_for_me", codes=CODES)
    ok(st == 200 and r == [], "xoá hết → NPP thấy đủ")

    print(f"\n{fails} FAIL" if fails else "\nALL PASS")
    sys.exit(1 if fails else 0)


main()
