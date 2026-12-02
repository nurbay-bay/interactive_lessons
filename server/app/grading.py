"""Server-side scoring for online lessons; mirrors web/src/lesson/grading.ts.

Students never receive correct answers. Elements of order/match/categorize tasks
are sent shuffled under opaque per-session keys (see student_view.py), so the
student answer arrives as keys and is mapped back to original indices here.
"""
import hashlib
import math
import random
import re


def elem_key(session_id: int, task_id: str, kind: str, index: int) -> str:
    raw = f"bilimall:{session_id}:{task_id}:{kind}:{index}".encode()
    return hashlib.sha1(raw).hexdigest()[:10]


def shuffled(session_id: int, task_id: str, kind: str, n: int) -> list[int]:
    """Deterministic shuffle per session+task (same order on reload), never the identity for n>1."""
    order = list(range(n))
    rnd = random.Random(f"{session_id}:{task_id}:{kind}")
    for _ in range(5):
        rnd.shuffle(order)
        if n < 2 or order != list(range(n)):
            break
    return order


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", str(s).lower().replace("ё", "е")).strip()


def _key_to_index(session_id: int, task_id: str, kind: str, n: int) -> dict[str, int]:
    return {elem_key(session_id, task_id, kind, i): i for i in range(n)}


def task_fraction(task: dict, answer, session_id: int) -> float:
    """Fraction of correct elements 0..1 for auto-checked types."""
    if answer is None:
        return 0.0
    t, tid = task["type"], task["id"]
    try:
        if t == "single":
            opts = task.get("options") or []
            i = int(answer)
            return 1.0 if 0 <= i < len(opts) and opts[i].get("correct") else 0.0
        if t == "multi":
            opts = task.get("options") or []
            chosen = {int(x) for x in answer}
            right = sum(1 for o in opts if o.get("correct"))
            good = sum(1 for i, o in enumerate(opts) if i in chosen and o.get("correct"))
            bad = sum(1 for i, o in enumerate(opts) if i in chosen and not o.get("correct"))
            return max(0.0, (good - bad) / right) if right else 0.0
        if t == "truefalse":
            st = task.get("statements") or []
            return sum(1 for i, s in enumerate(st) if i < len(answer) and answer[i] is s.get("answer")) / len(st)
        if t == "order":
            n = len(task.get("items") or [])
            k2i = _key_to_index(session_id, tid, "item", n)
            idx = [k2i.get(k, -1) for k in answer]
            return sum(1 for pos, i in enumerate(idx) if i == pos) / n
        if t == "match":
            # answer: {left_index: right_key}
            n = len(task.get("pairs") or [])
            k2i = _key_to_index(session_id, tid, "right", n)
            return sum(1 for left, rk in answer.items() if k2i.get(rk) == int(left)) / n
        if t == "categorize":
            # answer: {item_key: group_index}; items flattened in file order
            truth = [gi for gi, g in enumerate(task.get("groups") or []) for _ in g.get("items") or []]
            k2i = _key_to_index(session_id, tid, "item", len(truth))
            ok = sum(1 for k, g in answer.items() if k in k2i and truth[k2i[k]] == int(g))
            return ok / len(truth)
        if t == "text":
            return 1.0 if any(_norm(a) == _norm(answer) for a in task.get("answers") or []) else 0.0
        if t == "number":
            return 1.0 if abs(float(answer) - float(task.get("answer"))) <= float(task.get("tolerance") or 0) else 0.0
    except (TypeError, ValueError, AttributeError, ZeroDivisionError):
        return 0.0
    return 0.0


AUTO_TYPES = {"single", "multi", "truefalse", "order", "match", "categorize", "text", "number"}
# checked by a machine (no teacher needed): auto types + tool tasks (Python etc.)
MACHINE_CHECKED = AUTO_TYPES | {"tool"}


def task_points(task: dict, answer, session_id: int) -> float:
    return round(task_fraction(task, answer, session_id) * task.get("points", 0) * 2) / 2


def journal_mark(points: float, max_points: float) -> int:
    if max_points <= 0 or points <= 0:
        return 0
    return min(10, max(1, math.floor(points / max_points * 10 + 0.5 + 1e-9)))


def level_of(points: float, max_points: float) -> str:
    p = points / max_points if max_points else 0
    return "high" if p >= 0.8 else "mid" if p >= 0.5 else "low"


def homework_tasks(lesson: dict) -> set[str]:
    """Online homework tasks: scored as homework (homework.py), never in the lesson's descriptors."""
    return set((lesson.get("homework") or {}).get("tasks") or [])


def descriptor_points(lesson: dict, task_scores: dict[str, float], checklist_marks: dict[str, list[bool]]) -> dict[str, float]:
    """Sum earned points per descriptor. checklist_marks: task_id -> per-item ticks by the teacher."""
    out: dict[str, float] = {d["id"]: 0.0 for d in lesson.get("descriptors", [])}
    hw = homework_tasks(lesson)
    for tid, task in lesson.get("tasks", {}).items():
        if not task.get("graded") or tid in hw:
            continue
        items = task.get("checklist") or task.get("rubric") or []
        if items and any(i.get("descriptor") for i in items):
            ticks = checklist_marks.get(tid) or []
            for i, item in enumerate(items):
                d = item.get("descriptor") or task.get("descriptor")
                if d in out and i < len(ticks) and ticks[i]:
                    out[d] += item.get("points", 0)
        elif task.get("descriptor") in out:
            out[task["descriptor"]] += task_scores.get(tid, 0.0)
    return out
