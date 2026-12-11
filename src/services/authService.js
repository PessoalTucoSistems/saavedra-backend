import bcrypt from "bcryptjs";
import { Usuario } from "../models/index.js";
import { assinarToken, esquecerUsuario } from "../middlewares/auth.js";
import { erroHttp } from "../utils/http.js";

const PERFIL = ["id", "nome", "email", "papel", "cargo", "telefone", "verTodas", "notificarEmail", "precisaTrocarSenha"];
export const perfil = (u) => Object.fromEntries(PERFIL.map((k) => [k, u[k]]));

// Hash fixo para comparar mesmo quando o e-mail não existe (tempo de resposta igual).
const HASH_FALSO = bcrypt.hashSync("senha-inexistente", 12);

export const login = async ({ email, senha }) => {
  if (!email || !senha) throw erroHttp(400, "Informe e-mail e senha.");
  const u = await Usuario.findOne({ where: { email: String(email).trim().toLowerCase() } });
  const ok = await bcrypt.compare(String(senha), u?.senhaHash || HASH_FALSO);
  if (!u || !ok) throw erroHttp(401, "E-mail ou senha incorretos.");
  if (u.status !== "ativo") throw erroHttp(403, "Seu acesso está desativado. Fale com o escritório.");
  u.ultimoAcessoEm = new Date();
  await u.save();
  return { token: assinarToken(u), usuario: perfil(u) };
};

export const me = async (id) => {
  const u = await Usuario.findByPk(id);
  if (!u) throw erroHttp(404, "Usuário não encontrado.");
  return perfil(u);
};

export const trocarSenha = async (id, { senhaAtual, novaSenha }) => {
  const u = await Usuario.findByPk(id);
  if (!u || !(await bcrypt.compare(String(senhaAtual || ""), u.senhaHash))) throw erroHttp(400, "Senha atual incorreta.");
  const nova = String(novaSenha || "");
  if (nova.length < 8 || !/[A-Za-z]/.test(nova) || !/\d/.test(nova)) throw erroHttp(400, "A nova senha precisa ter ao menos 8 caracteres, com letras e números.");
  if (nova === senhaAtual) throw erroHttp(400, "A nova senha deve ser diferente da atual.");
  u.senhaHash = await bcrypt.hash(nova, 12);
  u.precisaTrocarSenha = false;
  u.versaoSessao += 1;
  await u.save();
  esquecerUsuario(u.id);
  // Novo token: as outras sessões abertas caem, esta continua.
  return { token: assinarToken(u), usuario: perfil(u) };
};

export const atualizarPerfil = async (id, { nome, telefone, notificarEmail }) => {
  const u = await Usuario.findByPk(id);
  if (nome !== undefined) {
    const n = String(nome).trim();
    if (n.length < 3) throw erroHttp(400, "Informe o nome completo.");
    u.nome = n.slice(0, 120);
  }
  if (telefone !== undefined) u.telefone = String(telefone || "").trim().slice(0, 30) || null;
  if (notificarEmail !== undefined) u.notificarEmail = Boolean(notificarEmail);
  await u.save();
  esquecerUsuario(u.id);
  return perfil(u);
};
