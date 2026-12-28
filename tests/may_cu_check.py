#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""/npp trên iPhone cũ — phần không cần trình duyệt (phần mở trang thật ở tests/may_cu_ui.js). Không cần bench.

    python3 -B tests/may_cu_check.py         # thoát 0 = đạt

Portal không còn import map: iPhone dưới iOS 16.4 không hiểu, nên cập nhật xong máy đó vẫn chạy tệp cũ trong bộ nhớ đệm.

A. CSS và JS không dùng thứ iOS 13.4 – 15 chưa hiểu mà thiếu là hỏng: `inset` (14.5) thì hộp thoại văng khỏi màn; một bộ chọn
   lạ trong danh sách thì trình duyệt bỏ cả luật; `gap` của khung flex (14.5) thì các ô dính liền nhau, kể cả gap viết thẳng
   trong style="…" của JS; aspect-ratio (15.0) thì khung ảnh mất chiều cao; `overflow-wrap: anywhere` (15.4) thì chữ dài tràn ô.
B. Phiên bản nằm trong đường dẫn: import nào cũng tương đối và trỏ tới tệp có thật, không import nào mang ?v= (sinh ra bản thứ
   hai của cùng một module), trang chỉ nạp tệp qua asset_base; mỗi màn khai trong shell.js có đúng một tệp.
C. npp/asset_renderer.py: nội dung, kiểu tệp, thời hạn giữ, 304, 404; phiên bản đổi khi và chỉ khi nội dung đổi; danh sách
   hook trong Redis còn của bản trước thì tự bỏ.
D. get_context thật của www/npp.py đưa đúng asset_base.
"""
import os
import re
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asset_gia  # noqa: E402

PUB = os.path.join(asset_gia.APP, "public", "npp")
HTML = os.path.join(asset_gia.APP, "www", "npp.html")
hong = 0


def ok(dk, ten, ct=""):
    global hong
    hong += 0 if dk else 1
    print(("PASS " if dk else "FAIL ") + ten + (f" — {str(ct)[:1200]}" if ct and not dk else ""))


def khong_co(ten, ds, them=True):
    """Đạt khi `ds` rỗng (và `them` đúng); không thì in vài mục đầu."""
    ok(not ds and them, ten, f"{len(ds)} chỗ: " + " · ".join(map(str, ds[:8])))


def doc(tep):
    with open(tep, encoding="utf-8") as f:
        return f.read()


def ds_tep(*duoi):
    return sorted(os.path.join(d, t) for d, _con, ten in os.walk(PUB) for t in ten if t.endswith(duoi))


def ten(tep):
    return os.path.relpath(tep, PUB)


def bo_ghi_chu(s, js=False):
    """Bỏ lời ghi. JS: `//` ngay sau dấu hai chấm hay dấu nháy là địa chỉ web, không phải lời ghi."""
    s = re.sub(r"/\*.*?\*/", "", s, flags=re.S)
    return re.sub(r"(?<![:\"'`])//[^\n]*", "", s) if js else s


def luat_css(css):
    """[(các @… bao ngoài, bộ chọn, {thuộc tính: giá trị cuối}, [(thuộc tính, giá trị)])]"""
    ra, ngan = [], []
    for m in re.finditer(r"([^{}]*)([{}])", bo_ghi_chu(css)):
        if m[2] == "{":
            ngan.append(re.split(r';(?=(?:[^"]*"[^"]*")*[^"]*$)', m[1])[-1].strip())      # dấu ; trong [style*="…"] là của bộ chọn
            continue
        bo_chon = ngan.pop()
        khai = [(k, v.strip()) for k, v in re.findall(r"([\w-]+)\s*:((?:[^;()]|\([^()]*(?:\([^()]*\)[^()]*)*\))+)", m[1])]
        if khai:
            ra.append((list(ngan), " ".join(bo_chon.split()), dict(khai), khai))
    return ra


def tach(bo_chon):
    """Danh sách bộ chọn, cắt ở dấu phẩy ngoài ngoặc."""
    return [x.strip() for x in re.split(r",(?![^(]*\))", bo_chon)]


# ── A ──────────────────────────────────────────────────────────────────────────────────────────
print("── A. CSS, JS: không dùng thứ iPhone cũ chưa hiểu")
CSS, JS = [t for t in ds_tep(".css") if "vendor" not in t], [t for t in ds_tep(".js") if "vendor" not in t]
ok(len(CSS) == 1 and len(JS) >= 45, "có đủ tệp để soát", f"{len(CSS)} CSS, {len(JS)} JS")
INSET = r"(?<![\w-])inset(?:-(?:inline|block)(?:-(?:start|end))?)?\s*:|\.style\.inset"
khong_co("không nơi nào dùng inset: viết top / right / bottom / left",
         [f"{os.path.basename(t)}: {m[0]}" for t in ds_tep(".css") + JS + [HTML] for m in re.finditer(INSET, bo_ghi_chu(doc(t), t.endswith(".js")))])
ok(re.search(INSET, ".a{inset:0}") and not re.search(INSET, "padding: env(safe-area-inset-bottom); box-shadow: inset 0 1px #fff"),
   "… phép này nhận ra inset thật, bỏ qua env(safe-area-inset-…), box-shadow: inset")
LUAT = [x for t in CSS for x in luat_css(doc(t))]
ok(len(LUAT) > 460, "đọc được các luật CSS", f"{len(LUAT)} luật")
khong_co("không bộ chọn nào dùng :is() / :where() (iOS dưới 14 bỏ cả luật)", [b for _bao, b, _d, _k in LUAT if re.search(r":(?:is|where)\(", b)])
RIENG = r":(?:has\(|focus-visible|fullscreen|modal)|::-webkit-date"
khong_co(":has(), :focus-visible đứng ở luật riêng, không kéo bộ chọn thường mất theo", [b for _bao, b, _d, _k in LUAT if len({bool(re.search(RIENG, x)) for x in tach(b)}) > 1])
DON_VI = r"\d(?:[dsl]v[hw]|cq(?:w|h|i|b|min|max))\b"
khong_co("dvh, cqi …: ngay trước đó có dòng cùng thuộc tính viết bằng đơn vị cũ",
         [f"{b} {{ {k}: {v} }}" for _bao, b, _d, khai in LUAT for i, (k, v) in enumerate(khai) if re.search(DON_VI, v) and not any(k2 == k and not re.search(DON_VI, v2) for k2, v2 in khai[:i])])
khong_co("appearance (15.4), backdrop-filter (18.0), user-select đều kèm bản -webkit-",
         [f"{b} {{ {k} }}" for _bao, b, d, _k in LUAT for k in ("appearance", "backdrop-filter", "user-select") if k in d and d.get(f"-webkit-{k}") != d[k]])


def px(gia_tri):
    """gap → khe rộng nhất, đổi ra px."""
    return max([float(so) * (16 if dv == "rem" else 1) for so, dv in re.findall(r"([\d.]+)(px|rem)", gia_tri)] or [0])


NGOAI = [x for x in LUAT if not any("@supports not" in b for b in x[0])]


def thay_the(dieu_kien):
    """{bộ chọn: khai báo} nằm trong @supports not (dieu_kien)."""
    return {x: d for bao, b, d, _k in LUAT if f"@supports not ({dieu_kien})" in bao for x in tach(b)}


MOT_O = {".npp-todo"}                                          # chỉ chứa đúng một câu chữ: gap của nó không bao giờ dùng tới
CHUA_DUNG = {".npp-gap-1", ".npp-gap-3", ".npp-gap-4"}         # lớp để sẵn, chưa màn nào dùng (phép dưới canh điều đó)
FLEX = {x for _bao, b, d, _k in NGOAI if re.fullmatch(r"(?:inline-)?flex", d.get("display", "")) for x in tach(b)}
LUOI = {x for _bao, b, d, _k in NGOAI if d.get("display", "").endswith("grid") for x in tach(b)} - FLEX
thay = thay_the("margin-inline: 0")
goc = [y.replace(" > ", " ") for y in thay]
# ".npp-km-tab .npp-table td" cũng là "td" của bảng: lề thay thế viết cho phần cuối của bộ chọn là đủ
khong_co(f"khung flex nào có gap từ 4px cũng có lề thay thế trong @supports not (margin-inline: 0) — {len(thay)} bộ chọn",
         [f"{x} ({k} {d[k]})" for _bao, b, d, _k in NGOAI for k in ("gap", "column-gap", "row-gap") if px(d.get(k, "0")) >= 4 for x in tach(b)
          if x not in MOT_O | CHUA_DUNG and not {x, x.split()[-1]} & LUOI
          and not any(re.match(re.escape(z) + r"(?::not\([^)]*\))?(?: |$)", y) and " " in y for y in goc for z in {x.replace(" > ", " "), x.split()[-1]})], len(thay) > 85)
khong_co("… lớp gap để sẵn mà chưa có lề thay thế thì chưa màn nào dùng", [f"{os.path.basename(t)}: {x}" for t in JS + [HTML] for x in CHUA_DUNG if re.search(rf"{x[1:]}\b", doc(t))])


def khop(cum, the, lop, kieu):
    """Thẻ `the` mang các lớp `lop`, style `kieu` có khớp cụm bộ chọn đơn `cum` không (tên thẻ, .lớp, [style*="…"], :not(.lớp))."""
    tru, chua = re.findall(r":not\(\.([\w-]+)\)", cum), re.findall(r'\[style\*="([^"]+)"\]', cum)
    con = re.sub(r":not\([^)]*\)|\[[^\]]*\]", "", cum)
    return re.match(r"[a-z]*", con)[0] in ("", the) and set(re.findall(r"\.([\w-]+)", con)) <= lop and not set(tru) & lop and all(c in kieu for c in chua)


# Khung flex viết thẳng trong JS: <div class="npp-flex …" style="gap:8px;…">
THE, KHE = re.compile(r"""<([a-z][a-z0-9]*)((?:\s+[\w-]+(?:=(?:"[^"]*"|'[^']*'))?)*)"""), r"(?<![\w-])(?:row-|column-)?gap:\s*(\d+)px"
trong_js, chua_co = 0, []
for t in JS:
    s = bo_ghi_chu(doc(t), True)
    khe = [(m[1], dict(re.findall(r'([\w-]+)="([^"]*)"', m[2]))) for m in THE.finditer(s)]
    khe = [(the, set(re.findall(r"[\w-]+", a.get("class", ""))), a["style"]) for the, a in khe if re.search(r"(?<![\w-])gap:", a.get("style", ""))]
    if len(khe) != len(re.findall(r"(?<![\w-])gap:", s)) or re.search(r"\.(?:gap|rowGap|columnGap)\s*=", s):
        chua_co.append(f"{ten(t)}: có gap nằm ngoài style=\"…\" của một thẻ, phép này không soát được")
    for the, lop, kieu in khe:
        if "grid" in re.sub(r"grid-", "", kieu) or not ("flex" in kieu or any(f".{x}" in FLEX for x in lop)):
            continue
        trong_js += 1
        rong = re.search(KHE, kieu)
        if not rong or (int(rong[1]) >= 4 and not any(khop(y.split(" > ")[0], the, lop, kieu) and re.search(rf"(?<![\d.]){rong[1]}px", d.get("margin-left", "") + d.get("margin-right", "") + d.get("margin-bottom", ""))
                                                      for y, d in thay.items() if " > " in y)):
            chua_co.append(f"{ten(t)}: <{the} class=\"{' '.join(sorted(lop))}\" style=\"{kieu[:70]}\">")
khong_co(f"{trong_js} khung flex viết gap thẳng trong JS đều có lề thay thế đúng cỡ", chua_co, trong_js > 60)

anywhere = {x for _bao, b, d, _k in NGOAI if "anywhere" in d.get("overflow-wrap", "") for x in tach(b)}
khong_co(f"{len(anywhere)} nơi dùng overflow-wrap: anywhere đều có phần thay thế trong @supports not (overflow-wrap: anywhere)",
         sorted(anywhere - set(thay_the("overflow-wrap: anywhere"))), len(anywhere) == 4)
khong_co("… viết thẳng trong JS thì cũng vậy", [f"{ten(t)}: {m[0]}" for t in JS for m in re.finditer(r'<[^<>]*style="[^"]*overflow-wrap:\s*anywhere[^"]*"', doc(t))
                                              if not (ten(t) == "views/quan-ly-target.js" and 'class="npp-kpi-card"' in m[0] and "#npp-tg-totals > .npp-kpi-card" in thay_the("overflow-wrap: anywhere"))])
ty_le, tv = {x: d["aspect-ratio"] for _bao, b, d, _k in NGOAI if "aspect-ratio" in d for x in tach(b)}, thay_the("aspect-ratio: 1")
khong_co("khung nào dùng aspect-ratio cũng có chiều cao thay thế trong @supports not (aspect-ratio: 1)",
         [f"{x}: {v}" for x, v in ty_le.items() if tv.get(x, {}).get("padding-top") != f"{100 / eval(v):g}%"] + [ten(t) for t in JS if "aspect-ratio" in doc(t)], len(ty_le) == 1)

JS_CAM = {  # cú pháp thì cả tệp không chạy, hàm thì hỏng giữa chừng
    "??= ||= &&= (14.0)": r"\?\?=|\|\|=|&&=",
    "await ngoài hàm (15.0)": r"(?m)^(?:(?:export )?(?:const|let|var) [^=\n]+= *)?await\b",
    "thuộc tính lớp (14.5), thành phần riêng của lớp, khối static (15.0, 16.4)": r"\bthis\.#\w|\bstatic\s*\{|\bstatic\s+\w+\s*[=;]",
    "nhìn lùi trong biểu thức chính quy (16.4)": r"\(\?<[=!]",
    ".at(), .findLast() (15.4), .toSorted() … (16.0)": r"\.(?:at|findLast|findLastIndex|toSorted|toReversed|toSpliced)\(",
    "Object.hasOwn, structuredClone, randomUUID (15.4), AbortSignal.timeout (16.0)": r"\bObject\.hasOwn\(|\bstructuredClone\(|\brandomUUID\(|\bAbortSignal\.(?:timeout|any)\(",
    "arrayBuffer() / text() thẳng trên tệp, replaceChildren (14.0)": r"\b(?:tep|file|blob|f)\.(?:arrayBuffer|text|stream)\(|\.replaceChildren\(",
}
for nhan, mau in JS_CAM.items():
    khong_co(f"JS không dùng {nhan}", [f"{ten(t)}: {m[0]}" for t in JS for m in re.finditer(mau, bo_ghi_chu(doc(t), True))])

# ── B ──────────────────────────────────────────────────────────────────────────────────────────
print("── B. Phiên bản nằm trong đường dẫn, không cần import map")
TINH = r"""(?m)^[ \t]*(?:import|export)\b[^'"`;()]*?\bfrom\s*['"]([^'"]+)['"]|^[ \t]*import\s*['"]([^'"]+)['"]"""


def toi(t, x):
    return os.path.normpath(os.path.join(os.path.dirname(t), x))


tinh = [(t, m[1] or m[2]) for t in JS for m in re.finditer(TINH, bo_ghi_chu(doc(t), True))]
khong_co(f"cả {len(tinh)} câu import tĩnh đều tương đối và trỏ tới tệp có thật", [f"{ten(t)}: {x}" for t, x in tinh if not (x.startswith(("./", "../")) and os.path.isfile(toi(t, x)))], len(tinh) > 130)
dong = [(t, m[1]) for t in JS for m in re.finditer(r"""\bimport\(\s*(.*?)\)""", bo_ghi_chu(doc(t), True))]
khong_co(f"… {len(dong)} câu import() cũng vậy", [f"{ten(t)}: import({x})" for t, x in dong if not (re.fullmatch(r"""['"]\.\.?/[^'"]+['"]""", x) and os.path.isfile(toi(t, x[1:-1])))], len(dong) >= 19)
SHELL = doc(f"{PUB}/shell.js")
man, tren_dia = set(re.findall(r"import\('\./views/([\w-]+\.js)'\)", SHELL)), set(os.listdir(f"{PUB}/views")) - {"_config.js"}
ok(man == tren_dia and len(man) == 19, "mỗi màn khai trong shell.js có đúng một tệp, không tệp mồ côi", sorted(man ^ tren_dia))
khong_co("màn và shell.js không bị import tĩnh từ đâu cả", [f"{ten(t)} → {x}" for t, x in tinh if toi(t, x).startswith((f"{PUB}/views/", f"{PUB}/shell.js")) and not x.endswith("/_config.js")])
tuyet_doi = [(ten(t), m[1]) for t in JS for m in re.finditer(r"""['"`]/assets/npp/npp/([^'"`]*)""", bo_ghi_chu(doc(t), True))]
khong_co("JS không gắn ?v=, không ghi đường dẫn tuyệt đối của app: gắn là một module chạy thành hai bản. Trừ hai thư viện là script thường",
         [ten(t) for t in JS if "?v=" in bo_ghi_chu(doc(t), True)] + [x for x in tuyet_doi if not (x[0] in ("components/map.js", "components/qr.js") and x[1].startswith("vendor/"))],
         {x[0] for x in tuyet_doi} == {"components/map.js", "components/qr.js"} and all(os.path.isfile(f"{PUB}/vendor/{x}") for x in ("leaflet/leaflet.js", "leaflet/leaflet.css", "leaflet/images/layers.png", "qrcode/qrcode.js")))
DAT, DAU = '{%- set base = asset_base or "/assets/npp/npp" -%}', "{{ base }}"
s = re.sub(r"\{#.*?#\}|<!--.*?-->", "", doc(HTML), flags=re.S)
ok("importmap" not in s and s.count(DAT) == 1 and s.count(DAU) == 2 and all(f'"{DAU}/{x}"' in s for x in ("shell.css", "shell.js")) and "/assets/npp" not in s.replace(DAT, "") and "?v=" not in s and "assetVersion" not in s,
   "npp.html: không import map, nạp shell.css và shell.js qua asset_base")
can, cho = set(), [f"{PUB}/shell.js"]
while cho:
    t = cho.pop()
    if t not in can and os.path.isfile(t):
        can.add(t)
        cho += [toi(t, x) for t2, x in tinh if t2 == t] + [toi(t, x[1:-1]) for t2, x in dong if t2 == t]
ok("iPhone cần iOS 13.4 trở lên" in s and "new Function('a?.b ?? c')" in s and can == set(JS) and any(re.search(r"\?\?|\?\.(?!\d)", bo_ghi_chu(doc(t), True)) for t in can),
   f"báo máy cũ cần iOS 13.4, thử bằng đúng cú pháp của đời đó; trang nạp tới đủ {len(can)} tệp JS", sorted(map(ten, set(JS) - can)))

# ── C ──────────────────────────────────────────────────────────────────────────────────────────
print("── C. npp/asset_renderer.py")
fr, AR = asset_gia.cai()
tra, than = asset_gia.tra, asset_gia.than
ok(asset_gia.hook("page_renderer") == [AR.HOOK] and AR.HOOK == f"npp.asset_renderer.{AR.NPPAssetRenderer.__name__}", "khai ở hooks.py, đúng lớp này")
ok(all(tra(x) is None for x in ("/npp", "/npp-asset", "/npp-login", "/bc-assets/1/shell.js", "/app/npp-assets/1/shell.js", "/login")), "chỉ nhận /npp-assets/…, không đụng trang nào khác")
base = AR.asset_base()
ok(re.fullmatch(r"/npp-assets/[0-9a-f]{12}", base) and base.endswith(AR.asset_version()), "asset_base = /npp-assets/<12 ký tự băm>", base)
sai, tat_ca = [], ds_tep(".js", ".css")
for t in tat_ca:
    r = tra(f"{base}/{ten(t)}")
    with open(t, "rb") as f:
        if not (r.status_code == 200 and than(r) == f.read() and r.headers["Content-Type"] == ("text/css" if t.endswith(".css") else "application/javascript") + "; charset=utf-8"
                and r.headers["Cache-Control"] == "public, max-age=31536000, immutable" and r.headers.get("X-Content-Type-Options") == "nosniff" and r.headers.get("ETag")):
            sai.append((ten(t), r.status_code, dict(r.headers)))
khong_co(f"cả {len(tat_ca)} tệp .js, .css: đúng nội dung, đúng kiểu, được giữ một năm", sai, len(tat_ca) > 45)

goc_root, tam = AR.ROOT, tempfile.mkdtemp(prefix="npp-maycu-")
try:
    AR.ROOT = os.path.join(tam, "npp")
    os.makedirs(os.path.join(AR.ROOT, "lib"))

    def ghi(rel, chu):
        with open(os.path.join(AR.ROOT, rel), "w", encoding="utf-8") as f:
            f.write(chu)

    ghi("shell.js", "mot")
    ghi("lib/api.js", "hai")
    ghi("ghi-chu.md", "x")
    v1 = AR.asset_version()
    os.utime(os.path.join(AR.ROOT, "shell.js"), (1, 1))
    ghi("ghi-chu.md", "yy")
    ok(AR.asset_version() == v1, "phiên bản đứng yên khi chỉ giờ sửa đổi, khi tệp không phục vụ đổi")
    ban = {"đầu": v1}
    for viec, lam in {
        "sửa một tệp, cỡ không đổi": lambda: ghi("lib/api.js", "ba!"),
        "thêm tệp": lambda: ghi("lib/them.js", "x"),
        "đổi tên tệp": lambda: os.rename(os.path.join(AR.ROOT, "lib/them.js"), os.path.join(AR.ROOT, "lib/ten.js")),
        "đổi chỗ nội dung hai tệp": lambda: (ghi("shell.js", "ba!"), ghi("lib/api.js", "mot")),
        "xoá tệp": lambda: os.remove(os.path.join(AR.ROOT, "lib/ten.js")),
    }.items():
        cu = AR.asset_version()
        lam()
        ban[viec] = AR.asset_version()
        ok(ban[viec] != cu, f"phiên bản đổi khi {viec}", ban[viec])
    ok(len(set(ban.values())) == len(ban), "… mỗi nội dung một phiên bản", ban)
    r = tra(f"/npp-assets/{v1}/lib/api.js")
    ok(r.status_code == 200 and than(r) == b"mot" and r.headers["Cache-Control"] == "no-cache", "tab đang giữ phiên bản cũ: nhận nội dung đang có trên máy chủ, không được giữ lại", dict(r.headers))
    r = tra(f"/npp-assets/{AR.asset_version()}/lib/api.js")
    ok(than(r) == b"mot" and "immutable" in r.headers["Cache-Control"], "… phiên bản đang chạy: cùng nội dung, giữ một năm", dict(r.headers))
    for etag in (r.headers["ETag"], f'W/{r.headers["ETag"]}'):
        b = tra(f"/npp-assets/{AR.asset_version()}/lib/api.js", {"If-None-Match": etag})
        ok(b.status_code == 304 and not than(b), f"máy khách đang giữ đúng bản đó ({etag[:4]}…) → 304, không gửi lại thân", b.status_code)
    with open(os.path.join(tam, "ngoai.js"), "w") as f:
        f.write("bí mật")
    la = {}
    for x in ("khong-co.js", "../ngoai.js", "lib/../../ngoai.js", "/etc/passwd", f"{tam}/ngoai.js", "ghi-chu.md", "lib", "lib/", "", "SHELL.JS", "./shell.js"):
        r = tra(f"/npp-assets/{AR.asset_version()}/{x}")
        if r.status_code != 404 or "bí mật" in than(r).decode() or r.headers.get("Cache-Control") != "no-cache":
            la[x] = (r.status_code, than(r)[:40], r.headers.get("Cache-Control"))
    ok(not la and tra("/npp-assets/shell.js").status_code == 404, "tệp không có, thoát khỏi thư mục, loại khác → 404, không được giữ lại", la)

    # Tệp đổi đúng lúc đang trả, ngay trước hay ngay sau khi máy chủ hỏi phiên bản: nội dung mới không được nằm một năm dưới địa chỉ cũ
    bam, sai = AR.asset_version, []
    for luc in ("ngay trước", "ngay sau"):
        cu, v2 = doc(os.path.join(AR.ROOT, "shell.js")), bam()

        def chen(luc=luc):
            v = bam()
            ghi("shell.js", f"chen {luc}")
            return v if luc == "ngay sau" else bam()

        AR.asset_version = chen
        r = tra(f"/npp-assets/{v2}/shell.js")
        AR.asset_version = bam
        if than(r).decode() != cu and r.headers["Cache-Control"] != "no-cache":
            sai.append((luc, than(r), r.headers["Cache-Control"]))
    khong_co("tệp đổi đúng lúc đang trả: nội dung mới không được giữ lại dưới phiên bản cũ", sai)
finally:
    AR.ROOT = goc_root
    shutil.rmtree(tam)

for nhan, ds, con in (("danh sách hook trong Redis chưa có renderer: tự bỏ nó và danh sách địa chỉ đã trả 404", ["bc.asset_renderer.BCAssetRenderer"], [None, None, "giu"]),
                      ("… đã có thì không đụng tới Redis", [AR.HOOK], ["a", "b", "giu"])):
    for k, v in (("app_hooks", "a"), ("website_404", "b"), ("khac", "giu")):
        fr.cache.set_value(k, v)
    fr.get_hooks = lambda *_a, ds=ds, **_k: ds
    d = AR.asset_base()
    sau = [fr.cache.get_value(k) for k in ("app_hooks", "website_404", "khac")]
    ok(d == base and sau == con, nhan, sau)
fr.get_hooks = asset_gia.hook

# ── D ──────────────────────────────────────────────────────────────────────────────────────────
print("── D. get_context thật của www/npp.py")
for u in asset_gia.NGUOI:
    ctx = asset_gia.context(u)
    ok(ctx.get("asset_base") == base, f"{u}: asset_base là phiên bản đang chạy", f"{ctx.get('asset_base')} ≠ {base}")

print("KẾT QUẢ: ĐẠT" if not hong else f"KẾT QUẢ: {hong} FAIL")
sys.exit(1 if hong else 0)
