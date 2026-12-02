import os
import tempfile

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from starlette.websockets import WebSocketDisconnect  # noqa: E402

from app import collab  # noqa: E402
from app.main import app  # noqa: E402
from tests.test_board import _setup  # noqa: E402


def _open(client, sid, gid, student, doc="text"):
    return client.websocket_connect(f"/api/sessions/{sid}/collab/{gid}?student_id={student}&doc={doc}")


def _hello(ws):
    """hello, the stored updates, ready → (hello message, [updates])."""
    hello, ups = ws.receive_json(), []
    while True:
        m = ws.receive()
        if m.get("bytes") is not None:
            ups.append(m["bytes"])
        elif '"ready"' in (m.get("text") or ""):
            return hello, ups


def test_shared_document_relay_seed_and_access():
    with TestClient(app) as client:
        sid, (a, b, c) = _setup(client)
        client.post(f"/api/sessions/{sid}/groups", json={"action": "manual", "groups": [[a, b], [c]]})
        collab.ROOMS.clear()

        with _open(client, sid, 1, a) as wa:
            hello, ups = _hello(wa)
            assert hello["seed"] == "" and ups == []
            assert wa.receive_json()["names"]
            with _open(client, sid, 1, b) as wb:
                _hello(wb)
                wa.receive_json()  # peers: now two
                wb.receive_json()
                wa.send_bytes(b"\x01update-1")
                assert wb.receive_bytes() == b"\x01update-1"  # relayed to the others, not echoed back
                wb.send_bytes(b"\x02update-2")
                assert wa.receive_bytes() == b"\x02update-2"
                wa.send_text('{"type": "text", "text": "Привет, группа"}')
            # a newcomer gets everything said so far, and no seed (the room is not empty)
            with _open(client, sid, 1, b) as wb2:
                hello, ups = _hello(wb2)
                assert ups == [b"\x01update-1", b"\x02update-2"] and hello["seed"] == ""
            wa.send_text('{"type": "text", "text": "Привет, группа!"}')

        # everybody left: the last text is saved and the teacher sees it on the board (only there, not on the projector)
        board = client.get(f"/api/sessions/{sid}/board").json()["groups"]
        assert board["list"][0]["doc"]["text"] == "Привет, группа!"
        assert board["list"][1]["doc"] is None and board["list"][0]["code"] is None

        # the shared program is a second document of the same group, saved apart from the text
        with _open(client, sid, 1, a, "code") as wc:
            assert _hello(wc)[0]["doc"] == "code"
            wc.send_text('{"type": "text", "text": "print(1)"}')
        board = client.get(f"/api/sessions/{sid}/board").json()["groups"]
        assert board["list"][0]["code"]["text"] == "print(1)" and board["list"][0]["doc"]["text"] == "Привет, группа!"
        assert all(g["doc"] is None for g in client.get(f"/api/sessions/{sid}/projector/live").json()["groups"]["list"])

        # after a server restart (rooms are memory): the saved text is given to the first student only
        collab.ROOMS.clear()
        with _open(client, sid, 1, a) as w1:
            hello, _ = _hello(w1)
            assert hello["seed"] == "Привет, группа!"
            with _open(client, sid, 1, b) as w2:
                hello2, _ = _hello(w2)
                assert hello2["seed"] == ""

        # not a member / no such group / unknown document / wrong split → refused
        for gid, student, doc in ((1, c, "text"), (2, a, "text"), (1, a, "table"), (9, a, "text")):
            with pytest.raises(WebSocketDisconnect):
                with _open(client, sid, gid, student, doc):
                    pass
        # a new split starts clean documents (the old text stays in the database)
        client.post(f"/api/sessions/{sid}/groups", json={"action": "manual", "groups": [[a, b, c]]})
        with _open(client, sid, 1, a) as w:
            hello, ups = _hello(w)
            assert hello["seed"] == "" and ups == []
        client.post(f"/api/sessions/{sid}/groups", json={"action": "clear"})
        with pytest.raises(WebSocketDisconnect):
            with _open(client, sid, 1, a):
                pass
