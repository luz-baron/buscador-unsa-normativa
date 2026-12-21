import DOMPurify from 'dompurify';
import { z } from 'zod';

export const NormativaItemSchema = z.object({
  id: z.string().optional(),
  organismo: z.string().catch('OTRO'),
  tipo: z.string().catch('Otro'),
  anio: z.number().int().min(1900).max(2100).nullable().catch(null),
  fecha: z.string().nullable().catch(null),
  numero: z.union([z.string(), z.number().transform(String)]).catch('S/N'),
  titulo: z.string().catch('Sin descripción disponible'),
  pdfUrl: z.string().nullable().catch(null),
});

export type OrdenanzaIndexItem = z.infer<typeof NormativaItemSchema>;

export interface OrdenanzaCompleta {
  id: string;
  organismo: string;
  tipo: string;
  numero: string;
  anio: number | null;
  fecha: string | null;
  titulo: string;
  disponible_digital: boolean;
  estado: string;
  archivo_pdf: string | null;
  contenido_ocr: string;
}

export interface DatasetParseResult {
  ordenanzas: OrdenanzaCompleta[];
  erroresValidacion: number;
}

export function sanitizePlainText(input: unknown): string {
  if (typeof input !== 'string') {
    if (typeof input === 'number' || typeof input === 'boolean') {
      return String(input);
    }
    return '';
  }

  const trimmed = input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (!trimmed) return '';

  if (typeof window !== 'undefined' && typeof DOMPurify.sanitize === 'function') {
    return DOMPurify.sanitize(trimmed, {
      ALLOWED_TAGS: [],
      ALLOWED_ATTR: [],
    });
  }

  return trimmed.replace(/<[^>]*>/g, '');
}

export function sanitizeSafePdfUrl(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  const cleaned = sanitizePlainText(rawUrl);
  if (!cleaned) return null;

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (!parsed.pathname.toLowerCase().endsWith('.pdf')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeSearchInput(query: string): string {
  return sanitizePlainText(query).slice(0, 200);
}

export function parseDataset(rawNormativa: unknown): DatasetParseResult {
  if (!Array.isArray(rawNormativa)) {
    return { ordenanzas: [], erroresValidacion: rawNormativa == null ? 0 : 1 };
  }

  const ordenanzas: OrdenanzaCompleta[] = [];
  let erroresValidacion = 0;

  rawNormativa.forEach((rawItem, idx) => {
    const parsed = NormativaItemSchema.safeParse(rawItem);
    if (!parsed.success) {
      erroresValidacion += 1;
      return;
    }

    const item = parsed.data;
    const organismo = sanitizePlainText(item.organismo).toUpperCase() || 'OTRO';
    const tipo = sanitizePlainText(item.tipo) || 'Otro';
    const numero = sanitizePlainText(item.numero) || 'S/N';
    const safePdf = sanitizeSafePdfUrl(item.pdfUrl);
    const safeId =
      sanitizePlainText(item.id) ||
      `${organismo}-${tipo}-${item.anio ?? 'SF'}-${numero}-${idx}`.replace(/\s+/g, '-');

    ordenanzas.push({
      id: safeId,
      organismo,
      tipo,
      numero,
      anio: item.anio,
      fecha: item.fecha ? sanitizePlainText(item.fecha) : null,
      titulo: sanitizePlainText(item.titulo) || 'Sin descripción disponible',
      disponible_digital: Boolean(safePdf),
      estado: safePdf ? 'Disponible digitalmente' : 'Sin enlace PDF',
      archivo_pdf: safePdf,
      contenido_ocr: `${organismo} ${tipo} ${numero} ${sanitizePlainText(item.titulo)}`,
    });
  });

  return { ordenanzas, erroresValidacion };
}