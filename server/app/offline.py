"""Offline checking key (stage M4).

When the school Wi-Fi drops (or the teacher's server restarts), the student's browser keeps
checking answers itself. For that it needs the grading data, which must never be readable in
the open: the key is sent obfuscated (XOR with an xorshift32 keystream, see web/src/lesson/offline.ts).

This is NOT strong encryption: the browser must be able to decode it, so a determined student
with DevTools could. It keeps answers out of plain sight; the server re-checks every synced
answer with the real lesson, and only the server's points go to the journal.
"""
import base64
import hashlib
import hmac
import json
import secrets

from .grading import AUTO_TYPES, _norm, elem_key
from .student_view import reveal

_M = 0xFFFFFFFF


def keystream(seed: int, n: int) -> bytes:
    x = seed & _M or 1
    out = bytearray(n)
    for i in range(n):
        x ^= (x << 13) & _M
        x ^= x >> 17
        x ^= (x << 5) & _M
        out[i] = x & 0xFF
    return bytes(out)


def obfuscate(obj, seed: int | None = None) -> dict:
    seed = seed if seed is not None else secrets.randbits(32) or 1
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    data = bytes(a ^ b for a, b in zip(raw, keystream(seed, len(raw))))
    return {"v": 1, "s": seed, "d": base64.b64encode(data).decode("ascii")}


def deobfuscate(box: dict):
    data = base64.b64decode(box["d"])
    return json.loads(bytes(a ^ b for a, b in zip(data, keystream(int(box["s"]), len(data)))).decode("utf-8"))


def _grading(task: dict, session_id: int) -> dict:
    """Grading data in the student's answer format (opaque keys for shuffled elements)."""
    typ, tid = task["type"], task["id"]
    if typ in ("single", "multi"):
        return {"correct": [i for i, o in enumerate(task.get("options") or []) if o.get("correct")]}
    if typ == "truefalse":
        return {"correct": [s.get("answer") for s in task.get("statements") or []]}
    if typ == "order":
        return {"keys": [elem_key(session_id, tid, "item", i) for i in range(len(task.get("items") or []))]}
    if typ == "match":
        return {"right": [elem_key(session_id, tid, "right", i) for i in range(len(task.get("pairs") or []))]}
    if typ == "categorize":
        truth = [gi for gi, g in enumerate(task.get("groups") or []) for _ in g.get("items") or []]
        return {"items": {elem_key(session_id, tid, "item", k): g for k, g in enumerate(truth)}}
    if typ == "text":
        return {"answers": [_norm(a) for a in task.get("answers") or []]}
    if typ == "number":
        return {"answer": task.get("answer"), "tolerance": task.get("tolerance") or 0}
    return {}


def offline_key(lesson: dict, session_id: int) -> dict:
    """task_id -> grading data + what to reveal after the final check; tool tasks: all checks."""
    out: dict[str, dict] = {}
    for tid, task in (lesson.get("tasks") or {}).items():
        if task["type"] in AUTO_TYPES:
            out[tid] = {"g": _grading(task, session_id), "r": reveal(task)}
        elif task["type"] == "tool" and task.get("tool") in ("python", "excel", "html", "robot"):
            out[tid] = {"checks": task.get("checks") or []}
    return obfuscate(out)


# --- signed result files (offline lesson on a flash drive / at home, QR) --------------------------
# Every student gets a key derived from the session secret; the result file carries HMAC-SHA256 of its
# data with that key (web/src/lesson/sign.ts). It proves the file was made by the BilimAll player for this
# lesson and was not edited by hand. The answers in it are re-checked by the server anyway.

def new_secret() -> str:
    return secrets.token_hex(16)


def student_key(secret: str, student_id: int) -> str:
    return hmac.new(secret.encode(), f"student:{student_id}".encode(), hashlib.sha256).hexdigest()[:32]


def sign(key: str, data: str) -> str:
    return hmac.new(key.encode(), data.encode("utf-8"), hashlib.sha256).hexdigest()
