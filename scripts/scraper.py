import io
import json
import logging
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urljoin, urlparse
import requests
from requests.adapters import HTTPAdapter
import urllib3
from bs4 import BeautifulSoup
from pypdf import PdfReader

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
# Silencia las advertencias internas de PDFs viejos de pypdf
logging.getLogger("pypdf").setLevel(logging.ERROR)

BASE_URL = "https://bo.unsa.edu.ar/"
ARCHIVO_SALIDA = "src/data/normativa_unsa.json"
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
MAX_WORKERS = 16  # Mucho más rápido (si el servidor se satura, baja a 10 o 12)
TIMEOUT_PDF = 12  # No quedarse colgado en PDFs lentos o gigantes

TIPOS_MAP = {
    "R": "Resoluciones",
    "A": "Actas",
    "O": "Órdenes del día",
    "I": "Índices",
    "C": "Compras",
    "P": "Presupuesto",
}

PATRON_BASURA = re.compile(r"[§¿¡«»¤°~^`_|\\*<>={}[\]]")
_thread_local = threading.local()


def get_session():
    if not hasattr(_thread_local, "session"):
        s = requests.Session()
        adapter = HTTPAdapter(pool_connections=MAX_WORKERS, pool_maxsize=MAX_WORKERS)
        s.mount("https://", adapter)
        s.mount("http://", adapter)
        s.headers.update(HEADERS)
        _thread_local.session = s
    return _thread_local.session


def cargar_existentes(ruta):
    if not os.path.exists(ruta):
        return [], set()
    try:
        with open(ruta, "r", encoding="utf-8") as f:
            data = json.load(f)
            if not isinstance(data, list):
                return [], set()
            urls = {item.get("pdfUrl") for item in data if item.get("pdfUrl")}
            return data, urls
    except Exception:
        return [], set()


def guardar_json(ruta, data):
    carpeta = os.path.dirname(ruta)
    if carpeta:
        os.makedirs(carpeta, exist_ok=True)
    tmp = ruta + ".tmp"
    # Sin indent=2 para guardar mucho más rápido y que el archivo pese ~30% menos
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, ruta)


def obtener_sopa(url):
    try:
        r = get_session().get(url, timeout=15, verify=False)
        r.encoding = "latin-1"
        url_final = r.url
        if not url_final.endswith("/") and not re.search(r"\.[a-zA-Z0-9]{2,5}$", url_final):
            url_final += "/"
        return BeautifulSoup(r.text, "html.parser"), url_final
    except Exception as e:
        print(f"Error en {url}: {e}")
        return None, url


def extraer_numero(nombre_archivo, anio):
    base = re.sub(r"\.pdf$", "", nombre_archivo, flags=re.IGNORECASE)
    numeros = re.findall(r"\d+", base)
    if not numeros:
        return base
    if len(numeros) >= 2 and numeros[-1] == str(anio):
        return f"{numeros[-2]}/{anio}"
    return f"{numeros[-1]}/{anio}"


def extraer_organismo(url_base_lista):
    ruta = urlparse(url_base_lista).path.strip("/")
    partes = ruta.split("/")
    return partes[0].upper() if partes and partes[0] else "OTRO"


def extraer_fecha_fila(a_tag):
    fila = a_tag.find_parent("tr")
    texto = (
        fila.get_text(" ", strip=True)
        if fila
        else (a_tag.parent.get_text(" ", strip=True) if a_tag.parent else "")
    )
    m = re.search(r"(\d{4}-\d{2}-\d{2})", texto)
    return m.group(1) if m else ""


def recortar_limpio(texto, max_len=220):
    texto = re.sub(r"\s+", " ", texto).strip()
    if len(texto) <= max_len:
        return texto
    recorte = texto[:max_len].rsplit(" ", 1)[0].rstrip(",;:-.")
    return recorte + "..."


def es_ocr_corrupto(texto):
    if not texto or len(texto) < 15:
        return False
    basura = len(PATRON_BASURA.findall(texto))
    return (basura / len(texto)) > 0.03


def extraer_titulo_pdf(url_pdf, tipo, organismo, numero):
    try:
        r = get_session().get(url_pdf, timeout=TIMEOUT_PDF, verify=False)
        if r.status_code != 200:
            return f"HTTP {r.status_code} al descargar"
        if not r.content.startswith(b"%PDF"):
            return "El servidor no devolvió un PDF válido"

        reader = PdfReader(io.BytesIO(r.content), strict=False)
        if not reader.pages:
            return "Sin páginas legibles"

        texto = reader.pages[0].extract_text() or ""
        texto = re.sub(r"\s+", " ", texto).strip()
        if not texto:
            return "PDF escaneado (sin texto extraíble)"

        if es_ocr_corrupto(texto):
            return f"{tipo} de {organismo} N° {numero} (texto OCR ilegible — ver PDF oficial)"

        m = re.search(r"(?:VISTO|REF\.?)\s*:?\s*(.{20,400})", texto, re.IGNORECASE)
        if m:
            return recortar_limpio(m.group(1), 220)

        return recortar_limpio(texto, 220)
    except Exception as e:
        return f"Error: {type(e).__name__}"


def procesar_item(item):
    item["titulo"] = extraer_titulo_pdf(
        item["pdfUrl"],
        item["tipo"],
        item["organismo"],
        item["numero"],
    )
    return item


def extraer_normativa(limite_paginas=None, limite_pdfs_por_pagina=None, anios_filtro=None):
    resultados, urls_existentes = cargar_existentes(ARCHIVO_SALIDA)
    print(f"Cargados {len(resultados)} registros previos desde {ARCHIVO_SALIDA}.")

    print("Leyendo portada del Boletín Oficial UNSa...")
    sopa_inicio, url_inicio = obtener_sopa(BASE_URL)
    if not sopa_inicio:
        return

    enlaces_listados = []
    for a in sopa_inicio.find_all("a", href=True):
        texto = a.get_text(strip=True)
        href = a["href"]
        if re.match(r"^[RAOICP]\d{4}$", texto):
            anio = int(texto[1:])
            if anios_filtro and anio not in anios_filtro:
                continue
            enlaces_listados.append((texto, urljoin(url_inicio, href)))

    if limite_paginas:
        enlaces_listados = enlaces_listados[:limite_paginas]

    print(f"Listados anuales a procesar: {len(enlaces_listados)}")

    for idx, (codigo, url_listado) in enumerate(enlaces_listados, start=1):
        print(f"\n[{idx}/{len(enlaces_listados)}] Procesando {codigo} -> {url_listado}")
        sopa_lista, url_base_lista = obtener_sopa(url_listado)
        if not sopa_lista:
            continue

        tipo_letra = codigo[0]
        anio = int(codigo[1:])
        organismo = extraer_organismo(url_base_lista)
        tipo = TIPOS_MAP.get(tipo_letra, "Otro")

        pendientes = []
        for a in sopa_lista.find_all("a", href=True):
            href = a["href"]
            if not href.lower().endswith(".pdf"):
                continue

            url_pdf = urljoin(url_base_lista, href)
            if url_pdf in urls_existentes:
                continue

            urls_existentes.add(url_pdf)
            nombre_archivo = a.get_text(" ", strip=True) or href.split("/")[-1]
            pendientes.append({
                "organismo": organismo,
                "tipo": tipo,
                "anio": anio,
                "fecha": extraer_fecha_fila(a),
                "numero": extraer_numero(nombre_archivo, anio),
                "titulo": "",
                "pdfUrl": url_pdf,
            })

            if limite_pdfs_por_pagina and len(pendientes) >= limite_pdfs_por_pagina:
                break

        if not pendientes:
            continue

        print(f"  Descargando {len(pendientes)} PDFs nuevos con {MAX_WORKERS} hilos...")
        nuevos_ok = 0
        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
            futuros = [executor.submit(procesar_item, item) for item in pendientes]
            for fut in as_completed(futuros):
                resultados.append(fut.result())
                nuevos_ok += 1
                if nuevos_ok % 50 == 0 or nuevos_ok == len(pendientes):
                    print(f"    Progreso: {nuevos_ok}/{len(pendientes)}")

        guardar_json(ARCHIVO_SALIDA, resultados)
        print(f"  Guardado incremental: {len(resultados)} registros totales.")

    print(f"\nFinalizado! Total en {ARCHIVO_SALIDA}: {len(resultados)} documentos.")


if __name__ == "__main__":
    # anios_filtro=None descarga TODO el histórico disponible (saltando lo ya guardado).
    extraer_normativa(
        limite_paginas=None,
        limite_pdfs_por_pagina=None,
        anios_filtro=None,
    )