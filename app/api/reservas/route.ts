import { after } from "next/server";
import { cleanPhone, fail, handle, ok, str, tooMany } from "@/lib/api";
import { addFijo, cancelReserva, createReserva, getSite, setPendingPay } from "@/lib/data";
import { createPreference, HOLD_MS, mpReady } from "@/lib/mp";
import { notifyAll } from "@/lib/push";
import { cap, DOW_NAMES, fmtLong, hm, isValidDate, todayStr } from "@/lib/time";

/** Reserva desde la web. Con repeat=true queda como turno fijo: el mismo día y horario todas las semanas. */
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    const name = str(b.name, 60);
    const phone = cleanPhone(b.phone);
    const date = String(b.date ?? "");
    const start = Number(b.start);
    const courtId = str(b.courtId, 40);
    const repeat = b.repeat === true;
    if (name.length < 3) return fail("Poné tu nombre y apellido.");
    if (phone.length < 10) return fail("Poné tu WhatsApp con código de área (ej: 11 5555 0000).");
    if (!isValidDate(date) || !Number.isInteger(start) || !courtId) return fail("Elegí una cancha y un horario.");
    const { config, courts } = await getSite();
    const court = courts.find((c) => c.active && c.id === courtId);
    if (!court) return fail("Esa cancha no está disponible. Recargá la página.");
    // Como mucho 8 reservas cada 10 minutos desde la misma conexión
    if (tooMany(req, "reserva", 8, 600)) return fail("Hiciste muchas reservas seguidas. Esperá unos minutos o escribinos por WhatsApp.", 429);

    // Con seña: el horario queda retenido unos minutos y el cliente va a pagar a Mercado Pago.
    // La reserva (o el turno fijo) se confirma recién cuando MP aprueba el pago.
    if (config.senaOn && config.senaMonto > 0 && mpReady) {
      if (repeat) await addFijo({ courtId, date, start, name, phone }, true, { dry: true }); // que se pueda, antes de cobrar
      const until = Date.now() + HOLD_MS;
      const r = await createReserva({ courtId, date, start, name, phone, origin: "web", hold: { until, repeat, amount: config.senaMonto } });
      const origin = new URL(req.url).origin;
      try {
        const pref = await createPreference({
          reservaId: r.id,
          title: `Seña ${repeat ? "turno fijo" : "turno"} · ${court.name} · ${cap(fmtLong(date))} ${hm(start)} hs`,
          amount: config.senaMonto,
          until,
          returnUrl: `${origin}/api/mp/vuelta?r=${r.id}&t=${r.token}`,
          notifyUrl: `${origin}/api/mp/webhook`,
        });
        await setPendingPay(r, pref.init_point);
        return ok({ id: r.id, token: r.token, pay: pref.init_point });
      } catch {
        await cancelReserva(r.date, r.id, r);
        return fail("No pudimos iniciar el pago con Mercado Pago. Probá de nuevo en un momento.", 502);
      }
    }

    if (repeat) {
      const f = await addFijo({ courtId, date, start, name, phone }, true);
      after(() =>
        notifyAll({
          title: `Nuevo turno fijo · ${court.name}`,
          body: `${f.name} · todos los ${DOW_NAMES[f.dow]} ${hm(f.start)} hs (empieza ${f.since === todayStr() ? "hoy" : cap(fmtLong(f.since))})`,
          url: `/panel?d=${f.since}`,
          tag: f.id,
        }),
      );
      return ok({ id: f.id, token: f.token });
    }

    const r = await createReserva({ courtId, date, start, name, phone, origin: "web" });
    // El aviso al celular del complejo sale después de responderle al cliente: no lo hace esperar
    after(() =>
      notifyAll({
        title: `Nueva reserva · ${court.name}`,
        body: `${r.name} · ${r.date === todayStr() ? "Hoy" : cap(fmtLong(r.date))} ${hm(r.start)} hs`,
        url: `/panel?d=${r.date}`,
        tag: r.id,
      }),
    );
    return ok({ id: r.id, token: r.token });
  } catch (e) {
    return handle(e);
  }
}
