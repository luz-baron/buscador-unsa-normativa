import { useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'preact/hooks';

interface AnimatedCounterProps {
  value: number;
  durationMs?: number;
}

export function AnimatedCounter({ value, durationMs = 650 }: AnimatedCounterProps) {
  const prefersReducedMotion = useReducedMotion();
  const [displayValue, setDisplayValue] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    if (prefersReducedMotion || value === currentRef.current) {
      currentRef.current = value;
      setDisplayValue(value);
      return undefined;
    }

    const startValue = currentRef.current;
    const delta = value - startValue;
    let rafId = 0;
    let startTime: number | null = null;

    const tick = (now: number) => {
      if (startTime === null) startTime = now;
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(startValue + delta * eased);

      currentRef.current = next;
      setDisplayValue(next);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = value;
        setDisplayValue(value);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, durationMs, prefersReducedMotion]);

  return <span class="tabular-nums">{displayValue.toLocaleString('es-AR')}</span>;
}
