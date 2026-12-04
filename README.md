# ControlLens

AI-powered compliance decision consistency and control testing platform. Upload your policy documents, log compliance cases, and let AI analyze them — surfacing citations, discrepancies, and actionable recommendations.

## Tech Stack

- **Framework:** Next.js 14 (App Router, TypeScript)
- **Database:** Neon (Serverless PostgreSQL)
- **AI:** Groq API (openai/gpt-oss-120b)
- **PDF Processing:** unpdf
- **Styling:** Tailwind CSS
- **Auth:** JWT (jose) with httpOnly cookies, bcryptjs password hashing

## Local Setup

### Prerequisites

- Node.js 18+
- A [Neon](https://neon.tech) database
- A [Groq](https://console.groq.com) API key

### Install

```bash
git clone <your-repo-url>
cd controllens-ai
npm install
```

### Environment Variables

Create a `.env.local` file in the project root:

```
DATABASE_URL=postgresql://<user>:<password>@<host>/<database>?sslmode=require
JWT_SECRET=<a-random-base64-string-at-least-32-chars>
GROQ_API_KEY=gsk_...
```

Generate a JWT secret:

```bash
openssl rand -base64 32
```

### Database Setup

Run the SQL in `lib/schema.sql` in your Neon SQL Editor to create the required tables (`users`, `policies`, `cases`, `analyses`).

### Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Security Practices

- All API routes require authenticated sessions (JWT + UUID validation)
- Passwords are hashed with bcryptjs (cost factor 10)
- JWT cookies are set with `httpOnly`, `secure` (in production), and `sameSite: lax`
- JWT fallback secret is blocked in production — `JWT_SECRET` env var is required
- All database queries use parameterized tagged templates (Neon `sql` tag) — no raw string interpolation
- PDF uploads are validated for MIME type and capped at 5 MB
- API error responses return generic messages in production; full errors are logged server-side only
- Middleware validates JWT token integrity and UUID format, clearing stale cookies to prevent redirect loops
- `.env.local` is in `.gitignore` — secrets never reach the repository
