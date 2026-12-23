import json
import os
import re

RUTA_JSON = "src/data/normativa_unsa.json"

REEMPLAZOS = [
    # Encabezados institucionales / secciones
    (r"\bVIS\s+TO\b", "VISTO"),
    (r"\bYISTO\b", "VISTO"),
    (r"\bCONS\s*IDE\s*RANDO\b", "CONSIDERANDO"),
    (r"\bCONSJDERANDO\b", "CONSIDERANDO"),
    (r"\bCO[:~]?\s*\\?'\s*SIDERANDO\b", "CONSIDERANDO"),
    (r"\bCOlXSIDERA~DO\b", "CONSIDERANDO"),
    (r"\bCO~SIDERANDO\b", "CONSIDERANDO"),
    (r"\bINSTI-\s*TUTO\b", "INSTITUTO"),
    (r"\bMultidis\s+ciplinar\b", "Multidisciplinar"),
    (r"\bMultidiseiplinar\b", "Multidisciplinar"),
    (r"\bEDUCACl6N\b", "EDUCACIÓN"),
    (r"\bEducac[¡i]ón\s+Med[¡i]a\b", "Educación Media"),
    (r"\b!nstituto\b", "Instituto"),
    (r"\bFaeultad\b", "Facultad"),
    (r"\bFaculiad\b", "Facultad"),
    (r"\bFacuhad\b", "Facultad"),
    (r"\bUniversiiaria\b", "Universitaria"),
    (r"\bUnivcrsitaria\b", "Universitaria"),
    (r"\bNaci6n\b", "Nación"),
    (r"\blacional\b", "Nacional"),
    (r"\bEseuela\b", "Escuela"),
    (r"\bIngcnieria\b", "Ingeniería"),
    (r"\bEnfemreria\b", "Enfermería"),
    (r"\bEnfennerla\b", "Enfermería"),
    (r"\bEnfermerla\b", "Enfermería"),
    (r"\bEnferrneria\b", "Enfermería"),
    (r"\bLieeneiatura\b", "Licenciatura"),
    (r"\bl\.etras\b", "Letras"),
    (r"\bLctras\b", "Letras"),
    (r"\bV[¡i]cedirección\b", "Vicedirección"),
    (r"\bDirecci6n\b", "Dirección"),
    (r"\bCoordinaci6n\b", "Coordinación"),
    (r"\bComisi6n\b", "Comisión"),
    (r"\bInvestigaci6n\b", "Investigación"),
    (r"\bExtensi6n\b", "Extensión"),
    (r"\bComunicaci6n\b", "Comunicación"),
    (r"\bSecreta\s+ria\b", "Secretaría"),
    (r"\bSccretaria\b", "Secretaría"),
    (r"\bSecretar[¡i]o\b", "Secretario"),
    (r"\bSecretaria\b", "Secretaría"),
    (r"\bAcademica\b", "Académica"),

    # Palabras cortas y conectores
    (r"\bde!", "del"),
    (r"\be!", "el"),
    (r"\be¡\b", "el"),
    (r"\bcl\b", "el"),
    (r"\bcle\b", "de"),
    (r"\bln\b", "la"),
    (r"\b¡a\b", "la"),
    (r"\bL~", "La"),
    (r"\bpOl'\b", "por"),
    (r"\bporia\b", "por la"),
    (r"\bSc\b", "Se"),
    (r"\bsc\b", "se"),
    (r"\b110ta\b", "nota"),
    (r"\bdieha\b", "dicha"),
    (r"\b111is111a\b", "misma"),
    (r"\bano\b", "año"),
    (r"\barC3S\b", "áreas"),

    # Títulos y cargos
    (r"\bOra\b", "Dra."),
    (r"\bLie[.,]\s*", "Lic. "),
    (r"\bGe61\b", "Geól."),
    (r"\bAuxiliai\b", "Auxiliar"),
    (r"\bCategorla\b", "Categoría"),
    (r"\bsuplcnrcs\b", "suplentes"),
    (r"\bdoccnte\b", "docente"),
    (r"\bdoccntcs\b", "docentes"),
    (r"\brcsponsablcs\b", "responsables"),
    (r"\bcstudiantes\b", "estudiantes"),
    (r"\bEstucliantilcs\b", "Estudiantiles"),
    (r"\brcprcscntantc\b", "representante"),
    (r"\bcstamcnto\b", "estamento"),

    # Nombres propios / localidades
    (r"\bTartagalla\b", "Tartagal"),
    (r"\bTartagalr\b", "Tartagal"),
    (r"\bTarragal\b", "Tartagal"),
    (r"\bTariagal\b", "Tartagal"),
    (r"\bFartagal\b", "Tartagal"),
    (r"\bTartaga\.l\b", "Tartagal"),
    (r"\bTartaga!\b", "Tartagal"),
    (r"\bTartaga1\b", "Tartagal"),
    (r"\bTartagai\b", "Tartagal"),
    (r"\bCliver\b", "Oliver"),
    (r"\bGÓtt/lEZ\b", "Gómez"),
    (r"\bt\\lagdalena\b", "Magdalena"),
    (r"\bLcila\b", "Leila"),
    (r"\bINSAURRALbE\b", "INSAURRALDE"),
    (r"\bmAREZ\b", "Juárez"),
    (r"\bLihcn\b", "Lihen"),
    (r"\bClaud[¡i]a\b", "Claudia"),
    (r"\bGhampisien\b", "Champisien"),

    # Términos administrativos / verbos
    (r"\bTecnic'Ára\b", "Tecnicatura"),
    (r"\bcan-eras\b", "carreras"),
    (r"\bcarrcra\b", "carrera"),
    (r"\bExp-ediente\b", "Expediente"),
    (r"\bExpcdientcs\b", "Expedientes"),
    (r"\bexped[¡i]entes\b", "expedientes"),
    (r"\bl[¡i]sta\b", "lista"),
    (r"\btransici6n\b", "transición"),
    (r"\breparaci6n\b", "reparación"),
    (r"\brealizaci6n\b", "realización"),
    (r"\brcalizacion\b", "realización"),
    (r"\breconoc[¡i]miento\b", "reconocimiento"),
    (r"\bdesignaci6n\b", "designación"),
    (r"\bautorizaci6n\b", "autorización"),
    (r"\bcontrataci6n\b", "contratación"),
    (r"\bretribuci6n\b", "retribución"),
    (r"\bmodificaci6n\b", "modificación"),
    (r"\bIntroducci6n\b", "Introducción"),
    (r"\bElcccion\b", "Elección"),
    (r"\bEcon6micas\b", "Económicas"),
    (r"\becon6mica\b", "económica"),
    (r"\bpr6rroga\b", "prórroga"),
    (r"\bfide\s+os\b", "fideos"),
    (r"\bLocaci6n\b", "Locación"),
    (r"\bServieios\b", "Servicios"),
    (r"\bservieio\b", "servicio"),
    (r"\bResolucion\b", "Resolución"),
    (r"\bResoluci6n\b", "Resolución"),
    (r"\bDisposicion\b", "Disposición"),
    (r"\bDisp\.?\b", "Disposición"),
    (r"\briqerac[il]on\b", "refrigeración"),
    (r"\breqerac[il]on\b", "refrigeración"),
    (r"\bconespondienle\b", "correspondiente"),
    (r"\beorrespondiente\b", "correspondiente"),
    (r"\bpafir\b", "partir"),
    (r"\b0I\b", "01"),
    (r"\b3I\b", "31"),
    (r"\bN\"\s*", "N° "),
    (r"\bN~", "N°"),
    (r"\bExpte\.\s*N°\s*", "Expte. N° "),
    (r"\btramit6\b", "tramitó"),
    (r"\bsolicit6\b", "solicitó"),
    (r"\borden6\b", "ordenó"),
    (r"\bautoriz6\b", "autorizó"),
    (r"\bsol[¡i]e\s*ita\b", "solicita"),
    (r"\bsol[¡i]cita\b", "solicita"),
    (r"\bprcsentcs\b", "presentes"),
    (r"\bacutacioncs\b", "actuaciones"),
    (r"\brclacionadas\b", "relacionadas"),
    (r"\bprcscntada\b", "presentada"),
    (r"\bprcscntados\b", "presentados"),
    (r"\bpresent\s+ada\b", "presentada"),
    (r"\bmancra\b", "manera"),
    (r"\bexcepeional\b", "excepcional"),
    (r"\bInstitucionalcs\b", "Institucionales"),
    (r"\bncccsidad\b", "necesidad"),
    (r"\beontar\b", "contar"),
    (r"\beontratado\b", "contratado"),
    (r"\brcsulta\b", "resulta"),
    (r"\bneeesario\b", "necesario"),
    (r"\binter[¡i]na\b", "interina"),
    (r"\b[¡i]nterina\b", "interina"),
    (r"\bConval[¡i]dada\b", "Convalidada"),
    (r"\bocutbrede\b", "octubre de"),
    (r"\bdietan\b", "dictan"),
    (r"\bcentro\s+cstudiantes\b", "centro de estudiantes"),
    (r"~\s*reprcscntantc\s+del\s+'estamento", "representante del estamento"),
]

REEMPLAZOS_GENERICOS = [
    (r"([a-záéíóúñ])6n\b", r"\1ón"),
    (r"([a-záéíóúñ])6([a-záéíóúñ])", r"\1ó\2"),
    (r"([a-záéíóúñ])¡([a-záéíóúñ])", r"\1i\2"),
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

    if es_ocr_corrupto(texto):
        return f"{tipo} de {organismo} N° {numero} (texto OCR ilegible — ver PDF oficial)"

    # Eliminar secuencias alfabéticas basura muy largas (ej. "oualzyxwvuts...")
    texto = re.sub(r"[a-zA-Z]{25,}", " ", texto)
    # Unir sílabas cortadas con ~ (ej. "sa~ ber" -> "saber")
    texto = re.sub(r"([a-záéíóúñ])~\s*([a-záéíóúñ])", r"\1\2", texto)
    # Quitar puntos/viñetas repetidas de OCR (ej. "roda• .• do" -> "rodado")
    texto = re.sub(r"[•·]{1,}\s*\.?\s*[•·]{1,}", "", texto)
    # Quitar barras dobles o sueltas de OCR
    texto = re.sub(r"\s*//\s*", " ", texto)
    texto = re.sub(r"\s+/\s+", " ", texto)

    for patron, reemplazo in REEMPLAZOS:
        texto = re.sub(patron, reemplazo, texto, flags=re.IGNORECASE)

    for patron, reemplazo in REEMPLAZOS_GENERICOS:
        texto = re.sub(patron, reemplazo, texto)

    texto = re.sub(r"\s+", " ", texto).strip()

    if texto and texto[0].islower():
        m = re.search(r"\b(VISTO|CONSIDERANDO|Que|La|El|Por)\b", texto)
        if m:
            texto = texto[m.start():]
        else:
            texto = texto[0].upper() + texto[1:]

    texto = re.sub(r"\s+([,.;:])", r"\1", texto)
    return texto.strip()


def main():
    ruta = RUTA_JSON
    if not os.path.exists(ruta):
        # Si ya lo moviste a public/data/, lo busca ahí automáticamente
        alternativa = "public/data/normativa_unsa.json"
        if os.path.exists(alternativa):
            ruta = alternativa
        else:
            print(f"No se encontró {RUTA_JSON} ni {alternativa}")
            return

    print(f"Cargando {ruta}...")
    with open(ruta, "r", encoding="utf-8") as f:
        datos = json.load(f)

    total = len(datos)
    print(f"Procesando {total} registros...")
    limpiados = 0
    for i, item in enumerate(datos, start=1):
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
        if i % 50000 == 0 or i == total:
            print(f"  Progreso: {i}/{total} ({limpiados} corregidos)")

    tmp = ruta + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, ruta)

    peso_mb = os.path.getsize(ruta) / (1024 * 1024)
    print(f"\nListo! Se limpiaron {limpiados} títulos de {total} registros.")
    print(f"Peso final de {ruta}: {peso_mb:.2f} MB")


if __name__ == "__main__":
    main()