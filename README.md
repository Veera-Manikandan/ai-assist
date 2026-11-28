<<<<<<< HEAD
# AI Study Doctor

An AI-powered personalized learning and knowledge-gap diagnosis platform. It follows the loop **Upload → Retrieve → Test → Diagnose → Plan → Re-test**.

## Features
- Student registration/login with JWT and a seeded judge demo account.
- PDF/TXT/pasted-text ingestion, chunking, source metadata and Gemini embeddings.
- Retrieval over the student's own uploaded material (cosine similarity over stored embeddings; lexical fallback when embeddings are unavailable).
- Topic extraction, source-grounded diagnostic MCQs with citations, answer evaluation and explanations.
- Topic-level weak/medium/strong report based on actual attempts.
- Adaptive revision plan based on topic accuracy, exam timeline and daily study availability.
- RAG explain-topic assistant with citations and an explicit “not in uploaded material” behavior when context is insufficient.
- Progress history dashboard.

## Requirements
- Node.js 18+ (20+ recommended)
- MongoDB local or MongoDB Atlas
- Gemini API key (recommended; the app has a deterministic offline fallback for demos without a key)

## Run locally

### 1. Backend
```bash
cd server
cp .env.example .env
# Edit MONGODB_URI, JWT_SECRET and GEMINI_API_KEY
npm install
npm run dev
```
Backend: `http://localhost:5000`  
Health check: `http://localhost:5000/api/health`

### 2. Frontend
Open a second terminal:
```bash
cd client
cp .env.example .env
npm install
npm run dev
```
Frontend: `http://localhost:5173`

## Demo login
- Email: `demo@studydoctor.ai`
- Password: `Study123!`

The demo account is seeded on first backend startup. If the account already exists with a different password, update it in MongoDB or delete that demo user and restart.

## Environment variables
Backend (`server/.env`):
- `PORT` – API port (default 5000)
- `MONGODB_URI` – MongoDB connection string
- `JWT_SECRET` – long random signing secret
- `GEMINI_API_KEY` – Google AI Studio API key; keep server-side only
- `CLIENT_URL` – allowed frontend origin
- `DEMO_EMAIL`, `DEMO_PASSWORD` – seeded judge credentials

Frontend (`client/.env`):
- `VITE_API_URL` – backend API base URL

## RAG and AI separation
1. **Ingestion:** PDF/text is extracted and split into source chunks. Each chunk retains material title and section/page metadata.
2. **Embedding:** Gemini `gemini-embedding-001` creates vectors. They are stored with the chunk in MongoDB.
3. **Retrieval:** user query is embedded; cosine similarity selects relevant chunks. If embeddings are unavailable, a lexical retrieval fallback ranks source chunks. No generative model is used to choose source evidence.
4. **Generation:** Gemini receives only retrieved excerpts plus a strict task instruction. Quiz questions, explanations, and chat answers must be grounded in those excerpts and include citations.
5. **Evaluation/diagnosis:** submitted responses are evaluated against retrieved source evidence. The report aggregates actual correct/incorrect answers by topic; weak <50%, medium 50–79%, strong ≥80%. Untested topics remain untested rather than being guessed.
6. **Planning:** plan generation receives the measured topic report and the student's available time. Re-taking a quiz updates the report, so the next plan adapts.

## API overview
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `POST /api/materials`, `GET /api/materials`, `DELETE /api/materials/:id`
- `GET /api/topics`
- `POST /api/quiz/generate`, `POST /api/quiz/submit`
- `GET /api/report`, `GET /api/progress`
- `POST /api/plan`, `POST /api/chat`
- `PUT /api/settings`

## Notes / limitations to disclose honestly
- Scanned/image-only PDFs need OCR; this version expects text-based PDFs.
- Page/section citations are derived from extracted text chunk boundaries, not guaranteed printed PDF page numbers in every PDF.
- For a real class-wide deployment, add teacher roles, access control, audit logs, background ingestion jobs, OCR, and managed vector indexing. The present version is a student-focused submission MVP.
- The offline fallback keeps the application demonstrable without an API key, but full-quality semantic retrieval and AI generation require a valid Gemini API key.
=======
# ai-assist
>>>>>>> origin/main
