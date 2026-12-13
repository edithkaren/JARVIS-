import { ai, MODELS } from './gemini.ts';

export async function generateEmbedding(text: string): Promise<number[]> {
  const cleanText = text.trim().slice(0, 8000);
  if (!cleanText) return [];

  const result = await ai.models.embedContent({
    model: MODELS.EMBEDDING,
    contents: cleanText,
    config: {
      outputDimensionality: 256,
    },
  });

  const values = result.embeddings?.[0]?.values;
  if (!values || !Array.isArray(values)) {
    throw new Error('Failed to generate embedding vector');
  }
  return values;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
