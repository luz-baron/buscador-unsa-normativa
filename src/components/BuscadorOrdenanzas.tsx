import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { OrdenanzasSearchEngine, type SearchHit } from '../lib/searchEngine';
import {
  parseDataset,
  sanitizeSearchInput,
  type OrdenanzaCompleta,
} from '../schemas/ordenanza';
import { AnimatedCounter } from './AnimatedCounter';
import { HighlightText } from './HighlightText';
import { ArrowRightIcon, CloseIcon, DocumentIcon, SearchIcon } from './Icons';
import { VisorOrdenanza } from './VisorOrdenanza';

const PAGE_SIZE = 30;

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

export function BuscadorOrdenanzas() {
  const [normas, setNormas] = useState<OrdenanzaCompleta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  const [query, setQuery] = useState('');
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
    let active = true;
    async function cargarDatos() {
      try {
        setCargando(true);
        setErrorCarga(null);
        const res = await fetch('/data/normativa_unsa.json');
        if (!res.ok) throw new Error('No se pudo cargar normativa_unsa.json');
        const raw: unknown = await res.json();
        if (!active) return;
        const parsed = parseDataset(raw);
        setNormas(parsed.ordenanzas);
      } catch (err) {
        if (!active) return;
        setErrorCarga(
          err instanceof Error ? err.message : 'Error inesperado al cargar la normativa.',
        );
      } finally {
        if (active) setCargando(false);
      }
    }
    void cargarDatos();
    return () => {
      active = false;
    };
  }, []);

  const engine = useMemo(() => new OrdenanzasSearchEngine(normas), [normas]);
  const years = useMemo(() => engine.getAvailableYears(), [engine]);
  const organismos = useMemo(() => engine.getAvailableOrganismos(), [engine]);
  const tipos = useMemo(() => engine.getAvailableTipos(), [engine]);
  const stats = useMemo(() => engine.getStats(), [engine]);
  const topicSuggestions = useMemo(() => engine.getDynamicSuggestions(5), [engine]);
  const liveSuggestions = useMemo(() => engine.suggest(query, 5), [engine, query]);

  const hits = useMemo(
    () => engine.search({ query, anio, fechaDesde, fechaHasta, organismo, tipo }),
    [engine, query, anio, fechaDesde, fechaHasta, organismo, tipo],
  );

  const visibles = useMemo(() => hits.slice(0, limiteVisible), [hits, limiteVisible]);
  const filterSignature = `${query}|${anio ?? 'all'}|${fechaDesde}|${fechaHasta}|${organismo}|${tipo}`;

  const hasActiveFilters =
    query.trim().length > 0 ||
    anio !== null ||
    fechaDesde.length > 0 ||
    fechaHasta.length > 0 ||
    organismo !== 'TODOS' ||
    tipo !== 'TODOS';

  const resetFilters = () => {
    setQuery('');
    setAnio(null);
    setFechaDesde('');
    setFechaHasta('');
    setOrganismo('TODOS');
    setTipo('TODOS');
    setLimiteVisible(PAGE_SIZE);
  };

  const applySuggestion = (term: string) => {
    setQuery(sanitizeSearchInput(term));
    setLimiteVisible(PAGE_SIZE);
    searchInputRef.current?.focus();
  };

  return (
    <LayoutGroup>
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
                ? 'Cargando índice de normativa UNSa…'
                : `${hits.length.toLocaleString('es-AR')} ${
                    hits.length === 1 ? 'documento encontrado' : 'documentos encontrados'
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

          {!cargando && !errorCarga && hits.length === 0 && (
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
              {visibles.map((hit, idx) => {
                const { ordenanza, matchedTerms } = hit;
                return (
                  <motion.li
                    key={`${filterSignature}-${ordenanza.id}`}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.18, delay: Math.min(idx * 0.02, 0.2), ease: 'easeOut' }
                    }
                    class="grid grid-cols-1 items-center gap-4 rounded-[2px] border-[1.5px] border-[#0F172A] bg-white p-4 sm:p-5 md:grid-cols-12"
                  >
                    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-[#E2E8F0] pb-2.5 md:col-span-3 md:flex-col md:border-r md:border-b-0 md:pr-4 md:pb-0">
                      <span class="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight text-[#0F172A]">
                        N° {ordenanza.numero}
                      </span>
                      <time class="font-[family-name:var(--font-mono)] text-xs font-semibold text-[#475569]">
                        {formatDateLabel(ordenanza.fecha, ordenanza.anio)}
                      </time>
                    </div>

                    <div class="min-w-0 space-y-1.5 md:col-span-6">
                      <h3 class="font-[family-name:var(--font-display)] text-base leading-snug font-semibold text-[#0F172A] sm:text-lg">
                        <HighlightText text={ordenanza.titulo} terms={matchedTerms} />
                      </h3>
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-2.5 md:col-span-3 md:flex-col md:items-end">
                      <span class="inline-flex items-center gap-1 rounded-[2px] border-[1.5px] border-[#065F46] bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
                        <DocumentIcon class="h-3.5 w-3.5" />
                        <span>
                          {ordenanza.organismo} · {ordenanza.tipo}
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
                  </motion.li>
                );
              })}
            </ol>
          )}

          {hits.length > limiteVisible && (
            <div class="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setLimiteVisible((prev) => prev + PAGE_SIZE)}
                class="rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-5 py-2.5 text-sm font-semibold text-[#0F172A]"
              >
                Mostrar más ({(hits.length - limiteVisible).toLocaleString('es-AR')} restantes)
              </button>
            </div>
          )}
        </section>

        <AnimatePresence>
          {seleccionada && (
            <VisorOrdenanza
              key={seleccionada.ordenanza.id}
              ordenanza={seleccionada.ordenanza}
              matchedTerms={seleccionada.matchedTerms}
              onClose={() => setSeleccionada(null)}
            />
          )}
        </AnimatePresence>
      </div>
    </LayoutGroup>
  );
}