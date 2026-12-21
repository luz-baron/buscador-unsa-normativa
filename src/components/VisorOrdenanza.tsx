import { motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { OrdenanzaCompleta } from '../schemas/ordenanza';
import { HighlightText } from './HighlightText';
import { CheckIcon, CloseIcon, CopyIcon, DocumentIcon, DownloadIcon } from './Icons';

interface VisorOrdenanzaProps {
  ordenanza: OrdenanzaCompleta | null;
  matchedTerms: string[];
  onClose: () => void;
}

function formatFechaDisplay(fecha: string | null, anio: number | null): string {
  if (fecha && /^\d{4}-\d{2}-\d{2}/.test(fecha)) {
    const [y, m, d] = fecha.slice(0, 10).split('-');
    if (y && m && d) return `${d}/${m}/${y}`;
  }
  return anio ? String(anio) : 'Fecha sin especificar';
}

export function VisorOrdenanza({ ordenanza, matchedTerms, onClose }: VisorOrdenanzaProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [copiado, setCopiado] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  const handleClose = useCallback(() => {
    document.body.style.overflow = '';
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!ordenanza) return undefined;
    document.body.style.overflow = 'hidden';
    setCopiado(false);
    closeBtnRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [ordenanza, handleClose]);

  if (!ordenanza) return null;

  const fechaTexto = formatFechaDisplay(ordenanza.fecha, ordenanza.anio);
  const referencia = `${ordenanza.organismo} - ${ordenanza.tipo} N° ${ordenanza.numero} (${fechaTexto}) — ${ordenanza.archivo_pdf ?? ''}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(referencia);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setCopiado(false);
    }
  };

  return (
    <motion.div
      class="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4 sm:p-6"
      initial={prefersReducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        class="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] text-[#0F172A] shadow-[6px_6px_0px_#0F172A]"
      >
        <header class="flex items-start justify-between gap-4 border-b-[1.5px] border-[#0F172A] bg-white px-6 py-5">
          <div class="space-y-2">
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span class="rounded-[2px] bg-[#0F172A] px-2.5 py-0.5 font-[family-name:var(--font-display)] font-bold text-white uppercase">
                N° {ordenanza.numero}
              </span>
              <span class="font-[family-name:var(--font-mono)] font-semibold text-[#475569]">
                {fechaTexto}
              </span>
              <span class="inline-flex items-center gap-1 rounded-[2px] border-[1.5px] border-[#065F46] bg-[#ECFDF5] px-2 py-0.5 font-semibold text-[#065F46]">
                <DocumentIcon class="h-3.5 w-3.5" />
                {ordenanza.organismo} · {ordenanza.tipo}
              </span>
            </div>
            <h2 class="font-[family-name:var(--font-display)] text-lg font-bold leading-snug text-[#0F172A]">
              <HighlightText text={ordenanza.titulo} terms={matchedTerms} />
            </h2>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleClose}
            class="inline-flex shrink-0 items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-3 py-1.5 text-sm font-semibold text-[#0F172A] hover:bg-[#0F172A] hover:text-white"
          >
            <CloseIcon class="h-4 w-4" />
            <span>Cerrar</span>
          </button>
        </header>

        <div class="space-y-4 p-6">
          <div class="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-4 py-3">
            <p class="text-sm font-medium text-[#0F172A]">
              Archivo oficial alojado en el Boletín Oficial de la UNSa.
            </p>
            <div class="flex flex-wrap gap-2">
              {ordenanza.archivo_pdf && (
                <a
                  href={ordenanza.archivo_pdf}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#065F46] bg-[#065F46] px-4 py-2 text-sm font-semibold text-white"
                >
                  <DownloadIcon class="h-4 w-4" />
                  <span>Abrir PDF oficial</span>
                </a>
              )}
              <button
                type="button"
                onClick={handleCopy}
                class="inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] px-3.5 py-2 text-sm font-semibold text-[#0F172A] hover:bg-[#0F172A] hover:text-white"
              >
                {copiado ? <CheckIcon class="h-4 w-4" /> : <CopyIcon class="h-4 w-4" />}
                <span>{copiado ? 'Copiado' : 'Copiar enlace'}</span>
              </button>
            </div>
          </div>
          <p class="font-[family-name:var(--font-mono)] text-xs text-[#475569] break-all">
            {referencia}
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
}