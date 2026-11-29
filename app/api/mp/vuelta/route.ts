import { procesarPago } from "@/lib/sena";

/**
 * Mercado Pago devuelve al cliente acá después de pagar. Se verifica el pago con MP (sin esperar su aviso),
 * se confirma la reserva y se manda al cliente a su comprobante.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const r = (u.searchParams.get("r") ?? "").slice(0, 40);
  const t = (u.searchParams.get("t") ?? "").slice(0, 64);
  const payId = u.searchParams.get("payment_id") ?? u.searchParams.get("collection_id") ?? "";
  if (payId && payId !== "null") {
    try {
      await procesarPago(payId);
    } catch (e) {
      console.error("[mp vuelta]", e);
    }
  }
  const dest = /^r_\d{8}_[a-z0-9]+$/.test(r) ? `/reserva/${r}?t=${encodeURIComponent(t)}&pago=1` : "/";
  return Response.redirect(new URL(dest, u.origin), 303);
}
