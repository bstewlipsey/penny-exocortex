# Penny Lean 4 Verifier (Cloud Run)

### Plain-English Guide
Your live Firebase website (`<YOUR_FIREBASE_PROJECT_ID>.web.app`) only stores static web files—it cannot run the Lean 4 compiler by itself. This tiny helper folder packages the real Lean 4 compiler so Google Cloud Run can run it for your live site.

### Quick Deploy Steps
1. Open a terminal in this `lean-verifier` folder with Google Cloud CLI (`gcloud`) signed into your Firebase/Google Cloud project (`<YOUR_FIREBASE_PROJECT_ID>`).
2. Deploy to Cloud Run:
   ```bash
   gcloud run deploy penny-lean-verifier --source . --project <YOUR_FIREBASE_PROJECT_ID> --region us-central1 --allow-unauthenticated --memory 1Gi --timeout 30
   ```
3. Copy the HTTPS service URL Cloud Run prints out (for example, `https://penny-lean-verifier-xxxxx-uc.a.run.app`).
4. Open Penny (`/console`), tap `⋯` -> **Lean 4 Verifier**, paste that URL, and tap **Save Verifier URL**.

### Endpoints
- `GET /health` — returns `{ ok, available, backend: "lean4", engine: "cloud_run", lean_version }`
- `POST /verify` — accepts `{ "lean_code": "..." }`, rejects `sorry`/`admit` (`ERR_LEAN_SORRY_DETECTED`), runs `lean` on a temp `.lean` file, and returns `{ ok, backend, engine, lean_version, exit_code, duration_ms, stdout, stderr, diagnostics, code, error }`.
