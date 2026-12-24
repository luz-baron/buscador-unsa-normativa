import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type SearchHit } from '../lib/searchEngine';
import {
  sanitizeSearchInput,
  type NormaCompleta,
} from '../schemas/norma';
import { AnimatedCounter } from './AnimatedCounter';
import { HighlightText } from './HighlightText';
import { ArrowRightIcon, CloseIcon, DocumentIcon, SearchIcon } from './Icons';
import { VisorNorma } from './VisorNorma';

const PAGE_SIZE = 30;
const MAX_SCAN_SUGGESTIONS = 5000;

function formatDateLabel(fecha: string | null, anio: number | null): string {
  if (fecha && /^\d{4}-\d{2}-\d{2}/.test(fecha)) {
    const [y, m, d] = fecha.slice(0, 10).split('-');
    if (y && m && d) return `${d}/${m}/${y}`;
  }
  return anio ? String(anio) : 'S/F';
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Normaliza la URL del PDF sin importar cómo venga nombrada en el JSON */
function resolvePdfUrl(raw: Record<string, unknown>): string {
  const candidate =
    raw.archivo_pdf ??
    raw.pdfUrl ??
    raw.pdf_url ??
    raw.url ??
    raw.enlace ??
    raw.link ??
    raw.archivo ??
    raw.ruta ??
    '';
  const str = String(candidate).trim();
  if (!str) return '';
  if (/^https?:\/\//i.test(str)) return str;
  if (str.startsWith('/')) return `https://bo.unsa.edu.ar${str}`;
  return `https://bo.unsa.edu.ar/${str}`;
}

/** Adapta cada registro crudo del JSON de forma ultrarrápida para que VisorNorma tenga archivo_pdf */
function normalizeNorma(raw: Record<string, unknown>, index: number): NormaCompleta {
  const pdfUrl = resolvePdfUrl(raw);
  const numero = String(raw.numero ?? 'S/N');
  const anio = raw.anio ? Number(raw.anio) : null;
  const fecha = raw.fecha ? String(raw.fecha) : null;
  const organismo = String(raw.organismo ?? 'UNSa');
  const tipo = String(raw.tipo ?? 'Documento');
  const titulo = String(raw.titulo ?? '');
  const id = String(raw.id ?? `${organismo}-${tipo}-${anio ?? 'sf'}-${numero}-${index}`);

  return {
    ...(raw as unknown as NormaCompleta),
    id,
    numero,
    anio,
    fecha,
    organismo,
    tipo,
    titulo,
    archivo_pdf: pdfUrl,
    pdfUrl,
    url: pdfUrl,
    pdf_url: pdfUrl,
  } as NormaCompleta;
}

export function BuscadorNormativa() {
  const [normas, setNormas] = useState<NormaCompleta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [estadoCarga, setEstadoCarga] = useState('Descargando archivo de normativa UNSa…');
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [anio, setAnio] = useState<number | null>(null);
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [organismo, setOrganismo] = useState('TODOS');
  const [tipo, setTipo] = useState('TODOS');
  const [limiteVisible, setLimiteVisible] = useState(PAGE_SIZE);
  const [seleccionada, setSeleccionada] = useState<SearchHit | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !seleccionada &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [seleccionada]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    async function cargar() {
      try {
        setCargando(true);
        setErrorCarga(null);
        setEstadoCarga('Descargando archivo de normativa UNSa…');

        const res = await fetch('/data/normativa_unsa.json');
        if (!res.ok) {
          throw new Error(`No se pudo cargar normativa_unsa.json (HTTP ${res.status})`);
        }

        setEstadoCarga('Leyendo documentos…');
        const raw: unknown = await res.json();
        if (!active) return;

        const listaCruda: Record<string, unknown>[] = Array.isArray(raw)
          ? (raw as Record<string, unknown>[])
          : raw && typeof raw === 'object' && Array.isArray((raw as { normas?: unknown }).normas)
            ? ((raw as { normas: Record<string, unknown>[] }).normas)
            : [];

        if (listaCruda.length === 0) {
          setErrorCarga('El archivo JSON se descargó pero no contenía registros.');
          setCargando(false);
          return;
        }

        const lista = listaCruda.map((item, idx) => normalizeNorma(item, idx));
        setNormas(lista);
        setCargando(false);
      } catch (err) {
        if (!active) return;
        setErrorCarga(
          err instanceof Error ? err.message : 'Error inesperado al cargar la normativa.',
        );
        setCargando(false);
      }
    }

    void cargar();
    return () => {
      active = false;
    };
  }, []);

  const metadata = useMemo(() => {
    const yearSet = new Set<number>();
    const orgSet = new Set<string>();
    const tipoSet = new Set<string>();

    for (let i = 0; i < normas.length; i++) {
      const n = normas[i];
      if (n.anio) yearSet.add(Number(n.anio));
      if (n.organismo) orgSet.add(n.organismo);
      if (n.tipo) tipoSet.add(n.tipo);
    }

    return {
      years: Array.from(yearSet).sort((a, b) => b - a),
      organismos: Array.from(orgSet).sort((a, b) => a.localeCompare(b)),
      tipos: Array.from(tipoSet).sort((a, b) => a.localeCompare(b)),
      stats: {
        total: normas.length,
        organismos: orgSet.size,
        tipos: tipoSet.size,
      },
    };
  }, [normas]);

  const { years, organismos, tipos, stats } = metadata;

  const topicSuggestions = ['designación', 'equivalencia', 'beca', 'licencia', 'concurso'];

  const liveSuggestions = useMemo(() => {
    const q = normalizeText(debouncedQuery.trim());
    if (q.length < 2 || normas.length === 0) return [];
    const found = new Set<string>();
    const limit = Math.min(normas.length, MAX_SCAN_SUGGESTIONS);
    for (let i = 0; i < limit && found.size < 5; i++) {
      const t = normas[i].titulo;
      if (!t) continue;
      const words = t.split(/\s+/);
      for (const w of words) {
        const clean = w.replace(/[^a-záéíóúñ0-9]/gi, '');
        if (clean.length >= 4 && normalizeText(clean).startsWith(q)) {
          found.add(clean);
          if (found.size >= 5) break;
        }
      }
    }
    return Array.from(found);
  }, [normas, debouncedQuery]);

  const { totalHits, visibles } = useMemo(() => {
    if (normas.length === 0) {
      return { totalHits: 0, visibles: [] as SearchHit[] };
    }

    const qRaw = debouncedQuery.trim();
    const terms = qRaw
      ? normalizeText(qRaw)
          .split(/\s+/)
          .filter(Boolean)
      : [];

    const hasFilter =
      terms.length > 0 ||
      anio !== null ||
      fechaDesde.length > 0 ||
      fechaHasta.length > 0 ||
      organismo !== 'TODOS' ||
      tipo !== 'TODOS';

    if (!hasFilter) {
      return {
        totalHits: normas.length,
        visibles: normas.slice(0, limiteVisible).map((norma) => ({
          norma,
          score: 0,
          matchedTerms: [],
        })),
      };
    }

    const page: SearchHit[] = [];
    let count = 0;

    for (let i = 0; i < normas.length; i++) {
      const norma = normas[i];
      if (organismo !== 'TODOS' && norma.organismo !== organismo) continue;
      if (tipo !== 'TODOS' && norma.tipo !== tipo) continue;
      if (anio !== null && Number(norma.anio) !== anio) continue;

      if (fechaDesde && (!norma.fecha || norma.fecha < fechaDesde)) continue;
      if (fechaHasta && (!norma.fecha || norma.fecha > fechaHasta)) continue;

      if (terms.length > 0) {
        const haystack = normalizeText(
          `${norma.numero ?? ''} ${norma.titulo ?? ''} ${norma.organismo ?? ''} ${norma.tipo ?? ''}`,
        );
        let ok = true;
        for (let t = 0; t < terms.length; t++) {
          if (!haystack.includes(terms[t])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
      }

      if (page.length < limiteVisible) {
        page.push({
          norma,
          score: 1,
          matchedTerms: terms,
        });
      }
      count++;
    }

    return { totalHits: count, visibles: page };
  }, [normas, debouncedQuery, anio, fechaDesde, fechaHasta, organismo, tipo, limiteVisible]);

  const hasActiveFilters =
    query.trim().length > 0 ||
    anio !== null ||
    fechaDesde.length > 0 ||
    fechaHasta.length > 0 ||
    organismo !== 'TODOS' ||
    tipo !== 'TODOS';

  const resetFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setAnio(null);
    setFechaDesde('');
    setFechaHasta('');
    setOrganismo('TODOS');
    setTipo('TODOS');
    setLimiteVisible(PAGE_SIZE);
  };

  const applySuggestion = (term: string) => {
    const clean = sanitizeSearchInput(term);
    setQuery(clean);
    setDebouncedQuery(clean);
    setLimiteVisible(PAGE_SIZE);
    searchInputRef.current?.focus();
  };

  return (
    <div class="space-y-8">
      <section
        aria-label="Buscador principal y métricas del archivo UNSa"
        class="rounded-[2px] border-[1.5px] border-[#0F172A] bg-white p-5 sm:p-6"
      >
        <div class="grid gap-6 lg:grid-cols-12 lg:items-start">
          <div class="space-y-4 lg:col-span-8">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <label
                htmlFor="busqueda-normativa"
                class="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#0F172A] uppercase"
              >
                Búsqueda en Boletín Oficial UNSa
              </label>
              <span class="font-[family-name:var(--font-mono)] text-xs text-[#475569]">
                Atajo{' '}
                <kbd class="rounded-[2px] border border-[#0F172A] bg-[#FAFAFA] px-1.5 py-0.5 text-[11px] font-semibold text-[#0F172A]">
                  /
                </kbd>
              </span>
            </div>

            <div class="relative flex items-center">
              <span class="pointer-events-none absolute left-4 text-[#0F172A]">
                <SearchIcon class="h-5 w-5" />
              </span>
              <input
                ref={searchInputRef}
                id="busqueda-normativa"
                type="search"
                value={query}
                aria-keyshortcuts="/"
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                onInput={(e) => {
                  setQuery(sanitizeSearchInput(e.currentTarget.value));
                  setLimiteVisible(PAGE_SIZE);
                }}
                placeholder="Número (ej. 001/2026), organismo, tema o palabra..."
                class="w-full rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] py-3.5 pr-24 pl-12 text-base font-medium text-[#0F172A] placeholder:text-[#475569]"
              />
              {query ? (
                <motion.button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setDebouncedQuery('');
                    setLimiteVisible(PAGE_SIZE);
                    searchInputRef.current?.focus();
                  }}
                  whileTap={prefersReducedMotion ? { scale: 1 } : { scale: 0.94 }}
                  class="absolute right-3 inline-flex items-center gap-1 rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#0F172A] hover:text-white"
                >
                  <CloseIcon class="h-3.5 w-3.5" />
                  <span>Limpiar</span>
                </motion.button>
              ) : (
                !searchFocused && (
                  <kbd
                    aria-hidden="true"
                    class="pointer-events-none absolute right-4 rounded-[2px] border border-[#0F172A] bg-white px-2 py-0.5 font-[family-name:var(--font-mono)] text-xs font-semibold text-[#0F172A]"
                  >
                    /
                  </kbd>
                )
              )}
            </div>

            <div class="space-y-2">
              {liveSuggestions.length > 0 ? (
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-[family-name:var(--font-mono)] text-xs font-semibold text-[#065F46]">
                    Sugerencias:
                  </span>
                  {liveSuggestions.map((sug) => (
                    <motion.button
                      key={sug}
                      type="button"
                      onClick={() => applySuggestion(sug)}
                      whileTap={prefersReducedMotion ? { scale: 1 } : { scale: 0.96 }}
                      class="rounded-[2px] border-[1.5px] border-[#065F46] bg-[#ECFDF5] px-2.5 py-1 text-xs font-semibold text-[#065F46] transition-colors hover:bg-[#065F46] hover:text-white"
                    >
                      {sug}
                    </motion.button>
                  ))}
                </div>
              ) : (
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-[family-name:var(--font-mono)] text-xs font-semibold text-[#475569]">
                    Temas:
                  </span>
                  {topicSuggestions.map((topic) => (
                    <motion.button
                      key={topic}
                      type="button"
                      onClick={() => applySuggestion(topic)}
                      whileTap={prefersReducedMotion ? { scale: 1 } : { scale: 0.96 }}
                      class="rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-2.5 py-1 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#0F172A] hover:text-white"
                    >
                      {topic}
                    </motion.button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <aside class="grid grid-cols-3 gap-2.5 border-t border-[#CBD5E1] pt-4 lg:col-span-4 lg:grid-cols-1 lg:border-t-0 lg:border-l-[1.5px] lg:border-l-[#0F172A] lg:pt-0 lg:pl-6">
            <div class="rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-3.5 py-2.5">
              <p class="font-[family-name:var(--font-mono)] text-[11px] font-semibold tracking-wider text-[#475569] uppercase">
                Total indexadas
              </p>
              <p class="mt-0.5 font-[family-name:var(--font-mono)] text-2xl font-semibold text-[#0F172A]">
                <AnimatedCounter value={stats.total} />
              </p>
            </div>
            <div class="rounded-[2px] border-[1.5px] border-[#065F46] bg-[#ECFDF5] px-3.5 py-2.5">
              <p class="font-[family-name:var(--font-mono)] text-[11px] font-semibold tracking-wider text-[#065F46] uppercase">
                Organismos
              </p>
              <p class="mt-0.5 font-[family-name:var(--font-mono)] text-xl font-semibold text-[#065F46]">
                <AnimatedCounter value={stats.organismos} />
              </p>
            </div>
            <div class="rounded-[2px] border-[1.5px] border-[#D97706] bg-[#FFFBEB] px-3.5 py-2.5">
              <p class="font-[family-name:var(--font-mono)] text-[11px] font-semibold tracking-wider text-[#B45309] uppercase">
                Tipos de doc.
              </p>
              <p class="mt-0.5 font-[family-name:var(--font-mono)] text-xl font-semibold text-[#B45309]">
                <AnimatedCounter value={stats.tipos} />
              </p>
            </div>
          </aside>
        </div>

        <div class="mt-6 grid gap-4 border-t-[1.5px] border-[#0F172A] pt-5 sm:grid-cols-2 lg:grid-cols-12">
          <div class="lg:col-span-3">
            <label
              htmlFor="filtro-organismo"
              class="block font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#475569] uppercase"
            >
              Organismo
            </label>
            <select
              id="filtro-organismo"
              value={organismo}
              onChange={(e) => {
                setOrganismo(e.currentTarget.value);
                setLimiteVisible(PAGE_SIZE);
              }}
              class="mt-1.5 w-full rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-3 py-2 font-[family-name:var(--font-mono)] text-sm font-semibold text-[#0F172A]"
            >
              <option value="TODOS">Todos</option>
              {organismos.map((org) => (
                <option key={org} value={org}>
                  {org}
                </option>
              ))}
            </select>
          </div>

          <div class="lg:col-span-3">
            <label
              htmlFor="filtro-tipo"
              class="block font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#475569] uppercase"
            >
              Tipo de documento
            </label>
            <select
              id="filtro-tipo"
              value={tipo}
              onChange={(e) => {
                setTipo(e.currentTarget.value);
                setLimiteVisible(PAGE_SIZE);
              }}
              class="mt-1.5 w-full rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-3 py-2 font-[family-name:var(--font-mono)] text-sm font-semibold text-[#0F172A]"
            >
              <option value="TODOS">Todos</option>
              {tipos.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div class="lg:col-span-2">
            <label
              htmlFor="filtro-anio"
              class="block font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#475569] uppercase"
            >
              Año
            </label>
            <select
              id="filtro-anio"
              value={anio ?? ''}
              onChange={(e) => {
                const val = e.currentTarget.value;
                setAnio(val ? Number.parseInt(val, 10) : null);
                setLimiteVisible(PAGE_SIZE);
              }}
              class="mt-1.5 w-full rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-3 py-2 font-[family-name:var(--font-mono)] text-sm font-semibold text-[#0F172A]"
            >
              <option value="">Todos</option>
              {years.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div class="lg:col-span-2">
            <label
              htmlFor="filtro-desde"
              class="block font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#475569] uppercase"
            >
              Desde
            </label>
            <input
              id="filtro-desde"
              type="date"
              value={fechaDesde}
              onInput={(e) => {
                setFechaDesde(e.currentTarget.value);
                setLimiteVisible(PAGE_SIZE);
              }}
              class="mt-1.5 w-full rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-3 py-2 font-[family-name:var(--font-mono)] text-sm text-[#0F172A]"
            />
          </div>

          <div class="lg:col-span-2">
            <label
              htmlFor="filtro-hasta"
              class="block font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#475569] uppercase"
            >
              Hasta
            </label>
            <input
              id="filtro-hasta"
              type="date"
              value={fechaHasta}
              onInput={(e) => {
                setFechaHasta(e.currentTarget.value);
                setLimiteVisible(PAGE_SIZE);
              }}
              class="mt-1.5 w-full rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-3 py-2 font-[family-name:var(--font-mono)] text-sm text-[#0F172A]"
            />
          </div>
        </div>
      </section>

      <section aria-label="Resultados de normativa UNSa" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b-[1.5px] border-[#0F172A] pb-3 text-sm">
          <p aria-live="polite" class="font-[family-name:var(--font-mono)] font-semibold text-[#0F172A]">
            {cargando
              ? estadoCarga
              : `${totalHits.toLocaleString('es-AR')} ${
                  totalHits === 1 ? 'documento encontrado' : 'documentos encontrados'
                }`}
          </p>
          {hasActiveFilters && (
            <motion.button
              type="button"
              onClick={resetFilters}
              whileTap={prefersReducedMotion ? { scale: 1 } : { scale: 0.96 }}
              class="rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-3 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#0F172A] hover:text-white"
            >
              Restablecer filtros
            </motion.button>
          )}
        </div>

        {errorCarga && (
          <div
            role="alert"
            class="rounded-[2px] border-[1.5px] border-[#D97706] bg-[#FFFBEB] p-4 text-sm font-medium text-[#B45309]"
          >
            {errorCarga}
          </div>
        )}

        {!cargando && !errorCarga && totalHits === 0 && (
          <div class="rounded-[2px] border-[1.5px] border-[#D97706] bg-[#FFFBEB] p-6 space-y-3">
            <p class="font-[family-name:var(--font-display)] text-lg font-bold text-[#0F172A]">
              Sin coincidencias para la búsqueda actual
            </p>
            <button
              type="button"
              onClick={resetFilters}
              class="rounded-[2px] border-[1.5px] border-[#065F46] bg-[#065F46] px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              Ver toda la normativa
            </button>
          </div>
        )}

        {visibles.length > 0 && (
          <ol class="grid gap-3">
            {visibles.map((hit) => {
              const { norma, matchedTerms } = hit;
              return (
                <li
                  key={norma.id}
                  style={{ contentVisibility: 'auto', containIntrinsicSize: '0 110px' }}
                  class="grid grid-cols-1 items-center gap-4 rounded-[2px] border-[1.5px] border-[#0F172A] bg-white p-4 sm:p-5 md:grid-cols-12"
                >
                  <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-[#E2E8F0] pb-2.5 md:col-span-3 md:flex-col md:border-r md:border-b-0 md:pr-4 md:pb-0">
                    <span class="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight text-[#0F172A]">
                      N° {norma.numero}
                    </span>
                    <time class="font-[family-name:var(--font-mono)] text-xs font-semibold text-[#475569]">
                      {formatDateLabel(norma.fecha, norma.anio)}
                    </time>
                  </div>

                  <div class="min-w-0 space-y-1.5 md:col-span-6">
                    <h3 class="font-[family-name:var(--font-display)] text-base leading-snug font-semibold text-[#0F172A] sm:text-lg">
                      <HighlightText text={norma.titulo} terms={matchedTerms} />
                    </h3>
                  </div>

                  <div class="flex flex-wrap items-center justify-between gap-2.5 md:col-span-3 md:flex-col md:items-end">
                    <span class="inline-flex items-center gap-1 rounded-[2px] border-[1.5px] border-[#065F46] bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
                      <DocumentIcon class="h-3.5 w-3.5" />
                      <span>
                        {norma.organismo} · {norma.tipo}
                      </span>
                    </span>

                    <motion.button
                      type="button"
                      onClick={() => setSeleccionada(hit)}
                      whileTap={prefersReducedMotion ? { scale: 1 } : { scale: 0.96 }}
                      class="inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#065F46] bg-[#065F46] px-3.5 py-2 text-xs font-semibold text-white transition-colors"
                    >
                      <span>Leer / Descargar</span>
                      <ArrowRightIcon class="h-3.5 w-3.5" />
                    </motion.button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {totalHits > limiteVisible && (
          <div class="flex justify-center pt-2">
            <button
              type="button"
              onClick={() => setLimiteVisible((prev) => prev + PAGE_SIZE)}
              class="rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-5 py-2.5 text-sm font-semibold text-[#0F172A]"
            >
              Mostrar más ({(totalHits - limiteVisible).toLocaleString('es-AR')} restantes)
            </button>
          </div>
        )}
      </section>

      <AnimatePresence>
        {seleccionada && (
          <VisorNorma
            key={seleccionada.norma.id}
            norma={seleccionada.norma}
            matchedTerms={seleccionada.matchedTerms}
            onClose={() => setSeleccionada(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}