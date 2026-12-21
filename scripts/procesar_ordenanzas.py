from __future__ import annotations

import argparse
import json
import logging
import re
import shutil
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pymupdf as fitz
import pandas as pd
from rapidfuzz import fuzz

DEFAULT_EXCEL_PATH = Path("pdf/ordenanzas.xlsx")
DEFAULT_PDFS_DIR = Path("pdf")
DEFAULT_OUT_PDFS_DIR = Path("public/pdfs")
DEFAULT_OUT_DATA_DIR = Path("src/data")
DEFAULT_AUDIT_CSV_PATH = Path("scripts/auditoria_emparejamiento.csv")

MAX_OCR_CHARS = 15_000
ESTADO_PRESENCIAL = (
    "Disponible para consulta presencial en la Oficina de Coordinación Legislativa"
)
ESTADO_DIGITAL = "Disponible digitalmente"

ABBREVIATION_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bord\.?(?=\s|\d|$)", re.IGNORECASE), " ordenanza "),
    (re.compile(r"\bn[°º]\.?", re.IGNORECASE), " numero "),
    (re.compile(r"\bnro\.?(?=\s|\d|$)", re.IGNORECASE), " numero "),
    (re.compile(r"\bart\.?(?=\s|\d|$)", re.IGNORECASE), " articulo "),
    (re.compile(r"\bgral\.?(?=\s|$)", re.IGNORECASE), " general "),
    (re.compile(r"\bmunic\.?(?=\s|$)", re.IGNORECASE), " municipal "),
    (re.compile(r"\bdpto\.?(?=\s|$)", re.IGNORECASE), " departamento "),
    (re.compile(r"\bsr\.?(?=\s|$)", re.IGNORECASE), " senor "),
    (re.compile(r"\bsra\.?(?=\s|$)", re.IGNORECASE), " senora "),
    (re.compile(r"\bhs\.?(?=\s|$)", re.IGNORECASE), " horas "),
    (re.compile(r"\bcat\.?(?=\s|\d|$)", re.IGNORECASE), " catastro "),
    (re.compile(r"\bmatr\.?(?=\s|\d|$)", re.IGNORECASE), " matricula "),
)

COLUMN_ALIASES: dict[str, tuple[str, ...]] = {
    "numero": (
        "numero",
        "nro",
        "num",
        "n",
        "ordenanza",
        "nro ordenanza",
        "numero ordenanza",
        "numero de ordenanza",
        "nro de ordenanza",
        "codigo",
    ),
    "fecha": (
        "fecha",
        "fecha sancion",
        "fecha de sancion",
        "fecha promulgacion",
        "fecha de promulgacion",
        "anio",
        "ano",
        "date",
    ),
    "titulo": (
        "titulo",
        "asunto",
        "tema",
        "resumen",
        "descripcion",
        "extracto",
        "objeto",
        "referencia",
        "detalle",
        "nombre",
        "title",
    ),
}

PDF_LEADING_ORD_RE = re.compile(
    r"^\s*(?:ordenanza|ord\.?)\s*(?:n[°º]?|nro\.?)?\s*(\d{1,6})(?:[\s\-_/]+(\d{2,4}))?",
    re.IGNORECASE,
)
GENERIC_NUM_RE = re.compile(r"(\d{1,6})(?:[\s\-_/]+(\d{2,4}))?")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("procesar_ordenanzas")


@dataclass(frozen=True)
class PdfCandidate:
    path: Path
    stem: str
    numero_base: str | None
    anio_pista: str | None
    titulo_normalizado: str
    nombre_normalizado: str


def strip_accents(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def normalize_text(value: Any) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    text = strip_accents(str(value)).lower()
    for pattern, replacement in ABBREVIATION_PATTERNS:
        text = pattern.sub(replacement, text)
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def normalize_header(col: Any) -> str:
    text = strip_accents(str(col)).lower()
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def expand_two_digit_year(raw_year: str | None) -> str | None:
    if not raw_year:
        return None
    digits = re.sub(r"\D", "", raw_year)
    if len(digits) == 4 and 1900 <= int(digits) <= 2100:
        return digits
    if len(digits) == 2:
        yr = int(digits)
        return f"19{digits}" if yr >= 50 else f"20{digits}"
    return None


def parse_number_and_year(raw_number: Any) -> tuple[str | None, str | None]:
    if raw_number is None or (isinstance(raw_number, float) and pd.isna(raw_number)):
        return None, None
    if isinstance(raw_number, (int, float)) and not isinstance(raw_number, bool):
        if float(raw_number).is_integer():
            return str(int(raw_number)), None
    text = str(raw_number).strip()
    if not text:
        return None, None
    match = GENERIC_NUM_RE.search(text)
    if not match:
        return None, None
    num_base = str(int(match.group(1)))
    year_hint = expand_two_digit_year(match.group(2))
    return num_base, year_hint


def parse_date_and_year(raw_date: Any) -> tuple[str | None, str | None]:
    if raw_date is None or (isinstance(raw_date, float) and pd.isna(raw_date)):
        return None, None
    if isinstance(raw_date, (pd.Timestamp, datetime, date)):
        iso = raw_date.strftime("%Y-%m-%d")
        return iso, raw_date.strftime("%Y")
    text = str(raw_date).strip()
    if not text:
        return None, None
    if re.fullmatch(r"(19|20)\d{2}", text):
        return f"{text}-01-01", text
    if re.match(r"^(19|20)\d{2}-\d{1,2}-\d{1,2}", text):
        parsed = pd.to_datetime(text, dayfirst=False, errors="coerce")
    else:
        parsed = pd.to_datetime(text, dayfirst=True, errors="coerce")
    if pd.notna(parsed):
        return parsed.strftime("%Y-%m-%d"), parsed.strftime("%Y")
    year_match = re.search(r"\b(19\d{2}|20\d{2})\b", text)
    if year_match:
        return text, year_match.group(1)
    return text, None


def detect_columns(df: pd.DataFrame) -> dict[str, str]:
    normalized_map = {col: normalize_header(col) for col in df.columns}
    detected: dict[str, str] = {}

    for field, aliases in COLUMN_ALIASES.items():
        for col, norm in normalized_map.items():
            if norm in aliases and col not in detected.values():
                detected[field] = col
                break
        if field in detected:
            continue
        for col, norm in normalized_map.items():
            if col in detected.values():
                continue
            if any(re.search(rf"\b{re.escape(alias)}\b", norm) for alias in aliases):
                detected[field] = col
                break

    remaining = [c for c in df.columns if c not in detected.values()]

    if "fecha" not in detected:
        best_col, best_ratio = None, 0.0
        for col in remaining:
            sample = df[col].dropna().head(50)
            if sample.empty:
                continue
            dt_hits = sum(parse_date_and_year(v)[1] is not None for v in sample)
            ratio = dt_hits / len(sample)
            if ratio > best_ratio and ratio >= 0.5:
                best_col, best_ratio = col, ratio
        if best_col is not None:
            detected["fecha"] = best_col
            remaining.remove(best_col)

    if "numero" not in detected:
        best_col, best_score = None, -1.0
        for col in remaining:
            sample = df[col].dropna().head(50)
            if sample.empty:
                continue
            num_hits = sum(parse_number_and_year(v)[0] is not None for v in sample)
            avg_len = sample.astype(str).str.len().mean()
            ratio = num_hits / len(sample)
            if ratio >= 0.6 and avg_len <= 18 and ratio > best_score:
                best_col, best_score = col, ratio
        if best_col is not None:
            detected["numero"] = best_col
            remaining.remove(best_col)

    if "titulo" not in detected and remaining:
        best_col = max(
            remaining,
            key=lambda c: df[c].dropna().astype(str).str.len().mean()
            if not df[c].dropna().empty
            else 0.0,
        )
        detected["titulo"] = best_col

    missing = [f for f in ("fecha", "numero", "titulo") if f not in detected]
    if missing:
        raise ValueError(
            f"No se pudieron detectar las columnas requeridas {missing}. "
            f"Columnas disponibles: {list(df.columns)}"
        )
    return detected


def load_excel_with_header_detection(excel_path: Path) -> pd.DataFrame:
    if not excel_path.exists():
        raise FileNotFoundError(f"No existe el archivo Excel: {excel_path}")

    df = pd.read_excel(excel_path, engine="openpyxl")
    try:
        detect_columns(df)
        return df.dropna(how="all").reset_index(drop=True)
    except ValueError:
        preview = pd.read_excel(excel_path, engine="openpyxl", header=None, nrows=15)
        for idx, row in preview.iterrows():
            candidate_df = pd.read_excel(excel_path, engine="openpyxl", header=int(idx))
            try:
                detect_columns(candidate_df)
                return candidate_df.dropna(how="all").reset_index(drop=True)
            except ValueError:
                continue
        raise


def index_pdfs(pdfs_dir: Path) -> tuple[list[PdfCandidate], dict[str, list[PdfCandidate]]]:
    if not pdfs_dir.exists():
        raise FileNotFoundError(f"No existe la carpeta de PDFs: {pdfs_dir}")

    candidates: list[PdfCandidate] = []
    by_number: dict[str, list[PdfCandidate]] = {}

    for pdf_path in sorted(pdfs_dir.rglob("*.pdf"), key=lambda p: p.name.lower()):
        stem = pdf_path.stem
        lead_match = PDF_LEADING_ORD_RE.match(stem)
        if lead_match:
            num_base = str(int(lead_match.group(1)))
            anio_pista = expand_two_digit_year(lead_match.group(2))
            title_raw = stem[lead_match.end() :]
        else:
            num_base, anio_pista = parse_number_and_year(stem)
            title_raw = stem

        titulo_norm = normalize_text(title_raw) or normalize_text(stem)
        nombre_norm = normalize_text(stem)
        cand = PdfCandidate(
            path=pdf_path,
            stem=stem,
            numero_base=num_base,
            anio_pista=anio_pista,
            titulo_normalizado=titulo_norm,
            nombre_normalizado=nombre_norm,
        )
        candidates.append(cand)
        if num_base:
            by_number.setdefault(num_base, []).append(cand)

    return candidates, by_number


def sanitize_filename_part(value: str | None, fallback: str) -> str:
    if not value:
        return fallback
    cleaned = re.sub(r"[^a-z0-9]+", "-", strip_accents(value).lower()).strip("-")
    return cleaned or fallback


def extract_clean_ocr_text(pdf_path: Path, max_chars: int = MAX_OCR_CHARS) -> str:
    chunks: list[str] = []
    current_len = 0
    try:
        with fitz.open(pdf_path) as doc:
            for page in doc:
                raw_text = page.get_text("text") or ""
                cleaned = raw_text.replace("\x00", " ")
                cleaned = re.sub(r"-\s*\n\s*", "", cleaned)
                cleaned = re.sub(r"\s+", " ", cleaned).strip()
                if not cleaned:
                    continue
                chunks.append(cleaned)
                current_len += len(cleaned) + 1
                if current_len >= max_chars:
                    break
    except Exception as exc:
        logger.warning("Error leyendo PDF '%s': %s", pdf_path.name, exc)
        return ""

    full_text = " ".join(chunks).strip()
    if len(full_text) > max_chars:
        return full_text[:max_chars].rsplit(" ", 1)[0].strip() or full_text[:max_chars]
    return full_text


def match_row_to_pdf(
    num_base: str | None,
    anio: str | None,
    titulo_norm: str,
    by_number: dict[str, list[PdfCandidate]],
) -> tuple[PdfCandidate | None, str, float, float]:
    # Solo coincidencia estricta por número + año (sin fuzzy_titulo para evitar falsos positivos)
    if num_base and num_base in by_number:
        pool = by_number[num_base]

        if anio:
            year_filtered = [c for c in pool if c.anio_pista == anio]
            if year_filtered:
                best_cand = max(
                    year_filtered,
                    key=lambda c: fuzz.token_set_ratio(titulo_norm, c.titulo_normalizado)
                    if titulo_norm
                    else 0.0,
                )
                title_sim = (
                    float(fuzz.token_set_ratio(titulo_norm, best_cand.titulo_normalizado))
                    if titulo_norm
                    else 0.0
                )
                return best_cand, "exacto_numero_anio", 100.0, round(title_sim, 2)

            # Si ninguno coincide en año, solo aceptar un PDF que NO tenga año en el nombre
            # y cuya similitud de título sea muy alta (>= 85)
            no_year_pool = [c for c in pool if not c.anio_pista]
            if no_year_pool and titulo_norm:
                best_cand = max(
                    no_year_pool,
                    key=lambda c: fuzz.token_set_ratio(titulo_norm, c.titulo_normalizado),
                )
                title_sim = float(fuzz.token_set_ratio(titulo_norm, best_cand.titulo_normalizado))
                if title_sim >= 85.0:
                    return best_cand, "exacto_numero_titulo", round(title_sim, 2), round(title_sim, 2)
        else:
            # Si el Excel no tiene año, usar el más parecido por título
            best_cand = max(
                pool,
                key=lambda c: fuzz.token_set_ratio(titulo_norm, c.titulo_normalizado)
                if titulo_norm
                else 0.0,
            )
            title_sim = (
                float(fuzz.token_set_ratio(titulo_norm, best_cand.titulo_normalizado))
                if titulo_norm
                else 0.0
            )
            return best_cand, "exacto_numero", round(max(85.0, title_sim), 2), round(title_sim, 2)

    return None, "sin_coincidencia", 0.0, 0.0


def build_unique_pdf_filename(
    numero_raw: Any,
    num_base: str | None,
    anio: str | None,
    used_names: set[str],
) -> str:
    num_part = sanitize_filename_part(num_base or str(numero_raw or ""), "sn")
    year_part = sanitize_filename_part(anio, "sa")
    base_name = f"ord-{num_part}-{year_part}.pdf"
    if base_name not in used_names:
        used_names.add(base_name)
        return base_name

    suffix = 2
    while True:
        candidate = f"ord-{num_part}-{year_part}-{suffix}.pdf"
        if candidate not in used_names:
            used_names.add(candidate)
            return candidate
        suffix += 1


def process_ordinances(
    excel_path: Path,
    pdfs_dir: Path,
    out_pdfs_dir: Path,
    out_data_dir: Path,
    audit_csv_path: Path,
) -> dict[str, int]:
    df = load_excel_with_header_detection(excel_path)
    cols = detect_columns(df)
    logger.info("Columnas detectadas: %s", cols)

    candidates, by_number = index_pdfs(pdfs_dir)
    logger.info("PDFs indexados en '%s': %d", pdfs_dir, len(candidates))

    out_pdfs_dir.mkdir(parents=True, exist_ok=True)
    out_data_dir.mkdir(parents=True, exist_ok=True)
    audit_csv_path.parent.mkdir(parents=True, exist_ok=True)

    indice_maestro: list[dict[str, Any]] = []
    textos_ocr: dict[str, str] = {}
    audit_rows: list[dict[str, Any]] = []
    used_target_names: set[str] = set()
    matched_source_counts: dict[str, int] = {}

    for row_idx, row in df.iterrows():
        raw_num = row[cols["numero"]]
        raw_date = row[cols["fecha"]]
        raw_title = row[cols["titulo"]]

        numero_str = "" if pd.isna(raw_num) else str(raw_num).strip()
        titulo_str = "" if pd.isna(raw_title) else str(raw_title).strip()
        fecha_iso, anio_fecha = parse_date_and_year(raw_date)
        num_base, anio_num = parse_number_and_year(raw_num)
        anio = anio_fecha or anio_num
        titulo_norm = normalize_text(titulo_str)

        matched_cand, method, confidence, title_sim = match_row_to_pdf(
            num_base=num_base,
            anio=anio,
            titulo_norm=titulo_norm,
            by_number=by_number,
        )

        record_id = f"ord-{sanitize_filename_part(num_base or numero_str, str(row_idx + 1))}-{sanitize_filename_part(anio, 'sa')}-{row_idx + 1}"

        if matched_cand is not None:
            resolved_year = anio or matched_cand.anio_pista
            target_filename = build_unique_pdf_filename(
                numero_raw=numero_str,
                num_base=num_base or matched_cand.numero_base,
                anio=resolved_year,
                used_names=used_target_names,
            )
            dest_pdf = out_pdfs_dir / target_filename
            shutil.copy2(matched_cand.path, dest_pdf)

            ocr_text = extract_clean_ocr_text(matched_cand.path, MAX_OCR_CHARS)
            textos_ocr[record_id] = ocr_text
            matched_key = str(matched_cand.path)
            matched_source_counts[matched_key] = matched_source_counts.get(matched_key, 0) + 1

            disponible_digital = True
            estado = ESTADO_DIGITAL
            archivo_pdf = f"pdfs/{target_filename}"
            pdf_origen = matched_cand.path.name
            ocr_len = len(ocr_text)
        else:
            resolved_year = anio
            disponible_digital = False
            estado = ESTADO_PRESENCIAL
            archivo_pdf = None
            target_filename = ""
            pdf_origen = ""
            ocr_len = 0

        indice_maestro.append(
            {
                "id": record_id,
                "numero": numero_str or (num_base or ""),
                "anio": int(resolved_year) if resolved_year and resolved_year.isdigit() else None,
                "fecha": fecha_iso,
                "titulo": titulo_str,
                "disponible_digital": disponible_digital,
                "estado": estado,
                "archivo_pdf": archivo_pdf,
            }
        )

        requiere_revision = (
            method.startswith("exacto_numero") and title_sim < 60.0 and bool(titulo_norm)
        )
        audit_rows.append(
            {
                "fila_excel": int(row_idx) + 2,
                "id_registro": record_id,
                "numero_excel": numero_str,
                "fecha_excel": fecha_iso or "",
                "titulo_excel": titulo_str,
                "titulo_normalizado": titulo_norm,
                "pdf_origen": pdf_origen,
                "pdf_destino": target_filename,
                "metodo_emparejamiento": method,
                "confianza": confidence,
                "similitud_titulo": title_sim,
                "disponible_digital": disponible_digital,
                "ocr_caracteres": ocr_len,
                "requiere_revision": requiere_revision,
            }
        )

    for audit_row in audit_rows:
        src_name = audit_row["pdf_origen"]
        if src_name:
            matches = [
                count
                for path_str, count in matched_source_counts.items()
                if Path(path_str).name == src_name and count > 1
            ]
            if matches:
                audit_row["requiere_revision"] = True

    pd.DataFrame(audit_rows).to_csv(audit_csv_path, index=False, encoding="utf-8-sig")

    indice_path = out_data_dir / "indice_maestro.json"
    ocr_path = out_data_dir / "textos_ocr.json"
    indice_path.write_text(
        json.dumps(indice_maestro, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    ocr_path.write_text(
        json.dumps(textos_ocr, ensure_ascii=False),
        encoding="utf-8",
    )

    digital_count = sum(1 for item in indice_maestro if item["disponible_digital"])
    stats = {
        "total": len(indice_maestro),
        "digitales": digital_count,
        "presenciales": len(indice_maestro) - digital_count,
        "revision_manual": sum(1 for row in audit_rows if row["requiere_revision"]),
    }
    logger.info("Proceso finalizado: %s", stats)
    return stats


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Empareja ordenanzas desde Excel con PDFs y genera dataset particionado."
    )
    parser.add_argument("--excel", type=Path, default=DEFAULT_EXCEL_PATH)
    parser.add_argument("--pdfs", type=Path, default=DEFAULT_PDFS_DIR)
    parser.add_argument("--out-pdfs", type=Path, default=DEFAULT_OUT_PDFS_DIR)
    parser.add_argument("--out-data", type=Path, default=DEFAULT_OUT_DATA_DIR)
    parser.add_argument("--audit", type=Path, default=DEFAULT_AUDIT_CSV_PATH)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    process_ordinances(
        excel_path=args.excel,
        pdfs_dir=args.pdfs,
        out_pdfs_dir=args.out_pdfs,
        out_data_dir=args.out_data,
        audit_csv_path=args.audit,
    )


if __name__ == "__main__":
    main()