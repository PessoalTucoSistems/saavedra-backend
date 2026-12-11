import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { Usuario } from "../models/index.js";

export const ESCRITORIO = ["ADMIN", "ADVOGADO"];
export const ehEscritorio = (u) => Boolean(u && ESCRITORIO.includes(u.papel));

export const assinarToken = (usuario) =>
  jwt.sign({ sub: usuario.id, papel: usuario.papel, v: usuario.versaoSessao }, env.jwtSecret, { expiresIn: env.jwtExpiraEm });

// Cache curto do usuário do token (evita 1 SELECT por requisição em rajadas).
const cache = new Map();
const TTL_MS = 15_000;
export const esquecerUsuario = (id) => cache.delete(id);

const ATRIBUTOS = ["id", "nome", "email", "papel", "status", "versaoSessao", "verTodas", "precisaTrocarSenha"];

export const autenticar = async (req, res, next) => {
  const cabecalho = req.headers.authorization || "";
  const token = cabecalho.startsWith("Bearer ") ? cabecalho.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Faça login para continuar." });
  try {
    const dados = jwt.verify(token, env.jwtSecret);
    let usuario = cache.get(dados.sub);
    if (!usuario || usuario.ate < Date.now()) {
      const u = await Usuario.findByPk(dados.sub, { attributes: ATRIBUTOS });
      usuario = u ? { ...u.get({ plain: true }), ate: Date.now() + TTL_MS } : null;
      if (usuario) cache.set(dados.sub, usuario);
    }
    if (!usuario || usuario.status !== "ativo") return res.status(401).json({ error: "Acesso bloqueado. Fale com o escritório." });
    if (usuario.versaoSessao !== dados.v) return res.status(401).json({ error: "Sua sessão expirou. Entre novamente." });
    req.usuario = usuario;
    return next();
  } catch {
    return res.status(401).json({ error: "Sua sessão expirou. Entre novamente." });
  }
};

// Enquanto a senha provisória não for trocada, só as rotas de conta respondem.
export const senhaDefinitiva = (req, res, next) =>
  req.usuario?.precisaTrocarSenha ? res.status(403).json({ error: "Defina sua senha pessoal para continuar.", codigo: "TROCAR_SENHA" }) : next();

export const somenteEscritorio = (req, res, next) =>
  ehEscritorio(req.usuario) ? next() : res.status(403).json({ error: "Área restrita ao escritório." });

export const somenteAdmin = (req, res, next) =>
  req.usuario?.papel === "ADMIN" ? next() : res.status(403).json({ error: "Apenas a administradora pode fazer isso." });
