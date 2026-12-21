import type { APIRoute } from 'astro';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const GET: APIRoute = async () => {
  const filePath = resolve(process.cwd(), 'src/data/indice_maestro.json');
  let body = '[]';
  try {
    body = await readFile(filePath, 'utf-8');
  } catch {
    body = '[]';
  }
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
