import MiniSearch from 'minisearch';
import {
  sanitizeSearchInput,
  type OrdenanzaCompleta,
} from '../schemas/ordenanza';

export interface SearchFilters {
  query: string;
  anio: number | null;
  fechaDesde: string;
  fechaHasta: string;
  organismo: string;
  tipo: string;
}

export interface SearchHit {
  ordenanza: OrdenanzaCompleta;
  score: number;
  matchedTerms: string[];
  snippet: string;
}

const STOPWORDS_ES = new Set([
  'de', 'la', 'el', 'en', 'y', 'a', 'los', 'las', 'del', 'por', 'para', 'con', 'se', 'al', 'un', 'una', 'que',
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

function matchesFilters(item: OrdenanzaCompleta, filters: SearchFilters): boolean {
  if (filters.organismo !== 'TODOS' && item.organismo !== filters.organismo) {
    return false;
  }
  if (filters.tipo !== 'TODOS' && item.tipo !== filters.tipo) {
    return false;
  }
  if (filters.anio !== null && item.anio !== filters.anio) {
    return false;
  }

  if (filters.fechaDesde || filters.fechaHasta) {
    const isoDate =
      item.fecha && /^\d{4}-\d{2}-\d{2}/.test(item.fecha)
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
      fields: ['numero', 'titulo', 'organismo', 'tipo'],
      storeFields: ['id'],
      tokenize: tokenizeNormalized,
      processTerm: (term) => normalizeForMatch(term),
      searchOptions: {
        boost: { numero: 4, organismo: 2.5, tipo: 2, titulo: 2 },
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
      if (item.anio !== null) years.add(item.anio);
    }
    return Array.from(years).sort((a, b) => b - a);
  }

  getAvailableOrganismos(): string[] {
    const set = new Set<string>();
    for (const item of this.orderedAll) set.add(item.organismo);
    return Array.from(set).sort();
  }

  getAvailableTipos(): string[] {
    const set = new Set<string>();
    for (const item of this.orderedAll) set.add(item.tipo);
    return Array.from(set).sort();
  }

  getStats(): { total: number; organismos: number; tipos: number } {
    return {
      total: this.orderedAll.length,
      organismos: this.getAvailableOrganismos().length,
      tipos: this.getAvailableTipos().length,
    };
  }

  getDynamicSuggestions(limit = 5): string[] {
    const defaults = ['reglamento', 'designación', 'concurso', 'consejo', 'presupuesto'];
    if (this.orderedAll.length === 0) return defaults.slice(0, limit);

    const freq = new Map<string, { display: string; count: number }>();
    for (const item of this.orderedAll) {
      for (const rawWord of item.titulo.split(/\s+/)) {
        const cleaned = rawWord.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
        const norm = normalizeForMatch(cleaned);
        if (
          norm.length < 5 ||
          STOPWORDS_ES.has(norm) ||
          norm === 'resolucion' ||
          norm === 'universidad' ||
          norm === 'nacional' ||
          norm === 'salta'
        ) {
          continue;
        }
        const entry = freq.get(norm);
        if (entry) entry.count += 1;
        else freq.set(norm, { display: cleaned.toLowerCase(), count: 1 });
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

    return this.miniSearch
      .autoSuggest(cleanQuery, { fuzzy: 0.2, prefix: true })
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
          snippet: '',
        }));
    }

    const rawResults = this.miniSearch.search(cleanQuery, {
      boost: { numero: 4, organismo: 2.5, tipo: 2, titulo: 2 },
      fuzzy: 0.2,
      prefix: true,
      combineWith: 'AND',
    });

    const effectiveResults =
      rawResults.length > 0
        ? rawResults
        : this.miniSearch.search(cleanQuery, {
            boost: { numero: 4, organismo: 2.5, tipo: 2, titulo: 2 },
            fuzzy: 0.2,
            prefix: true,
            combineWith: 'OR',
          });

    const hits: SearchHit[] = [];
    for (const res of effectiveResults) {
      const ordenanza = this.byId.get(String(res.id));
      if (!ordenanza || !matchesFilters(ordenanza, filters)) continue;

      hits.push({
        ordenanza,
        score: res.score,
        matchedTerms: Array.from(
          new Set([...queryTerms, ...res.terms.map((t) => normalizeForMatch(t))]),
        ),
        snippet: '',
      });
    }

    return hits;
  }
}