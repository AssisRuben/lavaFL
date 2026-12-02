"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { recado } from "./Recado";

type Chamado = { contato: string; nome: string; motivo: string };

const INTERVALO_MS = 10_000;
const linkDe = (c: Chamado) => `/painel/whatsapp?c=${encodeURIComponent(c.contato)}`;

// O navegador só deixa tocar som depois de um toque na página; o primeiro toque destrava.
let audio: AudioContext | null = null;
const destravar = () => { audio ??= new AudioContext(); void audio.resume(); };

function tocar() {
  if (!audio) return;
  const t0 = audio.currentTime;
  [660, 880].forEach((hz, i) => {
    const o = audio!.createOscillator(), g = audio!.createGain(), t = t0 + i * 0.22;
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(audio!.destination);
    o.start(t);
    o.stop(t + 0.22);
  });
}

/**
 * Fica de olho nas conversas que o agente passou para a equipe, em qualquer tela do painel.
 * Chegou uma nova: toca, vibra, mostra o recado e, com a aba escondida, notifica o aparelho (se permitido).
 * O número de quem espera vai no título da aba.
 */
export function Chamados() {
  const router = useRouter();
  const vistos = useRef<Set<string> | null>(null); // null: primeira consulta, não alerta o que já esperava
  const [n, setN] = useState(0);

  useEffect(() => {
    window.addEventListener("pointerdown", destravar, { once: true });
    window.addEventListener("keydown", destravar, { once: true });
    return () => { window.removeEventListener("pointerdown", destravar); window.removeEventListener("keydown", destravar); };
  }, []);

  useEffect(() => {
    let vivo = true;
    async function consultar() {
      const r = await fetch("/api/chamados", { cache: "no-store" }).catch(() => null);
      if (!vivo || !r?.ok) return;
      const { chamados } = (await r.json()) as { chamados: Chamado[] };
      const antes = vistos.current;
      vistos.current = new Set(chamados.map((c) => c.contato));
      setN(chamados.length);
      if (!antes) return;
      const novos = chamados.filter((c) => !antes.has(c.contato));
      if (novos.length || antes.size !== chamados.length) router.refresh(); // número no menu
      if (!novos.length) return;
      const [c] = novos;
      tocar();
      navigator.vibrate?.([200, 100, 200]);
      recado(novos.length === 1
        ? { texto: `${c.nome} está esperando resposta no WhatsApp.`, link: { href: linkDe(c), rotulo: "Responder" } }
        : { texto: `${novos.length} clientes estão esperando resposta no WhatsApp.`, link: { href: "/painel/whatsapp", rotulo: "Ver" } });
      if (document.hidden && "Notification" in window && Notification.permission === "granted") {
        try {
          const aviso = new Notification("Cliente esperando no WhatsApp", { body: c.motivo ? `${c.nome}: ${c.motivo}` : c.nome, tag: "chamado", icon: "/icone-192.png" });
          aviso.onclick = () => { window.focus(); router.push(novos.length === 1 ? linkDe(c) : "/painel/whatsapp"); aviso.close(); };
        } catch { /* celular sem suporte a notificação fora do app: fica o som e o recado */ }
      }
    }
    void consultar();
    const t = setInterval(consultar, INTERVALO_MS);
    const voltou = () => { if (!document.hidden) void consultar(); };
    document.addEventListener("visibilitychange", voltou);
    return () => { vivo = false; clearInterval(t); document.removeEventListener("visibilitychange", voltou); };
  }, [router]);

  useEffect(() => { // "(2) Pátio": vale também depois que a navegação troca o título
    const aplicar = () => {
      const base = document.title.replace(/^\(\d+\) /, "");
      const novo = n ? `(${n}) ${base}` : base;
      if (document.title !== novo) document.title = novo;
    };
    aplicar();
    const obs = new MutationObserver(aplicar);
    obs.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => obs.disconnect();
  }, [n]);

  return null;
}

/** Pede permissão para notificar o aparelho quando a aba estiver escondida. O toque também destrava o som. */
export function AtivarAlertas() {
  const [estado, setEstado] = useState<NotificationPermission | "sem">("granted");
  useEffect(() => setEstado("Notification" in window ? Notification.permission : "sem"), []);
  if (estado !== "default") return null;
  return (
    <button type="button" className="btn btn-leve btn-p" onClick={async () => {
      destravar();
      setEstado(await Notification.requestPermission());
      tocar();
    }}>Avisar neste aparelho</button>
  );
}
