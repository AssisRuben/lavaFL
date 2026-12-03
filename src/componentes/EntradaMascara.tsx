"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { erroCelular, erroPlaca, mascaraCelular, mascaraPlaca } from "@/lib/util";

type Props = Omit<ComponentProps<"input">, "onChange" | "onBlur" | "value"> & {
  value: string;
  mascara: (v: string) => string;
  mudar: (v: string) => void;
  /** Mensagem de erro, ou "" se estiver certo (ou vazio). */
  validar: (v: string) => string;
  /** Tamanho do campo completo: a partir daí avalia sem esperar sair do campo. */
  completo: number;
  /** Mensagem quando está certo. */
  certo?: string;
};

/** Campo que formata enquanto se digita (sem jogar o cursor para o fim) e avalia assim que a digitação termina. */
export function EntradaMascara({ value, mascara, mudar, validar, completo, certo, ...resto }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const antes = useRef<number | null>(null); // letras e números à esquerda do cursor
  const [saiu, setSaiu] = useState(false);
  const idAviso = useId();
  const erro = validar(value);
  const mostrar = value !== "" && (saiu || value.length >= completo);
  const aviso = mostrar ? erro || certo : "";

  useLayoutEffect(() => {
    if (antes.current === null || !ref.current) return;
    let pos = 0;
    for (let n = antes.current; n > 0 && pos < value.length; pos++) if (/[A-Za-z\d]/.test(value[pos])) n--;
    antes.current = null;
    ref.current.setSelectionRange(pos, pos);
  });

  useEffect(() => { ref.current?.setCustomValidity(erro); }, [erro]); // não deixa enviar errado

  const mudarRef = useRef(mudar);
  useEffect(() => { mudarRef.current = mudar; });
  useEffect(() => { // formulário limpo depois de salvar: o valor guardado também zera
    const f = ref.current?.form;
    const limpar = () => { mudarRef.current(""); setSaiu(false); };
    f?.addEventListener("reset", limpar);
    return () => f?.removeEventListener("reset", limpar);
  }, []);

  return (
    <>
      <input {...resto} ref={ref} value={value} aria-invalid={mostrar && !!erro} aria-describedby={aviso ? idAviso : undefined}
        onBlur={() => setSaiu(true)}
        onChange={(e) => {
          const { value: v, selectionStart } = e.target;
          const noFim = selectionStart === null || selectionStart >= v.length;
          antes.current = noFim ? null : v.slice(0, selectionStart).replace(/[^A-Za-z\d]/g, "").length;
          const novo = mascara(v);
          if (!novo) setSaiu(false);
          mudar(novo);
        }} />
      <small id={idAviso} aria-live="polite" className={`block text-sm font-medium ${erro ? "text-perigo" : "text-ok"}`}>{aviso}</small>
    </>
  );
}

type Pronta = Omit<ComponentProps<"input">, "onChange" | "onBlur" | "value" | "defaultValue"> & { inicial?: string };

/** Placa com máscara e aviso na hora, guardando o próprio valor (serve em formulário do servidor). */
export function EntradaPlaca({ inicial = "", ...resto }: Pronta) {
  const [v, setV] = useState(mascaraPlaca(inicial));
  return (
    <EntradaMascara name="placa" value={v} mascara={mascaraPlaca} mudar={setV} validar={erroPlaca} completo={8}
      className="entrada font-semibold tracking-wider" placeholder="ABC1D23" autoCapitalize="characters" autoComplete="off" {...resto} />
  );
}

/** Celular com DDD, com máscara e aviso na hora. */
export function EntradaCelular({ inicial = "", ...resto }: Pronta) {
  const [v, setV] = useState(mascaraCelular(inicial));
  return (
    <EntradaMascara name="telefone" value={v} mascara={mascaraCelular} mudar={setV} validar={erroCelular} completo={15} certo="Formato correto."
      className="entrada" inputMode="tel" autoComplete="tel-national" placeholder="(11) 98765-4321" {...resto} />
  );
}
