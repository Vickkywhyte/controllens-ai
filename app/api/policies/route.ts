import { NextRequest, NextResponse } from 'next/server';
import { extractText, getDocumentProxy } from 'unpdf';
import { sql } from '@/lib/db';
import { getCurrentUser, isValidUUID } from '@/lib/auth';

export const runtime = 'nodejs';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const policies = await sql`
      SELECT id, title, category, filename, version, is_active, created_at
      FROM policies
      WHERE org_id = ${user.orgId} AND is_active = true
      ORDER BY category, title, created_at DESC
    `;

    return NextResponse.json({ policies });
  } catch (error) {
    console.error('Get policies error:', error);
    return NextResponse.json({ error: 'Failed to load policies' }, { status: 500 });
  }
}

async function extractPdfText(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await getDocumentProxy(new Uint8Array(arrayBuffer));
  const { text } = await extractText(pdf, { mergePages: true });
  return text.trim();
}

function validatePdf(file: File): string | null {
  if (file.type !== 'application/pdf') return 'Only PDF files are accepted';
  if (file.size > MAX_FILE_SIZE) return 'File size exceeds 5 MB limit';
  return null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const formData = await request.formData();
    const title = formData.get('name') as string | null;
    const category = (formData.get('category') as string | null)?.trim() || 'General';
    const files = formData.getAll('file') as File[];

    if (!title?.trim() || files.length === 0) {
      return NextResponse.json({ error: 'Name and at least one file are required' }, { status: 400 });
    }

    for (const f of files) {
      const err = validatePdf(f);
      if (err) return NextResponse.json({ error: `${f.name}: ${err}` }, { status: 400 });
    }

    const created = [];
    for (const f of files) {
      const content = await extractPdfText(f);
      if (!content) {
        return NextResponse.json({ error: `Could not extract text from ${f.name}` }, { status: 400 });
      }

      const rows = await sql`
        INSERT INTO policies (org_id, user_id, title, content, category, filename)
        VALUES (${user.orgId}, ${user.userId}, ${title.trim()}, ${content}, ${category}, ${f.name})
        RETURNING id, title, category, filename, version, is_active, created_at
      `;
      created.push(rows[0]);
    }

    if (created.length === 1) {
      return NextResponse.json({ policy: created[0] }, { status: 201 });
    }
    return NextResponse.json({ policies: created }, { status: 201 });
  } catch (error) {
    console.error('Upload policy error:', error);
    return NextResponse.json({ error: 'Failed to upload policy' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const formData = await request.formData();
    const policyId = formData.get('id') as string | null;
    const file = formData.get('file') as File | null;

    if (!policyId || !isValidUUID(policyId)) {
      return NextResponse.json({ error: 'A valid policy id is required' }, { status: 400 });
    }
    if (!file) {
      return NextResponse.json({ error: 'A new PDF file is required' }, { status: 400 });
    }

    const err = validatePdf(file);
    if (err) return NextResponse.json({ error: err }, { status: 400 });

    const existing = await sql`
      SELECT id, title, category, version FROM policies
      WHERE id = ${policyId} AND org_id = ${user.orgId} AND is_active = true
    `;
    if (existing.length === 0) {
      return NextResponse.json({ error: 'Policy not found' }, { status: 404 });
    }
    const old = existing[0];

    const content = await extractPdfText(file);
    if (!content) {
      return NextResponse.json({ error: 'Could not extract text from PDF' }, { status: 400 });
    }

    await sql`UPDATE policies SET is_active = false WHERE id = ${policyId}`;

    const newVersion = (Number(old.version) || 1) + 1;
    const rows = await sql`
      INSERT INTO policies (org_id, user_id, title, content, category, filename, version)
      VALUES (${user.orgId}, ${user.userId}, ${old.title}, ${content}, ${old.category}, ${file.name}, ${newVersion})
      RETURNING id, title, category, filename, version, is_active, created_at
    `;

    return NextResponse.json({ policy: rows[0] });
  } catch (error) {
    console.error('Update policy error:', error);
    return NextResponse.json({ error: 'Failed to update policy' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await request.json();

    if (!id || typeof id !== 'string' || !isValidUUID(id)) {
      return NextResponse.json({ error: 'A valid policy id is required' }, { status: 400 });
    }

    const existing = await sql`
      SELECT id FROM policies
      WHERE id = ${id} AND org_id = ${user.orgId}
    `;
    if (existing.length === 0) {
      return NextResponse.json({ error: 'Policy not found' }, { status: 404 });
    }

    await sql`DELETE FROM policies WHERE id = ${id} AND org_id = ${user.orgId}`;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Delete policy error:', error);
    return NextResponse.json({ error: 'Failed to delete policy' }, { status: 500 });
  }
}
