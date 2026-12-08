import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { sql } from '@/lib/db';
import { getCurrentUser, isValidUUID } from '@/lib/auth';
import { generateEmbedding } from '@/lib/embeddings';
import { findSimilarCases } from '@/lib/consistency';
import { checkRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

const MODEL = 'openai/gpt-oss-120b';
const PROMPT_VERSION = 'v2-criterion-mapped';

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { allowed, retryAfterMs } = checkRateLimit(`analyze:${user.orgId}`, 10, 60_000);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded. Please wait before running another analysis.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(retryAfterMs / 1000)) } }
      );
    }

    const { case_id } = await request.json();

    if (!case_id || typeof case_id !== 'string' || !isValidUUID(case_id)) {
      return NextResponse.json({ error: 'A valid case_id is required' }, { status: 400 });
    }

    // Load case — includes Phase 2 fields but NO qa_reviews / qa_answers
    const caseRows = await sql`
      SELECT id, case_reference, evidence, policy_category, embedding, status,
             analyst_decision, investigation_narrative, risk_assessment, decision_rationale
      FROM cases
      WHERE id = ${case_id} AND org_id = ${user.orgId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }
    const c = caseRows[0];

    if (c.status !== 'SUBMITTED' && c.status !== 'UNDER_REVIEW') {
      return NextResponse.json(
        { error: `Analysis requires SUBMITTED status. Current: ${c.status}` },
        { status: 409 }
      );
    }

    // Load the org's scorecard criteria so the AI can map findings to them
    const criteriaRows = await sql`
      SELECT qc.id, qc.criterion_name, qc.description, qc.is_mandatory, qc.weight, qc.sort_order
      FROM qa_criteria qc
      JOIN qa_scorecards qs ON qs.id = qc.scorecard_id
      WHERE qs.org_id = ${user.orgId}
      ORDER BY qs.created_at ASC, qc.sort_order ASC
    `;
    if (criteriaRows.length === 0) {
      return NextResponse.json({ error: 'No scorecard criteria found. Create a scorecard first.' }, { status: 400 });
    }

    // Create ai_run record (QUEUED → PROCESSING)
    const runRows = await sql`
      INSERT INTO ai_runs (org_id, case_id, model, prompt_version, status, started_at)
      VALUES (${user.orgId}, ${case_id}, ${MODEL}, ${PROMPT_VERSION}, 'PROCESSING', NOW())
      RETURNING id
    `;
    const aiRunId = runRows[0].id;

    await sql`UPDATE cases SET status = 'UNDER_REVIEW' WHERE id = ${case_id} AND org_id = ${user.orgId}`;

    const startTime = Date.now();

    try {
      // Generate or reuse embedding for similarity search
      let embedding: number[] = [];
      if (c.embedding) {
        const raw = String(c.embedding);
        embedding = raw.replace(/^\[|\]$/g, '').split(',').map(Number);
      } else {
        embedding = await generateEmbedding(c.evidence as string);
        if (embedding.length > 0) {
          const vectorStr = `[${embedding.join(',')}]`;
          await sql`UPDATE cases SET embedding = ${vectorStr}::vector WHERE id = ${case_id}`;
        }
      }

      const similarCases = await findSimilarCases(sql, case_id, user.orgId, embedding);

      let consistencyContext = '';
      if (similarCases.length > 0) {
        const caseLines = similarCases.map((sc, i) =>
          `${i + 1}. Reference: ${sc.case_reference} | Decision: ${sc.decision ?? 'N/A'} | Evidence: ${(sc.evidence ?? '').slice(0, 500)}`
        ).join('\n');
        consistencyContext = `\n\n## Similar Historical Cases\n${caseLines}\n`;
      }

      // Load policies
      const targetCategory = c.policy_category as string | null;
      const policyRows = targetCategory
        ? await sql`
            SELECT title, content, category, filename FROM policies
            WHERE org_id = ${user.orgId} AND is_active = true AND category = ${targetCategory}
            ORDER BY title
          `
        : await sql`
            SELECT title, content, category, filename FROM policies
            WHERE org_id = ${user.orgId} AND is_active = true
            ORDER BY category, title
          `;

      if (policyRows.length === 0) {
        await sql`
          UPDATE ai_runs SET status = 'FAILED', error_message = 'No policies found', completed_at = NOW()
          WHERE id = ${aiRunId}
        `;
        await sql`UPDATE cases SET status = 'SUBMITTED' WHERE id = ${case_id} AND org_id = ${user.orgId}`;
        return NextResponse.json({ error: 'No policies found. Upload policies first.' }, { status: 400 });
      }

      // Format policies
      const grouped = new Map<string, { title: string; content: string; filename: string | null }[]>();
      for (const p of policyRows as { title: string; content: string; category: string; filename: string | null }[]) {
        const cat = p.category || 'General';
        if (!grouped.has(cat)) grouped.set(cat, []);
        grouped.get(cat)!.push(p);
      }
      const policySummaries = Array.from(grouped.entries())
        .map(([cat, docs]) => {
          const docBlocks = docs.map((d, i) =>
            `DOCUMENT ${i + 1}: ${d.filename || d.title}\n${d.content.slice(0, 2000)}`
          ).join('\n\n');
          return `CATEGORY: ${cat}\n\n${docBlocks}`;
        })
        .join('\n\n---\n\n');

      // Build criteria list for the prompt
      const criteriaBlock = criteriaRows.map((cr, i) =>
        `${i + 1}. ID: "${cr.id}" | Name: "${cr.criterion_name}" | Description: ${cr.description || 'N/A'} | Mandatory: ${cr.is_mandatory}`
      ).join('\n');

      // Collect evidence from uploaded PDFs
      const evidenceFiles = await sql`
        SELECT filename, extracted_text FROM case_evidence
        WHERE case_id = ${case_id} AND org_id = ${user.orgId} AND extracted_text IS NOT NULL
      `;
      let attachedEvidenceBlock = '';
      if (evidenceFiles.length > 0) {
        attachedEvidenceBlock = '\n\n## Attached Evidence Documents\n' + evidenceFiles.map((f, i) =>
          `DOCUMENT ${i + 1}: ${f.filename}\n${(f.extracted_text as string).slice(0, 3000)}`
        ).join('\n\n');
      }

      const prompt = `You are an independent compliance auditor. You must assess this case SOLELY on the evidence and policies provided. Do NOT assume any QA review has been done — you are the first line of assessment.

## Case
Reference: ${c.case_reference}
Analyst Decision: ${c.analyst_decision ?? 'None'}
Evidence: ${c.evidence}
${c.investigation_narrative ? `\nInvestigation Narrative: ${c.investigation_narrative}` : ''}
${c.risk_assessment ? `\nRisk Assessment: ${c.risk_assessment}` : ''}
${c.decision_rationale ? `\nDecision Rationale: ${c.decision_rationale}` : ''}
${attachedEvidenceBlock}${consistencyContext}

## Policies
${policySummaries}

## QA Criteria to Evaluate
You MUST evaluate each criterion below independently. For each criterion, provide your assessment.

${criteriaBlock}

Respond ONLY with valid JSON in this format:
{
  "findings": [
    {
      "criterion_id": "<UUID of the criterion>",
      "outcome": "PASS | FAIL | PARTIAL | NA",
      "explanation": "Your detailed reasoning for this assessment",
      "policy_reference": "Name of the specific policy section relevant to this criterion",
      "evidence_reference": "The specific evidence that supports your assessment",
      "confidence": <number 0-100>
    }
  ],
  "overall_assessment": "COMPLIANT | NON_COMPLIANT | REQUIRES_REVIEW",
  "overall_confidence": <number 0-100>,
  "summary": "A brief overall summary of the AI's independent findings"
}`;

      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: 3000,
      });

      const processingTime = Date.now() - startTime;
      const rawContent = completion.choices[0]?.message?.content;
      const tokenUsage = completion.usage?.total_tokens ?? null;

      if (!rawContent) {
        await sql`
          UPDATE ai_runs SET status = 'FAILED', error_message = 'Empty model response',
                             processing_time_ms = ${processingTime}, completed_at = NOW()
          WHERE id = ${aiRunId}
        `;
        return NextResponse.json({ error: 'No response from AI model' }, { status: 500 });
      }

      const result = JSON.parse(rawContent) as {
        findings: { criterion_id: string; outcome: string; explanation: string; policy_reference: string; evidence_reference: string; confidence: number }[];
        overall_assessment: string;
        overall_confidence: number;
        summary: string;
      };

      // Save findings — only for criterion IDs that actually exist
      const validCriterionIds = new Set(criteriaRows.map((cr) => cr.id as string));
      const savedFindings = [];

      for (const f of result.findings ?? []) {
        if (!validCriterionIds.has(f.criterion_id)) continue;
        const outcome = ['PASS', 'FAIL', 'PARTIAL', 'NA'].includes(f.outcome) ? f.outcome : 'NA';
        const confidence = typeof f.confidence === 'number' ? Math.min(100, Math.max(0, Math.round(f.confidence))) : null;

        await sql`
          INSERT INTO ai_findings (ai_run_id, criterion_id, outcome, explanation, policy_reference, evidence_reference, confidence)
          VALUES (${aiRunId}, ${f.criterion_id}, ${outcome}, ${f.explanation || null}, ${f.policy_reference || null}, ${f.evidence_reference || null}, ${confidence})
        `;
        savedFindings.push({ ...f, outcome, confidence });
      }

      // Mark ai_run as COMPLETED
      await sql`
        UPDATE ai_runs
        SET status = 'COMPLETED', token_usage = ${tokenUsage}, processing_time_ms = ${processingTime}, completed_at = NOW()
        WHERE id = ${aiRunId}
      `;

      // Also store in legacy analyses table for backward compatibility
      await sql`
        INSERT INTO analyses (user_id, org_id, case_id, result)
        VALUES (${user.userId}, ${user.orgId}, ${case_id}, ${JSON.stringify(result)})
      `;

      await sql`UPDATE cases SET status = 'COMPLETED' WHERE id = ${case_id} AND org_id = ${user.orgId}`;

      return NextResponse.json({
        ai_run_id: aiRunId,
        status: 'COMPLETED',
        overall_assessment: result.overall_assessment,
        overall_confidence: result.overall_confidence,
        summary: result.summary,
        findings_count: savedFindings.length,
        processing_time_ms: processingTime,
      });

    } catch (aiError) {
      const processingTime = Date.now() - startTime;
      const errMsg = aiError instanceof Error ? aiError.message : 'Unknown AI error';
      await sql`
        UPDATE ai_runs SET status = 'FAILED', error_message = ${errMsg},
                           processing_time_ms = ${processingTime}, completed_at = NOW()
        WHERE id = ${aiRunId}
      `;
      await sql`UPDATE cases SET status = 'SUBMITTED' WHERE id = ${case_id} AND org_id = ${user.orgId}`;
      throw aiError;
    }

  } catch (error) {
    console.error('Analyze error:', error);
    const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : (error as Error).message;
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
