import { confirmSena, dateOfId, findFijo, fijoDeReserva, findReservaFresh, marcarSenaDevuelta, pagoProcesado, registrarPagoDevuelto, type SenaResult } from "./data";
import { getPayment, refundPayment } from "./mp";
import { notifyAll } from "./push";
import { cap, DOW_NAMES, fmtLong, hm, todayStr } from "./time";
import { money } from "./util";

/**
 * Procesa un pago de Mercado Pago: lo consulta a MP (nunca se confía en lo que llega del navegador o del aviso),
 * confirma la reserva si corresponde, y si el horario ya no estaba libre devuelve el pago solo.
 */
export async function procesarPago(paymentId: string): Promise<SenaResult | "ignorado"> {
  if (!/^\d{1,20}$/.test(paymentId)) return "ignorado";
  const p = await getPayment(paymentId);
  const rid = String(p.external_reference ?? "");
  const date = dateOfId(rid);
  if (!date || p.status !== "approved") return "ignorado";
  const res = await confirmSena(rid, { id: String(p.id), amount: Number(p.transaction_amount), currency: String(p.currency_id), status: p.status });
  const when = (d: string, start: number) => `${d === todayStr() ? "hoy" : cap(fmtLong(d))} ${hm(start)} hs`;

  // Pagó una reserva que ya no existe (venció y se limpió, o la borraron): se le devuelve, una sola vez
  if (res === "no-existe") {
    if (await pagoProcesado(String(p.id))) return "ya";
    await refundPayment(String(p.id));
    await registrarPagoDevuelto(String(p.id), rid);
    await notifyAll({
      title: "Seña devuelta automáticamente",
      body: `Llegó un pago de ${money(Number(p.transaction_amount))} para una reserva que ya se había liberado. Se le devolvió al cliente.`,
      url: `/panel?d=${date}`,
      tag: rid,
    });
    return "conflicto";
  }

  if (res === "conflicto") {
    await refundPayment(String(p.id));
    await marcarSenaDevuelta(rid, date);
    const r = await findReservaFresh(rid);
    await notifyAll({
      title: "Seña devuelta automáticamente",
      body: `${r?.name ?? "Un cliente"} pagó tarde y el horario (${r ? when(r.date, r.start) : date}) ya estaba tomado. Se le devolvieron ${money(Number(p.transaction_amount))}.`,
      url: `/panel?d=${date}`,
      tag: rid,
    });
  }
  if (res === "ok") {
    const fid = await fijoDeReserva(rid);
    const f = fid ? await findFijo(fid) : null;
    const r = f ? null : await findReservaFresh(rid);
    await notifyAll(
      f
        ? { title: "Nuevo turno fijo · seña pagada", body: `${f.name} · todos los ${DOW_NAMES[f.dow]} ${hm(f.start)} hs (empieza ${when(f.since, f.start)})`, url: `/panel?d=${f.since}`, tag: f.id }
        : { title: "Nueva reserva · seña pagada", body: `${r?.name ?? ""} · ${r ? when(r.date, r.start) : date}`, url: `/panel?d=${date}`, tag: rid },
    );
  }
  return res;
}
