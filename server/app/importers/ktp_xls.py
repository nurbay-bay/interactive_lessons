"""Import of the official КТП (RU) + КТЖ (KZ) Excel files into a course map.

Output per grade:
  {"grade": 5, "quarters": {"1": [lesson, ...], ...}}
  lesson = {"n", "quarter", "section": {ru,kz}, "topic": {ru,kz}, "objectives": [{code, text:{ru,kz}}],
            "hours", "assessment": None | {"kind": "sor"|"soch", "n": int}}
Every automatic correction is recorded as a deviation (shown to the teacher as «Отличия от КТП»):
  {"id", "grade", "quarter", "n", "field", "original", "corrected", "reason", "kind": fix|decision|note, "accepted"}
"""
from __future__ import annotations

import difflib
import re
import sys
from pathlib import Path

import xlrd

from .ktp_fixes import apply_fixes

CODE_RE = re.compile(r"(\d{1,2}\.\d{1,2}\.\d{1,2}\.\d{1,2})")
QUARTER_RE = re.compile(r"^\s*(\d)\s*(четверть|тоқсан|четв)", re.I)
SOR_RE = re.compile(r"[.\s]*(СОР|БЖБ|Промежуточное оценивание|Аралық бағалау)\s*№?\s*(\d+)\.?", re.I)
SOCH_RE = re.compile(r"(СОЧ|ТЖБ)", re.I)
LATIN_C = str.maketrans({"C": "С", "O": "О"})  # Latin letters in «CОР» etc.


def _clean(v) -> str:
    if isinstance(v, float):
        v = str(int(v)) if v.is_integer() else str(v)
    s = str(v).replace("\xa0", " ")
    s = re.sub(r"\s*\n\s*", " ", s)
    return re.sub(r"\s{2,}", " ", s).strip()


def _sheet_for_grade(book: xlrd.book.Book, grade: int, lang: str) -> xlrd.sheet.Sheet | None:
    """Current-year sheet of a grade: RU «5 классы», «8 класс+»; KZ «5 сынып», «2 сынып ». Old KZ sheets use «класс»."""
    word = "класс" if lang == "ru" else "сынып"
    for sh in book.sheets():
        name = sh.name.strip().lower().replace("_", " ")
        m = re.match(rf"^(\d+)\s*{word}", name)
        if m and int(m.group(1)) == grade and not re.search(r"ооп|\(|робот|мобил", name):
            return sh
    return None


def _columns(sh) -> tuple[int, dict[str, int]]:
    for r in range(min(sh.nrows, 15)):
        row = [_clean(sh.cell_value(r, c)).lower() for c in range(sh.ncols)]
        if any(x.startswith("№") for x in row):
            cols = {}
            for c, x in enumerate(row):
                if x.startswith("№"):
                    cols.setdefault("n", c)
                elif "раздел" in x or "бөлім" in x:
                    cols.setdefault("section", c)
                elif "тем" in x or "тақырыб" in x:
                    cols.setdefault("topic", c)
                elif "цел" in x or "мақсат" in x:
                    cols.setdefault("objectives", c)
                elif "час" in x or "сағат" in x:
                    cols.setdefault("hours", c)
            return r, cols
    raise ValueError(f"header not found in sheet {sh.name}")


def parse_objectives(text: str) -> list[dict]:
    parts = CODE_RE.split(text)
    out = []
    for i in range(1, len(parts), 2):
        body = parts[i + 1].strip(" ;,.\t")
        out.append({"code": parts[i], "text": body})
    return out


def read_sheet(sh) -> list[dict]:
    header, cols = _columns(sh)
    rows, quarter, section = [], None, ""
    seen_quarters = set()
    for r in range(header + 1, sh.nrows):
        cell = lambda key: _clean(sh.cell_value(r, cols[key])) if key in cols else ""  # noqa: E731
        first = _clean(sh.cell_value(r, 0))
        m = QUARTER_RE.match(first) or QUARTER_RE.match(cell("section")) or QUARTER_RE.match(cell("topic"))
        if m and not cell("objectives"):
            q = int(m.group(1))
            if q in seen_quarters:
                rows.append({"_dup_quarter": q})
            seen_quarters.add(q)
            quarter = q
            continue
        topic = cell("topic")
        if not topic or quarter is None or topic.lower().startswith(("итого", "барлығы")):
            continue
        if cell("section"):
            section = cell("section")
        hours_raw = cell("hours")
        rows.append({
            "n_raw": cell("n"),
            "quarter": quarter,
            "section": section,
            "topic_raw": topic,
            "objectives_raw": cell("objectives"),
            "hours_raw": hours_raw,
        })
    return rows


def _split_assessment(topic: str) -> tuple[str, dict | None]:
    t = topic.translate(LATIN_C)
    m = SOR_RE.search(t)
    if m:
        return (t[: m.start()] + t[m.end():]).strip(" .,"), {"kind": "sor", "n": int(m.group(2))}
    if SOCH_RE.search(t) and len(t) < 60:
        return t.strip(" ."), {"kind": "soch", "n": 1}
    return t.strip(" ."), None


def _row_key(row: dict) -> str:
    """Alignment key: СОЧ rows match each other; otherwise the set of objective codes."""
    _, ass = _split_assessment(row["topic_raw"])
    if ass and ass["kind"] == "soch":
        return "SOCH"
    codes = sorted({o["code"] for o in parse_objectives(row["objectives_raw"])})
    return ",".join(codes) or "?"


def align(rq: list[dict], kq: list[dict]) -> list[tuple[dict | None, dict | None]]:
    """Pair RU and KZ rows of one quarter like a diff: equal keys pair up; inside changed
    regions rows pair by order; leftovers stay single (lesson present in one file only).
    With equal counts the files list the same lessons, so plain order is the safest pairing."""
    if len(rq) == len(kq):
        return list(zip(rq, kq))
    sm = difflib.SequenceMatcher(a=[_row_key(x) for x in rq], b=[_row_key(x) for x in kq], autojunk=False)
    out: list[tuple[dict | None, dict | None]] = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            out += list(zip(rq[i1:i2], kq[j1:j2]))
            continue
        a, b = rq[i1:i2], kq[j1:j2]
        # a single СОЧ row on one side is an extra row, not a mismatch to pair
        a_soch = [x for x in a if _row_key(x) == "SOCH"]
        b_soch = [x for x in b if _row_key(x) == "SOCH"]
        if bool(a_soch) != bool(b_soch):
            a_rest = [x for x in a if x not in a_soch]
            b_rest = [x for x in b if x not in b_soch]
            pairs = list(zip(a_rest, b_rest)) + [(x, None) for x in a_rest[len(b_rest):]] + [(None, x) for x in b_rest[len(a_rest):]]
            # keep the original position of the СОЧ row
            for x in a_soch + b_soch:
                idx = (a.index(x) if x in a else b.index(x))
                pairs.insert(min(idx, len(pairs)), (x, None) if x in a else (None, x))
            out += pairs
            continue
        out += list(zip(a, b)) + [(x, None) for x in a[len(b):]] + [(None, x) for x in b[len(a):]]
    return out


class Builder:
    def __init__(self, grade: int):
        self.grade = grade
        self.deviations: list[dict] = []

    def dev(self, lesson: dict | None, field: str, original, corrected, reason: str, kind: str = "fix", **extra):
        self.deviations.append({**extra,
            "id": f"g{self.grade}-{len(self.deviations) + 1}",
            "grade": self.grade,
            "quarter": lesson["quarter"] if lesson else None,
            "n": lesson["n"] if lesson else None,
            "field": field,
            "original": original,
            "corrected": corrected,
            "reason": reason,
            "kind": kind,
            "accepted": True,  # the teacher may reject later in «Отличия от КТП»
        })

    def build(self, ru_rows: list[dict], kz_rows: list[dict]) -> dict:
        for lang, rows in (("ru", ru_rows), ("kz", kz_rows)):
            for x in rows:
                if "_dup_quarter" in x:
                    self.dev(None, "quarter_header", f"{x['_dup_quarter']} четверть ×2", None,
                             f"[{lang.upper()}] строка «{x['_dup_quarter']} четверть» повторяется — лишняя строка пропущена", "note")
        ru = [x for x in ru_rows if "_dup_quarter" not in x]
        kz = [x for x in kz_rows if "_dup_quarter" not in x]
        quarters: dict[str, list[dict]] = {}
        n = 0
        for q in sorted({x["quarter"] for x in ru} | {x["quarter"] for x in kz}):
            rq = [x for x in ru if x["quarter"] == q]
            kq = [x for x in kz if x["quarter"] == q]
            if len(rq) != len(kq):
                self.dev({"quarter": q, "n": None}, "count", f"RU {len(rq)} / KZ {len(kq)}", None,
                         f"В {q} четверти разное число уроков в RU и KZ — сопоставлены по порядку, проверьте хвост четверти", "decision")
            lessons = []
            for r, k in align(rq, kq):
                n += 1
                lessons.append(self._lesson(n, q, r, k))
            quarters[str(q)] = lessons
        return {"grade": self.grade, "quarters": quarters}

    def _lesson(self, n: int, q: int, r: dict | None, k: dict | None) -> dict:
        base = r or k
        topic_ru, ass_ru = _split_assessment(r["topic_raw"]) if r else ("", None)
        topic_kz, ass_kz = _split_assessment(k["topic_raw"]) if k else ("", None)
        lesson = {
            "n": n, "quarter": q,
            "section": {"ru": r["section"] if r else "", "kz": k["section"] if k else ""},
            "topic": {"ru": topic_ru or topic_kz, "kz": topic_kz or topic_ru},
            "objectives": [], "hours": 1, "assessment": ass_ru or ass_kz,
        }
        for lang, row in (("ru", r), ("kz", k)):
            if row is None:
                self.dev(lesson, f"missing.{lang}", None, None,
                         f"Урока нет в {lang.upper()}-файле — текст взят из другого языка. Если урок лишний, отклоните — он будет удалён",
                         "decision")
                continue
            raw_n = row["n_raw"]
            if raw_n and raw_n.split(".")[0] != str(n):
                self.dev(lesson, f"n.{lang}", raw_n, n, f"[{lang.upper()}] номер урока {raw_n} → {n} (сквозная нумерация)")
            if not raw_n:
                self.dev(lesson, f"n.{lang}", "", n, f"[{lang.upper()}] у урока не было номера")
        hours = (r or k)["hours_raw"]
        try:
            lesson["hours"] = int(float(hours))
        except ValueError:
            self.dev(lesson, "hours", hours, 1, "Не указано количество часов — поставлен 1 час")
        # objectives: codes from RU, texts paired by code
        obj_ru = parse_objectives(r["objectives_raw"]) if r else []
        obj_kz = parse_objectives(k["objectives_raw"]) if k else []
        codes_ru, codes_kz = [o["code"] for o in obj_ru], [o["code"] for o in obj_kz]
        # glued text («сортиро» + «вки») splits into a fake RU code with a short fragment;
        # it is fake only if without it the RU and KZ codes match exactly
        extra = [o for o in obj_ru if o["code"] not in codes_kz]
        if r and k and extra and sorted(set(codes_ru) - {o["code"] for o in extra}) == sorted(codes_kz) \
                and all(len(o["text"]) < 40 for o in extra):
            for o in extra:
                obj_ru.remove(o)
                self.dev(lesson, "objectives.code", f"{o['code']} «{o['text']}»", None,
                         f"[RU] ложный код {o['code']}: обрывок склеенного текста другой цели — убран")
            codes_ru = [o["code"] for o in obj_ru]
        if r and k and sorted(codes_ru) != sorted(codes_kz):
            ru_by_code = {o["code"]: o["text"] for o in obj_ru}
            alt = [{"code": o["code"], "text": {"ru": ru_by_code.get(o["code"], ""), "kz": o["text"]}} for o in obj_kz]
            self.dev(lesson, "objectives.code", f"RU {', '.join(codes_ru)} / KZ {', '.join(codes_kz)}",
                     ", ".join(codes_ru), "Коды ЦО в RU и KZ не совпадают — оставлены коды RU; проверьте по программе",
                     "decision", alt=alt)
        kz_by_code = {o["code"]: o["text"] for o in obj_kz}
        main = obj_ru or obj_kz
        for o in main:
            text_ru = o["text"] if obj_ru else ""
            text_kz = kz_by_code.get(o["code"], "" if obj_ru else o["text"])
            glued = CODE_RE.search(text_ru)
            lesson["objectives"].append({"code": o["code"], "text": {"ru": text_ru, "kz": text_kz}})
            if glued:
                self.dev(lesson, "objectives.text", text_ru, None,
                         f"[RU] текст цели {o['code']} склеен с другим кодом ({glued.group(1)}) — нужен ручной разбор", "decision")
        if ass_ru and ass_kz and ass_ru != ass_kz:
            self.dev(lesson, "assessment", f"RU {ass_ru} / KZ {ass_kz}", ass_ru, "Оценивание в RU и KZ отмечено по-разному", "decision")
        lesson["section"]["ru"] = lesson["section"]["ru"] or lesson["section"]["kz"]
        lesson["section"]["kz"] = lesson["section"]["kz"] or lesson["section"]["ru"]
        del base
        return lesson


def import_files(ru_path: Path, kz_path: Path) -> dict:
    ru_book, kz_book = xlrd.open_workbook(str(ru_path)), xlrd.open_workbook(str(kz_path))
    grades, deviations = [], []
    for g in range(1, 12):
        ru_sh, kz_sh = _sheet_for_grade(ru_book, g, "ru"), _sheet_for_grade(kz_book, g, "kz")
        b = Builder(g)
        if not ru_sh and not kz_sh:
            continue
        grade = b.build(read_sheet(ru_sh) if ru_sh else [], read_sheet(kz_sh) if kz_sh else [])
        apply_fixes(grade, b.dev)
        grade["sheets"] = {"ru": ru_sh.name if ru_sh else None, "kz": kz_sh.name if kz_sh else None}
        grades.append(grade)
        deviations += b.deviations
    return {"grades": grades, "deviations": deviations}


if __name__ == "__main__":
    import json

    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[3]
    ru = next(root.glob("КТП*.xls"))
    kz = next(root.glob("КТЖ*.xls"))
    data = import_files(ru, kz)
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    text = json.dumps(data, ensure_ascii=False, indent=1)
    if out:
        out.write_text(text, encoding="utf-8")
    for g in data["grades"]:
        counts = {q: len(v) for q, v in g["quarters"].items()}
        devs = [d for d in data["deviations"] if d["grade"] == g["grade"]]
        print(g["grade"], g["sheets"], counts, "deviations:", len(devs))
