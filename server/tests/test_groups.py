import os
import tempfile

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.groups import deal, role_of, snake_deal, ROLES  # noqa: E402
from app.main import app  # noqa: E402
from tests.test_board import _setup  # noqa: E402


def test_deal_sizes_and_snake():
    assert sorted(len(g) for g in deal(list(range(7)), 3)) == [2, 2, 3]
    assert [len(g) for g in deal(list(range(4)), 4)] == [4]
    assert deal([], 3) == []
    # strongest (0) first: each group gets one of the top two and one of the bottom two
    assert snake_deal([0, 1, 2, 3], 2) == [[0, 3], [1, 2]]


def test_roles_rotate():
    r = [{"ru": "A"}, {"ru": "B"}, {"ru": "C"}]
    assert [role_of(r, 3, i, 0)["ru"] for i in range(3)] == ["A", "B", "C"]
    assert [role_of(r, 3, i, 1)["ru"] for i in range(3)] == ["B", "C", "A"]
    assert [role_of(r, 2, i, 1)["ru"] for i in range(2)] == ["B", "C"]  # a pair: «A» rests this round …
    assert [role_of(r, 2, i, 2)["ru"] for i in range(2)] == ["C", "A"]  # … and «B» the next
    assert role_of(r, 4, 3, 0) is None  # a group of four has three roles: one student has none
    assert role_of([], 3, 0, 0) is None


def test_groups_flow():
    with TestClient(app) as client:
        sid, (a, b, c) = _setup(client)
        post = lambda **body: client.post(f"/api/sessions/{sid}/groups", json=body)  # noqa: E731
        live = lambda sid_=a: client.get(f"/api/sessions/{sid}/live", params={"student_id": sid_}).json()  # noqa: E731

        assert live()["group"] is None and client.get(f"/api/sessions/{sid}/board").json()["groups"] is None
        assert post(action="bogus").status_code == 422 and post(action="random", size=1).status_code == 422
        assert post(action="rotate").status_code == 409

        g = post(action="random", size=2).json()
        members = [m["id"] for x in g["list"] for m in x["members"]]
        assert sorted(members) == sorted([a, b, c]) and sorted(len(x["members"]) for x in g["list"]) == [1, 2]

        # a student sees only their own group and role; nobody else's
        mine = live(a)["group"]
        assert mine["me"]["id"] == a and mine["me"]["role"] and a in [m["id"] for m in mine["members"]]
        assert len(mine["members"]) <= 2
        assert "group" not in client.get(f"/api/sessions/{sid}/live").json()  # no student_id → no group

        # roles move by one on «rotate»
        post(action="manual", groups=[[a, b, c]])
        before = {m["id"]: m["role"]["ru"] for m in post(action="manual", groups=[[a, b, c]]).json()["list"][0]["members"]}
        after = {m["id"]: m["role"]["ru"] for m in post(action="rotate").json()["list"][0]["members"]}
        assert before[a] == ROLES[0]["ru"] and after[a] == ROLES[1]["ru"] and after[c] == ROLES[3]["ru"]

        # manual edits: foreign / duplicate ids are refused; moving works; empty groups vanish
        assert post(action="manual", groups=[[a, a]]).status_code == 422 and post(action="manual", groups=[[999999]]).status_code == 422
        v = post(action="move", student_id=c, to=0).json()
        assert len(v["list"]) == 2 and [m["id"] for m in v["list"][1]["members"]] == [c]
        v = post(action="move", student_id=c, to=1).json()
        assert len(v["list"]) == 1 and len(v["list"][0]["members"]) == 3
        v = post(action="move", student_id=c, to=None).json()
        assert [x["id"] for x in v["loose"]] == [c]

        # groups survive other control changes, the projector gets them, absent students are not dealt
        client.post(f"/api/sessions/{sid}/control", json={"stage": 1, "show": "groups"})
        assert client.get(f"/api/sessions/{sid}/projector/live").json()["groups"]["list"]
        client.post(f"/api/sessions/{sid}/absent", json={"student_ids": [c], "absent": True})
        g = post(action="balanced", size=3).json()
        assert sorted(m["id"] for m in g["list"][0]["members"]) == sorted([a, b]) and g["loose"] == []

        assert post(action="clear").json() is None and live()["group"] is None
