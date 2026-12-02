import copy
import json
import os
import tempfile
from datetime import datetime, timedelta

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.games import clean_word, crossword_layout, questions  # noqa: E402
from app.grading import elem_key  # noqa: E402
from app.main import app  # noqa: E402
from tests.test_sessions import LESSON  # noqa: E402

L = lambda ru, kz=None: {"ru": ru, "kz": kz or ru}  # noqa: E731
GAMES = {
    "g_quiz": {"template": "quiz_race", "params": {"seconds": 20, "questions": [
        {"text": L("Первая электронная ЭВМ?"), "options": [L("Паскалина"), L("ENIAC"), L("Абак")], "correct": 1,
         "explain": L("ENIAC — 1946")},
        {"text": L("Механические?"), "options": [L("Паскалина"), L("Арифмометр"), L("Смартфон")], "correct": [0, 1]},
    ]}},
    "g_tf": {"template": "true_false_race", "params": {"statements": [{"text": L("ENIAC весил 27 тонн"), "answer": True}]}},
    "g_odd": {"template": "odd_one_out", "params": {"rounds": [{"items": [L("абак"), L("счёты"), L("смартфон")], "odd": 2}]}},
    "g_order": {"template": "order_race", "params": {"rounds": [{"items": [L("абак"), L("Паскалина"), L("ENIAC")]}]}},
    "g_match": {"template": "match_race", "params": {"rounds": [{"pairs": [
        {"left": L("Паскаль"), "right": L("Паскалина")}, {"left": L("Лебедев"), "right": L("МЭСМ")}]}]}},
    "g_guess": {"template": "guess_picture", "params": {"rounds": [
        {"emoji": "🖥️", "hint": L("Главная часть компьютера"), "answers": {"ru": ["процессор"], "kz": ["процессор"]}}]}},
    "g_cross": {"template": "crossword", "params": {"words": [
        {"answer": L("Процессор"), "clue": L("Мозг компьютера")}, {"answer": L("Монитор"), "clue": L("Экран")},
        {"answer": L("Мышь", "Тінтуір"), "clue": L("Указатель")}]}},
}


def _lesson() -> dict:
    data = copy.deepcopy(LESSON)
    for gid, g in GAMES.items():
        data["interactives"][gid] = {"id": gid, "title": L(gid), **copy.deepcopy(g)}
    data["stages"][0]["items"] = data["stages"][0]["items"] + list(GAMES)
    return data


def _setup(client):
    lid = client.post("/api/lessons", json={"source_md": "x", "data": _lesson()}).json()["id"]
    cls = next(c for c in client.get("/api/classes").json() if c["name"] == "5Б")
    st = [s["id"] for s in client.get(f"/api/classes/{cls['id']}/students").json()]
    sid = client.post("/api/sessions", json={"lesson_id": lid, "class_id": cls["id"]}).json()["id"]
    for x in st:
        client.post(f"/api/sessions/{sid}/progress", json={"student_id": x, "stage": 0})
    return sid, st


def test_student_view_has_no_answers():
    with TestClient(app) as client:
        sid, (a, _, _) = _setup(client)
        inter = client.get(f"/api/sessions/{sid}/play", params={"student_id": a}).json()["lesson"]["interactives"]
        text = json.dumps({k: inter[k]["params"] for k in GAMES}, ensure_ascii=False)
        for secret in ('"correct"', '"answer', '"odd"', '"pairs"', '"explain"', "процессор", "Процессор"):
            assert secret not in text, secret
        q0 = inter["g_quiz"]["params"]["questions"][0]
        assert q0["options"][1]["ru"] == "ENIAC" and q0["choose"] == 1 and q0["seconds"] == 20
        assert inter["g_quiz"]["params"]["questions"][1]["choose"] == 2
        assert inter["g_tf"]["params"]["questions"][0]["options"][0]["ru"] == "Верно"
        order = inter["g_order"]["params"]["questions"][0]["items"]
        assert [i["text"]["ru"] for i in order] != ["абак", "Паскалина", "ENIAC"]
        grid = inter["g_cross"]["params"]["questions"][0]["grid"]
        assert {w["clue"] for w in grid["ru"]["words"]} == {"Мозг компьютера", "Экран", "Указатель"}
        assert grid["kz"]["words"][2]["len"] == len("ТІНТУІР")
        assert "Процессор" not in json.dumps(grid, ensure_ascii=False)


def test_solo_checks_every_kind():
    with TestClient(app) as client:
        sid, (a, _, _) = _setup(client)
        solo = lambda item, q, ans: client.post(f"/api/sessions/{sid}/game", json={  # noqa: E731
            "student_id": a, "item_id": item, "q": q, "answer": ans, "solo": True}).json()
        r = solo("g_quiz", 0, 1)
        assert r["ok"] and r["pts"] == 1000 and r["correct"] == [1] and r["explain"]["ru"] == "ENIAC — 1946"
        assert solo("g_quiz", 0, 0)["ok"] is False
        assert solo("g_quiz", 1, [0, 1])["ok"] and solo("g_quiz", 1, [0])["frac"] == 0.5
        assert solo("g_tf", 0, 0)["ok"] and solo("g_odd", 0, 2)["ok"]
        keys = [elem_key(sid, "g_order#0", "item", i) for i in range(3)]
        assert solo("g_order", 0, keys)["ok"] and not solo("g_order", 0, keys[::-1])["ok"]
        rk = [elem_key(sid, "g_match#0", "right", i) for i in range(2)]
        assert solo("g_match", 0, {"0": rk[0], "1": rk[1]})["ok"]
        assert solo("g_guess", 0, " Процессор ")["ok"] and solo("g_guess", 0, "память")["correct"] == "процессор"
        r = solo("g_cross", 0, {"lang": "kz", "words": {"0": "процессор", "1": "МОНИТОР", "2": "мышь"}})
        assert r["words_ok"] == [True, True, False] and "correct" not in r  # no letters of unsolved words
        assert client.post(f"/api/sessions/{sid}/game", json={"student_id": a, "item_id": "g_quiz", "q": 9, "answer": 0,
                                                              "solo": True}).status_code == 422
        best = client.post(f"/api/sessions/{sid}/game", json={"student_id": a, "item_id": "g_quiz", "q": -1,
                                                              "answer": {"score": 1500}, "solo": True}).json()
        assert best["solo_best"] == 1500


def test_class_plays_together():
    from app.db import engine
    from sqlmodel import Session

    from app.models import LessonSession

    with TestClient(app) as client:
        sid, (a, b, c) = _setup(client)
        ctl = lambda **body: client.post(f"/api/sessions/{sid}/control", json=body)  # noqa: E731
        ans = lambda st, q, v, item="g_quiz": client.post(f"/api/sessions/{sid}/game", json={  # noqa: E731
            "student_id": st, "item_id": item, "q": q, "answer": v})
        me = lambda st: client.get(f"/api/sessions/{sid}/live", params={"student_id": st}).json()["me"]  # noqa: E731

        assert ctl(game="w_light").status_code == 422  # not a game
        g = ctl(game="g_quiz").json()["game"]
        assert (g["q"], g["phase"], g["count"], g["seconds"], g["board"]) == (0, "question", 2, 20, False)
        assert ans(a, 0, 1).json()["accepted"] and ans(b, 0, 0).status_code == 200
        assert ans(a, 0, 1).status_code == 409  # once per question
        assert ans(a, 1, 0).status_code == 409  # not this question yet
        assert client.post(f"/api/sessions/{sid}/game", json={"student_id": a, "item_id": "g_quiz", "q": 0, "answer": 1,
                                                              "solo": True}).status_code == 409  # play with the class
        assert me(a) == {"score": me(a)["score"], "answered": True} and me(c)["answered"] is False  # no result before «show»
        pj = client.get(f"/api/sessions/{sid}/projector/live").json()["game"]
        assert pj["answered"] == 2 and "dist" not in pj and "solution" not in pj

        ctl(game_step="reveal", q=0)
        ctl(game_step="reveal", q=0)  # the projector and the board may both send it
        assert me(a)["last"]["ok"] and me(a)["last"]["pts"] > 500 and me(a)["last"]["correct"] == [1]
        assert me(b)["last"]["ok"] is False and me(b)["last"]["pts"] == 0
        pj = client.get(f"/api/sessions/{sid}/projector/live").json()["game"]
        assert pj["dist"] == [1, 1, 0] and pj["right"] == 1 and pj["solution"]["correct"] == [1]

        ctl(game_step="next", q=0)
        ctl(game_step="next", q=0)  # a second «next» for the same question does nothing
        g = client.get(f"/api/sessions/{sid}/live").json()["game"]
        assert (g["q"], g["phase"]) == (1, "question")
        with Session(engine) as db:  # the time for this question is over
            s = db.get(LessonSession, sid)
            s.control = {**s.control, "game": {**s.control["game"], "at": (datetime.utcnow() - timedelta(seconds=60)).isoformat() + "Z"}}
            db.add(s)
            db.commit()
        assert ans(c, 1, [0, 1]).status_code == 409

        ctl(game_step="next", q=1)
        pj = client.get(f"/api/sessions/{sid}/projector/live").json()["game"]
        assert client.get(f"/api/sessions/{sid}/live").json()["game"]["phase"] == "end"
        assert pj["per_question"] == [0.5, None] and pj["avg_score"] > 0 and "top" not in pj  # no names unless allowed
        ctl(leaderboard=True)
        top = client.get(f"/api/sessions/{sid}/projector/live").json()["game"]["top"]
        assert top[0]["score"] > 0 and top[0]["name"] and top[-1]["score"] == 0

        # a new round starts from zero; changing the stage stops the game
        ctl(game="g_quiz")
        assert me(a)["score"] == 0
        assert ctl(move=1).json()["game"] is None


def test_preview_game_and_layout():
    with TestClient(app) as client:
        r = client.post("/api/preview/game", json={"data": _lesson(), "item_id": "g_tf", "q": 0, "answer": 0}).json()
        assert r["ok"] and r["correct"] == [0]
    words = [clean_word(w) for w in ["Процессор", "Монитор", "Мышь", "Клавиатура", "Принтер", "Память"]]
    lay = crossword_layout(words)
    grid: dict = {}
    for w, p in zip(words, lay):
        for k, ch in enumerate(w):
            rc = (p["row"] + (k if p["dir"] == "down" else 0), p["col"] + (k if p["dir"] == "across" else 0))
            assert grid.get(rc, ch) == ch  # crossings share the letter
            grid[rc] = ch
    assert len(grid) < sum(map(len, words))  # words do cross
    assert len(questions({"id": "x", "template": "quiz_race", "params": {}})) == 0
