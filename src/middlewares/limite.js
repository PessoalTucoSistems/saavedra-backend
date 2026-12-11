// Limite de requisições por IP (janela fixa, em memória). Suficiente para uma
// instância; com várias instâncias, trocar por Redis.
// chaveDe: chave extra por requisição (ex.: e-mail do login). soFalhas: só conta
// respostas com erro (4xx), para que logins bem-sucedidos não consumam o limite.
export const limitar = ({ janelaMs = 60_000, maximo = 60, chave = "geral", mensagem = "Muitas tentativas. Aguarde um pouco e tente de novo.", chaveDe, soFalhas = false } = {}) => {
  const contagem = new Map();
  setInterval(() => {
    const agora = Date.now();
    for (const [k, v] of contagem) if (v.ate < agora) contagem.delete(k);
  }, janelaMs).unref();

  return (req, res, next) => {
    const k = `${chave}:${req.ip}:${chaveDe ? chaveDe(req) : ""}`;
    const agora = Date.now();
    let atual = contagem.get(k);
    if (!atual || atual.ate < agora) {
      atual = { n: 0, ate: agora + janelaMs };
      contagem.set(k, atual);
    }
    if (atual.n >= maximo) {
      res.set("Retry-After", String(Math.ceil((atual.ate - agora) / 1000)));
      return res.status(429).json({ error: mensagem });
    }
    if (soFalhas) res.on("finish", () => { if (res.statusCode >= 400) atual.n++; });
    else atual.n++;
    return next();
  };
};
