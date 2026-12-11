import { Router } from "express";
import { rota } from "../utils/http.js";
import { limitar } from "../middlewares/limite.js";
import { autenticar } from "../middlewares/auth.js";
import * as auth from "../services/authService.js";

const r = Router();
// Erros de senha: 8 por e-mail a cada 15 min; e um teto por IP para varreduras.
const MSG_LOGIN = "Muitas tentativas de login. Aguarde 15 minutos.";
const porEmail = limitar({ chave: "login", janelaMs: 15 * 60_000, maximo: 8, soFalhas: true, chaveDe: (req) => String(req.body?.email || "").trim().toLowerCase(), mensagem: MSG_LOGIN });
const porIp = limitar({ chave: "login-ip", janelaMs: 15 * 60_000, maximo: 40, soFalhas: true, mensagem: MSG_LOGIN });

r.post("/login", porIp, porEmail, rota(async (req, res) => res.json(await auth.login(req.body))));
r.get("/me", autenticar, rota(async (req, res) => res.json(await auth.me(req.usuario.id))));
r.post("/senha", autenticar, limitar({ chave: "senha", janelaMs: 15 * 60_000, maximo: 10 }), rota(async (req, res) => res.json(await auth.trocarSenha(req.usuario.id, req.body))));
r.put("/perfil", autenticar, rota(async (req, res) => res.json(await auth.atualizarPerfil(req.usuario.id, req.body))));
export default r;
