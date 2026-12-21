import { useEffect, useState } from 'preact/hooks';

export type FontScaleKey = 'normal' | 'grande' | 'extra';

const FONT_SCALE_OPTIONS: ReadonlyArray<{
  key: FontScaleKey;
  label: string;
  shortLabel: string;
  sizePercent: string;
}> = [
  { key: 'normal', label: 'Tamaño de texto normal', shortLabel: 'Normal', sizePercent: '100%' },
  { key: 'grande', label: 'Tamaño de texto grande', shortLabel: 'Grande', sizePercent: '112.5%' },
  { key: 'extra', label: 'Tamaño de texto extra grande', shortLabel: 'Extra Grande', sizePercent: '125%' },
];

export const FONT_SCALE_STORAGE_KEY = 'tartagal-font-scale';

function applyFontScale(scale: FontScaleKey): void {
  const opt = FONT_SCALE_OPTIONS.find((item) => item.key === scale) ?? FONT_SCALE_OPTIONS[0];
  if (!opt || typeof document === 'undefined') return;
  document.documentElement.style.fontSize = opt.sizePercent;
  document.documentElement.dataset.fontScale = opt.key;
}

export function FontSizeSelector() {
  const [scale, setScale] = useState<FontScaleKey>('normal');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(FONT_SCALE_STORAGE_KEY);
      if (saved === 'normal' || saved === 'grande' || saved === 'extra') {
        setScale(saved);
        applyFontScale(saved);
      }
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }, []);

  const handleSelect = (next: FontScaleKey) => {
    setScale(next);
    applyFontScale(next);
    try {
      window.localStorage.setItem(FONT_SCALE_STORAGE_KEY, next);
    } catch {
      // Ignorar si localStorage está restringido
    }
  };

  return (
    <div class="flex flex-wrap items-center gap-2">
      <span
        id="selector-fuente-label"
        class="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-[#475569] uppercase"
      >
        Texto:
      </span>
      <div
        role="radiogroup"
        aria-labelledby="selector-fuente-label"
        class="inline-flex rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#FAFAFA] p-0.5"
      >
        {FONT_SCALE_OPTIONS.map((option) => {
          const active = scale === option.key;
          return (
            <button
              key={option.key}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={option.label}
              onClick={() => handleSelect(option.key)}
              class={`rounded-[2px] px-2.5 py-1 text-xs font-semibold transition-colors active:scale-[0.97] ${
                active
                  ? 'bg-[#065F46] text-white'
                  : 'text-[#0F172A] hover:bg-[#E2E8F0]'
              }`}
            >
              {option.shortLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
}
