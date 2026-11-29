import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Mercado Pago (Checkout Pro) para cobrar la seña.
 * Variables de entorno (en Vercel, nunca en el código):
 *  - MP_ACCESS_TOKEN: Access Token de producción de la aplicación del complejo en Mercado Pago Developers.
 *  - MP_WEBHOOK_SECRET: clave secreta de Webhooks de esa aplicación (para verificar que los avisos vienen de MP).
 *  - MP_API_BASE: solo para pruebas (apunta a un Mercado Pago simulado).
 * El sitio nunca confía en lo que dice el navegador: cada pago se consulta a Mercado Pago con el Access Token.
 */
const BASE = (process.env.MP_API_BASE || "https://api.mercadopago.com").replace(/\/+$/, "");
const TOKEN = process.env.MP_ACCESS_TOKEN || "";
const SECRET = process.env.MP_WEBHOOK_SECRET || "";

/** Hay credenciales cargadas: se puede cobrar */
export const mpReady = !!TOKEN;

/** Minutos que el horario queda reservado mientras el cliente paga (SENA_HOLD_SECONDS solo para pruebas) */
export const HOLD_MS = Number(process.env.SENA_HOLD_SECONDS || 600) * 1000;

export type MpPayment = {
  id: number | string;
  status: string; // approved, rejected, refunded, ...
  transaction_amount: number;
  currency_id: string;
  external_reference: string;
};

async function call<T>(path: string, init: RequestInit & { idem?: string } = {}): Promise<T> {
  if (!TOKEN) throw new Error("Mercado Pago no está configurado.");
  const r = await fetch(BASE + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      ...(init.idem ? { "X-Idempotency-Key": init.idem } : {}),
    },
    cache: "no-store",
  });
  const text = await r.text();
  if (!r.ok) {
    console.error("[mp]", init.method ?? "GET", path, r.status, text.slice(0, 300));
    throw new Error(`Mercado Pago respondió ${r.status}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

/** Fecha con el formato que pide Mercado Pago, en hora argentina (UTC-3, sin horario de verano) */
function isoAR(ms: number) {
  const d = new Date(ms - 3 * 3600 * 1000);
  return d.toISOString().replace("Z", "-03:00");
}

/**
 * Crea el link de pago de la seña. El link vence junto con la retención del horario,
 * así nadie puede pagar un horario que ya se liberó (salvo casos límite, que se resuelven al confirmar).
 */
export async function createPreference(p: { reservaId: string; title: string; amount: number; until: number; returnUrl: string; notifyUrl: string }) {
  const body = {
    items: [{ id: "sena", title: p.title, quantity: 1, currency_id: "ARS", unit_price: p.amount }],
    external_reference: p.reservaId,
    notification_url: p.notifyUrl,
    back_urls: { success: p.returnUrl, failure: p.returnUrl, pending: p.returnUrl },
    auto_return: "approved",
    // aprobado o rechazado en el momento: nada de pagos "pendientes" que duren días
    binary_mode: true,
    expires: true,
    expiration_date_from: isoAR(Date.now() - 60_000),
    expiration_date_to: isoAR(p.until),
    // sin Rapipago/Pago Fácil ni cajeros: tardan horas en acreditarse y el horario se libera a los minutos
    payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "atm" }], installments: 1 },
    statement_descriptor: "M10 CANCHAS",
  };
  return call<{ id: string; init_point: string }>("/checkout/preferences", { method: "POST", body: JSON.stringify(body) });
}

export const getPayment = (id: string) => call<MpPayment>(`/v1/payments/${encodeURIComponent(id)}`);

/** Devuelve el total de un pago. La clave de idempotencia evita devolver dos veces si se toca el botón dos veces. */
export const refundPayment = (id: string) =>
  call<{ id: number; status: string }>(`/v1/payments/${encodeURIComponent(id)}/refunds`, { method: "POST", body: "{}", idem: `refund-${id}` });

/**
 * Verifica la firma de un aviso (webhook) de Mercado Pago, según su documentación:
 * manifest "id:[data.id];request-id:[x-request-id];ts:[ts];" con HMAC-SHA256 y la clave secreta.
 * Sin clave configurada no se puede verificar: igual es seguro, porque el pago siempre se consulta a MP.
 */
export function validSignature(req: Request, dataId: string) {
  if (!SECRET) return true;
  const sig = req.headers.get("x-signature") ?? "";
  const requestId = req.headers.get("x-request-id") ?? "";
  const parts = Object.fromEntries(
    sig.split(",").map((s) => {
      const [k, ...v] = s.trim().split("=");
      return [k, v.join("=")];
    }),
  );
  const ts = parts.ts ?? "";
  const v1 = parts.v1 ?? "";
  if (!ts || !v1) return false;
  let manifest = "";
  if (dataId) manifest += `id:${dataId.toLowerCase()};`;
  if (requestId) manifest += `request-id:${requestId};`;
  manifest += `ts:${ts};`;
  const expected = createHmac("sha256", SECRET).update(manifest).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v1);
  return a.length === b.length && timingSafeEqual(a, b);
}
