import { siteConfig } from '../config/siteConfig';

let hasTrackedInitialEvents = false;

function generateEventId(prefix = 'evt') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

function getCookie(name) {
  if (typeof document === 'undefined' || !document.cookie) return undefined;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

function getFbc() {
  const existing = getCookie('_fbc');
  if (existing) return existing;

  if (typeof window === 'undefined') return undefined;
  const params = new URLSearchParams(window.location.search);
  const fbclid = params.get('fbclid');
  if (!fbclid) return undefined;

  return `fb.1.${Date.now()}.${fbclid}`;
}

function getFbp() {
  return getCookie('_fbp');
}

function sendCapiEvent(eventName, eventId, customData = {}, useBeacon = false) {
  if (typeof window === 'undefined') return;

  const endpoint = siteConfig.metaPixel?.capiEndpoint || '/api/meta-capi';
  const payload = JSON.stringify({
    eventName,
    eventId,
    eventSourceUrl: window.location.href,
    customData,
    fbp: getFbp(),
    fbc: getFbc(),
  });

  try {
    if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      const sent = navigator.sendBeacon(endpoint, blob);
      if (sent) return;
    }

    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {
      // Falha silenciosa para nunca impactar a experiência da visitante
    });
  } catch {
    // Falha silenciosa
  }
}

export function trackMetaEvent(eventName, customData = {}, options = {}) {
  const { eventId: providedEventId, skipBrowserPixel = false, useBeacon = false } = options;
  const eventId = providedEventId || generateEventId(eventName.toLowerCase());

  if (!skipBrowserPixel && typeof window !== 'undefined' && typeof window.fbq === 'function') {
    window.fbq('track', eventName, customData, { eventID: eventId });
  }

  sendCapiEvent(eventName, eventId, customData, useBeacon);
  return eventId;
}

export function trackInitialPageEvents() {
  if (hasTrackedInitialEvents || typeof window === 'undefined') return;
  hasTrackedInitialEvents = true;

  const pixelConfig = siteConfig.metaPixel || {};

  // 1. Deduplicação do PageView já disparado pelo snippet em index.html
  const pageViewEventId = window.__DIETFIT_PAGEVIEW_EVENT_ID__ || generateEventId('pv');
  trackMetaEvent('PageView', {}, { eventId: pageViewEventId, skipBrowserPixel: true });

  // 2. ViewContent da oferta Dietfit (Browser Pixel + CAPI com o mesmo eventID)
  trackMetaEvent('ViewContent', {
    content_ids: [pixelConfig.contentId || 'dietfit-7-semanas'],
    content_name: pixelConfig.contentName || 'Programa Completo Dietfit — 7 Semanas',
    content_category: pixelConfig.contentCategory || 'Programa de Transformação Alimentar',
    content_type: 'product',
    value: pixelConfig.value ?? 397,
    currency: pixelConfig.currency || 'MZN',
  });
}

export function trackInitiateCheckout(ctaLocation = 'landing_page') {
  const pixelConfig = siteConfig.metaPixel || {};

  return trackMetaEvent(
    'InitiateCheckout',
    {
      content_ids: [pixelConfig.contentId || 'dietfit-7-semanas'],
      content_name: pixelConfig.contentName || 'Programa Completo Dietfit — 7 Semanas',
      content_category: pixelConfig.contentCategory || 'Programa de Transformação Alimentar',
      content_type: 'product',
      num_items: 1,
      value: pixelConfig.value ?? 397,
      currency: pixelConfig.currency || 'MZN',
      cta_location: ctaLocation,
    },
    { useBeacon: true }
  );
}

export function trackContact(channel = 'whatsapp') {
  return trackMetaEvent(
    'Contact',
    {
      content_name: siteConfig.metaPixel?.contentName || 'Programa Completo Dietfit — 7 Semanas',
      contact_channel: channel,
    },
    { useBeacon: true }
  );
}
