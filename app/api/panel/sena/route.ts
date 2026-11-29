import { denied, fail, handle, ok, str } from "@/lib/api";
import { marcarSenaDevuelta, senaDe } from "@/lib/data";
import { refundPayment } from "@/lib/mp";
import { isValidDate } from "@/lib/time";

/** Devuelve la seña de un turno por Mercado Pago (solo el dueño). Ej: el complejo suspende por lluvia. */
export async function POST(req: Request) {
  try {
    const no = await denied();
    if (no) return no;
    const b = await req.json().catch(() => ({}));
    const id = str(b.id, 40);
    const date = String(b.date ?? "");
    if (!id || !isValidDate(date)) return fail("Turno inválido.");
    const s = await senaDe(id, date);
    if (!s || s.status !== "pagada" || !s.paymentId) return fail("Ese turno no tiene una seña pagada para devolver.");
    try {
      await refundPayment(s.paymentId);
    } catch {
      return fail("Mercado Pago no pudo hacer la devolución. Probá de nuevo o hacela desde tu cuenta de Mercado Pago.", 502);
    }
    await marcarSenaDevuelta(id, date);
    return ok();
  } catch (e) {
    return handle(e);
  }
}
