"""Corrections of the official КТП/КТЖ found by review. Each one becomes a deviation
the teacher can see (and reject) in «Отличия от КТП». Add new fixes to TEXT_FIXES."""
from __future__ import annotations

import re

# (grade or None for all, lang, field, find regex, replace, reason)
TEXT_FIXES = [
    (10, "ru", "objective", r"на языке Python применяя их вки для", "на языке Python, применяя их для",
     "Склеенный текст цели (обрывок «сортиро…вки» попал внутрь другой цели)"),
    (2, "ru", "topic", r"^Запись, воспроизведение звука и редактирование звука$", "Запись, воспроизведение и редактирование звука",
     "Повтор слова «звука»"),
    (6, "ru", "objective", r"\(/n\)", r"(\\n)", "Опечатка: перенос строки записывается как \\n"),
    (5, "kz", "topic", r"\(ите if\)", "(if)", "Опечатка в КТЖ"),
    (6, "kz", "topic", r"кескіндерге түрлендіру", "кескіндерді түрлендіру", "Грамматика: «кескіндерді түрлендіру»"),
]


def apply_fixes(grade: dict, dev) -> None:
    """grade: one grade dict from ktp_xls; dev(lesson, field, original, corrected, reason, kind)."""
    g = grade["grade"]
    prev = None
    for q in sorted(grade["quarters"], key=int):
        for lesson in grade["quarters"][q]:
            # text fixes
            for fg, lang, field, pat, rep, reason in TEXT_FIXES:
                if fg not in (None, g):
                    continue
                targets = [("topic", lesson["topic"])] if field == "topic" else                     [(f"objective[{o['code']}]", o["text"]) for o in lesson["objectives"]]
                for name, t in targets:
                    new = re.sub(pat, rep, t[lang])
                    if new != t[lang]:
                        dev(lesson, f"{name}.{lang}", t[lang], new, reason)
                        t[lang] = new
            # 3. СОЧ row copied into KZ without translation
            if lesson["assessment"] and lesson["assessment"]["kind"] == "soch" and re.match(r"^СОЧ", lesson["topic"]["kz"]):
                new = f"{lesson['quarter']}-тоқсан бойынша ТЖБ"
                dev(lesson, "topic.kz", lesson["topic"]["kz"], new, "В КТЖ нет строки ТЖБ — добавлен перевод")
                lesson["topic"]["kz"] = new
            # 4. section name that breaks a run of the same section (KZ copy-paste slip)
            if prev and lesson["section"]["ru"] == prev["section"]["ru"] and lesson["section"]["kz"] != prev["section"]["kz"]:
                dev(lesson, "section.kz", lesson["section"]["kz"], prev["section"]["kz"],
                    "Раздел KZ не совпадает с соседними уроками того же раздела (в RU раздел тот же)")
                lesson["section"]["kz"] = prev["section"]["kz"]
            prev = lesson
