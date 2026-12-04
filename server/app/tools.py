"""Server-side checking of tool tasks. Python: student code runs inside Pyodide
(WebAssembly) in a separate Node process — sandboxed from the teacher's PC and killed
on timeout. The checker script lives with the web tool: web/scripts/python-check.mjs.
Excel / HTML / robot: the browser tool's own check code (web/src/tools/<tool>/check.ts) runs in
Node via web/scripts/tool-check.mjs, so the browser and the server never disagree."""
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PYTHON_CHECKER = ROOT / "web" / "scripts" / "python-check.mjs"
JS_CHECKER = ROOT / "web" / "scripts" / "tool-check.mjs"
JS_TOOLS = {"excel", "html", "robot"}
TIMEOUT_S = 20


def _fail_all(checks: list[dict], reason: str) -> dict:
    results = [{"ok": False, "points": 0.0, "max": float(c.get("points", 1)), "name": c.get("name"), "reason": reason}
               for c in checks]
    return {"results": results, "points": 0.0, "max": sum(r["max"] for r in results)}


def run_python_checks(code: str, checks: list[dict]) -> dict:
    node = shutil.which("node")
    if not node:
        return _fail_all(checks, "checker_unavailable")
    try:
        proc = subprocess.run(
            [node, str(PYTHON_CHECKER)],
            input=json.dumps({"code": code, "checks": checks}).encode("utf-8"),
            capture_output=True,
            timeout=TIMEOUT_S,
            cwd=str(PYTHON_CHECKER.parent.parent),
        )
    except subprocess.TimeoutExpired:
        return _fail_all(checks, "timeout")  # infinite loop or far too slow
    if proc.returncode != 0:
        return _fail_all(checks, "checker_error")
    return json.loads(proc.stdout.decode("utf-8"))


def run_js_checks(tool: str, answer, checks: list[dict], config: dict) -> dict:
    """Excel / HTML / robot checks (no student code runs: formulas are evaluated, HTML is parsed,
    robot block programs are interpreted by the simulator)."""
    node = shutil.which("node")
    if not node:
        return _fail_all(checks, "checker_unavailable")
    try:
        proc = subprocess.run(
            [node, "--experimental-strip-types", "--no-warnings", str(JS_CHECKER)],
            input=json.dumps({"tool": tool, "answer": answer, "checks": checks, "config": config}).encode("utf-8"),
            capture_output=True,
            timeout=TIMEOUT_S,
            cwd=str(JS_CHECKER.parent.parent),
        )
    except subprocess.TimeoutExpired:
        return _fail_all(checks, "timeout")
    if proc.returncode != 0:
        return _fail_all(checks, "checker_error")
    return json.loads(proc.stdout.decode("utf-8"))
