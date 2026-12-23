import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { NormativaSearchEngine, type SearchHit } from '../lib/searchEngine';
import {
  parseDataset,
  sanitizeSearchInput,
  type NormaCompleta,
} from '../schemas/norma';
import { AnimatedCounter } from './AnimatedCounter';
import { HighlightText } from './HighlightText';
import { ArrowRightIcon, CloseIcon, DocumentIcon, SearchIcon } from './Icons';
import { VisorNorma } from './VisorNorma';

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

/** Cede el hilo principal para que el navegador pueda pintar y procesar scroll */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export function BuscadorNormativa() {
  const [normas, setNormas] = useState<NormaCompleta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [estadoCarga, setEstadoCarga] = useState('Cargando índice de normativa UNSa…');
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

  // Atajo "/" para enfocar el buscador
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

  // Debounce de 200 ms para no trabar al escribir ni al hacer scroll
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  // Carga asíncrona cediendo frames al navegador para no congelar el scroll
  useEffect(() => {
    let active = true;
    async function cargarDatos() {
      try {
        setCargando(true);
        setErrorCarga(null);
        setEstadoCarga('Descargando archivo de normativa UNSa…');

        await nextFrame();
        const res = await fetch('/data/normativa_unsa.json');
        if (!res.ok) throw new Error('No se pudo cargar normativa_unsa.json');

        setEstadoCarga('Procesando registros…');
        await nextFrame();
        const raw: unknown = await res.json();
        if (!active) return;

        setEstadoCarga('Indexando documentos…');
        await nextFrame();
        const parsed = parseDataset(raw);
        if (!active) return;

        setNormas(parsed.normas);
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

  const engine = useMemo(() => new NormativaSearchEngine(normas), [normas]);
  const years = useMemo(() => engine.getAvailableYears(), [engine]);
  const organismos = useMemo(() => engine.getAvailableOrganismos(), [engine]);
  const tipos = useMemo(() => engine.getAvailableTipos(), [engine]);
  const stats = useMemo(() => engine.getStats(), [engine]);
  const topicSuggestions = useMemo(() => engine.getDynamicSuggestions(5), [engine]);
  const liveSuggestions = useMemo(
    () => engine.suggest(debouncedQuery, 5),
    [engine, debouncedQuery],
  );

  const hits = useMemo(
    () =>
      engine.search({
        query: debouncedQuery,
        anio,
        fechaDesde,
        fechaHasta,
        organismo,
        tipo,
      }),
    [engine, debouncedQuery, anio, fechaDesde, fechaHasta, organismo, tipo],
  );

  const visibles = useMemo(() => hits.slice(0, limiteVisible), [hits, limiteVisible]);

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
                    class="pointer-events-none absolute right-4 rounded-[2px] border border-[#0F172A] bg-white px-2 py-0.5 font-[family-name:var(--font-mono)] text-xs font-semibold text-[#0F1