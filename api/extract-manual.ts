import { extractRules, fail } from './_gemini.js';

export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    const pdf = Buffer.from(await request.arrayBuffer());
    if (pdf.subarray(0, 5).toString() !== '%PDF-') return fail(400, 'O arquivo enviado não é um PDF.');
    if (pdf.length > 4_200_000) return fail(413, 'PDF acima do limite de ~4 MB.');

    return await extractRules([
      { inlineData: { mimeType: 'application/pdf', data: pdf.toString('base64') } },
      { text: 'Extraia as regras de marca deste manual.' }
    ]);
  } catch (err) {
    return fail(500, 'Falha na extração.', err instanceof Error ? err.message : String(err));
  }
}
