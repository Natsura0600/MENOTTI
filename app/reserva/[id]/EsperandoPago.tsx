"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Mientras se espera la confirmación de Mercado Pago: cuenta regresiva y revisa cada pocos segundos */
export default function EsperandoPago({ until, pay }: { until: number; pay?: string }) {
  const router = useRouter();
  const [left, setLeft] = useState(() => Math.max(0, until - Date.now()));
  useEffect(() => {
    const tick = setInterval(() => setLeft(Math.max(0, until - Date.now())), 1000);
    const poll = setInterval(() => router.refresh(), 4000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [until, router]);
  useEffect(() => {
    if (left === 0) router.refresh();
  }, [left, router]);
  const mm = Math.floor(left / 60000);
  const ss = Math.floor((left % 60000) / 1000);
  return (
    <div className="stack">
      <p className="center" style={{ fontSize: 15 }}>
        El horario queda guardado para vos por <b>{mm}:{String(ss).padStart(2, "0")}</b> minutos.
      </p>
      {pay && left > 0 && <a className="btn big full" href={pay}>💳 Pagar la seña con Mercado Pago</a>}
      <p className="mut small center">Si ya pagaste, esperá unos segundos: esta página se actualiza sola.</p>
    </div>
  );
}
