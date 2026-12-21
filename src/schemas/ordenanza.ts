import DOMPurify from 'dompurify';
import { z } from 'zod';

export const ESTADO_PRESENCIAL_TEXTO =
  'Disponible para consulta presencial en la Oficina de Coordinación Legislativa';

export const OrdenanzaIndexItemSchema = z.object({
  id: z.union([z.string().min(1), z.number().transform(String)]),
  numero: z.union([z.string(), z.number().transform(String)]).catch('S/N'),
  anio: z.number().int().min(1900).max(2100).nullable().catch(null),
  fecha: z.string().nullable().catch(null),
  titulo: z.string().catch('Sin título registrado'),
  disponible_digital: z.boolean().catch(false),
  estado: z.string().catch(ESTADO_PRESENCIAL_TEXTO),
  archivo_pdf: z.string().nullable().catch(null),
});

export type OrdenanzaIndexItem = z.infer<typeof OrdenanzaIndexItemSchema>;

export interface OrdenanzaCompleta extends OrdenanzaIndexItem {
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

  const trimmed = input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!trimmed) return '';

  if (typeof window !== 'undefined' && typeof DOMPurify.sanitize === 'function') {
    return DOMPurify.sanitize(trimmed, {
      ALLOWED_TAGS: [],
      ALLOWED_ATTR: [],
    });
  }

  return trimmed.replace(/<[^>]*>/g, '');
}

export function sanitizeSafePdfPath(rawPath: string | null): string | null {
  if (!rawPath) return null;
  const cleaned = sanitizePlainText(rawPath).replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || /^[a-z]+:/i.test(cleaned)) {
    return null;
  }
  if (!cleaned.toLowerCase().endsWith('.pdf')) {
    return null;
  }
  return `/${cleaned}`;
}

export function sanitizeSearchInput(query: string): string {
  return sanitizePlainText(query).slice(0, 200);
}

const TextosOcrRecordSchema = z.record(z.string(), z.unknown());

export function parseDataset(rawIndice: unknown, rawOcr: unknown): DatasetParseResult {
  const ocrMap = new Map<string, string>();
  const ocrParsed = TextosOcrRecordSchema.safeParse(rawOcr);

  if (ocrParsed.success) {
    for (const [key, val] of Object.entries(ocrParsed.data)) {
      const safeKey = sanitizePlainText(key);
      if (safeKey && typeof val === 'string') {
        ocrMap.set(safeKey, sanitizePlainText(val));
      }
    }
  }

  if (!Array.isArray(rawIndice)) {
    return { ordenanzas: [], erroresValidacion: rawIndice == null ? 0 : 1 };
  }

  const ordenanzas: OrdenanzaCompleta[] = [];
  let erroresValidacion = 0;

  for (const rawItem of rawIndice) {
    const parsed = OrdenanzaIndexItemSchema.safeParse(rawItem);
    if (!parsed.success) {
      erroresValidacion += 1;
      continue;
    }

    const item = parsed.data;
    const safeId = sanitizePlainText(item.id);
    if (!safeId) {
      erroresValidacion += 1;
      continue;
    }

    const safePdf = item.disponible_digital ? sanitizeSafePdfPath(item.archivo_pdf) : null;
    const disponibleDigital = Boolean(item.disponible_digital && safePdf);

    ordenanzas.push({
      id: safeId,
      numero: sanitizePlainText(item.numero) || 'S/N',
      anio: item.anio,
      fecha: item.fecha ? sanitizePlainText(item.fecha) : null,
      titulo: sanitizePlainText(item.titulo) || 'Sin título registrado',
      disponible_digital: disponibleDigital,
      estado: disponibleDigital
        ? sanitizePlainText(item.estado) || 'Disponible digitalmente'
        : ESTADO_PRESENCIAL_TEXTO,
      archivo_pdf: safePdf,
      contenido_ocr: ocrMap.get(safeId) ?? '',
    });
  }

  return { ordenanzas, erroresValidacion };
}
