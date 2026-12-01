r"""기획서 제출본(md) → 공고문 양식(hwp)에 채워 넣어 .hwp로 저장
사용: python docs/build_hwp.py <공고문 양식.hwp> <출력.hwp>
- 양식에서 공고 안내 부분을 지우고 '붙임1 기획서' 부분(머리 띠·요약서 상자·상세 기획서 표)만 남긴다.
- 요약서 상자와 상세 기획서 표의 회색 안내 문구 칸에 docs/제출/기획서_제출본.md 내용을 넣는다.
- 개조식 기호(□ ○ - ※)는 내어쓰기, 표는 칸 안의 표, 그림은 가운데 정렬로 넣는다.
"""
import re
import sys
from pathlib import Path

from PIL import Image
from hwpx import HwpxDocument

ROOT = Path(__file__).resolve().parent.parent
MD = ROOT / "docs" / "제출" / "기획서_제출본.md"
FIG = ROOT / "docs"
MM = 283.465  # HWPUNIT per mm

src_path, out_path = Path(sys.argv[1]), Path(sys.argv[2])
doc = HwpxDocument.open(str(src_path))
S = doc.styles

# ---------- styles
# The form's black body style (charPr 59) is bold; its gray guidance style (charPr 71) is regular.
# Base every run on 71 and set weight/colour explicitly so body text is not bold.
BASE = 71
BODY = S.ensure_run(size=10.5, bold=False, color="#000000", base_char_pr_id_ref=BASE)
BOLD = S.ensure_run(size=10.5, bold=True, color="#000000", base_char_pr_id_ref=BASE)
SUB = S.ensure_run(size=11, bold=True, color="#1F3864", base_char_pr_id_ref=BASE)
SMALL = S.ensure_run(size=9.5, bold=False, color="#000000", base_char_pr_id_ref=BASE)
SMALLB = S.ensure_run(size=9.5, bold=True, color="#000000", base_char_pr_id_ref=BASE)
CAP = S.ensure_run(size=9.5, bold=False, color="#404040", base_char_pr_id_ref=BASE)


LINE = 170  # line spacing (%); the form uses 160


def para(left=0, hang=0, prev=0, nxt=0, align="JUSTIFY", keep=False, line=LINE):
    return S.ensure_paragraph_format(base_para_pr_id_ref=30, alignment=align, line_spacing=line,
                                     margins={"left": left, "right": 0, "intent": -hang, "prev": prev, "next": nxt},
                                     break_setting={"keepWithNext": True} if keep else None)


P_TEXT = para(nxt=250)
P_SUB = para(prev=700, nxt=200, align="LEFT")
P_L1 = para(prev=600, nxt=120, keep=True)
P_L2 = para(left=1000, hang=1400, nxt=250)
P_L3 = para(left=2400, hang=900, nxt=150)
P_NOTE = para(left=1000, hang=1300, nxt=150)
P_NUM = para(left=1000, hang=1500, nxt=250)
P_DASH = para(left=600, hang=1000, nxt=250)
P_REF = para(left=600, hang=1000, nxt=120, align="LEFT", line=150)
P_AFTER_TBL = para(nxt=400, align="CENTER")  # the paragraph holding a nested table: room before the next text
P_SUMH = para(prev=700, nxt=150)
P_CAPT = para(prev=200, nxt=80, align="CENTER")
P_TCAP = para(prev=200, nxt=80, align="CENTER", keep=True)  # table caption stays with its table
P_FIG = para(prev=160, nxt=40, align="CENTER")
P_CELL = para(align="LEFT", line=130)
P_CELLC = para(align="CENTER", line=130)
BF_HEAD = S.ensure_border_fill(border_color="#7F7F7F", fill_color="#E7E6E6")
BF_BODY = S.ensure_border_fill(border_color="#7F7F7F")
BF_CAP = S.ensure_border_fill(sides={"top": None, "bottom": None, "left": None, "right": None})  # borderless caption row

# ---------- 1) keep only the 기획서 part of the template
sec = doc.sections[0]
paras = list(doc.paragraphs)
start = next(i for i, p in enumerate(paras) if p.tables and "붙임1" in p.tables[0].cell(0, 0).text)
for p in reversed(paras[1:start]):  # paragraph 0 holds the section/page settings
    p.remove()
tables = list(doc.tables)
summary_tbl, detail_tbl = tables[-2], tables[-1]
for p in doc.paragraphs:
    if p.text.strip().startswith("o 상세 기획서"):
        p.page_break_before = True

# ---------- 2) markdown → blocks
md = MD.read_text(encoding="utf-8")
md = re.sub(r"```\{=openxml\}.*?```", "", md, flags=re.S)
# third-level items ("-" under ○) were wrapped in an L3 style block: keep them as indented "  - " lines
md = re.sub(r'::: \{custom-style="L3"\}\n\\- (.*?)\n:::', lambda m: "  - " + m.group(1), md)
md = re.sub(r"^:::.*$", "", md, flags=re.M)
md = md.replace("\\-", "-")


def sections_of(text):
    """split by markdown heading; returns list of (level, title, body_lines)."""
    out, cur = [], None
    for ln in text.split("\n"):
        m = re.match(r"^(#{1,3}) (.*)$", ln)
        if m:
            cur = (len(m.group(1)), m.group(2).strip(), [])
            out.append(cur)
        elif cur:
            cur[2].append(ln)
    return out


SECS = sections_of(md)


def body_of(title_prefix, level):
    for lv, title, body in SECS:
        if lv == level and title.startswith(title_prefix):
            return body
    raise KeyError(title_prefix)


def subtree(title_prefix):
    """an H2 section with its H3 children flattened (H3 titles become sub-headings)."""
    lines, on = [], False
    for lv, title, body in SECS:
        if lv == 2:
            on = title.startswith(title_prefix)
            if on:
                lines += body
            continue
        if on and lv == 3:
            lines += [f"@@SUB {title}"] + body
    return lines


def children(title_prefix):
    """(intro lines, [(H3 title, body lines), ...]) of an H2 section."""
    intro, kids, on = [], [], False
    for lv, title, body in SECS:
        if lv == 2:
            on = title.startswith(title_prefix)
            if on:
                intro = body
            continue
        if on and lv == 3:
            kids.append((title, body))
    return intro, kids


# ---------- 3) writers
def runs(p, text, base=BODY, bold=BOLD):
    parts = re.split(r"(\*\*[^*]+\*\*)", text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            p.add_run(part[2:-2], char_pr_id_ref=bold)
        else:
            p.add_run(part, char_pr_id_ref=base)


class CellWriter:
    def __init__(self, cell):
        cell.clear()
        self.cell = cell
        self.first = cell.paragraphs[0] if cell.paragraphs else None

    def p(self, ppr):
        if self.first is not None:
            p, self.first = self.first, None
            p.para_pr_id_ref = ppr
            return p
        return self.cell.add_paragraph("", para_pr_id_ref=ppr)

    def text(self, t, ppr=P_TEXT, base=BODY, bold=BOLD):
        runs(self.p(ppr), t, base, bold)

    def table(self, rows, caption=None):
        cells = [[c.strip() for c in r.strip().strip("|").split("|")] for r in rows]
        head, body = cells[0], [r for r in cells[2:] if len(r) == len(cells[0])]
        n = len(head)
        lens = [max(len(r[j]) for r in [head] + body) ** 0.6 for j in range(n)]
        total = 46200
        widths = [max(5200, round(total * x / sum(lens))) for x in lens]
        widths[-1] += total - sum(widths)
        off = 1 if caption else 0
        t = self.cell.add_table(len(body) + 1 + off, n, width=total, border_fill_id_ref=BF_BODY)
        centre_col = [all(len(re.sub(r"\*", "", r[j])) <= 10 for r in body) for j in range(n)]
        for r, row in enumerate([head] + body):
            for j, val in enumerate(row):
                c = t.cell(r + off, j)
                try:
                    c.set_size(width=widths[j])
                except Exception:
                    pass
                if r == 0:
                    c.border_fill_id_ref = BF_HEAD
                c.clear()
                try:
                    c.set_margins(left=425, right=425, top=284, bottom=284)
                except Exception:
                    pass
                p = c.paragraphs[0] if c.paragraphs else c.add_paragraph("")
                p.para_pr_id_ref = P_CELLC if (r == 0 or centre_col[j]) else P_CELL
                runs(p, val, SMALLB if r == 0 else SMALL, SMALLB)
        if caption:  # caption travels with the table (a nested table never splits across pages)
            for j in range(n):
                t.cell(0, j).set_size(width=widths[j])
            c = t.merge_cells(0, 0, 0, n - 1)
            c.border_fill_id_ref = BF_CAP
            c.clear()
            p = c.paragraphs[0] if c.paragraphs else c.add_paragraph("")
            p.para_pr_id_ref = P_CELLC
            runs(p, caption, SMALLB, SMALLB)
        holder = self.cell.paragraphs[-1]
        if holder.tables:
            holder.para_pr_id_ref = P_AFTER_TBL
        return t

    def figure(self, cap, path, width_cm):
        img = FIG / path
        # the form's detail cell is ~16.9 cm wide: print diagrams and charts large enough to read
        width_cm = {"fig1": 9, "fig2": 14, "fig3": 13.5, "fig4": 10.5}.get(Path(path).stem, float(width_cm))
        w, h = Image.open(img).size
        wu = round(float(width_cm) * 10 * MM)
        hu = round(wu * h / w)
        item = doc.media.add_image(img.read_bytes(), "png")
        p = self.p(P_FIG)
        p.add_picture(item, width=wu, height=hu, treat_as_char=True)
        runs(self.p(P_CAPT), cap, CAP, CAP)


def render(cell, lines, refs=False):
    w = CellWriter(cell)
    pending = None
    i = 0
    while i < len(lines):
        ln = lines[i].rstrip()
        s = ln.strip()
        if not s or s == "---":
            i += 1
            continue
        if s.startswith("@@SUB "):
            w.text(s[6:], P_SUB, SUB, SUB)
        elif s.startswith("|"):
            block = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                block.append(lines[i])
                i += 1
            w.table(block, caption=pending)
            pending = None
            continue
        elif s.startswith("!["):
            m = re.match(r"!\[(.*?)\]\((.*?)\)\{width=([\d.]+)cm\}", s)
            w.figure(m.group(1), m.group(2), m.group(3))
        elif s.startswith("〈표"):
            pending = s
        elif s.startswith("□ "):
            w.text(s, P_L1, BOLD, BOLD)
        elif s.startswith("○ "):
            w.text(s, P_L2)
        elif s.startswith("- ") and ln.startswith("  "):
            w.text(s, P_L3)
        elif s.startswith("※ "):
            w.text(s, P_NOTE, SMALL, SMALLB)
        elif re.match(r"^\d+\. ", s):
            w.text(s, P_NUM)
        elif s.startswith("- "):
            if refs:
                w.text("· " + s[2:], P_REF, SMALL, SMALLB)
            else:
                w.text("· " + s[2:], P_DASH)
        else:
            w.text(s)
        i += 1


# ---------- 4) summary box
summary = body_of("기획 요약서", 1)
sw = CellWriter(summary_tbl.cell(0, 0))
for ln in summary:
    s = ln.strip()
    if not s or s == "---":
        continue
    m = re.match(r"^\*\*(\d\. [^*]+)\*\*$", s)
    if m:
        sw.text(m.group(1), P_SUMH, BOLD, BOLD)
    elif s.startswith("- "):
        sw.text("· " + s[2:], P_DASH)
    else:
        sw.text(s)

# ---------- 5) detail table rows
TITLE_ROW, BODY_ROW = 1, 2  # the form's gray sub-title row and its content row


def split_section(head_row, prefix):
    """Replace the single content row under *head_row* with gray sub-title + content rows per H3."""
    intro, kids = children(prefix)
    content = head_row + 1
    detail_tbl.delete_rows(content)
    at = content
    if any(x.strip() for x in intro):
        detail_tbl.copy_rows(BODY_ROW, to=at)
        render(detail_tbl.cell(at, 0), intro)
        at += 1
    for title, body in kids:
        detail_tbl.copy_rows((TITLE_ROW, BODY_ROW), to=at)
        detail_tbl.cell(at, 0).paragraphs[0].set_text_preserving_runs(title)
        render(detail_tbl.cell(at + 1, 0), body, refs=title.startswith("참고문헌"))
        at += 2


# bottom-up so earlier row numbers stay valid
split_section(16, "5.")
render(detail_tbl.cell(15, 0), subtree("4."))
split_section(12, "3.")
for r, lines in {2: body_of("1-1.", 3), 4: body_of("1-2.", 3), 6: body_of("1-3.", 3),
                 9: body_of("2-1.", 3), 11: body_of("2-2.", 3)}.items():
    render(detail_tbl.cell(r, 0), lines)
# form heading typo: "3 활용사례의 구체성" lacks the period (row 0 is auto-numbered by the form)
detail_tbl.cell(12, 0).paragraphs[0].set_text_preserving_runs("3. 활용사례의 구체성")

# page numbers: "- n -" centred in the footer
try:
    doc.page.set_page_number(prefix="- ", suffix=" -", alignment="CENTER")
except Exception as e:  # keep the document even if the footer API is unavailable
    print("page number skipped:", e)

doc.save(str(out_path))
print("saved", out_path)
