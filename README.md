# ShiftBridge

Voice-first shift handover and maintenance tracking for manufacturing teams. Built with FastAPI, SQLite and vanilla HTML/CSS/JavaScript.

## Features
- Structured shift handovers: machine, issue, severity, completed and pending actions.
- Browser speech-to-text for English (India), Hindi and Marathi where supported.
- Incoming-shift acknowledgment and issue resolution workflow.
- Dashboard, priority watch, repeated unresolved fault detection and machine overview.
- SQLite persistence, API validation, health endpoint and automated tests.

## Run locally
```bash
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\\Scripts\\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```
Open http://127.0.0.1:8000. API docs: http://127.0.0.1:8000/docs

## Tests
```bash
pytest -q
```

## Prototype limitations
Speech recognition depends on browser support and may use a browser vendor's speech service; it is not offline. This version does not claim LLM diagnosis, predictive maintenance, factory integrations, authentication, or production security. Use demo data only and never rely on this prototype as the sole safety or maintenance control.

## New
- 10 voice languages (browser support varies), note-to-form filling, read aloud, headings in English, Hindi, Marathi, Punjabi.
- Set `GEMINI_API_KEY` (free tier from Google AI Studio) for AI understanding of any language. Without it, keyword rules cover common English, Hindi, Marathi and Punjabi words.
- **AI record** sends up to 90 s of audio to Gemini (needs GEMINI_API_KEY). Live dictation is the browser fallback.
