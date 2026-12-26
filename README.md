# ShiftBridge

**Voice-first shift handover and maintenance tracking for manufacturing teams.**

ShiftBridge helps factory teams capture machine issues at the end of a shift, turn reports into structured handovers, and make unresolved work visible to the incoming team. It is a prototype built with **FastAPI, Neon PostgreSQL in deployment (SQLite for local development), vanilla JavaScript, HTML and CSS**, with optional **Google Gemini** support for AI-assisted note structuring and audio transcription.

> **Project status:** Hackathon / MVP prototype. It is not a certified industrial safety system or a production-ready CMMS.

## Why ShiftBridge?

Important machine information can be lost between shifts when handovers rely on informal conversations, paper notes or scattered messages. ShiftBridge provides one shared handover record with a clear status and next action.

## How it works

1. **Capture:** An operator enters a report or records a voice note.
2. **Structure:** The note can be converted into handover fields: machine, issue, severity, action already taken and pending action.
3. **Review:** The operator checks and edits the generated fields before saving.
4. **Handover:** The incoming shift acknowledges the report.
5. **Close the loop:** The issue remains visible until it is marked resolved.

## Features

- **Structured handovers** with machine/line, issue title, description, severity, completed action, pending action, shift and reporter.
- **Issue lifecycle** with open, acknowledged and resolved states.
- **Operations dashboard** showing handover counts, active issues, machine summaries and priority alerts.
- **Priority watch** for unresolved high- and critical-severity reports.
- **Repeated-fault visibility** for machines with multiple unresolved handovers.
- **Voice input options:**
  - Browser speech recognition, where the browser supports the selected language.
  - AI Record, which captures audio in the browser and sends it to the backend for Gemini processing.
- **Optional Gemini note structuring** to extract handover fields from typed notes.
- **Persistent database support:** Neon PostgreSQL when `DATABASE_URL` is configured; SQLite fallback for local development.
- **Handover search** across machine, issue, description, pending action and reporter.
- **CSV export** of the currently filtered and searched handover records.
- **REST API**, request validation, health endpoint and automated tests.

## Technology

| Layer | Technology |
| --- | --- |
| Frontend | HTML, CSS, vanilla JavaScript |
| Backend | Python, FastAPI |
| Database | Neon PostgreSQL (deployment via `DATABASE_URL`); SQLite (local fallback) |
| AI / audio | Google Gemini API (optional; requires an API key) |
| Browser audio capture | MediaRecorder API |
| Tests | pytest, FastAPI TestClient / HTTPX |

## Quick start

### Requirements

- Python 3.10 or newer
- Git
- A modern browser
- Internet access for installing packages and using Gemini

### 1. Clone the repository

```bash
git clone https://github.com/ajaysharma111/ShiftBridge.git
cd ShiftBridge
```

### 2. Create and activate a virtual environment

**macOS / Linux**

```bash
python3 -m venv .venv
source .venv/bin/activate
```

**Windows PowerShell**

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
```

### 3. Install dependencies

```bash
python -m pip install --upgrade pip
pip install -r requirements.txt
```

### 4. (Optional) Configure Gemini

Create an API key in [Google AI Studio](https://aistudio.google.com/apikey).

Set the key in the environment where you will run the server. Do not put the key in frontend files or commit it to Git.

**macOS / Linux (current terminal session)**

```bash
export GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
# Optional: the default model is gemini-3.1-flash-lite
export MODEL="gemini-3.1-flash-lite"
```

**Windows PowerShell (current terminal session)**

```powershell
$env:GEMINI_API_KEY = "YOUR_GEMINI_API_KEY"
$env:MODEL = "gemini-3.1-flash-lite"
```

If you prefer a local `.env` file, create it in the project root (it is excluded by `.gitignore`) and load it into the shell before starting the app. The application currently reads environment variables with `os.getenv`; it does **not** automatically load a `.env` file.

For macOS / Linux:

```bash
set -a
source .env
set +a
```

### 5. Run the application

```bash
uvicorn app.main:app --reload
```

Open:

- App: [http://127.0.0.1:8000](http://127.0.0.1:8000)
- Interactive API documentation: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
- Health check: [http://127.0.0.1:8000/api/health](http://127.0.0.1:8000/api/health)

For local development without `DATABASE_URL`, the backend creates `shiftbridge.db` in the project root by default. Set `SHIFTBRIDGE_DB` to use a different SQLite database path. For deployment, set `DATABASE_URL` to a Neon PostgreSQL connection string.

## Using voice features

### Browser speech recognition

Choose a language and use **Start recording**. This depends on browser implementation, language availability, permissions and (in many browsers) an online speech service. It is not guaranteed to work in every browser or for every language.

### Gemini AI Record

Use **AI record (any language)** to capture a short audio report. The browser records the audio, converts it to WAV and posts it to the backend `/api/voice` endpoint. The backend sends the audio to Gemini and returns a transcript and structured fields.

Requirements:
- The backend process must have `GEMINI_API_KEY` set.
- The app must be opened from `localhost` or a secure HTTPS origin for browser microphone access.
- The user must grant microphone permission.
- An internet connection and a working Gemini API/model configuration are required.

Audio is transmitted to Google Gemini for processing when this feature is used. Do not record confidential, personal or safety-critical information unless your organization has approved that data flow.

## API overview

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Check API and database connectivity |
| GET | `/api/handovers` | List handovers; supports status, machine and limit filters |
| POST | `/api/handovers` | Create a handover |
| GET | `/api/handovers/{id}` | Retrieve one handover |
| POST | `/api/handovers/{id}/acknowledge` | Acknowledge a handover |
| POST | `/api/handovers/{id}/resolve` | Mark a handover resolved |
| GET | `/api/analytics` | Retrieve dashboard counts and machine summaries |
| GET | `/api/alerts` | Retrieve priority and repeated-fault alerts |
| POST | `/api/structure` | Structure a typed note (Gemini when configured; rules fallback otherwise) |
| POST | `/api/voice` | Process WAV audio with Gemini; requires an API key |

See `/docs` for request and response schemas.

## Run tests

From the repository root, with the virtual environment activated:

```bash
PYTHONPATH=. python -m pytest -q
```

Or:

```bash
python -m pytest -q
```

## Configuration

| Variable | Purpose | Default |
| --- | --- | --- |
| `GEMINI_API_KEY` | Enables Gemini note structuring and AI audio processing | Not set |
| `MODEL` | Gemini model name | `gemini-3.1-flash-lite` |
| `DATABASE_URL` | PostgreSQL connection string (Neon in deployment) | Not set; SQLite fallback is used |
| `SHIFTBRIDGE_DB` | SQLite database file path for local development | `shiftbridge.db` in project root |

Without `GEMINI_API_KEY`, typed notes use the built-in keyword/rule-based parser. The AI audio endpoint returns an error because audio processing requires Gemini.

## Security, privacy and prototype limitations

- This prototype does not currently implement user authentication, role-based access control, audit-grade identity, encryption-at-rest configuration, production deployment hardening or factory-system integrations.
- SQLite stores handover records locally. Protect the host and database file appropriately.
- Gemini-enabled note and audio processing sends the relevant text or audio to Google's API. Review Google's terms and your organization's data policy before using real factory or employee data.
- Browser speech recognition behavior varies by browser and language. Do not assume that selecting a language guarantees recognition support.
- AI-generated transcripts and extracted fields can be incomplete or incorrect. Always review and correct a handover before saving or acting on it.
- Severity suggestions are not a safety assessment. Follow your site's established emergency, lockout/tagout and maintenance procedures.
- Predictive maintenance, automatic diagnosis, offline synchronization, authentication and industrial integrations are not represented as implemented features.

## Repository structure

```text
ShiftBridge/
├── app/
│   ├── __init__.py
│   ├── main.py          # FastAPI routes, SQLite access and app entry point
│   └── parse.py         # Rule-based and Gemini-assisted note/audio processing
├── static/
│   ├── index.html       # Application interface
│   ├── styles.css       # UI styles
│   └── app.js           # Dashboard, handover and voice interactions
├── tests/
│   └── test_api.py      # API tests
├── requirements.txt
├── Dockerfile
└── README.md
```

## Contributing

1. Fork the repository.
2. Create a feature branch.
3. Make a focused change and add or update tests.
4. Run the test suite.
5. Open a pull request describing the change and how it was tested.

## License

No license has been declared yet. All rights are reserved unless a license is added to this repository.

---

Built for the **PITCH 2026** hackathon finale.


## Assignment and in-app notifications (prototype)

- New handovers can include an assigned technician name.
- The Administrator inbox receives new-issue and resolution notifications.
- The assigned technician inbox receives an assignment notification.
- The reporter inbox receives acknowledgement and resolution updates.
- The Administrator inbox receives a one-time escalation notification when an issue remains open for more than 24 hours.
- Use the demo inbox selector to view Administrator, Technician, or Operator notifications. The assigned technician name must match the selected inbox name.

Prototype limitations: the inbox selector is a demonstration identity switch, not authentication or role-based access control. Notifications are in-app only; no email, SMS, browser push, or background scheduler is configured. The 24-hour escalation is evaluated when the notifications endpoint is polled, so it is not guaranteed to fire while nobody is using the application. Add authenticated accounts, a scheduled worker, and a delivery provider before production deployment.
