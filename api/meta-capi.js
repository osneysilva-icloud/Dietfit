/**
 * Meta Conversions API (CAPI) Serverless Endpoint
 * Compatível com Vercel Serverless Functions (/api/meta-capi) e middleware local do Vite.
 *
 * Variáveis de ambiente necessárias no servidor:
 * - META_PIXEL_ID (padrão: 2536381843554852)
 * - META_CAPI_ACCESS_TOKEN (obrigatório — manter secreto no servidor)
 * - META_TEST_EVENT_CODE (opcional — para testar no Gerenciador de Eventos da Meta)
 */

const GRAPH_API_VERSION = 'v21.0';
const DEFAULT_PIXEL_ID = '2536381843554852';
const ALLOWED_EVENTS = new Set([
  'PageView',
  'ViewContent',
  'InitiateCheckout',
  'Contact',
  'Lead',
]);

function parseCookies(cookieHeader = '') {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function extractClientIp(headers = {}, remoteAddress = '') {
  const forwarded = headers['x-forwarded-for'];
  const realIp = headers['x-real-ip'];
  let ip = '';

  if (typeof forwarded === 'string' && forwarded.trim()) {
    ip = forwarded.split(',')[0].trim();
  } else if (typeof realIp === 'string' && realIp.trim()) {
    ip = realIp.trim();
  } else if (typeof remoteAddress === 'string') {
    ip = remoteAddress.trim();
  }

  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }

  // Omitir IPs locais de loopback para evitar avisos na Graph API durante testes locais
  if (!ip || ip === '127.0.0.1' || ip === '::1') {
    return undefined;
  }

  return ip;
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 64 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

export async function processMetaCapiRequest({
  body,
  headers = {},
  remoteAddress = '',
  env = process.env,
}) {
  const pixelId = env.META_PIXEL_ID || DEFAULT_PIXEL_ID;
  const accessToken = env.META_CAPI_ACCESS_TOKEN;
  const testEventCode = env.META_TEST_EVENT_CODE;

  if (!accessToken) {
    return {
      status: 503,
      payload: {
        ok: false,
        error: 'META_CAPI_ACCESS_TOKEN não configurado no servidor.',
      },
    };
  }

  const eventName = typeof body?.eventName === 'string' ? body.eventName.trim() : '';
  if (!ALLOWED_EVENTS.has(eventName)) {
    return {
      status: 400,
      payload: {
        ok: false,
        error: 'Evento inválido ou não permitido.',
      },
    };
  }

  const cookies = parseCookies(headers.cookie);
  const clientIp = extractClientIp(headers, remoteAddress);
  const userAgent = typeof headers['user-agent'] === 'string' ? headers['user-agent'] : undefined;
  const fbp = (typeof body?.fbp === 'string' && body.fbp) || cookies._fbp || undefined;
  const fbc = (typeof body?.fbc === 'string' && body.fbc) || cookies._fbc || undefined;

  const userData = {};
  if (clientIp) userData.client_ip_address = clientIp;
  if (userAgent) userData.client_user_agent = userAgent;
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;

  const eventData = {
    event_name: eventName,
    event_time: Math.floor(Date.now() / 1000),
    action_source: 'website',
    user_data: userData,
  };

  if (typeof body?.eventId === 'string' && body.eventId.trim()) {
    eventData.event_id = body.eventId.trim();
  }

  if (typeof body?.eventSourceUrl === 'string' && body.eventSourceUrl.trim()) {
    eventData.event_source_url = body.eventSourceUrl.trim();
  }

  if (body?.customData && typeof body.customData === 'object' && Object.keys(body.customData).length > 0) {
    eventData.custom_data = body.customData;
  }

  const graphPayload = {
    data: [eventData],
  };

  if (testEventCode && testEventCode.trim()) {
    graphPayload.test_event_code = testEventCode.trim();
  }

  const endpoint = `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(
    pixelId
  )}/events?access_token=${encodeURIComponent(accessToken)}`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(graphPayload),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      return {
        status: response.status,
        payload: {
          ok: false,
          meta: result,
        },
      };
    }

    return {
      status: 200,
      payload: {
        ok: true,
        events_received: result.events_received ?? 1,
        fbtrace_id: result.fbtrace_id,
      },
    };
  } catch (error) {
    return {
      status: 502,
      payload: {
        ok: false,
        error: error?.message || 'Erro ao comunicar com a API de Conversões da Meta.',
      },
    };
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }

  let parsedBody = req.body;
  if (!parsedBody || typeof parsedBody === 'string') {
    try {
      const raw = typeof parsedBody === 'string' ? parsedBody : await readRawBody(req);
      parsedBody = raw ? JSON.parse(raw) : {};
    } catch {
      res.status(400).json({ ok: false, error: 'JSON inválido.' });
      return;
    }
  }

  const { status, payload } = await processMetaCapiRequest({
    body: parsedBody,
    headers: req.headers,
    remoteAddress: req.socket?.remoteAddress,
    env: process.env,
  });

  res.status(status).json(payload);
}
