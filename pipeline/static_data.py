"""정적 데이터: FAQ 정제, 잔디시설 → data/processed/*.json
원본 FAQ는 마침표가 모두 빠져 있음(URL·소수점 포함). 규칙 기반으로 복원하고 복원 불확실 항목은 플래그.
"""
import json, re
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "processed"
OUT.mkdir(parents=True, exist_ok=True)

FIXES = [
    (r"https?://wwwksponcoorkr/vr/misapark/tourhtml", "https://www.ksponco.or.kr/vr/misapark/tour.html"),
    (r"(https?://)?wwwksponcoorkr", "https://www.ksponco.or.kr"),
    (r"275℃", "27.5℃"), (r"285℃", "28.5℃"),
    (r"61 ~ 1031", "6.1 ~ 10.31"),
    (r"024101119", "02-410-1119"),
    (r"&gt;", ">"), (r"&lt;", "<"), (r"&amp;", "&"),
]


def restore(text: str) -> str:
    t = str(text)
    for a, b in FIXES:
        t = re.sub(a, b, t)
    # URL을 보호한 뒤 문장 끝 복원
    urls = []
    t = re.sub(r"https?://[^\s)]+", lambda m: urls.append(m.group(0)) or f"\x00{len(urls) - 1}\x00", t)
    t = re.sub(r"(니다|세요|십시오)(?=\s|[가-힣A-Za-z0-9(□○·]|$)", r"\1.", t)
    t = re.sub(r"\.(?=[가-힣A-Za-z(□○·])", ". ", t)
    t = re.sub(r"\x00(\d+)\x00", lambda m: urls[int(m.group(1))], t)
    t = re.sub(r"[ \t]{2,}", " ", t).strip()
    return t


faq = pd.read_csv(RAW / "한국체육산업개발주식회사_자주 묻는 질문정보_20260819.csv", encoding="cp949")
items = []
for _, r in faq.iterrows():
    a = restore(r["내용"])
    items.append({
        "id": f"faq-{r['일련번호']}",
        "category": str(r["카테고리"]).strip(),
        "q": str(r["제목"]).strip(),
        "a": a,
        "incomplete": bool(re.search(r"표입니다\.?$|다음과 같습니다\.?$", a)),  # 원문 표가 빠진 항목
        "source": "한국체육산업개발(주) 자주 묻는 질문정보 (공공데이터포털)",
    })
(OUT / "faq.json").write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"faq: {len(items)}건, 표 누락 의심 {sum(i['incomplete'] for i in items)}건")

# 웹 컨시어지용(스키마: id, category, question, answer, registered). 미사경정공원·표 누락 항목은 제외
reg = dict(zip("faq-" + faq["일련번호"].astype(str), faq["등록일"].astype(str)))
web_items = [{"id": i["id"], "category": i["category"], "question": i["q"], "answer": i["a"], "registered": reg.get(i["id"], "")}
             for i in items if i["category"] != "미사경정공원" and "미사경정" not in i["q"] and not i["incomplete"]]
(ROOT / "web" / "data" / "faq.json").write_text(json.dumps(web_items, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"web faq: {len(web_items)}건")

lawn = pd.read_csv(RAW / "한국체육산업개발주식회사_잔디시설정보_20250512.csv", encoding="cp949")
spots = [{"name": r["장소"].strip(), "open": r["개방내용"].strip(), "url": r["링크"], "kind": "lawn",
          "source": "한국체육산업개발(주) 잔디시설정보"} for _, r in lawn.iterrows()]
(OUT / "lawn.json").write_text(json.dumps(spots, ensure_ascii=False, indent=1), encoding="utf-8")
print("lawn:", [s["name"] for s in spots])
