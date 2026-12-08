import { NextRequest, NextResponse } from 'next/server';
import { extractText, getDocumentProxy } from 'unpdf';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB per file
const MAX_FILES = 10;

async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  return text.trim();
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;

    const caseRows = await sql`
      SELECT id FROM cases WHERE id = ${id} AND org_id = ${user.orgId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }

    const evidence = await sql`
      SELECT id, filename, file_type, file_size, uploaded_at
      FROM case_evidence
      WHERE case_id = ${id} AND org_id = ${user.orgId}
      ORDER BY uploaded_at ASC
    `;

    return NextResponse.json({ evidence });
  } catch (error) {
    console.error('Get evidence error:', error);
    return NextResponse.json({ error: 'Failed to load evidence' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;

    const caseRows = await sql`
      SELECT id, status FROM cases WHERE id = ${id} AND org_id = ${user.orgId}
    `;
    if (caseRows.length === 0) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }
    if (caseRows[0].status !== 'DRAFT') {
      return NextResponse.json(
        { error: 'Evidence can only be added to cases in DRAFT status' },
        { status: 409 }
      );
    }

    const formData = await request.formData();
    const files = formData.getAll('files') as File[];

    if (files.length === 0) {
      return NextResponse.json({ error: 'No files provided' }, { status: 400 });
    }
    if (files.length > MAX_FILES) {
      return NextResponse.json({ error: `Maximum ${MAX_FILES} files per upload` }, { status: 400 });
    }

    const uploaded = [];

    for (const file of files) {
      if (file.type !== 'application/pdf') {
        return NextResponse.json(
          { error: `File "${file.name}" is not a PDF. Only PDF files are accepted.` },
          { status: 400 }
        );
      }
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: `File "${file.name}" exceeds the 10 MB limit.` },
          { status: 400 }
        );
      }

      let extractedText: string | null = null;
      try {
        const buffer = await file.arrayBuffer();
        extractedText = await extractPdfText(buffer);
      } catch {
        extractedText = null;
      }

      const rows = await sql`
        INSERT INTO case_evidence (org_id, case_id, filename, file_type, file_size, extracted_text)
        VALUES (${user.orgId}, ${id}, ${file.name}, ${file.type}, ${file.size}, ${extractedText})
        RETURNING id, filename, file_type, file_size, uploaded_at
      `;

      uploaded.push(rows[0]);
    }

    return NextResponse.json({ evidence: uploaded }, { status: 201 });
  } catch (error) {
    console.error('Upload evidence error:', error);
    return NextResponse.json({ error: 'Failed to upload evidence' }, { status: 500 });
  }
}
