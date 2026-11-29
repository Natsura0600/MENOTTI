import { after } from "next/server";
import { validSignature } from "@/lib/mp";
import { procesarPago } from "@/lib/sena";

/**
 * Avisos de Mercado Pago (webhook). Solo interesan los pagos: se verifica la firma y después
 * se consulta el pago a MP, que es lo único que se toma como cierto.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const body = (await req.json().catch(() => ({}))) as { type?: string; topic?: string; data?: { id?: string | number } };
  const type = body.type ?? url.searchParams.get("type") ?? url.searchParams.get("topic") ?? "";
  const dataId = String(url.searchParams.get("data.id") ?? body.data?.id ?? url.searchParams.get("id") ?? "");
  if (type !== "payment" || !dataId) return new Response("ok");
  if (!validSignature(req, dataId)) return new Response("firma inválida", { status: 401 });
  // se responde enseguida (MP reintenta si tarda) y el pago se procesa a continuación
  after(async () => {
    try {
      await procesarPago(dataId);
    } catch (e) {
      console.error("[mp webhook]", e);
    }
  });
  return new Response("ok");
}
