from __future__ import annotations
import os, sqlite3, re, base64
try:
    import psycopg
    from psycopg.rows import dict_row
except ImportError:
    psycopg = None
    dict_row = None
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from fastapi import FastAPI, HTTPException, Query, Body
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from app.parse import structure, listen

ROOT = Path(__file__).resolve().parent.parent
DATABASE_URL = os.getenv("DATABASE_URL")
DB_PATH = os.getenv("SHIFTBRIDGE_DB", "/tmp/shiftbridge.db" if os.getenv("VERCEL") else str(ROOT / "shiftbridge.db"))

class Database:
    def __init__(self, connection, postgres=False):
        self.connection, self.postgres = connection, postgres
    def execute(self, sql, params=()):
        if self.postgres:
            if isinstance(params, dict):
                sql = re.sub(r":([A-Za-z_][A-Za-z0-9_]*)", r"%(\1)s", sql)
            else:
                sql = sql.replace("?", "%s")
        return self.connection.execute(sql, params)
    def commit(self):
        self.connection.commit()
    def close(self):
        self.connection.close()

@contextmanager
def db():
    if DATABASE_URL:
        if psycopg is None:
            raise RuntimeError("Install psycopg[binary] to use DATABASE_URL")
        conn = Database(psycopg.connect(DATABASE_URL, row_factory=dict_row), True)
    else:
        raw = sqlite3.connect(DB_PATH)
        raw.row_factory = sqlite3.Row
        conn = Database(raw)
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()

def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def init_db():
    with db() as c:
        if c.postgres:
            c.execute("""
            CREATE TABLE IF NOT EXISTS handovers (
              id BIGSERIAL PRIMARY KEY, machine TEXT NOT NULL, title TEXT NOT NULL,
              description TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'medium',
              completed_action TEXT NOT NULL DEFAULT '', pending_action TEXT NOT NULL DEFAULT '',
              reported_by TEXT NOT NULL DEFAULT 'Operator', shift_name TEXT NOT NULL DEFAULT 'General',
              status TEXT NOT NULL DEFAULT 'open', acknowledged_by TEXT NOT NULL DEFAULT '', assigned_to TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL, updated_at TEXT NOT NULL, resolved_at TEXT NOT NULL DEFAULT ''
            )
            """)
        else:
            c.execute("""
            CREATE TABLE IF NOT EXISTS handovers (
              id INTEGER PRIMARY KEY AUTOINCREMENT, machine TEXT NOT NULL, title TEXT NOT NULL,
              description TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'medium',
              completed_action TEXT NOT NULL DEFAULT '', pending_action TEXT NOT NULL DEFAULT '',
              reported_by TEXT NOT NULL DEFAULT 'Operator', shift_name TEXT NOT NULL DEFAULT 'General',
              status TEXT NOT NULL DEFAULT 'open', acknowledged_by TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL, updated_at TEXT NOT NULL, resolved_at TEXT NOT NULL DEFAULT ''
            )
            """)

        if c.postgres:
            c.execute("ALTER TABLE handovers ADD COLUMN IF NOT EXISTS assigned_to TEXT NOT NULL DEFAULT ''")
            c.execute("ALTER TABLE handovers ADD COLUMN IF NOT EXISTS photo_data TEXT NOT NULL DEFAULT ''")
        else:
            for column, definition in [("assigned_to", "TEXT NOT NULL DEFAULT ''"), ("photo_data", "TEXT NOT NULL DEFAULT ''")]:
                try:
                    c.execute(f"ALTER TABLE handovers ADD COLUMN {column} {definition}")
                except Exception:
                    pass
        if c.postgres:
            c.execute("""CREATE TABLE IF NOT EXISTS notifications (
              id BIGSERIAL PRIMARY KEY, recipient TEXT NOT NULL, handover_id BIGINT,
              kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL,
              read_at TEXT NOT NULL DEFAULT ''
            )""")
        else:
            c.execute("""CREATE TABLE IF NOT EXISTS notifications (
              id INTEGER PRIMARY KEY AUTOINCREMENT, recipient TEXT NOT NULL, handover_id INTEGER,
              kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL,
              read_at TEXT NOT NULL DEFAULT ''
            )""")
        c.execute("CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient, read_at)")
        c.execute("CREATE INDEX IF NOT EXISTS idx_handover_status ON handovers(status)")
        c.execute("CREATE INDEX IF NOT EXISTS idx_handover_machine ON handovers(machine)")
        if c.execute("SELECT COUNT(*) AS count FROM handovers").fetchone()["count"] == 0:
            stamp = now()
            c.execute("""INSERT INTO handovers(machine,title,description,severity,completed_action,pending_action,reported_by,shift_name,status,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)""", ("Press 3","Hydraulic oil leak","Oil leak observed near the hydraulic seal.","high","Area cleaned and seal visually checked.","Replace seal and inspect pressure after restart.","Demo Operator","Night","open",stamp,stamp))

class HandoverIn(BaseModel):
    machine: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=2, max_length=120)
    description: str = Field(min_length=3, max_length=2000)
    severity: str = Field(default="medium", max_length=10)
    completed_action: str = Field(default="", max_length=500)
    pending_action: str = Field(default="", max_length=500)
    reported_by: str = Field(default="Operator", max_length=80)
    shift_name: str = Field(default="General", max_length=40)
    assigned_to: str = Field(default="", max_length=80)
    photo_data: str = Field(default="", max_length=950000)

class ActionIn(BaseModel):
    by: str = Field(default="Incoming Operator", max_length=80)
    note: str = Field(default="", max_length=500)

app = FastAPI(title="ShiftBridge API", version="1.0.0", description="Voice-first shift handover and maintenance tracking")

@app.middleware("http")
async def normalize_vercel_path(request, call_next):
    # Vercel rewrites public routes through /api/index; strip that internal prefix
    # so FastAPI receives the original path (/, /static/..., /api/...).
    prefix = "/api/index"
    path = request.scope.get("path", "")
    if path == prefix:
        request.scope["path"] = "/"
    elif path.startswith(prefix + "/"):
        request.scope["path"] = path[len(prefix):]
    return await call_next(request)

init_db()

@app.get("/api/health")
def health():
    with db() as c:
        c.execute("SELECT 1")
    return {"status":"ok","service":"ShiftBridge","database":"connected","time":now()}

@app.get("/api/handovers")
def list_handovers(status: Optional[str]=Query(default=None), machine: Optional[str]=None, limit: int=Query(default=100, ge=1, le=300)):
    sql = "SELECT * FROM handovers WHERE 1=1"
    args = []
    if status and status != "all":
        if status not in ("open","acknowledged","resolved"):
            raise HTTPException(400,"Invalid status filter")
        sql += " AND status=?"
        args.append(status)
    if machine:
        sql += " AND machine LIKE ?"
        args.append(f"%{machine}%")
    sql += " ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END, updated_at DESC LIMIT ?"
    args.append(limit)
    with db() as c:
        rows = c.execute(sql,args).fetchall()
    result = [dict(r) for r in rows]
    for row in result:
        row["has_photo"] = bool(row.get("photo_data"))
        row.pop("photo_data", None)
    return result

@app.post("/api/handovers", status_code=201)
def create_handover(item: HandoverIn):
    data = item.model_dump()
    for key in ("machine","title","description"):
        data[key] = data[key].strip()
        if not data[key]:
            raise HTTPException(422,f"{key} cannot be blank")
    if data["severity"] not in ("low","medium","high","critical"):
        raise HTTPException(422,"Invalid severity")
    if not data["photo_data"]:
        raise HTTPException(422, "Photo evidence is required for every handover")
    if data["photo_data"]:
        prefix = "data:image/jpeg;base64,"
        if not data["photo_data"].startswith(prefix):
            raise HTTPException(422, "Photo must be a compressed JPEG image")
        try:
            image_bytes = base64.b64decode(data["photo_data"][len(prefix):], validate=True)
        except Exception:
            raise HTTPException(422, "Invalid photo data")
        if not image_bytes or len(image_bytes) > 700000:
            raise HTTPException(413, "Photo must be smaller than 700 KB after compression")
    stamp = now()
    with db() as c:
        cur = c.execute("""INSERT INTO handovers(machine,title,description,severity,completed_action,pending_action,reported_by,shift_name,assigned_to,photo_data,created_at,updated_at)
        VALUES(:machine,:title,:description,:severity,:completed_action,:pending_action,:reported_by,:shift_name,:assigned_to,:photo_data,:created_at,:updated_at) RETURNING id""", {**data,"created_at":stamp,"updated_at":stamp})
        new_id = cur.fetchone()["id"]
        row = c.execute("SELECT * FROM handovers WHERE id=?",(new_id,)).fetchone()
    with db() as c:
        c.execute("INSERT INTO notifications(recipient,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)", ("Administrator", new_id, "new_issue", f"New issue: {data['machine']} — {data['title']}", now()))
        if data.get("assigned_to"):
            c.execute("INSERT INTO notifications(recipient,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)", (data["assigned_to"], new_id, "assigned", f"Assigned: {data['machine']} — {data['title']}", now()))
    return dict(row)

@app.get("/api/handovers/{handover_id}")
def get_handover(handover_id: int):
    with db() as c:
        row = c.execute("SELECT * FROM handovers WHERE id=?",(handover_id,)).fetchone()
    if not row:
        raise HTTPException(404,"Handover not found")
    return dict(row)

@app.get("/api/handovers/{handover_id}/photo")
def get_handover_photo(handover_id: int):
    from fastapi.responses import Response
    with db() as c:
        row = c.execute("SELECT photo_data FROM handovers WHERE id=?", (handover_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Handover not found")
    data = row["photo_data"] or ""
    prefix = "data:image/jpeg;base64,"
    if not data.startswith(prefix):
        raise HTTPException(404, "No photo evidence attached")
    return Response(content=base64.b64decode(data[len(prefix):]), media_type="image/jpeg", headers={"Cache-Control":"public, max-age=3600"})

@app.post("/api/handovers/{handover_id}/acknowledge")
def acknowledge(handover_id: int, action: ActionIn):
    with db() as c:
        row = c.execute("SELECT * FROM handovers WHERE id=?",(handover_id,)).fetchone()
        if not row:
            raise HTTPException(404,"Handover not found")
        if row["status"] == "resolved":
            raise HTTPException(409,"Resolved handovers cannot be acknowledged")
        actor = action.by.strip() or "Incoming Operator"
        c.execute("UPDATE handovers SET status='acknowledged', acknowledged_by=?, updated_at=? WHERE id=?",(actor,now(),handover_id))
        c.execute("INSERT INTO notifications(recipient,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)", (row["reported_by"], handover_id, "acknowledged", f"{row['machine']} — {row['title']} acknowledged by {actor}", now()))
        return dict(c.execute("SELECT * FROM handovers WHERE id=?",(handover_id,)).fetchone())

@app.post("/api/handovers/{handover_id}/resolve")
def resolve(handover_id: int, action: ActionIn):
    with db() as c:
        row = c.execute("SELECT * FROM handovers WHERE id=?",(handover_id,)).fetchone()
        if not row:
            raise HTTPException(404,"Handover not found")
        if row["status"] == "resolved":
            return dict(row)
        stamp = now()
        pending = row["pending_action"] + (" | Resolution: " + action.note.strip() if action.note.strip() else "")
        c.execute("UPDATE handovers SET status='resolved', pending_action=?, updated_at=?, resolved_at=? WHERE id=?",(pending,stamp,stamp,handover_id))
        c.execute("INSERT INTO notifications(recipient,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)", (row["reported_by"], handover_id, "resolved", f"{row['machine']} — {row['title']} marked resolved", now()))
        c.execute("INSERT INTO notifications(recipient,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)", ("Administrator", handover_id, "resolved", f"Issue resolved: {row['machine']} — {row['title']}", now()))
        return dict(c.execute("SELECT * FROM handovers WHERE id=?",(handover_id,)).fetchone())


@app.get("/api/notifications")
def list_notifications(recipient: str = Query(min_length=1, max_length=80)):
    cutoff = datetime.now(timezone.utc).timestamp() - 86400
    with db() as c:
        open_rows = c.execute("SELECT id,machine,title,created_at FROM handovers WHERE status='open'").fetchall()
        for row in open_rows:
            try:
                created = datetime.fromisoformat(row["created_at"].replace("Z", "+00:00")).timestamp()
            except Exception:
                continue
            if created <= cutoff:
                exists = c.execute("SELECT id FROM notifications WHERE recipient=? AND handover_id=? AND kind='overdue_24h' LIMIT 1", ("Administrator", row["id"])).fetchone()
                if not exists:
                    c.execute("INSERT INTO notifications(recipient,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)", ("Administrator", row["id"], "overdue_24h", f"Over 24 hours without acknowledgement: {row['machine']} — {row['title']}", now()))
        rows = c.execute("SELECT * FROM notifications WHERE recipient=? ORDER BY created_at DESC LIMIT 50", (recipient,)).fetchall()
    return [dict(r) for r in rows]

@app.post("/api/notifications/{notification_id}/read")
def mark_notification_read(notification_id: int):
    with db() as c:
        row = c.execute("SELECT id FROM notifications WHERE id=?", (notification_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Notification not found")
        c.execute("UPDATE notifications SET read_at=? WHERE id=?", (now(), notification_id))
    return {"status":"read", "id":notification_id}

@app.get("/api/analytics")
def analytics():
    with db() as c:
        total = c.execute("SELECT COUNT(*) AS count FROM handovers").fetchone()["count"]
        statuses = {r["status"]:r["n"] for r in c.execute("SELECT status,COUNT(*) AS n FROM handovers GROUP BY status")}
        severity = {r["severity"]:r["n"] for r in c.execute("SELECT severity,COUNT(*) AS n FROM handovers WHERE status!='resolved' GROUP BY severity")}
        machines = [dict(r) for r in c.execute("SELECT machine,COUNT(*) issues,SUM(CASE WHEN status!='resolved' THEN 1 ELSE 0 END) open_issues FROM handovers GROUP BY machine ORDER BY open_issues DESC,issues DESC LIMIT 6")]
    return {"total":total,"open":statuses.get("open",0),"acknowledged":statuses.get("acknowledged",0),"resolved":statuses.get("resolved",0),"active_by_severity":severity,"machines":machines}

@app.get("/api/alerts")
def alerts():
    with db() as c:
        title_agg = "STRING_AGG(title, '; ')" if c.postgres else "GROUP_CONCAT(title, '; ')"
        repeated = c.execute(f"SELECT machine,COUNT(*) AS occurrences,MAX(updated_at) AS last_seen,{title_agg} AS titles FROM handovers WHERE status!='resolved' GROUP BY machine HAVING COUNT(*)>=2 ORDER BY occurrences DESC").fetchall()
        priority = c.execute("SELECT id,machine,title,severity,status,updated_at FROM handovers WHERE status!='resolved' AND severity IN ('high','critical') ORDER BY CASE severity WHEN 'critical' THEN 0 ELSE 1 END,updated_at DESC").fetchall()
    return {"repeated_faults":[dict(r) for r in repeated],"priority_issues":[dict(r) for r in priority]}

class NoteIn(BaseModel):
    note: str = Field(min_length=1, max_length=2000)

@app.post("/api/structure")
def structure_note(item: NoteIn):
    return structure(item.note)

@app.post("/api/voice")
def voice(audio: bytes = Body(..., media_type="audio/wav")):
    if not os.getenv("GEMINI_API_KEY"):
        raise HTTPException(503, "AI voice needs GEMINI_API_KEY on the server. Use live dictation or type.")
    if not 1000 < len(audio) <= 4_000_000:
        raise HTTPException(413, "Recording is empty or too long")
    try:
        result = listen(audio)
    except Exception as e:
        print("AI voice failed:", e)
        raise HTTPException(502, "AI could not process the audio. Try again or type.")
    if not result["transcript"]:
        raise HTTPException(422, "No clear speech heard. Move closer and try again.")
    return result

app.mount("/static", StaticFiles(directory=str(ROOT/"static")), name="static")
@app.get("/")
def home():
    return FileResponse(ROOT/"static"/"index.html")
