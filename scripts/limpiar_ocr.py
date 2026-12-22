import json
import os
import re

RUTA_JSON = "src/data/normativa_unsa.json"

# Correcciones frecuentes de OCR defectuoso en resoluciones de la UNSa
REEMPLAZOS = [
    (r"\bSecreta\s+ria\b", "Secretaría"),
    (r"\bSecretaria\b", "Secretaría"),
    (r"\bAcademica\b", "Académica"),
    (r"\bResolucion\b", "Resolución"),
    (r"\bResoluci6n\b", "Resolución"),
    (r"\bDisposicion\b", "Disposición"),
    (r"\bDisp\.?\b", "Disposición"),
    (r"\bTartagalla\b", "Tartagal"),
    (r"\bTartagalr\b", "Tartagal"),
    (r"\bTarragal\b", "Tartagal"),
    (r"\bTariagal\b", "Tartagal"),
    (r"\bFartagal\b", "Tartagal"),
    (r"\briqerac[il]on\b", "refrigeración"),
    (r"\breqerac[il]on\b", "refrigeración"),
    (r"\bconespondienle\b", "correspondiente"),
    (r"\bpafir\b", "partir"),
    (r"\b0I\b", "01"),
    (r"\b3I\b", "31"),
    (r"\bN\"\s*", "N° "),
    (r"\bExpte\.\s*N°\s*", "Expte. N° "),
]

PATRON_BASURA = re.compile(r"[§¿¡«»¤°~^`_|\\*<>={}[\]]")

def es_ocr_corrupto(texto: str) -> bool:
    if not texto or len(texto) < 15:
        return False
    basura = len(PATRON_BASURA.findall(texto))
    return (basura / len(texto)) > 0.03

def limpiar_titulo(titulo: str, tipo: str, organismo: str, numero: str) -> str:
    if not titulo:
        return f"{tipo} de {organismo} N° {numero} (ver PDF oficial)"

    texto = re.sub(r"\s+", " ", titulo).strip()

    # Si tiene demasiados símbolos basura, se reemplaza por un título limpio
    if es_ocr_corrupto(texto):
        return f"{tipo} de {organismo} N° {numero} (texto OCR ilegible — ver PDF oficial)"

    # Aplicar correcciones de palabras/OCR
    for patron, reemplazo in REEMPLAZOS:
        texto = re.sub(patron, reemplazo, texto, flags=re.IGNORECASE)

    # Si el texto empieza con una palabra cortada en minúscula (ej. "erencia, a partir..."),
    # saltamos hasta el primer "VISTO:", "CONSIDERANDO" o primera oración con mayúscula
    if texto and texto[0].islower():
        m = re.search(r"\b(VISTO|CONSIDERANDO|Que|La|El|Por)\b", texto)
        if m:
            texto = texto[m.start():]
        else:
            texto = texto[0].upper() + texto[1:]

    # Limpieza final de espacios antes de puntuación
    texto = re.sub(r"\s+([,.;:])", r"\1", texto)
    return texto.strip()

def main():
    if not os.path.exists(RUTA_JSON):
        print(f"No se encontró {RUTA_JSON}")
        return

    with open(RUTA_JSON, "r", encoding="utf-8") as f:
        datos = json.load(f)

    limpiados = 0
    for item in datos:
        original = item.get("titulo", "")
        nuevo = limpiar_titulo(
            original,
            item.get("tipo", "Documento"),
            item.get("organismo", "UNSa"),
            item.get("numero", "S/N"),
        )
        if nuevo != original:
            item["titulo"] = nuevo
            limpiados += 1

    tmp = RUTA_JSON + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, indent=2)
    os.replace(tmp, RUTA_JSON)

    print(f"Listo. Se limpiaron {limpiados} títulos de {len(datos)} registros totales.")

if __name__ == "__main__":
    main()