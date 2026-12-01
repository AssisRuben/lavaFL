export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { inicializarBanco } = await import("./db/inicializar");
  await inicializarBanco();
  const { iniciarRotina } = await import("./lib/rotina");
  iniciarRotina();
}
