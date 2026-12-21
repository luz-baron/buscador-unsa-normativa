import { useMemo } from 'preact/hooks';
import { sanitizePlainText } from '../schemas/ordenanza';

interface HighlightTextProps {
  text: string;
  terms: string[];
}

interface TextSegment {
  text: string;
  highlighted: boolean;
}

const MIN_HIGHLIGHT_LENGTH = 3;
const MAX_HIGHLIGHT_MATCHES = 100;

function splitWithHighlights(rawText: string, terms: string[]): TextSegment[] {
  const cleanText = sanitizePlainText(rawText);
  if (!cleanText) return [];

  const normalizedTerms = Array.from(
    new Set(
      terms
        .map((t) =>
          t
            .normalize('NFD')
            .replace(/\p{Diacritic}/gu, '')
            .toLowerCase()
            .trim(),
        )
        .filter((t) => t.length >= MIN_HIGHLIGHT_LENGTH),
    ),
  );

  if (normalizedTerms.length === 0) {
    return [{ text: cleanText, highlighted: false }];
  }

  let normText = '';
  const normToOrigStart: number[] = [];
  const normToOrigEnd: number[] = [];

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i] ?? '';
    const normCh = ch
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();

    for (let j = 0; j < normCh.length; j += 1) {
      normText += normCh[j];
      normToOrigStart.push(i);
      normToOrigEnd.push(i + 1);
    }
  }

  const ranges: Array<[number, number]> = [];
  for (const term of normalizedTerms) {
    let searchFrom = 0;
    while (searchFrom < normText.length && ranges.length < MAX_HIGHLIGHT_MATCHES) {
      const idx = normText.indexOf(term, searchFrom);
      if (idx === -1) break;
      const origStart = normToOrigStart[idx];
      const origEnd = normToOrigEnd[idx + term.length - 1];
      if (origStart !== undefined && origEnd !== undefined) {
        ranges.push([origStart, origEnd]);
      }
      searchFrom = idx + term.length;
    }
    if (ranges.length >= MAX_HIGHLIGHT_MATCHES) break;
  }

  if (ranges.length === 0) {
    return [{ text: cleanText, highlighted: false }];
  }

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const prev = merged[merged.length - 1];
    if (!prev || start > prev[1]) {
      if (merged.length >= MAX_HIGHLIGHT_MATCHES) break;
      merged.push([start, end]);
    } else if (end > prev[1]) {
      prev[1] = end;
    }
  }

  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: cleanText.slice(cursor, start), highlighted: false });
    }
    segments.push({ text: cleanText.slice(start, end), highlighted: true });
    cursor = end;
  }
  if (cursor < cleanText.length) {
    segments.push({ text: cleanText.slice(cursor), highlighted: false });
  }

  return segments;
}

export function HighlightText({ text, terms }: HighlightTextProps) {
  const segments = useMemo(() => splitWithHighlights(text, terms), [text, terms]);

  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark key={idx} class="ocr-highlight">
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}
