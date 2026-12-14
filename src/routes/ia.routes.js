import { Router } from "express";
import { rota } from "../utils/http.js";
import { autenticar, senhaDefinitiva } from "../middlewares/auth.js";
import { umArquivo } from "../middlewares/upload.js";
import { limitar } from "../middlewares/limite.js";
import { iaAtiva, extrairTexto, conversar } from "../services/ia/iaService.js";
import { textoParaIa } from "../services/contratoService.js";
import { env } from "../config/env.js";

const r = Router();
r.use(autenticar, senhaDefinitiva);

const id = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// Cada mensagem custa tokens na OpenAI: limite por usuário.
const porUsuario = limitar({ chave: "ia", janelaMs: 10 * 60_000, maximo: 40, chaveDe: (req) => req.usuario.id, mensagem: "Você enviou muitas mensagens em pouco tempo. Aguarde alguns minutos." });

r.get("/status", (_req, res) => res.json({ ativa: iaAtiva(), modelo: iaAtiva() ? env.ia.modelo : null }));
r.post("/arquivo", umArquivo(), rota(async (req, res) => res.json(await extrairTexto(req.file))));
r.get("/contratos/:id", rota(async (req, res) => res.json(await textoParaIa(req.usuario, id(req.params.id)))));
r.post("/chat", porUsuario, rota(async (req, res) => conversar(req.usuario, req.body, res)));

export default r;
