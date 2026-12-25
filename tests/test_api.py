import os, tempfile
fd, path = tempfile.mkstemp(suffix=".db"); os.close(fd)
os.environ["SHIFTBRIDGE_DB"] = path
from fastapi.testclient import TestClient
from app.main import app
client = TestClient(app)

def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"

def test_create_ack_resolve_flow():
    payload = {"machine":"CNC 7","title":"Coolant leak","description":"Coolant dripping near hose","severity":"high","completed_action":"Machine stopped","pending_action":"Replace hose","reported_by":"Test Operator","shift_name":"Night"}
    created = client.post("/api/handovers", json=payload)
    assert created.status_code == 201
    hid = created.json()["id"]
    assert created.json()["status"] == "open"
    ack = client.post(f"/api/handovers/{hid}/acknowledge", json={"by":"Morning Lead"})
    assert ack.status_code == 200 and ack.json()["status"] == "acknowledged"
    resolved = client.post(f"/api/handovers/{hid}/resolve", json={"by":"Lead","note":"Hose replaced"})
    assert resolved.status_code == 200 and resolved.json()["status"] == "resolved"
    assert "Hose replaced" in resolved.json()["pending_action"]

def test_missing_handover():
    assert client.get("/api/handovers/999999").status_code == 404

def test_validation():
    assert client.post("/api/handovers", json={"machine":"","title":"x","description":"y"}).status_code == 422

def test_structure_hindi(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    d = client.post("/api/structure", json={"note": "प्रेस नंबर ३ से तेल लीक हो रहा है"}).json()
    assert d["machine"] == "Press 3" and d["title"] == "Oil or fluid leak"

def test_voice(monkeypatch):
    import app.parse
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setattr(app.parse, "gemini", lambda parts: {"transcript": "pump leak", "machine": "Pump", "severity": "High"})
    r = client.post("/api/voice", content=b"0" * 2000, headers={"Content-Type": "audio/wav"})
    assert r.status_code == 200 and r.json()["severity"] == "high"
