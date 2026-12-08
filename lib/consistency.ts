import type { NeonQueryFunction } from '@neondatabase/serverless';

export interface SimilarCase {
  id: string;
  case_reference: string;
  decision: string | null;
  evidence: string;
  similarity: number;
}

export async function findSimilarCases(
  sql: NeonQueryFunction<false, false>,
  caseId: string,
  orgId: string,
  embedding: number[]
): Promise<SimilarCase[]> {
  if (embedding.length === 0) return [];

  const vectorStr = `[${embedding.join(',')}]`;

  const rows = await sql`
    SELECT
      id,
      case_reference,
      decision,
      evidence,
      1 - (embedding <=> ${vectorStr}::vector) AS similarity
    FROM cases
    WHERE id != ${caseId}
      AND org_id = ${orgId}
      AND embedding IS NOT NULL
    ORDER BY embedding <=> ${vectorStr}::vector
    LIMIT 3
  `;

  return rows as unknown as SimilarCase[];
}
