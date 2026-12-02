"""Warm-up games (M5): quiz_race, true_false_race, odd_one_out, order_race, match_race, guess_picture, crossword.

Every game is a list of questions. A question is checked like a task of the same kind (grading.task_fraction),
so the correct answers stay on the server: students get the answer-free view built here (student_view.py uses it).
Order/match elements go under per-session keys like tasks; the crossword grid has positions and numbers, no letters.
Not graded: points are only for fun (and later for badges / XP)."""
import re
from typing import Any, Optional

from .grading import elem_key, shuffled, task_fraction

GAMES = ("quiz_race", "true_false_race", "odd_one_out", "order_race", "match_race", "guess_picture", "crossword")
TF_OPTIONS = ({"ru": "Верно", "kz": "Дұрыс"}, {"ru": "Неверно", "kz": "Бұрыс"})
ODD_TEXT = {"ru": "Что лишнее?", "kz": "Қайсысы артық?"}
ORDER_TEXT = {"ru": "Расставь по порядку", "kz": "Ретімен орналастыр"}
MATCH_TEXT = {"ru": "Соедини пары", "kz": "Жұптарды сәйкестендір"}
GUESS_TEXT = {"ru": "Что на картинке?", "kz": "Суретте не бар?"}
CROSS_TEXT = {"ru": "Разгадай кроссворд", "kz": "Сөзжұмбақты шеш"}
DEFAULT_SECONDS = {"quiz_race": 20, "true_false_race": 12, "odd_one_out": 20, "order_race": 40, "match_race": 45,
                   "guess_picture": 30, "crossword": 300}
LANGS = ("ru", "kz")


def _l10n(v: Any) -> dict:
    if isinstance(v, dict):
        return {"ru": str(v.get("ru", v.get("kz", ""))), "kz": str(v.get("kz", v.get("ru", "")))}
    return {"ru": str(v), "kz": str(v)}


def questions(item: dict) -> list[dict]:
    """The game as pseudo-tasks {id, type, text, …, seconds}: type single/multi/order/match/text/crossword."""
    t, p, iid = item.get("template"), item.get("params") or {}, item.get("id", "")
    base = int(p.get("seconds") or DEFAULT_SECONDS.get(t, 20))
    out: list[dict] = []

    def add(q: dict, src: dict) -> None:
        q["id"] = f"{iid}#{len(out)}"
        q["seconds"] = int(src.get("seconds") or base)
        if src.get("explain") or src.get("why"):
            q["explain"] = _l10n(src.get("explain") or src.get("why"))
        out.append(q)

    if t == "quiz_race":
        for x in p.get("questions") or []:
            correct = x.get("correct", 0)
            right = {int(c) for c in (correct if isinstance(correct, list) else [correct])}
            opts = [{"text": _l10n(o), "correct": i in right} for i, o in enumerate(x.get("options") or [])]
            add({"type": "multi" if len(right) > 1 else "single", "text": _l10n(x.get("text") or x.get("q")), "options": opts,
                 "image": x.get("image")}, x)
    elif t == "true_false_race":
        for x in p.get("statements") or []:
            ans = bool(x.get("answer"))
            add({"type": "single", "text": _l10n(x.get("text")),
                 "options": [{"text": TF_OPTIONS[0], "correct": ans}, {"text": TF_OPTIONS[1], "correct": not ans}]}, x)
    elif t == "odd_one_out":
        for x in p.get("rounds") or []:
            odd = int(x.get("odd", 0))
            add({"type": "single", "text": _l10n(x.get("text") or ODD_TEXT),
                 "options": [{"text": _l10n(o), "correct": i == odd} for i, o in enumerate(x.get("items") or [])]}, x)
    elif t == "order_race":
        for x in p.get("rounds") or []:
            add({"type": "order", "text": _l10n(x.get("text") or ORDER_TEXT), "items": [_l10n(o) for o in x.get("items") or []]}, x)
    elif t == "match_race":
        for x in p.get("rounds") or []:
            add({"type": "match", "text": _l10n(x.get("text") or MATCH_TEXT),
                 "pairs": [{"left": _l10n(pr.get("left")), "right": _l10n(pr.get("right"))} for pr in x.get("pairs") or []]}, x)
    elif t == "guess_picture":
        for x in p.get("rounds") or []:
            answers = x.get("answers") or x.get("answer") or []
            if isinstance(answers, dict):
                answers = [a for lang in LANGS for a in (answers.get(lang) or [])] if any(isinstance(v, list) for v in answers.values()) \
                    else [answers.get(lang) for lang in LANGS if answers.get(lang)]
            elif not isinstance(answers, list):
                answers = [answers]
            add({"type": "text", "text": _l10n(x.get("text") or GUESS_TEXT), "answers": [str(a) for a in answers],
                 "image": x.get("image"), "emoji": x.get("emoji"), "hint": _l10n(x["hint"]) if x.get("hint") else None}, x)
    elif t == "crossword":
        words = p.get("words") or []
        add({"type": "crossword", "text": _l10n(p.get("text") or CROSS_TEXT),
             "words": [{"answer": _l10n(w.get("answer")), "clue": _l10n(w.get("clue"))} for w in words]}, p)
    return out


# --- crossword layout ------------------------------------------------------------------------------


def clean_word(w: str) -> str:
    return re.sub(r"[^0-9A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]", "", w).upper().replace("Ё", "Е")


def crossword_layout(words: list[str]) -> list[dict]:
    """Places words on a grid: each next word crosses a placed one where letters match (no touching sides).
    Words that do not fit are put below, apart. Deterministic: the same lesson gives the same grid.
    Returns per word (in the given order): {row, col, dir: "across"|"down", len}."""
    order = sorted(range(len(words)), key=lambda i: (-len(words[i]), i))
    grid: dict[tuple[int, int], str] = {}
    dirs: dict[tuple[int, int], set] = {}  # which words go through a cell: a crossing must be across ⟂ down
    placed: dict[int, dict] = {}

    def cells(r: int, c: int, d: str, n: int):
        return [(r, c + k) if d == "across" else (r + k, c) for k in range(n)]

    def fits(w: str, r: int, c: int, d: str) -> bool:
        cs = cells(r, c, d, len(w))
        before = (r, c - 1) if d == "across" else (r - 1, c)
        after = cs[-1][0] + (d == "down"), cs[-1][1] + (d == "across")
        if before in grid or after in grid:
            return False
        crossings = 0
        for (rr, cc), ch in zip(cs, w):
            have = grid.get((rr, cc))
            if have is not None:
                if have != ch or d in dirs.get((rr, cc), set()):
                    return False
                crossings += 1
                continue
            side = [(rr - 1, cc), (rr + 1, cc)] if d == "across" else [(rr, cc - 1), (rr, cc + 1)]
            if any(s in grid for s in side):
                return False
        return crossings > 0

    for n, i in enumerate(order):
        w = words[i]
        spot: Optional[tuple[int, int, str]] = None
        if n == 0:
            spot = (0, 0, "across")
        else:
            for j in sorted(placed, key=lambda j: order.index(j)):
                pj = placed[j]
                d = "down" if pj["dir"] == "across" else "across"
                for a, ch in enumerate(words[j]):
                    pr, pc = cells(pj["row"], pj["col"], pj["dir"], pj["len"])[a]
                    for b, ch2 in enumerate(w):
                        if ch2 != ch:
                            continue
                        r, c = (pr - b, pc) if d == "down" else (pr, pc - b)
                        if fits(w, r, c, d):
                            spot = (r, c, d)
                            break
                    if spot:
                        break
                if spot:
                    break
        if not spot:  # no crossing: a separate row under everything
            bottom = max((r for r, _ in grid), default=-2) + 2
            left = min((c for _, c in grid), default=0)
            spot = (bottom, left, "across")
        r, c, d = spot
        for (rr, cc), ch in zip(cells(r, c, d, len(w)), w):
            grid[(rr, cc)] = ch
            dirs.setdefault((rr, cc), set()).add(d)
        placed[i] = {"row": r, "col": c, "dir": d, "len": len(w)}
    if not placed:
        return []
    r0 = min(p["row"] for p in placed.values())
    c0 = min(p["col"] for p in placed.values())
    return [{**placed[i], "row": placed[i]["row"] - r0, "col": placed[i]["col"] - c0} for i in range(len(words))]


def _numbered(layout: list[dict]) -> list[int]:
    """Clue numbers like in a newspaper: by position, top-left first; words starting in one cell share a number."""
    starts = sorted({(p["row"], p["col"]) for p in layout})
    num = {s: k + 1 for k, s in enumerate(starts)}
    return [num[(p["row"], p["col"])] for p in layout]


def crossword_view(q: dict) -> dict:
    """Per language: grid size and word slots with clues — no letters."""
    out = {}
    for lang in LANGS:
        words = [clean_word(w["answer"][lang]) for w in q["words"]]
        lay = crossword_layout(words)
        nums = _numbered(lay)
        out[lang] = {
            "rows": max((p["row"] + (p["len"] if p["dir"] == "down" else 1) for p in lay), default=0),
            "cols": max((p["col"] + (p["len"] if p["dir"] == "across" else 1) for p in lay), default=0),
            "words": [{**p, "n": nums[i], "clue": q["words"][i]["clue"][lang]} for i, p in enumerate(lay)],
        }
    return out


# --- what students see / how answers are checked ------------------------------------------------------


def student_question(q: dict, session_id: int) -> dict:
    out: dict = {"type": q["type"], "text": q["text"], "seconds": q["seconds"]}
    for k in ("image", "emoji", "hint"):
        if q.get(k):
            out[k] = q[k]
    if q["type"] in ("single", "multi"):
        out["options"] = [o["text"] for o in q["options"]]
        out["choose"] = sum(1 for o in q["options"] if o["correct"])
    elif q["type"] == "order":
        out["items"] = [{"key": elem_key(session_id, q["id"], "item", i), "text": q["items"][i]}
                        for i in shuffled(session_id, q["id"], "item", len(q["items"]))]
    elif q["type"] == "match":
        out["left"] = [pr["left"] for pr in q["pairs"]]
        out["right"] = [{"key": elem_key(session_id, q["id"], "right", i), "text": q["pairs"][i]["right"]}
                        for i in shuffled(session_id, q["id"], "right", len(q["pairs"]))]
    elif q["type"] == "crossword":
        out["grid"] = crossword_view(q)
    return out


def student_game(item: dict, session_id: int) -> dict:
    """params of a game as students get them: questions without answers."""
    p = item.get("params") or {}
    return {"questions": [student_question(q, session_id) for q in questions(item)],
            **({"goal": p["goal"]} if p.get("goal") else {})}


def check(q: dict, answer: Any, session_id: int) -> tuple[float, dict]:
    """Fraction 0..1 and what to show after the answer (the solution, per-word result for a crossword)."""
    if q["type"] == "crossword":
        a = answer if isinstance(answer, dict) else {}
        lang = a.get("lang") if a.get("lang") in LANGS else "ru"
        got = a.get("words") if isinstance(a.get("words"), dict) else {}
        ok = [clean_word(str(got.get(str(i), ""))) == clean_word(w["answer"][lang]) for i, w in enumerate(q["words"])]
        return (sum(ok) / len(ok) if ok else 0.0), {"words_ok": ok}
    return task_fraction(q, answer, session_id), solution(q)


def solution(q: dict) -> dict:
    out: dict = {"explain": q.get("explain")}
    if q["type"] in ("single", "multi"):
        out["correct"] = [i for i, o in enumerate(q["options"]) if o["correct"]]
    elif q["type"] == "order":
        out["correct"] = q["items"]
    elif q["type"] == "match":
        out["correct"] = q["pairs"]
    elif q["type"] == "text":
        out["correct"] = q["answers"][0] if q["answers"] else ""
    return out


def points(q: dict, fraction: float, elapsed: Optional[float]) -> int:
    """Up to 1000: half for being right, half for being quick (live games only). Crossword: 100 per word."""
    if q["type"] == "crossword":
        return round(fraction * len(q["words"])) * 100
    if fraction <= 0:
        return 0
    speed = 1.0 if elapsed is None else max(0.0, 1 - elapsed / max(1, q["seconds"]))
    return round(fraction * (500 + 500 * speed))
