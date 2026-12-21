import MiniSearch from 'minisearch';
import {
  sanitizeSearchInput,
  type OrdenanzaCompleta,
} from '../schemas/ordenanza';

export type EstadoFiltro = 'todos' | 'digital' | 'presencial';

export interface SearchFilters {
  query: string;
  anio: number | null;
  fechaDesde: string;
  fechaHasta: string;
  estado: EstadoFiltro;
}

export interface SearchHit {
  ordenanza: OrdenanzaCompleta;
  score: number;
  matchedTerms: string[];
  snippet: string;
}

const STOPWORDS_ES = new Set([
  'de', 'la', 'el', 'en', 'y', 'a', 'los', 'las', 'del', 'por', 'para', 'con', 'se', 'al', 'un', 'una',
]);

export function normalizeForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function tokenizeNormalized(text: string): string[] {
  return normalizeForMatch(text)
    .split(/[^a-z0-9]+/i)
    .filter((token) => token.length > 0);
}

function extractQueryTerms(query: string): string[] {
  const tokens = tokenizeNormalized(query);
  const meaningful = tokens.filter((t) => t.length >= 2 && !STOPWORDS_ES.has(t));
  return Array.from(new Set(meaningful.length > 0 ? meaningful : tokens));
}

function buildSnippet(text: string, terms: string[], maxLen = 220): string {
  if (!text) return '';
  if (terms.length === 0) {
    return text.length > maxLen ? `${text.slice(0, maxLen).trim()}…` : text;
  }

  const normalized = normalizeForMatch(text);
  let bestIndex = -1;

  for (const term of terms) {
    const idx = normalized.indexOf(term);
    if (idx !== -1 && (bestIndex === -1 || idx < bestIndex)) {
      bestIndex = idx;
    }
  }

  if (bestIndex === -1) {
    return text.length > maxLen ? `${text.slice(0, maxLen).trim()}…` : text;
  }

  const start = Math.max(0, bestIndex - 70);
  const end = Math.min(text.length, start + maxLen);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

function matchesFilters(item: OrdenanzaCompleta, filters: SearchFilters): boolean {
  if (filters.estado === 'digital' && !item.disponible_digital) {
    return false;
  }
  if (filters.estado === 'presencial' && item.disponible_digital) {
    return false;
  }
  if (filters.anio !== null && item.anio !== filters.anio) {
    return false;
  }

  if (filters.fechaDesde || filters.fechaHasta) {
    const isoDate = item.fecha && /^\d{4}-\d{2}-\d{2}/.test(item.fecha)
      ? item.fecha.slice(0, 10)
      : item.anio
        ? `${item.anio}-01-01`
        : null;

    if (!isoDate) return false;
    if (filters.fechaDesde && isoDate < filters.fechaDesde) return false;
    if (filters.fechaHasta && isoDate > filters.fechaHasta) return false;
  }

  return true;
}

export class OrdenanzasSearchEngine {
  private readonly miniSearch: MiniSearch<OrdenanzaCompleta>;
  private readonly byId: Map<string, OrdenanzaCompleta>;
  private readonly orderedAll: OrdenanzaCompleta[];

  constructor(ordenanzas: OrdenanzaCompleta[]) {
    this.byId = new Map(ordenanzas.map((item) => [item.id, item]));
    this.orderedAll = [...ordenanzas].sort((a, b) => {
      const yearDiff = (b.anio ?? 0) - (a.anio ?? 0);
      if (yearDiff !== 0) return yearDiff;
      const numA = Number.parseInt(a.numero, 10) || 0;
      const numB = Number.parseInt(b.numero, 10) || 0;
      return numB - numA;
    });

    this.miniSearch = new MiniSearch<OrdenanzaCompleta>({
      fields: ['numero', 'titulo', 'contenido_ocr'],
      storeFields: ['id'],
      tokenize: tokenizeNormalized,
      processTerm: (term) => normalizeForMatch(term),
      searchOptions: {
        boost: { numero: 4, titulo: 2, contenido_ocr: 1 },
        fuzzy: 0.2,
        prefix: true,
        combineWith: 'AND',
      },
    });

    this.miniSearch.addAll(ordenanzas);
  }

  getAvailableYears(): number[] {
    const years = new Set<number>();
    for (const item of this.orderedAll) {
      if (item.anio !== null) {
        years.add(item.anio);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }

  getStats(): { total: number; digitales: number; presenciales: number } {
    let digitales = 0;
    for (const item of this.orderedAll) {
      if (item.disponible_digital) digitales += 1;
    }
    return {
      total: this.orderedAll.length,
      digitales,
      presenciales: this.orderedAll.length - digitales,
    };
  }

  getDynamicSuggestions(limit = 5): string[] {
    const defaults = [
      'emergencia hídrica',
      'presupuesto',
      'tránsito',
      'donación',
      'habilitación',
    ];
    if (this.orderedAll.length === 0) {
      return defaults.slice(0, limit);
    }

    const freq = new Map<string, { display: string; count: number }>();
    for (const item of this.orderedAll) {
      const words = item.titulo.split(/\s+/);
      for (const rawWord of words) {
        const cleaned = rawWord.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
        const norm = normalizeForMatch(cleaned);
        if (
          norm.length < 5 ||
          STOPWORDS_ES.has(norm) ||
          norm === 'ordenanza' ||
          norm === 'municipal' ||
          norm === 'tartagal' ||
          norm === 'ciudad' ||
          norm === 'articulo'
        ) {
          continue;
        }
        const entry = freq.get(norm);
        if (entry) {
          entry.count += 1;
        } else {
          freq.set(norm, { display: cleaned.toLowerCase(), count: 1 });
        }
      }
    }

    const topTerms = Array.from(freq.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, limit)
      .map((entry) => entry.display);

    return topTerms.length > 0 ? topTerms : defaults.slice(0, limit);
  }

  suggest(query: string, limit = 5): string[] {
    const cleanQuery = sanitizeSearchInput(query);
    if (cleanQuery.length < 2) return [];

    const suggestions = this.miniSearch.autoSuggest(cleanQuery, {
      fuzzy: 0.2,
      prefix: true,
    });

    return suggestions
      .slice(0, limit)
      .map((item) => sanitizeSearchInput(item.suggestion))
      .filter((s) => s.length > 0 && normalizeForMatch(s) !== normalizeForMatch(cleanQuery));
  }

  search(filters: SearchFilters): SearchHit[] {
    const cleanQuery = sanitizeSearchInput(filters.query);
    const queryTerms = extractQueryTerms(cleanQuery);

    if (!cleanQuery) {
      return this.orderedAll
        .filter((item) => matchesFilters(item, filters))
        .map((ordenanza) => ({
          ordenanza,
          score: 0,
          matchedTerms: [],
          snippet: buildSnippet(ordenanza.contenido_ocr, []),
        }));
    }

    const rawResults = this.miniSearch.search(cleanQuery, {
      boost: { numero: 4, titulo: 2, contenido_ocr: 1 },
      fuzzy: 0.2,
      prefix: true,
      combineWith: 'AND',
    });

    const effectiveResults =
      rawResults.length > 0
        ? rawResults
        : this.miniSearch.search(cleanQuery, {
            boost: { numero: 4, titulo: 2, contenido_ocr: 1 },
            fuzzy: 0.2,
            prefix: true,
            combineWith: 'OR',
          });

    const hits: SearchHit[] = [];

    for (const res of effectiveResults) {
      const ordenanza = this.byId.get(String(res.id));
      if (!ordenanza || !matchesFilters(ordenanza, filters)) {
        continue;
      }

      const terms = Array.from(
        new Set([...queryTerms, ...res.terms.map((t) => normalizeForMatch(t))]),
      );

      hits.push({
        ordenanza,
        score: res.score,
        matchedTerms: terms,
        snippet: buildSnippet(ordenanza.contenido_ocr, terms),
      });
    }

    return hits;
  }
}
