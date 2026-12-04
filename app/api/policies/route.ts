import { NextRequest, NextResponse } from 'next/server';
import { extractText, getDocumentProxy } from 'unpdf';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const policies = await sql`
      SELECT id, title, created_at
      FROM policies
      WHERE user_id = ${user.userId}
      ORDER BY created_at DESC
    `;

    return NextResponse.json({ policies });
  } catch (error) {
    console.error('Get policies error:', error);
    return NextResponse.json({ error: 'Failed to load policies' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const title = formData.get('name') as string | null;

    if (!file || !title?.trim()) {
      return NextResponse.json({ error: 'File and name are required' }, { status: 400 });
    }

    if (file.type !== 'application/pdf') {
      return NextResponse.json({ error: 'Only PDF files are accepted' }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'File size exceeds 5 MB limit' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await getDocumentProxy(new Uint8Array(arrayBuffer));
    const { text } = await extractText(pdf, { mergePages: true });
    const content = text.trim();

    if (!content) {
      return NextResponse.json({ error: 'Could not extract text from PDF' }, { status: 400 });
    }

    const rows = await sql`
      INSERT INTO policies (user_id, title, content)
      VALUES (${user.userId}, ${title.trim()}, ${content})
      RETURNING id, title, created_at
    `;

    return NextResponse.json({ policy: rows[0] }, { status: 201 });
  } catch (error) {
    console.error('Upload policy error:', error);
    return NextResponse.json({ error: 'Failed to upload policy' }, { status: 500 });
  }
}
