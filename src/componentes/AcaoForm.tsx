"use client";

import { useActionState, useEffect, useRef, startTransition, type ReactNode } from "react";
import type { Estado } from "@/lib/acao";

type Props = {
  acao: (e: Estado, fd: FormData) => Promise<Estado>;
  children: ReactNode;
  className?: string;
  confirmar?: string;
  /** Pede um texto (motivo) antes de enviar. */
  perguntar?: string;
  limpar?: boolean;
  silencioso?: boolean;
  ocultos?: Record<string, string | number>;
};

/** Formulário ligado a uma ação do servidor: mostra erro/sucesso e não apaga o que foi digitado quando dá erro. */
export function AcaoForm({ acao, children, className, confirmar, perguntar, limpar, silencioso, ocultos }: Props) {
  const [estado, enviar, enviando] = useActionState(acao, null);
  const ref = useRef<HTMLFormElement>(null);
  const erroRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (estado?.ok && limpar) ref.current?.reset();
    if (estado?.erro) erroRef.current?.scrollIntoView({ block: "center" }); // formulário longo: o erro não pode ficar fora da vista
  }, [estado, limpar]);

  return (
    <form
      ref={ref}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (confirmar && !window.confirm(confirmar)) return;
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        if (perguntar) {
          const r = window.prompt(perguntar)?.trim();
          if (!r) return;
          fd.set("motivo", r);
        }
        startTransition(() => enviar(fd));
      }}
    >
      {Object.entries(ocultos ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <fieldset disabled={enviando} className="contents">{children}</fieldset>
      <div aria-live="polite" className="contents">
        {estado?.erro && <p ref={erroRef} className="mt-2 basis-full rounded-lg bg-perigo-clara px-3 py-2 text-sm font-medium text-perigo">{estado.erro}</p>}
        {estado?.ok && !silencioso && <p className="mt-2 basis-full rounded-lg bg-ok-clara px-3 py-2 text-sm font-medium text-ok">{estado.ok}</p>}
      </div>
    </form>
  );
}
