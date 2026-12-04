"""Builds the lesson as a student may see it: no correct answers, no teacher-only data."""
import copy

from .games import GAMES, student_game
from .grading import elem_key, shuffled

# fields that reveal answers or are teacher-only
_TASK_SECRET = ("answers", "answer", "tolerance", "explain", "solution")
_STAGE_TEACHER = ("teacher", "assessment")
# tool checks: fields shown for visible (example) checks / for every check.
# Excel never shows expected values: they are the answer. What-if scenarios of visible checks are examples.
_TOOL_PUBLIC = {
    "python": ("input", "output", "expr", "expect"),
    "excel": ("set",),
    "html": ("selector", "property", "value", "text", "min", "max", "attr"),
    "robot": ("field", "min", "max", "text", "within", "rotations"),
}
_TOOL_ALWAYS = {
    "excel": ("cell", "uses", "absolute", "chart", "range"),
    "html": ("selector", "property"),
    # the task itself: where to arrive, which blocks are required
    "robot": ("zone", "zones", "must", "forbid"),
}


def student_lesson(lesson: dict, session_id: int) -> dict:
    L = copy.deepcopy(lesson)
    for stage in L.get("stages", []):
        for f in _STAGE_TEACHER:
            stage.pop(f, None)
    L["printables"] = [p for p in L.get("printables", []) if p.get("kind") != "key"]
    L["tasks"] = {tid: student_task(t, session_id) for tid, t in L.get("tasks", {}).items()}
    for item in L.get("interactives", {}).values():
        if item.get("template") in GAMES:  # game params hold the answers: questions only (games.py)
            item["params"] = student_game(item, session_id)
    return L


def student_task(task: dict, session_id: int) -> dict:
    t = {k: v for k, v in task.items() if k not in _TASK_SECRET}
    tid, typ = task["id"], task["type"]
    if typ in ("single", "multi"):
        t["options"] = [{"text": o["text"]} for o in task.get("options", [])]
        t["choose"] = sum(1 for o in task.get("options", []) if o.get("correct")) if typ == "multi" else 1
    elif typ == "truefalse":
        t["statements"] = [{"text": s["text"]} for s in task.get("statements", [])]
    elif typ == "order":
        items = task.get("items", [])
        t["items"] = [{"key": elem_key(session_id, tid, "item", i), "text": items[i]}
                      for i in shuffled(session_id, tid, "item", len(items))]
    elif typ == "match":
        pairs = task.get("pairs", [])
        t["pairs"] = None
        t["left"] = [p["left"] for p in pairs]
        t["right"] = [{"key": elem_key(session_id, tid, "right", i), "text": pairs[i]["right"]}
                      for i in shuffled(session_id, tid, "right", len(pairs))]
    elif typ == "categorize":
        groups = task.get("groups", [])
        flat = [it for g in groups for it in g.get("items", [])]
        t["groups"] = [{"name": g["name"]} for g in groups]
        t["items"] = [{"key": elem_key(session_id, tid, "item", i), "text": flat[i]}
                      for i in shuffled(session_id, tid, "item", len(flat))]
    elif typ == "tool":
        # the student sees what is checked; example data only of non-hidden checks
        public = _TOOL_PUBLIC.get(task.get("tool"), ())
        always = _TOOL_ALWAYS.get(task.get("tool"), ())
        t["checks"] = [
            {"name": c.get("name"), "points": c.get("points", 1), "type": c.get("type"),
             **{k: c[k] for k in always if k in c},
             **({} if c.get("hidden") else {k: c[k] for k in public if k in c})}
            for c in task.get("checks", [])
        ]
    elif typ == "checklist":
        # the student sees what is assessed, but not the expected answers
        t["checklist"] = [{"text": c["text"], "points": c.get("points", 0)} for c in task.get("checklist", [])]
    return t


def reveal(task: dict) -> dict:
    """What the student sees after the (final) check: explanation + correct solution."""
    out: dict = {"explain": task.get("explain")}
    typ = task["type"]
    if typ in ("single", "multi"):
        out["correct"] = [i for i, o in enumerate(task.get("options", [])) if o.get("correct")]
    elif typ == "truefalse":
        out["correct"] = [s.get("answer") for s in task.get("statements", [])]
    elif typ == "order":
        out["correct"] = task.get("items", [])
    elif typ == "match":
        out["correct"] = task.get("pairs", [])
    elif typ == "categorize":
        out["correct"] = task.get("groups", [])
    elif typ == "text":
        out["correct"] = (task.get("answers") or [None])[0]
    elif typ == "number":
        out["correct"] = task.get("answer")
    return out
