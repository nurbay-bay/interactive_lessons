"""Runs student code and lesson checks inside Pyodide (browser worker and the Node
checker on the server use this same file, so results are identical).

Entry points (called by the host with JSON strings):
  bilimall_run(code, inputs_json)        -> JSON {stdout, error, need_input, turtle}
  bilimall_check(code, checks_json)      -> JSON {results: [...], points, max}
"""
import builtins
import io
import json
import random
import re
import sys
import traceback

import turtle as _turtle


class NeedInput(Exception):
    """Raised when the program asks for more input than the host has given (interactive replay)."""


class _Stop(Exception):
    pass


def _exec(code, inputs, echo_prompts):
    """Execute code in a fresh namespace. Returns (namespace, stdout, error_text, need_input)."""
    _turtle.reset()
    random.seed(12345)  # replays after input() must give the same random numbers
    queue = list(inputs)
    out = io.StringIO()
    real_input, real_stdout = builtins.input, sys.stdout

    def fake_input(prompt=""):
        if echo_prompts and prompt:
            out.write(str(prompt))
        if not queue:
            raise NeedInput()
        value = queue.pop(0)
        if echo_prompts:
            out.write(value + "\n")
        return value

    ns = {"__name__": "__main__"}
    error, need = None, False
    builtins.input, sys.stdout = fake_input, out
    try:
        exec(compile(code, "main.py", "exec"), ns)
    except NeedInput:
        need = True
    except SystemExit:
        pass
    except BaseException as e:  # noqa: BLE001 — any student error is reported, not raised
        error = _format_error(e)
    finally:
        builtins.input, sys.stdout = real_input, real_stdout
    return ns, out.getvalue(), error, need


def _format_error(e):
    tb = traceback.extract_tb(e.__traceback__)
    line = next((f.lineno for f in reversed(tb) if f.filename == "main.py"), None)
    if isinstance(e, SyntaxError):
        line = e.lineno
    return {"type": type(e).__name__, "message": str(e), "line": line}


def bilimall_run(code, inputs_json="[]"):
    _, stdout, error, need = _exec(code, json.loads(inputs_json), echo_prompts=True)
    return json.dumps({"stdout": stdout, "error": error, "need_input": need, "turtle": list(_turtle.COMMANDS)})


# --- checks -------------------------------------------------------------------------------

def _norm(text):
    lines = [ln.rstrip() for ln in str(text).replace("\r\n", "\n").strip().split("\n")]
    return "\n".join(lines)


def _strip_comments(code):
    return "\n".join(re.sub(r"#.*$", "", ln) for ln in code.split("\n"))


def _check_one(code, chk):
    kind = chk.get("type")
    inputs = chk.get("input", "")
    inputs = inputs.split("\n") if isinstance(inputs, str) and inputs != "" else list(inputs or [])
    if kind == "code":
        src = _strip_comments(code)
        for pat in chk.get("must", []):
            if not re.search(pat, src):
                return False, {"reason": "must", "pattern": pat}
        for pat in chk.get("forbid", []):
            if re.search(pat, src):
                return False, {"reason": "forbid", "pattern": pat}
        return True, {}
    ns, stdout, error, need = _exec(code, inputs, echo_prompts=False)
    # call/assert/turtle checks may stop at input(): functions defined above it are still usable
    if need and kind == "io":
        return False, {"reason": "need_input"}
    if error:
        return False, {"reason": "error", "error": error}
    if kind == "io":
        want, got = _norm(chk.get("output", "")), _norm(stdout)
        match = chk.get("match", "exact")
        ok = (want == got) if match == "exact" else (want in got) if match == "contains" \
            else bool(re.search(chk.get("output", ""), stdout))
        return ok, {"expected": want, "got": got}
    if kind == "call":
        try:
            value = eval(chk["expr"], ns)
        except BaseException as e:  # noqa: BLE001
            return False, {"reason": "error", "error": _format_error(e)}
        expect = chk.get("expect")
        ok = value == expect or (isinstance(value, float) and isinstance(expect, (int, float))
                                 and abs(value - expect) <= chk.get("tolerance", 1e-6))
        return ok, {"expected": repr(expect), "got": repr(value)}
    if kind == "assert":
        try:
            exec(chk["code"], ns)
            return True, {}
        except AssertionError as e:
            return False, {"reason": "assert", "message": str(e)}
        except BaseException as e:  # noqa: BLE001
            return False, {"reason": "error", "error": _format_error(e)}
    if kind == "turtle":
        lines = [c for c in _turtle.COMMANDS if c["op"] == "line"]
        colors = {c["color"] for c in lines} | {c["color"] for c in _turtle.COMMANDS if c["op"] == "fill"}
        fills = [c for c in _turtle.COMMANDS if c["op"] == "fill"]
        got = {"segments": len(lines), "colors": len(colors), "fills": len(fills)}
        ok = got["segments"] >= chk.get("min_segments", 0) and got["colors"] >= chk.get("min_colors", 0) \
            and got["fills"] >= chk.get("min_fills", 0)
        return ok, {"got": got}
    return False, {"reason": "unknown_check", "type": kind}


def bilimall_check(code, checks_json):
    checks = json.loads(checks_json)
    results, total, maximum = [], 0.0, 0.0
    for chk in checks:
        pts = float(chk.get("points", 1))
        ok, info = _check_one(code, chk)
        if chk.get("hidden"):
            info = {k: v for k, v in info.items() if k in ("reason", "error")}
        results.append({"ok": ok, "points": pts if ok else 0.0, "max": pts, "name": chk.get("name"), **info})
        total += pts if ok else 0.0
        maximum += pts
    return json.dumps({"results": results, "points": total, "max": maximum})
