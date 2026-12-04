import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { sql } from '@/lib/db';
import { getCurrentUser, isValidUUID } from '@/lib/auth';

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { case_id } = await request.json();

    if (!case_id || typeof case_id !== 'string' || !isValidUUID(case_id)) {
      return NextResponse.json({ error: 'A valid case_id is required' }, { status: 400 });
    }

    const caseRows = await sql`
      SELECT id, case_reference, evidence FROM cases
      WHERE id = ${case_id} AND user_id = ${user.userId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }
    const complianceCase = caseRows[0];

    const policyRows = await sql`
      SELECT title, content FROM policies
      WHERE user_id = ${user.userId}
      ORDER BY created_at DESC
      LIMIT 5
    `;

    if (policyRows.length === 0) {
      return NextResponse.json(
        { error: 'No policies found. Please upload at least one policy.' },
        { status: 400 }
      );
    }

    const policySummaries = (policyRows as { title: string; content: string }[])
      .map((p) => `### Policy: ${p.title}\n${p.content.slice(0, 2000)}`)
      .join('\n\n---\n\n');

    const prompt = `You are an expert compliance analyst. Analyze the following compliance case against the provided policies.

## Case
Reference: ${complianceCase.case_reference}
Evidence: ${complianceCase.evidence}

## Policies
${policySummaries}

Provide a thorough analysis in the following JSON format (respond ONLY with valid JSON):
{
  "reasoning": "A detailed explanation of your analysis process and findings",
  "decision": "COMPLIANT | NON_COMPLIANT | REQUIRES_REVIEW",
  "confidence": <number 0-100>,
  "citations": [
    {
      "policy_name": "Name of the policy cited",
      "excerpt": "The relevant excerpt from the policy",
      "relevance": "Why this excerpt is relevant to the case"
    }
  ],
  "discrepancy_flags": [
    {
      "issue": "Description of the discrepancy or risk",
      "severity": "low | medium | high",
      "recommendation": "Recommended action to resolve this issue"
    }
  ]
}`;

    const completion = await groq.chat.completions.create({
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
      temperature: 0.1,
      max_tokens: 1500,
    });

    const rawContent = completion.choices[0]?.message?.content;
    if (!rawContent) {
      return NextResponse.json({ error: 'No response from AI model' }, { status: 500 });
    }

    const analysisData = JSON.parse(rawContent) as {
      reasoning: string;
      decision: string;
      confidence: number;
      citations: unknown[];
      discrepancy_flags: unknown[];
    };

    await sql`UPDATE cases SET decision = ${analysisData.decision} WHERE id = ${case_id}`;

    await sql`
      INSERT INTO analyses (user_id, case_id, result)
      VALUES (${user.userId}, ${case_id}, ${JSON.stringify(analysisData)})
    `;

    return NextResponse.json({ analysis: { ...analysisData, case_id } });
  } catch (error) {
    console.error('Analyze error:', error);
    return NextResponse.json({ error: 'Analysis failed' }, { status: 500 });
  }
}
