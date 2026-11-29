import { handle, ok, str } from "@/lib/api";
import { fijoDeReserva, findFijo, findReserva } from "@/lib/data";
import { minutesUntil } from "@/lib/time";

/**
 * El celular guarda "mis reservas" para mostrarlas en la portada. Acá pregunta cuáles siguen en pie:
 * las que canceló el jugador, las que canceló el complejo desde el panel y las que ya pasaron no vuelven.
 * Un turno fijo sigue en pie mientras no lo den de baja.
 */
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 5) as Record<string, unknown>[];
    const moved: Record<string, string> = {};
    const found = await Promise.all(
      items.map(async (it) => {
        const id = str(it?.id, 40);
        const token = String(it?.token ?? "");
        // Sin el código secreto no se informa nada
        if (id.startsWith("f_")) {
          const f = await findFijo(id);
          return f && f.token === token ? f.id : null;
        }
        const r = id ? await findReserva(id) : null;
        if (!r) {
          // un turno fijo con seña: la reserva provisoria pasó a ser el fijo (con el mismo código)
          const fid = id ? await fijoDeReserva(id) : null;
          const f = fid ? await findFijo(fid) : null;
          if (f && f.token === token) moved[id] = f.id;
          return f && f.token === token ? f.id : null;
        }
        if (r.token !== token) return null;
        if (r.pending && (r.pending.until <= Date.now() || r.sena?.status === "devuelta")) return null;
        return minutesUntil(r.date, r.start + r.dur) > 0 ? r.id : null;
      }),
    );
    return ok({ ids: found.filter(Boolean), moved });
  } catch (e) {
    return handle(e);
  }
}
