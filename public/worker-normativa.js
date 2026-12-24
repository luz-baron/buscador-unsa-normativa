self.onmessage = async () => {
  try {
    const res = await fetch('/data/normativa_unsa.json');
    if (!res.ok) {
      throw new Error(`No se pudo cargar normativa_unsa.json (HTTP ${res.status})`);
    }
    const raw = await res.json();
    const lista = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.normas)
        ? raw.normas
        : [];
    self.postMessage({
      ok: true,
      data: lista,
      total: lista.length,
    });
  } catch (err) {
    self.postMessage({
      ok: false,
      error: err instanceof Error ? err.message : 'Error inesperado al cargar la normativa.',
    });
  }
};