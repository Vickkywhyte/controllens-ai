# ControlLens Technical Handover Document

> **Date:** 2026-12-07
> **Status:** Active development, pre-production
> **Branch:** `master` (main branch is `main`)

---

## 1. Project Overview

**ControlLens** is a full-stack AI-powered compliance platform that solves a critical enterprise problem: **ensuring consistency in human compliance decisions across an organization**.

Compliance analysts make decisions (Approve / Reject / Escalate) on cases involving regulations like AML (Anti-Money Laundering), KYC (Know Your Customer), and sanctions screening. These decisions must be consistent with the organization's written policies and with how similar past cases were handled. ControlLens automates this by:

1. Ingesting PDF policy documents, extracting their text, and storing them organized by regulatory framework/category.
2. Logging compliance cases with evidence descriptions.
3. Running AI analysis that evaluates each case against the relevant policies, comparing it to similar historical cases via vector similarity search, and returning a structured verdict with citations, discrepancy flags, and a consistency assessment.

The platform is multi-tenant (data is scoped by `org_id` throughout via application-level isolation).

---

## 2. Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| **Framework** | Next.js 14.2.35 (App Router) | Full-stack React framework |
| **Language** | TypeScript 5.x | Type safety |
| **Styling** | Tailwind CSS 3.4.x | Utility-first CSS |
| **Icons** | lucide-react 1.84.x | Icon library |
| **Database** | Neon (serverless Postgres) via `@neondatabase/serverless` 1.2.x | Cloud Postgres with HTTP driver |
| **Vector Search** | pgvector extension + `pgvector` 0.3.x npm package | Cosine similarity on 384-dim embeddings |
| **Embeddings** | `@xenova/transformers` 2.17.x with `Xenova/all-MiniLM-L6-v2` | Local 384-dimensional sentence embeddings |
| **LLM** | Groq SDK 1.6.x with `openai/gpt-oss-120b` model | AI compliance analysis |
| **PDF Parsing** | `unpdf` 2.2.x (`extractText`, `getDocumentProxy`) | Server-side PDF text extraction |
| **Auth (JWT)** | `jose` 6.2.x | HS256 JWT creation and verification |
| **Auth (Passwords)** | `bcryptjs` 3.0.x | Password hashing (cost factor 10) |
| **Package Manager** | pnpm | Dependency management (`pnpm-lock.yaml` present) |

### Environment Variables (`.env.local`)

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | Yes | Neon Postgres connection string |
| `JWT_SECRET` | Production only | HMAC key for JWT signing. Falls back to `'fallback-secret-change-in-production'` in dev |
| `GROQ_API_KEY` | Yes (for analysis) | API key for the Groq inference platform |

### Webpack / Next.js Config (`next.config.mjs`)

Custom webpack config handles two issues:
- **`sharp` and `onnxruntime-node`** are externalized from server bundles to prevent binary parsing errors.
- **`@xenova/transformers`** is listed in `experimental.serverComponentsExternalPackages` (the Next.js 14 key; Next.js 15+ uses `serverExternalPackages`).
- A test PDF bundled with `unpdf` is aliased to `false` to prevent build errors.

---

## 3. Database Schema

Defined in `lib/schema.sql`. All primary keys are UUIDs via `gen_random_uuid()`. The pgvector extension is enabled for embedding similarity search.

### 3.1 `users`

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, default `gen_random_uuid()` | |
| `email` | TEXT | UNIQUE, NOT NULL | Used as login identifier |
| `password_hash` | TEXT | NOT NULL | bcrypt hash (cost 10) |
| `name` | TEXT | NOT NULL | Display name |
| `created_at` | TIMESTAMPTZ | default `NOW()` | |

### 3.2 `policies`

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK | |
| `user_id` | UUID | FK -> `users(id)` ON DELETE CASCADE | Tenant isolation |
| `title` | TEXT | NOT NULL | User-provided document name |
| `content` | TEXT | NOT NULL | Extracted PDF full text |
| `category` | TEXT | NOT NULL, default `'General'` | Policy framework grouping (e.g., "AML Framework") |
| `filename` | TEXT | nullable | Original uploaded PDF filename |
| `version` | INTEGER | NOT NULL, default 1 | Incremented on update |
| `is_active` | BOOLEAN | NOT NULL, default TRUE | FALSE = superseded by a newer version |
| `created_at` | TIMESTAMPTZ | default `NOW()` | |

**Versioning pattern:** On update (PUT), the old row is set to `is_active = false` and a new row is inserted with `version = old.version + 1`. All queries filter on `is_active = true`.

### 3.3 `cases`

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK | |
| `user_id` | UUID | FK -> `users(id)` ON DELETE CASCADE | |
| `case_reference` | TEXT | NOT NULL | Human-readable ID (e.g., "KYC-2024-0042") |
| `analyst_name` | TEXT | nullable | Optional |
| `decision` | TEXT | nullable | Initially the analyst's manual decision (Approve/Reject/Escalate); overwritten by AI verdict (COMPLIANT/NON_COMPLIANT/REQUIRES_REVIEW) after analysis |
| `evidence` | TEXT | NOT NULL | Free-text description of the compliance situation |
| `policy_category` | TEXT | nullable | If set, analysis is scoped to this policy category only. NULL = auto-detect across all categories |
| `embedding` | vector(384) | nullable | Sentence embedding of `evidence`, generated asynchronously after case creation |
| `created_at` | TIMESTAMPTZ | default `NOW()` | |

### 3.4 `analyses`

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK | |
| `user_id` | UUID | FK -> `users(id)` ON DELETE CASCADE | |
| `case_id` | UUID | FK -> `cases(id)` ON DELETE CASCADE | |
| `result` | JSONB | NOT NULL, default `'{}'` | Full `AnalysisResult` object from the LLM |
| `created_at` | TIMESTAMPTZ | default `NOW()` | |

### Entity Relationships

```
users 1──* policies    (user_id FK)
users 1──* cases       (user_id FK)
users 1──* analyses    (user_id FK)
cases 1──* analyses    (case_id FK)
```

---

## 4. API Architecture

All API routes live under `app/api/`. All data-access routes use `export const runtime = 'nodejs'` to ensure access to full Node.js APIs (required by `unpdf`, `@xenova/transformers`, and `bcryptjs`).

Every route authenticates via `getCurrentUser()` from `lib/auth.ts`, which reads the `auth-token` httpOnly cookie, verifies the JWT, and validates the `userId` is a UUID.

### 4.1 Authentication Routes

#### `POST /api/auth/register`
- **File:** `app/api/auth/register/route.ts`
- **Body:** `{ fullName: string, email: string, password: string }`
- **Validation:** All fields required, password min 8 chars, email uniqueness check
- **Flow:** Hash password with bcrypt -> insert into `users` -> validate returned `id` is UUID -> create JWT via `createToken()` -> set httpOnly cookie via `setAuthCookie()`
- **Response:** `{ success: true, user: { id, email, name } }`

#### `POST /api/auth/login`
- **File:** `app/api/auth/login/route.ts`
- **Body:** `{ email: string, password: string }`
- **Flow:** Look up user by email -> `bcrypt.compare()` -> validate UUID -> create JWT -> set cookie
- **Response:** `{ user: { id, email, name } }`

#### `POST /api/auth/logout`
- **File:** `app/api/auth/logout/route.ts`
- **Body:** None
- **Flow:** Calls `clearAuthCookie()` (sets cookie maxAge to 0)
- **Response:** `{ success: true }`

### 4.2 Policies Routes

**File:** `app/api/policies/route.ts`

#### `GET /api/policies`
- **Returns:** All active policies for the current user, ordered by `category, title, created_at DESC`
- **Response:** `{ policies: Policy[] }` (excludes `content` column in the select for listing)

#### `POST /api/policies`
- **Content-Type:** `multipart/form-data`
- **Fields:** `name` (string), `category` (string, defaults to `'General'`), `file` (one or more PDF files via `formData.getAll('file')`)
- **Validation:** `validatePdf()` checks MIME type (`application/pdf`) and size (5 MB max via `MAX_FILE_SIZE`)
- **Flow:** For each file: `extractPdfText()` using `unpdf` (`getDocumentProxy` -> `extractText` with `mergePages: true`) -> insert into `policies` with extracted text as `content`
- **Response:** `{ policy: Policy }` for single file, `{ policies: Policy[] }` for multiple

#### `PUT /api/policies`
- **Content-Type:** `multipart/form-data`
- **Fields:** `id` (UUID of existing policy), `file` (replacement PDF)
- **Flow:** Validate UUID via `isValidUUID()` -> fetch existing active policy -> extract new PDF text -> set old row `is_active = false` -> insert new row with `version + 1`, carrying forward `title` and `category` from the old row
- **Response:** `{ policy: Policy }` (the new version)

#### `DELETE /api/policies`
- **Body:** `{ id: string }` (UUID)
- **Flow:** Validate UUID -> verify ownership -> hard delete (`DELETE FROM policies`)
- **Response:** `{ success: true }`

### 4.3 Cases Routes

**File:** `app/api/cases/route.ts`

#### `GET /api/cases`
- **Returns:** All cases for the current user, ordered by `created_at DESC`
- **Columns returned:** `id, case_reference, analyst_name, decision, evidence, policy_category, created_at`
- **Response:** `{ cases: Case[] }`

#### `POST /api/cases`
- **Body:** `{ case_reference: string, evidence: string, decision: string, analyst_name?: string, policy_category?: string }`
- **Validation:** `case_reference`, `evidence`, and `decision` are required. `policy_category` of `"Auto"` or empty string is normalized to `null`.
- **Flow:** Insert case -> asynchronously generate 384-dim embedding of `evidence` via `generateEmbedding()` -> store embedding as `vector(384)` using `::vector` cast
- **Response:** `{ case: Case }` (status 201)

### 4.4 Analysis Route

**File:** `app/api/analyze/route.ts`

#### `POST /api/analyze`
- **Body:** `{ case_id: string }` (UUID)
- **Validation:** `isValidUUID(case_id)`
- **Flow:** (see Section 5 for detailed mechanics)
  1. Fetch the case (including `policy_category` and `embedding`)
  2. Generate or reuse embedding for similarity search
  3. Call `findSimilarCases()` for the top 3 similar cases by cosine similarity
  4. Fetch policies: filtered by `policy_category` if set, or all active policies if null
  5. Build structured LLM prompt with policies grouped by category, similar cases context, and auto-detect instruction (when no category targeted)
  6. Call Groq API (`openai/gpt-oss-120b`, temperature 0.1, max_tokens 2000, `response_format: { type: 'json_object' }`)
  7. Parse JSON response, fall back to DB-sourced similar cases if LLM didn't populate them
  8. Persist: update `cases.decision` with AI verdict, insert full result into `analyses`
- **Response:** `{ analysis: AnalysisResult & { case_id: string } }`

---

## 5. Core Mechanics (The "Secret Sauce")

### 5.1 Vector Search — The Decision Consistency Engine

**Purpose:** Find historically similar compliance cases so the AI can assess whether the current decision is consistent with precedent.

**Embedding Generation** (`lib/embeddings.ts`):
- Uses `@xenova/transformers` with the `Xenova/all-MiniLM-L6-v2` model (384 dimensions)
- The model is lazy-loaded once via `getExtractor()` and cached in the module-level `extractor` variable
- `generateEmbedding(text)` runs mean pooling with normalization, returning a `number[]` of length 384
- Returns `[]` on failure (graceful degradation)

**Embedding Storage:**
- When a case is created (`POST /api/cases`), after the row is inserted, `generateEmbedding(evidence)` runs and the result is stored: `UPDATE cases SET embedding = ${vectorStr}::vector WHERE id = ${id}`
- The vector string format is `[0.123,0.456,...]` cast to `::vector`

**Similarity Search** (`lib/consistency.ts`):
- `findSimilarCases(sql, caseId, orgId, embedding)` queries using pgvector's cosine distance operator `<=>`
- Formula: `1 - (embedding <=> ${vectorStr}::vector) AS similarity` (converts distance to similarity score 0-1)
- Excludes the current case (`WHERE id != ${caseId}`) and rows without embeddings
- Returns the top 3 most similar cases ordered by ascending cosine distance
- Returns the `SimilarCase` interface: `{ id, case_reference, decision, evidence, similarity }`

**Embedding Reuse in Analysis:**
- The analyze route first checks if the case already has an embedding stored: `complianceCase.embedding`
- If yes, it parses the stored vector string back into a `number[]`
- If not, it generates a fresh embedding and persists it
- This avoids redundant model inference

### 5.2 PDF Parsing

**Library:** `unpdf` (uses `pdf.js` under the hood without Node.js binary dependencies)

**Function:** `extractPdfText(file: File)` in `app/api/policies/route.ts`
```
1. file.arrayBuffer() -> Uint8Array
2. getDocumentProxy(uint8Array) -> pdf document proxy
3. extractText(pdf, { mergePages: true }) -> { text: string }
4. Return text.trim()
```

**Validation:** `validatePdf(file)` checks:
- MIME type must be exactly `application/pdf`
- File size must be <= 5 MB (`MAX_FILE_SIZE = 5 * 1024 * 1024`)

The extracted full text is stored in the `policies.content` column for later use in LLM prompts.

### 5.3 AI Prompt Construction and Policy Category Routing

The prompt is built in `app/api/analyze/route.ts` with the following structure:

**Step 1 — Policy Category Routing:**
```typescript
const targetCategory = complianceCase.policy_category as string | null;

// If a specific category is set, only fetch those policies:
const policyRows = targetCategory
  ? sql`...WHERE is_active = true AND category = ${targetCategory}...`
  : sql`...WHERE is_active = true ORDER BY category, title`;
```

**Step 2 — Policy Grouping:**
Policies are grouped into a `Map<string, { title, content, filename }[]>` by category, then formatted as:
```
CATEGORY: AML Framework

DOCUMENT 1: aml-policy.pdf
[extracted text, truncated to 2000 chars per document]

DOCUMENT 2: aml-guidelines.pdf
[text...]

---

CATEGORY: Sanctions
...
```

**Step 3 — Auto-Detect Instruction:**
When `targetCategory` is null (auto-detect mode), this instruction is prepended:
```
IMPORTANT: Multiple policy categories are provided. First, determine which
category of policy is most relevant to this case evidence, then focus your
analysis on that category.
```

**Step 4 — Similar Cases Context:**
If `findSimilarCases()` returned results, a "Similar Historical Cases" section is injected:
```
## Similar Historical Cases
The following cases have similar evidence. Evaluate whether the analyst's
decision on the current case is consistent with these precedents.
1. Reference: KYC-2024-0042 | Decision: Approve | Evidence: [truncated to 500 chars]
```

**Step 5 — Full Prompt Assembly:**
```
You are an expert compliance analyst. Analyze the following compliance case
against the provided policies.
[auto-detect instruction if applicable]
[similar cases context if any]

## Case
Reference: {case_reference}
Evidence: {evidence}

## Policies
[grouped policy summaries]

Provide a thorough analysis in the following JSON format (respond ONLY with valid JSON):
{
  "reasoning": "...",
  "decision": "COMPLIANT | NON_COMPLIANT | REQUIRES_REVIEW",
  "confidence": <0-100>,
  "consistency_flag": <boolean>,
  "similar_cases": [...],
  "citations": [...],
  "discrepancy_flags": [...]
}
```

**Step 6 — LLM Call:**
```typescript
groq.chat.completions.create({
  model: 'openai/gpt-oss-120b',
  messages: [{ role: 'user', content: prompt }],
  response_format: { type: 'json_object' },
  temperature: 0.1,
  max_tokens: 2000,
})
```

**Step 7 — Fallback Logic:**
- If the LLM didn't populate `similar_cases`, the route falls back to the DB-sourced similar cases from `findSimilarCases()`
- If `consistency_flag` is undefined, it defaults to `false`

**Step 8 — Persistence:**
- `cases.decision` is updated with the AI's verdict (overwriting the analyst's manual decision)
- The full `analysisData` object is inserted into `analyses.result` as JSONB

---

## 6. UI/UX Flow

### 6.1 Application Structure

The app uses Next.js 14 route groups:
- `(auth)` group: `/login` and `/register` pages (unauthenticated)
- `(dashboard)` group: `/dashboard/*` pages (authenticated, behind middleware)

**Middleware** (`middleware.ts`):
- Imports `verifyToken` from `lib/auth-edge.ts` (Edge-compatible, no `cookies()` import)
- Protects all `/dashboard/*` routes: redirects to `/login` if not authenticated, clears stale cookie
- Redirects authenticated users away from `/login` and `/register` to `/dashboard`

**Dashboard Layout** (`app/(dashboard)/layout.tsx`):
- Responsive sidebar with navigation: Overview, Policies, Cases, Analysis
- Mobile hamburger menu with overlay
- Logout button calls `POST /api/auth/logout` then redirects to `/login`

### 6.2 User Journey

#### Step 1: Registration
- **Page:** `/register` (`app/(auth)/register/page.tsx`)
- **Fields:** Full name, email, password (min 8 chars)
- **API:** `POST /api/auth/register` with `{ fullName, email, password }`
- **On success:** Auto-redirects to `/dashboard`

#### Step 2: Dashboard Overview
- **Page:** `/dashboard` (`app/(dashboard)/dashboard/page.tsx`)
- **Server Component** (the only one; all others are `'use client'`)
- **Shows 4 stat cards:** Policies Uploaded, Total Cases, Cases Decided, AI Analyses Run
- **Shows a "Getting Started" guide** with the 3-step workflow

#### Step 3: Upload Policies
- **Page:** `/dashboard/policies` (`app/(dashboard)/dashboard/policies/page.tsx`)
- **Upload form:** Document name, policy category/framework (free-text input, defaults to "AML Framework"), multi-file PDF picker
- **Display:** Policies grouped by category with `FolderOpen` icons, each showing title, version badge, filename, date
- **Actions per document:** Update (upload new version via inline form), Delete (with confirmation dialog)
- **State:** `grouped` is computed via `useMemo` from `policies` array into `Map<string, Policy[]>`

#### Step 4: Log Cases
- **Page:** `/dashboard/cases` (`app/(dashboard)/dashboard/cases/page.tsx`)
- **Form fields:** Case reference, analyst name (optional), decision (Approve/Reject/Escalate dropdown), **policy framework** (dropdown: "Auto-detect (Recommended)" + all distinct categories from policies API), evidence textarea
- **Categories fetched from:** `GET /api/policies` -> extract distinct `category` values -> sorted alphabetically
- **Display:** Case list with decision badges (color-coded: emerald=Approve/COMPLIANT, red=Reject/NON_COMPLIANT, amber=Escalate/REQUIRES_REVIEW), analyst name, targeted framework label, evidence preview (2-line clamp), date

#### Step 5: Run AI Analysis
- **Page:** `/dashboard/analysis` (`app/(dashboard)/dashboard/analysis/page.tsx`)
- **Case selector:** Dropdown populated from `GET /api/cases`
- **"Run analysis" button:** Calls `POST /api/analyze` with `{ case_id }`
- **Results display (top to bottom):**
  1. **Decision banner** — COMPLIANT (green) / NON_COMPLIANT (red) / REQUIRES_REVIEW (amber) with confidence percentage
  2. **Consistency banner** — green "Decision Consistent" or red "Inconsistency Detected" (driven by `consistency_flag`)
  3. **Similar Historical Cases** — cards showing reference, decision badge, similarity percentage, evidence summary
  4. **Reasoning** — full text of the AI's analysis (whitespace preserved)
  5. **Policy Citations** — policy name, blockquote excerpt, relevance explanation
  6. **Discrepancy Flags** — issue, severity badge (low/medium/high), recommendation

---

## 7. Authentication Architecture

Two auth modules exist to handle the Edge/Node.js runtime split:

### `lib/auth.ts` (Node.js only — used by API routes)
- **Exports:** `createToken()`, `verifyToken()`, `getCurrentUser()`, `setAuthCookie()`, `clearAuthCookie()`, `isValidUUID()`
- `createToken()`: Creates HS256 JWT with `{ userId, email }`, 7-day expiry via `jose.SignJWT`
- `getCurrentUser()`: Reads `auth-token` cookie via `next/headers` `cookies()`, verifies JWT, validates UUID format
- `setAuthCookie()`: httpOnly, secure in production, sameSite lax, 7-day maxAge
- `isValidUUID()`: Regex validation `/^[0-9a-f]{8}-...$/i` — rejects legacy integer-based JWTs

### `lib/auth-edge.ts` (Edge-compatible — used by middleware)
- **Exports:** `verifyToken()` only
- No `cookies()`, no `SignJWT`, no `bcrypt` — only `jwtVerify` from `jose`
- Identical UUID validation and JWT_SECRET handling
- Created to avoid `CompressionStream` Edge Runtime warnings

---

## 8. TypeScript Interfaces

Defined in `types/index.ts`:

| Interface | Used By |
|-----------|---------|
| `User` | Auth responses |
| `Policy` | Policies page, policies API |
| `Case` | Cases page, analysis page, cases API |
| `CaseStatus` | Case status type union (DRAFT/SUBMITTED/UNDER_REVIEW/COMPLETED) |
| `CaseEvidence` | Evidence upload tracking |
| `QaScorecard` | Scorecard templates |
| `QaCriterion` | Individual scorecard criteria |
| `QaResult` | Criterion result type (PASS/FAIL/PARTIAL/NA) |
| `QaAnswer` | Per-criterion reviewer answers |
| `QaReview` | Reviewer assessment of a case |
| `AiRunStatus` | AI run status type (QUEUED/PROCESSING/COMPLETED/FAILED) |
| `AiRun` | AI assessment execution tracking |
| `AiFinding` | Per-criterion AI outcomes |
| `Citation` | Analysis result display |
| `DiscrepancyFlag` | Analysis result display |
| `SimilarCaseRef` | Analysis result display |
| `AnalysisResult` | Analysis page, analyze API response, stored in `analyses.result` JSONB |

---

## 9. File Structure

```
controllens-ai/
  app/
    layout.tsx                          # Root layout (Inter font, metadata)
    page.tsx                            # Landing page (public)
    globals.css                         # Tailwind imports
    (auth)/
      login/page.tsx                    # Login form (client component)
      register/page.tsx                 # Registration form (client component)
    (dashboard)/
      layout.tsx                        # Sidebar + mobile nav (client component)
      dashboard/
        page.tsx                        # Overview stats (SERVER component)
        policies/page.tsx               # Policy management (client component)
        cases/page.tsx                  # Case logging + intake (client component)
        cases/[id]/qa/page.tsx          # QA review workspace (client component)
        analysis/page.tsx               # AI analysis runner (client component)
    api/
      auth/
        register/route.ts              # POST — user registration
        login/route.ts                 # POST — user login
        logout/route.ts                # POST — clear auth cookie
      policies/route.ts                # GET, POST, PUT, DELETE — policy CRUD
      cases/route.ts                   # GET, POST — case CRUD
      cases/[id]/submit/route.ts       # POST — submit case (DRAFT → SUBMITTED)
      cases/[id]/evidence/route.ts     # GET, POST — evidence file management
      cases/[id]/qa/route.ts           # GET, POST — QA review CRUD
      cases/[id]/qa/submit/route.ts    # POST — submit QA review
      cases/[id]/ai-findings/route.ts  # GET — AI findings for a case
      scorecards/route.ts              # GET, POST — scorecard management
      scorecards/[id]/criteria/route.ts # GET — criteria for a scorecard
      analyze/route.ts                 # POST — AI analysis engine (criterion-mapped)
  lib/
    auth.ts                            # Node.js auth (JWT create/verify, cookies)
    auth-edge.ts                       # Edge auth (JWT verify only)
    db.ts                              # Neon database connection
    embeddings.ts                      # Sentence embedding generation
    consistency.ts                     # Vector similarity search
    schema.sql                         # Database schema definition
    migrations/
      run_001.mjs                      # Migration 001: Multi-Tenant Foundation
      run_002.mjs                      # Migration 002: Case & Evidence Management
      run_003.mjs                      # Migration 003: QA Workspace & Scorecards
      run_004.mjs                      # Migration 004: Independent AI Assessment
  middleware.ts                        # Route protection
  types/
    index.ts                           # Shared TypeScript interfaces
  next.config.mjs                      # Webpack + external packages config
  package.json
  pnpm-lock.yaml
  pnpm-workspace.yaml
  tailwind.config.ts
  tsconfig.json
```

---

## 10. Known Limitations and Next Steps

### Current Limitations

1. **No analysis history view.** Each analysis run is persisted to `analyses` table, but there is no UI to browse past analyses for a case. The analysis page only shows the most recent run.

2. **~~Decision overwrite.~~** ✅ FIXED in Phase 1. The `analyst_decision` column now preserves the human decision. The analyze route no longer overwrites `cases.decision`; the AI verdict lives exclusively in `analyses.result` JSONB.

3. **Embedding generation is synchronous-ish.** After case creation, the embedding is generated in the same request. For very large evidence texts, this adds latency to the POST response (the case row is returned before embedding finishes, but the request doesn't complete until it does).

4. **No pagination.** All GET endpoints return all records. For users with hundreds of cases/policies, this will degrade performance.

5. **Policy content truncation.** Each policy document's content is truncated to 2,000 characters in the LLM prompt. Long policies lose their tail content.

6. **~~Cross-tenant similarity search.~~** ✅ FIXED in Phase 1. `findSimilarCases()` now requires and filters by `org_id`, preventing cross-tenant data leakage.

7. **No test suite.** There are no unit tests, integration tests, or end-to-end tests.

8. **Policy category on cases is free-text via dropdown.** If a policy category is renamed or deleted, existing cases referencing the old category name will fail to find matching policies during analysis.

### Recommended Next Features

1. **~~QA Reviews / Audit Trail.~~** ✅ DONE in Phases 3-4. QA scorecards, reviews, and independent AI assessments with three-way reconciliation (Analyst → QA → AI).

2. **Remediation Tracking.** When discrepancy flags are raised, allow users to log remediation actions, track their status (Open / In Progress / Resolved), and link them back to the original analysis.

3. **Analysis History Page.** Add a UI to browse all past analyses for a given case, compare verdicts over time, and see how the AI's decision changed as policies were updated.

4. **~~Preserve Analyst Decision.~~** ✅ DONE in Phase 1. `analyst_decision` column added; both human and AI decisions are now preserved.

5. **Pagination and Search.** Add cursor-based pagination to GET endpoints and full-text search for cases and policies.

6. **~~Org-scoped similarity search.~~** ✅ DONE in Phase 1. `findSimilarCases()` now filters by `org_id`.

7. **~~Role-Based Access Control (RBAC).~~** ✅ FOUNDATION in Phase 1. `organizations` and `memberships` tables with role CHECK constraint (owner/admin/analyst/reviewer). Role enforcement middleware is a future step.

8. **Background Embedding Jobs.** Move embedding generation to a background queue so case creation is instant, and embeddings are computed asynchronously.

9. **Policy Diff View.** When a policy is versioned, show a diff between the old and new extracted text to help users understand what changed.

10. **Export / Reporting.** Generate PDF or CSV compliance reports from analysis results for regulatory submissions.

---

## 11. Running the Project

```bash
# Install dependencies
pnpm install

# Approve native build scripts if prompted
pnpm approve-builds

# Set up environment variables
cp .env.example .env.local
# Edit .env.local with your DATABASE_URL, JWT_SECRET, GROQ_API_KEY

# Run the schema migration in Neon SQL Editor
# (copy and paste lib/schema.sql)

# Start development server
pnpm dev

# Production build
pnpm build
pnpm start
```

### Migration for existing databases

**Multi-tenant migration (Phase 1):** Run `lib/migrations/001_multi_tenant.sql` in sections:
1. Run Steps 1A + 1B (create tables, add nullable columns) — safe, additive
2. Run Step 1C (PL/pgSQL backfill — creates personal orgs for each user, links records)
3. Run the verification queries (all must return 0)
4. Run Step 1D (enforce NOT NULL, add indexes)
5. Deploy updated code

If the database already exists but is missing the `policy_category` column:

```sql
ALTER TABLE cases ADD COLUMN policy_category TEXT;
```

---

## 12. Phase 1 Changelog — Multi-Tenant Foundation

**Date:** 2026-12-07

### New tables
- `organizations` — tenant boundary (id, name, slug, plan)
- `memberships` — user ↔ org link with roles (owner/admin/analyst/reviewer)

### Schema changes
- `policies`, `cases`, `analyses` — added `org_id UUID NOT NULL FK → organizations(id)`
- `cases` — added `analyst_decision TEXT` to preserve the human decision separately

### Auth
- JWT payload expanded: `{ userId, email }` → `{ userId, email, orgId }`
- `lib/auth.ts` and `lib/auth-edge.ts` both validate `orgId` as UUID on verify
- Register route creates a personal org + owner membership on signup
- Login route looks up the user's org via memberships table
- **Breaking:** Existing JWTs without `orgId` are rejected — users must re-login after migration

### Data isolation (security fix)
- **All** SELECT/UPDATE/DELETE queries across policies, cases, analyses, and dashboard now filter on `org_id` instead of `user_id`
- `findSimilarCases()` now requires and filters by `org_id` — cross-tenant vector search is no longer possible
- `user_id` is still written on INSERT for audit/ownership

### Decision preservation (data integrity fix)
- Analyze route no longer overwrites `cases.decision` with the AI verdict
- AI results are stored exclusively in `analyses.result` JSONB
- On case creation, the analyst's decision is written to both `analyst_decision` (permanent audit record) and `decision`
- Migration backfills `analyst_decision` from existing decisions matching analyst vocabulary (Approve/Reject/Escalate)

### Bug fixes
- Fixed pre-existing build failure: `[...new Set()]` → `Array.from(new Set())` in cases page (TypeScript downlevelIteration)

### Indexes added
- `idx_policies_org_active`, `idx_policies_org_user`, `idx_cases_org`, `idx_cases_org_user`, `idx_analyses_org_case`, `idx_memberships_user`, `idx_memberships_org`

### Known limitations (unchanged)
- No role enforcement middleware yet (roles exist in DB but are not checked on API routes)
- No transaction wrapping on register (user + org + membership are 3 separate INSERTs)
- No pagination on GET endpoints
- Policy content still truncated to 2,000 chars in LLM prompts
- No test suite

---

## 13. Phase 2 Changelog — Case & Evidence Management

**Date:** 2026-12-07

### New tables
- `case_evidence` — PDF uploads linked to cases (id, org_id, case_id, filename, file_type, file_size, extracted_text, uploaded_at)

### Schema changes
- `cases` — added `investigation_narrative TEXT`, `risk_assessment TEXT`, `decision_rationale TEXT`, `status TEXT NOT NULL DEFAULT 'DRAFT'`

### Case status workflow
- Status values: `DRAFT` → `SUBMITTED` → `UNDER_REVIEW` → `COMPLETED`
- Cases created as DRAFT; submit route transitions to SUBMITTED; analyze route manages UNDER_REVIEW → COMPLETED

### New API routes
- `POST /api/cases/[id]/submit` — transitions DRAFT → SUBMITTED, blocks if not DRAFT
- `GET/POST /api/cases/[id]/evidence` — list and upload PDF evidence (max 10 files, 10MB each), text extracted via `unpdf`

### Updated routes
- `POST /api/cases` — accepts new fields (narrative, risk, rationale), sets status=DRAFT
- `GET /api/cases` — returns all new fields including status
- `POST /api/analyze` — enforces status=SUBMITTED before running

### UI changes
- Cases page: richer intake form with narrative/risk/rationale textareas, PDF evidence upload, three-step workflow (create → upload → submit)
- Cases list: status badges (DRAFT/SUBMITTED/UNDER_REVIEW/COMPLETED) alongside analyst decisions

### Migration
- `lib/migrations/run_002.mjs` — adds columns, creates table, backfills status (cases with analyses → COMPLETED, cases with decision but no analysis → SUBMITTED)

---

## 14. Phase 3 Changelog — QA Workspace & Scorecards

**Date:** 2026-12-07

### New tables
- `qa_scorecards` — reusable review templates (id, org_id, name, review_type, description)
- `qa_criteria` — criteria within a scorecard (id, scorecard_id, criterion_name, description, weight, is_mandatory, sort_order)
- `qa_reviews` — a reviewer's assessment of a case (id, org_id, case_id, reviewer_id, scorecard_id, overall_score, final_outcome, status, submitted_at)
- `qa_answers` — per-criterion results (id, qa_review_id, criterion_id, result [PASS/FAIL/PARTIAL/NA], reviewer_comment)

### Seed data
- "Standard AML Scorecard" with 5 criteria: Customer Due Diligence, Transaction Monitoring, SAR Filing Assessment, Evidence Completeness, Policy Adherence

### New API routes
- `GET/POST /api/scorecards` — list and create scorecards with inline criteria
- `GET /api/scorecards/[id]/criteria` — fetch criteria for a scorecard
- `GET/POST /api/cases/[id]/qa` — get existing QA review, create/update draft review with auto-scoring
- `POST /api/cases/[id]/qa/submit` — submit + lock QA review; validates mandatory criteria; computes PASS/FAIL final outcome

### UI changes
- New QA workspace page: `app/(dashboard)/dashboard/cases/[id]/qa/page.tsx`
  - Three-panel layout: left (case details + evidence), center (scorecard with PASS/FAIL/PARTIAL/NA toggle buttons + comments), right (AI findings)
  - Save draft / submit workflow with mandatory criteria validation
- Cases list: "Start QA" / "View QA" buttons for SUBMITTED/UNDER_REVIEW/COMPLETED cases

### Migration
- `lib/migrations/run_003.mjs` — creates 4 tables, seeds default scorecard per org

---

## 15. Phase 4 Changelog — Independent AI Assessment

**Date:** 2026-12-07

### New tables
- `ai_runs` — tracks each AI assessment (id, org_id, case_id, model, prompt_version, status [QUEUED/PROCESSING/COMPLETED/FAILED], token_usage, processing_time_ms, error_message, started_at, completed_at)
- `ai_findings` — per-criterion AI outcomes (id, ai_run_id, criterion_id, outcome [PASS/FAIL/PARTIAL/NA], explanation, policy_reference, evidence_reference, confidence)

### Refactored analyze route
- Creates `ai_run` record with full lifecycle tracking (QUEUED → PROCESSING → COMPLETED/FAILED)
- New prompt version (`v2-criterion-mapped`): AI evaluates each `qa_criteria` independently
- AI input is strictly: case evidence, narrative, risk assessment, rationale, analyst decision, policies, and attached PDF text — **never** QA review data (enforces independent assessment)
- Findings are validated against actual criterion IDs before saving
- Tracks processing time and token usage
- Resets case status to SUBMITTED on failure (prevents stuck UNDER_REVIEW)
- Still writes to legacy `analyses` table for backward compatibility

### New API route
- `GET /api/cases/[id]/ai-findings` — returns latest `ai_run` and its findings joined with criterion names

### UI changes
- QA workspace right panel: displays AI findings with per-criterion outcome badges, explanations, confidence bars, and **disagreement highlighting** when AI and human QA disagree on a criterion
- Analysis page: adapted to new response format; shows overall assessment and directs users to QA workspace for detailed findings; case selector now shows status
- Dashboard: "Cases Decided" stat updated to use `status = 'COMPLETED'`; "AI Analyses Run" uses `ai_runs` table

### Bug fixes found in technical review
1. **Analysis page broken contract** — response shape changed but UI wasn't updated; fixed to map new response to expected shape
2. **Scorecard ownership bypass** — QA POST accepted any scorecard_id without org check; added ownership validation
3. **Case status stuck on failure** — case left at UNDER_REVIEW when analyze failed; now resets to SUBMITTED
4. **Stale dashboard stats** — "Cases Decided" used legacy `decision IS NOT NULL`; updated to use status workflow
5. **Dead useEffect in QA page** — removed orphaned scorecard fetch that did nothing

### TypeScript types added
- `CaseStatus`, `CaseEvidence`, `QaScorecard`, `QaCriterion`, `QaResult`, `QaAnswer`, `QaReview`, `AiRunStatus`, `AiRun`, `AiFinding`

### Migration
- `lib/migrations/run_004.mjs` — creates 2 tables with indexes

### Known limitations (accumulated)
- No role enforcement middleware (roles exist in DB but are not checked)
- No transaction wrapping (Neon HTTP driver limitation)
- No pagination on GET endpoints
- Policy content truncated to 2,000 chars in LLM prompt
- No test suite
- AI criterion mapping depends on the LLM correctly returning criterion UUIDs from the prompt; invalid IDs are silently skipped

---

## 16. Phase 5 Changelog — Human-AI Comparison Engine

**Date:** 2026-12-07

### New tables
- `assessment_comparisons` — links a submitted QA review to a completed AI run for side-by-side comparison (id, org_id, case_id, qa_review_id, ai_run_id, status [PENDING/COMPLETED])
- `comparison_items` — per-criterion comparison results (id, comparison_id, criterion_id, qa_answer_id, ai_finding_id, comparison_outcome, explanation)
- `finding_resolutions` — human resolution of discrepancies (id, comparison_item_id, resolution, explanation, resolved_by, resolved_at)

### Comparison outcomes
- `AGREEMENT` — QA and AI gave the same result
- `CONTRADICTION` — QA passed but AI failed, or vice versa
- `DIFFERENCE` — partial disagreement (e.g., PASS vs PARTIAL)
- `HUMAN_ONLY_FINDING` — QA answered but no AI finding exists for this criterion
- `AI_ONLY_FINDING` — AI found something but no QA answer exists
- `INCONCLUSIVE` — neither QA nor AI assessed the criterion

### Resolution types
- `AGREE_WITH_AI`, `DISAGREE_WITH_AI`, `PARTIALLY_AGREE`, `INSUFFICIENT_EVIDENCE`

### New API routes
- `POST /api/cases/[id]/comparison` — generates comparison by matching QA answers to AI findings per criterion; computes outcomes deterministically; replaces existing comparison on regenerate (deletes old + cascade)
- `GET /api/cases/[id]/comparison` — returns latest comparison with joined QA/AI data, resolution state, and summary stats
- `POST /api/comparisons/[id]/resolve` — upserts a resolution for a comparison item with explanation

### UI changes
- QA workspace: "Generate Comparison" button (visible when QA submitted AND AI completed)
- Reconciliation summary card with agreement/contradiction/difference/resolved counts
- Three-column comparison view per criterion: Human QA | AI Assessment | Comparison+Resolution
- Resolve modal for discrepancies with resolution type selector and explanation field
- Toggle between standard QA view and comparison view

### TypeScript types added
- `ComparisonOutcome`, `ResolutionType`, `AssessmentComparison`, `ComparisonItem`, `FindingResolution`

### Migration
- `lib/migrations/run_005.mjs` — creates 3 tables with indexes and FK cascades

### Technical review fixes (Phases 5+6)
1. **Regenerate button was broken** — API returned 409 for existing comparisons, making "Regenerate" a no-op. Fixed: API now deletes old comparison (CASCADE deletes items + resolutions) before creating fresh one.
2. **Unresolved contradictions query duplicated cases** — `GROUP BY ac.created_at` produced multiple rows per case with multiple comparisons. Fixed: removed `created_at` from GROUP BY, use `MAX(ac.created_at)` instead.
3. **Redundant DISTINCT with GROUP BY** — cleaned up SQL.
4. **Stale comparison state on empty response** — `loadComparison` only set state when data existed, never cleared it. Fixed: added `else` branch to reset comparisonId, items, summary, and showComparison to defaults.
5. **Redundant FILTER clause in insights query** — WHERE already filtered to CONTRADICTION rows; FILTER redundantly re-checked same condition. Simplified to only check `fr.id IS NULL`.

---

## 17. Phase 6 Changelog — Insights & Trends

**Date:** 2026-12-07

### New API route
- `GET /api/insights` — returns aggregated organisation-level metrics via parallel SQL queries:
  - Total cases reviewed (COMPLETED status)
  - Average human QA score across submitted reviews
  - AI-human agreement rate (percentage)
  - Contradiction, difference, AI-only, human-only counts
  - Resolution progress
  - Top 5 most frequently failed QA criteria (with counts)
  - Top 5 AI findings (FAIL/PARTIAL outcomes by criterion)
  - Recent cases with unresolved contradictions (deduplicated per case)

### New UI page
- `app/(dashboard)/dashboard/insights/page.tsx` — Insights dashboard:
  - 6 stat cards: Cases Reviewed, Avg QA Score, Agreement Rate, Contradictions, AI-Only Findings, Human-Only Findings
  - Tailwind progress bars for most frequently failed criteria and top AI findings
  - Resolution progress section (comparisons run, items resolved, differences, contradictions)
  - Unresolved contradictions list with case reference links to QA workspace

### Sidebar update
- Added "Insights" nav item with TrendingUp icon to `app/(dashboard)/layout.tsx`

### No migration required
- Phase 6 is read-only analytics over existing Phase 1-5 tables

### Updated file structure
```
app/
  (dashboard)/
    dashboard/
      insights/page.tsx                 # Insights dashboard (client component)
  api/
    cases/[id]/comparison/route.ts      # POST/GET — comparison generation/fetch
    comparisons/[id]/resolve/route.ts   # POST — resolve discrepancy
    insights/route.ts                   # GET — aggregated insights
lib/
  migrations/
    run_005.mjs                         # Migration 005: Comparison Engine
```

---

## 18. Phase 7 Changelog — Remediation & Production Hardening

### Database
- **Migration 006** (`lib/migrations/run_006.mjs`): Creates `remediation_actions` table with status workflow (OPEN → IN_PROGRESS → PENDING_VALIDATION → COMPLETED / OVERDUE), FK to cases, comparison_items (nullable), and users. 4 indexes (org, case, assigned_to, org+status).
- Reference schema (`lib/schema.sql`) updated with Remediation Actions section and indexes.

### Types
- Added `RemediationStatus` type and `RemediationAction` interface to `types/index.ts`.

### API routes
- **`app/api/remediation/route.ts`** — GET (list with optional `status` and `case_id` filters, joined with case_reference and assignee_name), POST (create with org membership validation for assigned_to, comparison_item ownership check).
- **`app/api/remediation/[id]/route.ts`** — PUT (update status, description, root_cause, assigned_to, due_date with validation).
- **`app/api/remediation/[id]/validate/route.ts`** — POST (validate & close: only for PENDING_VALIDATION status, sets COMPLETED + closed_at).
- All routes: auth check, org_id isolation, production-safe error messages.

### UI
- **`app/(dashboard)/dashboard/remediation/page.tsx`** — Full remediation tracking page with:
  - Kanban board view (5 status columns) and table view toggle
  - Status summary stat cards
  - Create modal (case selector, description, root cause, assignee, due date)
  - Validate & Close modal for PENDING_VALIDATION actions
  - Status transition buttons with workflow enforcement
  - Overdue visual indicators (red border, red date text)
  - Case reference links to QA workspace
- **Sidebar** updated: added "Remediation" nav item with CheckSquare icon.

### Production hardening
- **Rate limiting** (`lib/rate-limit.ts`): In-memory sliding window rate limiter with lazy cleanup. Applied to:
  - Login: 10 requests/minute per IP
  - Register: 5 requests/minute per IP
  - Analyze: 10 requests/minute per org
  - Returns 429 with Retry-After header
- **Security headers** (`next.config.mjs`): Added `headers()` function serving on all routes:
  - `X-Frame-Options: DENY` (clickjacking protection)
  - `X-Content-Type-Options: nosniff` (MIME-type sniffing protection)
  - `Referrer-Policy: strict-origin-when-cross-origin`
- **Error sanitization**: All new API routes use `process.env.NODE_ENV === 'production' ? 'Internal server error' : error.message` pattern. Analyze route updated to match.

### Updated file structure
```
app/
  (dashboard)/
    dashboard/
      remediation/page.tsx                # Remediation board/table (client component)
  api/
    remediation/route.ts                  # GET/POST — list/create remediation actions
    remediation/[id]/route.ts             # PUT — update remediation action
    remediation/[id]/validate/route.ts    # POST — validate & close
lib/
  rate-limit.ts                           # In-memory rate limiter
  migrations/
    run_006.mjs                           # Migration 006: Remediation Actions
```

### Known limitations (accumulated)
- No role enforcement middleware (roles exist in DB but are not checked)
- No transaction wrapping (Neon HTTP driver limitation)
- No pagination on GET endpoints
- Policy content truncated to 2,000 chars in LLM prompt
- No test suite
- AI criterion mapping depends on the LLM correctly returning criterion UUIDs from the prompt; invalid IDs are silently skipped
- Insights queries are computed on every page load; no caching or materialized views
- Rate limiter is in-memory (resets on deploy; production would use Redis)
- Remediation assignee picker is derived from existing case creators; no dedicated org members endpoint
