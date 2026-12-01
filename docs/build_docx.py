r"""기획서_초안.md → 제출본 md → docx (pandoc + 맑은 고딕·표 테두리·여백 2cm)
사용: python docs/build_docx.py
출력: docs/제출/OLFLOW_기획서.docx, docs/제출/기획서_제출본.md
"""
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
D = ROOT / "docs"
OUT = D / "제출"
OUT.mkdir(exist_ok=True)
LIST_RE = re.compile(r"^(\s*[-*] |\d+\. )")

src = (D / "기획서_초안.md").read_text(encoding="utf-8")

# 1) 초안 표시·작성 메모·제출 직전 목록 제거
src = src.replace("# 2026년도 공공데이터 활용 경진대회 기획서 (초안)", "# 2026년도 공공데이터 활용 경진대회 기획서")
src = re.sub(r"^> 작성 메모.*?\n", "", src, flags=re.M)
src = src.split("## [제출 직전 일괄 제거·확인 목록]")[0].rstrip().rstrip("-").rstrip() + "\n"

# 2) 구현값과 맞추기
src = re.sub(r"−30\s*~\s*\+120분", "−30~+150분", src)

# 3) TBD 채우기 (배포 주소·저장소 제출 방식)
FILL = {
    "【TBD: 데모 URL】": "https://olflow.vercel.app",
    "【TBD: 저장소 URL 또는 제출 방식】": "GitHub 비공개 저장소로 관리, 심사·운영기관 요청 시 열람 권한 제공",
}
for k, v in FILL.items():
    src = src.replace(k, v)
src = src.replace("니다입니다", "니다")  # 채운 문장 끝 '…입니다' 중복 방지

# 4) 그림 자리표시 → 이미지 + 캡션
CAP = {
    1: "〈그림 1〉 시연 화면(2025. 7. 11. 공연, 예정 종료 15분 후) — 안내 화면·모바일 화면·운영 화면이 같은 시점으로 연동",
    2: "〈그림 2〉 데이터 처리 흐름과 공연 당일 운영 흐름",
    3: "〈그림 3〉 2025년 7월 표본 외 검증 공연의 예측·실측 출차 곡선",
    4: "〈그림 4〉 시스템 구성도",
}
WID = {1: "8cm", 2: "10.5cm", 3: "11.5cm", 4: "9cm"}
src = re.sub(r"【그림 (\d)[^】]*】", lambda m: f"![{CAP[int(m.group(1))]}](figures/fig{m.group(1)}.png){{width={WID[int(m.group(1))]}}}", src)

# 5) 요약서는 1쪽: 상세 기획서 앞에서 쪽 나눔
PAGE_BREAK = '```{=openxml}\n<w:p><w:r><w:br w:type="page"/></w:r></w:p>\n```\n\n'
src = re.sub(r"\n-{3,}\s*\n+(?=# 상세 기획서)", "\n\n", src)  # 쪽 나눔 앞 구분선 제거(빈 쪽 방지)
src = src.replace("# 상세 기획서", PAGE_BREAK + "# 상세 기획서", 1)

# 5-1) 개조식 기호·표 제목 → 사용자 정의 문단 스타일(내어쓰기)
MARK = [(r"^□ ", "L1"), (r"^○ ", "L2"), (r"^\s+- ", "L3"), (r"^※ ", "LN"), (r"^〈표 \d+〉", "TCap")]


def mark(ln: str) -> str:
    for pat, st in MARK:
        if re.match(pat, ln):
            text = ln.strip()
            if st == "L3":
                text = "\\" + text  # '\-'로 목록 해석 방지
            return NL + '::: {custom-style="' + st + '"}' + NL + text + NL + ':::' + NL
    return ln


NL = chr(10)
src = NL.join(mark(ln) for ln in src.split(NL))

# 6) 목록 앞이 일반 문단이면 빈 줄 삽입(pandoc이 목록으로 인식하도록)
out = []
for ln in src.split("\n"):
    if LIST_RE.match(ln) and out and out[-1].strip() and not LIST_RE.match(out[-1]):
        out.append("")
    out.append(ln)
src = "\n".join(out)


# 7) 표 열 너비: 구분선 대시 수를 열 내용 길이에 비례하게(pandoc 상대 너비)
def widen(block: str) -> str:
    rows = block.rstrip("\n").split("\n")
    if len(rows) < 2 or not re.match(r"^\|[-: |]+\|\s*$", rows[1]):
        return block
    cells = [[c.strip() for c in r.strip().strip("|").split("|")] for r in rows]
    n = len(cells[0])
    body = [c for i, c in enumerate(cells) if i != 1 and len(c) == n]
    lens = [max(len(r[j]) for r in body) ** 0.6 for j in range(n)]  # 짧은 열이 줄바꿈되지 않도록 완만하게
    tot = sum(lens) or 1
    rows[1] = "|" + "|".join("-" * max(10, round(80 * x / tot)) for x in lens) + "|"
    return "\n".join(rows) + "\n"


src = re.sub(r"(?:^\|.*\|[ \t]*\n)+", lambda m: widen(m.group(0)), src, flags=re.M)

left = re.findall(r"【[^】]*】", src)
(OUT / "기획서_제출본.md").write_text(src, encoding="utf-8")

# 8) 참조 문서: 맑은 고딕, 본문 10.5pt, 표 테두리, 간격 축소
ref = OUT / "_ref.docx"
subprocess.run(["pandoc", "-o", str(ref), "--print-default-data-file", "reference.docx"], check=True)
BORDER = ('<w:tblBorders>' + "".join(
    f'<w:{e} w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/>' for e in ("top", "left", "bottom", "right", "insideH", "insideV"))
    + '</w:tblBorders>')
SPACING = [("BodyText", 0, 80), ("FirstParagraph", 0, 80), ("Compact", 20, 20), ("Heading1", 200, 80),
           ("Heading2", 160, 60), ("Heading3", 120, 40), ("ImageCaption", 0, 120), ("Title", 0, 120)]


def patch_zip(path: Path, fn):
    tmp = path.with_suffix(".tmp")
    with zipfile.ZipFile(path) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            zout.writestr(item, fn(item.filename, zin.read(item.filename)))
    shutil.move(tmp, path)


def patch_ref(name, data):
    if name != "word/styles.xml":
        return data
    s = data.decode("utf-8")
    s = re.sub(r"<w:rFonts [^>]*/>", '<w:rFonts w:ascii="Malgun Gothic" w:hAnsi="Malgun Gothic" w:eastAsia="Malgun Gothic" w:cs="Malgun Gothic"/>', s)
    s = re.sub(r"(<w:docDefaults>.*?<w:rPrDefault><w:rPr>)", r'\1<w:sz w:val="21"/><w:szCs w:val="21"/>', s, count=1, flags=re.S)
    s = s.replace('w:val="4F81BD"', 'w:val="1E3A8A"').replace('w:val="345A8A"', 'w:val="1E3A8A"')
    s = re.sub(r'(<w:style w:type="table"[^>]*w:styleId="Table"[^>]*>(?:(?!</w:style>).)*?<w:tblPr>)', lambda m: m.group(1) + BORDER, s, count=1, flags=re.S)
    for sid, b, a in SPACING:
        s = re.sub(r'(<w:style [^>]*w:styleId="%s"[^>]*>(?:(?!</w:style>).)*?)<w:spacing [^>]*/>' % sid,
                   lambda m: m.group(1) + f'<w:spacing w:before="{b}" w:after="{a}"/>', s, count=1, flags=re.S)
    s = s.replace("</w:styles>", CUSTOM + "</w:styles>")
    return s.encode("utf-8")


def pstyle(sid, ppr, rpr=""):
    return (f'<w:style w:type="paragraph" w:customStyle="1" w:styleId="{sid}"><w:name w:val="{sid}"/>'
            f'<w:basedOn w:val="BodyText"/><w:qFormat/><w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>')


CUSTOM = "".join([
    pstyle("L1", '<w:keepNext/><w:spacing w:before="80" w:after="20"/><w:ind w:left="260" w:hanging="260"/>', "<w:b/>"),
    pstyle("L2", '<w:spacing w:before="0" w:after="20"/><w:ind w:left="480" w:hanging="280"/>'),
    pstyle("L3", '<w:spacing w:before="0" w:after="10"/><w:ind w:left="700" w:hanging="200"/>'),
    pstyle("LN", '<w:spacing w:before="0" w:after="30"/><w:ind w:left="480" w:hanging="280"/>', '<w:sz w:val="19"/><w:szCs w:val="19"/>'),
    pstyle("TCap", '<w:keepNext/><w:jc w:val="center"/><w:spacing w:before="120" w:after="40"/>', "<w:b/>"),
])


patch_zip(ref, patch_ref)

# 9) 변환 + 결과 문서 여백 2cm·A4
docx = OUT / "OLFLOW_기획서.docx"
subprocess.run(["pandoc", str(OUT / "기획서_제출본.md"), "-o", str(docx), "--reference-doc", str(ref), "--resource-path", str(D)], check=True)
ref.unlink()
MAR = '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>'
PGSZ = '<w:pgSz w:w="11906" w:h="16838"/>'


def patch_out(name, data):
    if name != "word/document.xml":
        return data
    d = data.decode("utf-8")
    # 요약서가 1쪽을 꽉 채우면 별도 쪽 나눔 문단이 빈 쪽을 만들므로, '상세 기획서' 제목에 '앞에서 쪽 나눔'을 지정
    d = re.sub(r'<w:p><w:r><w:br w:type="page"/></w:r></w:p>(\s*(?:<w:bookmark(?:Start|End)[^>]*/>\s*)*)<w:p><w:pPr><w:pStyle w:val="Heading1" />',
               r'\1<w:p><w:pPr><w:pStyle w:val="Heading1" /><w:pageBreakBefore/>', d, count=1)
    # 표 행이 쪽 경계에서 잘리지 않도록
    d = d.replace("<w:trPr>", "<w:trPr><w:cantSplit/>")
    d = re.sub(r"<w:tr>(?!<w:trPr>)", "<w:tr><w:trPr><w:cantSplit/></w:trPr>", d)
    # 표 머리글 행은 다음 행과 함께(제목·머리글만 쪽 끝에 남지 않도록)
    d = re.sub(r"<w:tr>(?:(?!</w:tr>).)*?<w:tblHeader[^>]*/>(?:(?!</w:tr>).)*?</w:tr>",
               lambda m: m.group(0).replace("<w:pPr>", "<w:pPr><w:keepNext/>"), d, flags=re.S)
    d = re.sub(r"<w:pgSz [^>]*/>", "", d)
    d = re.sub(r"<w:pgMar [^>]*/>", "", d)
    if "<w:sectPr" in d:
        d = re.sub(r"(<w:sectPr[^>]*>)", lambda m: m.group(1) + PGSZ + MAR, d, count=1)
    else:
        d = d.replace("</w:body>", "<w:sectPr>" + PGSZ + MAR + "</w:sectPr></w:body>")
    return d.encode("utf-8")


patch_zip(docx, patch_out)
print("ok", docx, "| 남은 【】 자리표시:", left)
