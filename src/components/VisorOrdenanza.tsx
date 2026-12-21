import { motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { OrdenanzaCompleta } from '../schemas/ordenanza';
import { HighlightText } from './HighlightText';
import {
  BuildingIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DocumentIcon,
  DownloadIcon,
  ExternalLinkIcon,
} from './Icons';

interface VisorOrdenanzaProps {
  ordenanza: OrdenanzaCompleta | null;
  matchedTerms: string[];
  onClose: () => void;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function formatFechaDisplay(fecha: string | null, anio: number | null): string {
  if (fecha && /^\d{4}-\d{2}-\d{2}/.test(fecha)) {
    const [y, m, d] = fecha.slice(0, 10).split('-');
    if (y && m && d) return `${d}/${m}/${y}`;
  }
  if (fecha) return fecha;
  if (anio) return String(anio);
  return 'Fecha sin especificar';
}

export function VisorOrdenanza({
  ordenanza,
  matchedTerms,
  onClose,
}: VisorOrdenanzaProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const previousOverflowRef = useRef<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  const handleClose = useCallback(() => {
    const previousOverflow = previousOverflowRef.current;
    if (previousOverflow !== null) {
      document.body.style.overflow = previousOverflow;
      previousOverflowRef.current = null;
    }
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!ordenanza) return undefined;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousOverflowRef.current = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setCopiado(false);

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 20);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) return;

      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null);

      if (focusables.length === 0) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;

      if (event.shiftKey) {
        if (
          document.activeElement === first ||
          !dialogRef.current.contains(document.activeElement)
        ) {
          event.preventDefault();
          last.focus();
        }
      } else if (
        document.activeElement === last ||
        !dialogRef.current.contains(document.activeElement)
      ) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      const previousOverflow = previousOverflowRef.current;
      if (previousOverflow !== null) {
        document.body.style.overflow = previousOverflow;
        previousOverflowRef.current = null;
      }
      previousFocusRef.current?.focus();
    };
  }, [ordenanza, handleClose]);

  if (!ordenanza) return null;

  const fechaTexto = formatFechaDisplay(ordenanza.fecha, ordenanza.anio);
  const highlightTerms = matchedTerms.filter((t) => t.trim().length >= 3);
  const referenciaExacta = `Ordenanza N° ${ordenanza.numero} (${fechaTexto}) — "${ordenanza.titulo}" [Ref: ${ordenanza.id}]`;

  const handleCopyReference = async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(referenciaExacta);
      } else {
        const helper = document.createElement('textarea');
        helper.value = referenciaExacta;
        helper.setAttribute('readonly', 'true');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 3000);
    } catch {
      setCopiado(false);
    }
  };

  return (
    <motion.div
      class="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4 sm:p-6"
      initial={prefersReducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={
        prefersReducedMotion
          ? { opacity: 1, pointerEvents: 'none' }
          : { opacity: 0, pointerEvents: 'none' }
      }
      transition={{ duration: 0.16 }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <motion.div
        ref={dialogRef}
        {...(prefersReducedMotion ? {} : { layoutId: `ord-shell-${ordenanza.id}` })}
        role="dialog"
        aria-modal="true"
        aria-labelledby="visor-ordenanza-titulo"
        aria-describedby="visor-ordenanza-descripcion"
        tabIndex={-1}
        initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        class="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] text-[#0F172A] shadow-[6px_6px_0px_#0F172A]"
      >
        <header class="flex shrink-0 items-start justify-between gap-4 border-b-[1.5px] border-[#0F172A] bg-white px-6 py-5">
          <div class="min-w-0 space-y-2.5">
            <div class="flex flex-wrap items-center gap-2.5 text-xs">
              <span class="rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#0F172A] px-2.5 py-0.5 font-[family-name:var(--font-display)] font-bold tracking-wide text-white uppercase">
                Ord. N° {ordenanza.numero}
              </span>
              <span class="font-[family-name:var(--font-mono)] font-semibold text-[#475569]">
                {fechaTexto}
              </span>
              {ordenanza.disponible_digital ? (
                <span class="inline-flex items-center gap-1 rounded-[2px] border-[1.5px] border-[#065F46] bg-[#ECFDF5] px-2 py-0.5 font-semibold text-[#065F46]">
                  <DocumentIcon class="h-3.5 w-3.5" />
                  PDF Digital
                </span>
              ) : (
                <span class="inline-flex items-center gap-1 rounded-[2px] border-[1.5px] border-[#D97706] bg-[#FFFBEB] px-2 py-0.5 font-semibold text-[#B45309]">
                  <BuildingIcon class="h-3.5 w-3.5" />
                  Consulta presencial
                </span>
              )}
            </div>

            <h2
              id="visor-ordenanza-titulo"
              class="font-[family-name:var(--font-display)] text-xl leading-snug font-bold text-[#0F172A] sm:text-2xl"
            >
              {ordenanza.titulo}
            </h2>
          </div>

          <motion.button
            ref={closeBtnRef}
            type="button"
            onClick={handleClose}
            whileTap={prefersReducedMotion ? { scale: 1 } : { scale: 0.96 }}
            aria-label="Cerrar visor de ordenanza"
            class="inline-flex shrink-0 items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-3 py-1.5 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#0F172A] hover:text-white"
          >
            <CloseIcon class="h-4 w-4" />
            <span>Cerrar</span>
            <kbd class="hidden rounded-[2px] border border-current px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[11px] sm:inline">
              Esc
            </kbd>
          </motion.button>
        </header>

        {ordenanza.disponible_digital && ordenanza.archivo_pdf ? (
          <div
            id="visor-ordenanza-descripcion"
            class="flex flex-1 min-h-0 flex-col gap-4 px-6 py-5"
          >
            <div class="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-4 py-3">
              <p class="text-sm font-medium text-[#0F172A]">
                Documento digitalizado disponible para descarga y lectura íntegra.
              </p>
              <div class="flex flex-wrap items-center gap-2">
                <a
                  href={ordenanza.archivo_pdf}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#065F46] bg-[#065F46] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#044E3A]"
                >
                  <DownloadIcon class="h-4 w-4" />
                  <span>Abrir / Descargar PDF</span>
                </a>
              </div>
            </div>

            <section
              aria-label="Texto extraído por OCR"
              class="flex flex-1 min-h-0 flex-col gap-2.5"
            >
              <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] pb-2">
                <h3 class="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#475569] uppercase">
                  Transcripción de lectura (OCR)
                </h3>
                {highlightTerms.length > 0 && (
                  <span class="font-[family-name:var(--font-mono)] text-xs font-semibold text-[#065F46]">
                    Resaltando: {highlightTerms.join(', ')}
                  </span>
                )}
              </div>

              {ordenanza.contenido_ocr ? (
                <div
                  tabIndex={0}
                  aria-label="Contenido completo de la ordenanza"
                  class="max-h-[65vh] overflow-y-auto overscroll-contain will-change-scroll rounded-[2px] border-[1.5px] border-[#0F172A] bg-white p-5 text-[1rem] leading-relaxed text-[#0F172A]"
                >
                  <HighlightText
                    text={ordenanza.contenido_ocr}
                    terms={highlightTerms}
                  />
                </div>
              ) : (
                <p class="rounded-[2px] border-[1.5px] border-[#0F172A] bg-white p-4 text-sm text-[#475569]">
                  Este PDF es un documento escaneado sin capa de texto legible. Puede descargarlo o abrirlo directamente con los botones superiores.
                </p>
              )}
            </section>
          </div>
        ) : (
          <div
            id="visor-ordenanza-descripcion"
            class="flex-1 min-h-0 overflow-y-auto overscroll-contain will-change-scroll px-6 py-5"
          >
            <section
              aria-label="Información de consulta presencial"
              class="space-y-5 rounded-[2px] border-[1.5px] border-[#D97706] bg-[#FFFBEB] p-5 sm:p-6"
            >
              <div class="space-y-1.5">
                <p class="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#B45309] uppercase">
                  Archivo físico sin copia digital indexada
                </p>
                <h3 class="font-[family-name:var(--font-display)] text-xl font-bold text-[#0F172A]">
                  {ordenanza.estado}
                </h3>
                <p class="text-sm leading-relaxed text-[#475569]">
                  Esta norma se encuentra resguardada en el archivo documental físico municipal. Presente la referencia exacta a continuación para solicitar su vista o copia certificada.
                </p>
              </div>

              <dl class="grid gap-4 border-y border-[#D97706]/40 py-4 text-sm sm:grid-cols-2">
                <div>
                  <dt class="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#B45309] uppercase">
                    Dependencia
                  </dt>
                  <dd class="mt-1 font-semibold text-[#0F172A]">
                    Oficina de Coordinación Legislativa — Concejo Deliberante de Tartagal
                  </dd>
                </div>
                <div>
                  <dt class="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#B45309] uppercase">
                    Horario de atención
                  </dt>
                  <dd class="mt-1 font-[family-name:var(--font-mono)] font-semibold text-[#0F172A]">
                    Lunes a viernes, 07:30 a 13:00 hs
                  </dd>
                </div>
                <div>
                  <dt class="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#B45309] uppercase">
                    Dirección presencial
                  </dt>
                  <dd class="mt-1 text-[#0F172A]">
                    San Martín 354, Tartagal, Provincia de Salta (CP 4560)
                  </dd>
                </div>
                <div>
                  <dt class="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#B45309] uppercase">
                    Contacto institucional
                  </dt>
                  <dd class="mt-1 font-[family-name:var(--font-mono)] text-[#0F172A]">
                    Mesa de Entradas · Tel. (03873) 421-333
                  </dd>
                </div>
              </dl>

              <div class="space-y-3">
                <div class="rounded-[2px] border-[1.5px] border-[#0F172A] bg-white p-3 font-[family-name:var(--font-mono)] text-xs break-words text-[#0F172A]">
                  {referenciaExacta}
                </div>
                <div class="flex flex-wrap items-center gap-3">
                  <motion.button
                    type="button"
                    onClick={handleCopyReference}
                    whileTap={prefersReducedMotion ? { scale: 1 } : { scale: 0.97 }}
                    class="inline-flex items-center gap-2 rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#0F172A] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#065F46] hover:border-[#065F46]"
                  >
                    {copiado ? (
                      <>
                        <CheckIcon class="h-4 w-4" />
                        <span>Referencia copiada</span>
                      </>
                    ) : (
                      <>
                        <CopyIcon class="h-4 w-4" />
                        <span>Copiar referencia exacta</span>
                      </>
                    )}
                  </motion.button>
                  <span
                    role="status"
                    aria-live="polite"
                    class="text-sm font-semibold text-[#065F46]"
                  >
                    {copiado ? 'Lista para presentar en Mesa de Entradas.' : ''}
                  </span>
                </div>
              </div>
            </section>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
