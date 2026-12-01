"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Mantém a tela em dia sem recarregar; para quando a aba está escondida. */
export function Atualizador({ segundos = 20 }: { segundos?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) router.refresh(); }, segundos * 1000);
    const voltou = () => { if (!document.hidden) router.refresh(); };
    document.addEventListener("visibilitychange", voltou);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", voltou); };
  }, [router, segundos]);
  return null;
}
