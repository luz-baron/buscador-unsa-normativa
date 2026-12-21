import rawPdfMap from '../../src/data/pdf_map.json';

const pdfMap: Record<string, string> = rawPdfMap;

interface PdfObjectBody {
  body: ReadableStream<Uint8Array>;
  size: number;
  httpEtag: string;
  range?: { offset: number; length: number };
  writeHttpMetadata(headers: Headers): void;
}

interface Environment {
  ORDENANZAS_PDFS: {
    get(key: string, options?: { range: Headers }): Promise<PdfObjectBody | null>;
  };
}

interface PagesContext {
  env: Environment;
  params: Record<string, string | string[] | undefined>;
  request: Request;
}

export async function onRequestGet({
  env,
  params,
  request,
}: PagesContext): Promise<Response> {
  const rawPath = params.path;
  const segments = Array.isArray(rawPath) ? rawPath : rawPath?.split('/');

  if (
    !segments ||
    segments.length === 0 ||
    segments.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.includes('\\'),
    )
  ) {
    return new Response('No encontrado', { status: 404 });
  }

  const requestedKey = segments.join('/');
  const mappedKey = pdfMap[requestedKey];
  const primaryKey = mappedKey ? `pdfs/${mappedKey}` : `pdfs/${requestedKey}`;
  const object =
    (await env.ORDENANZAS_PDFS.get(primaryKey, {
      range: request.headers,
    })) ??
    (mappedKey
      ? await env.ORDENANZAS_PDFS.get(`pdfs/${requestedKey}`, {
          range: request.headers,
        })
      : null);
  if (!object) return new Response('No encontrado', { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'public, max-age=86400');
  headers.set('content-type', 'application/pdf');
  headers.set('etag', object.httpEtag);

  if (object.range) {
    const end = object.range.offset + object.range.length - 1;
    headers.set(
      'content-range',
      `bytes ${object.range.offset}-${end}/${object.size}`,
    );
    headers.set('content-length', String(object.range.length));
  } else {
    headers.set('content-length', String(object.size));
  }

  return new Response(object.body, {
    status: object.range ? 206 : 200,
    headers,
  });
}
