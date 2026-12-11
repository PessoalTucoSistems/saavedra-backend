import crypto from "crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { fn, col } from "sequelize";
import { sequelize, Usuario, Pasta, Contrato, PAPEIS } from "../models/index.js";
import { esquecerUsuario } from "../middlewares/auth.js";
import { erroHttp } from "../utils/http.js";

const PUBLICOS = ["id", "nome", "email", "papel", "status", "cargo", "telefone", "verTodas", "notificarEmail", "precisaTrocarSenha", "ultimoAcessoEm", "createdAt"];

// Senha provisória legível (sem 0/O, 1/l), trocada obrigatoriamente no 1º acesso.
export const senhaProvisoria = () => {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(10);
  return Array.from(bytes, (b) => alfabeto[b % alfabeto.length]).join("");
};

export const listarUsuarios = async () => {
  const [usuarios, pastas, contagens] = await Promise.all([
    Usuario.findAll({ attributes: PUBLICOS, order: [["papel", "ASC"], ["nome", "ASC"]] }),
    Pasta.findAll({ where: { tipo: "INTEGRANTE" }, attributes: ["id", "donoId"], raw: true }),
    Contrato.findAll({ attributes: ["solicitanteId", [fn("COUNT", col("id")), "n"]], group: ["solicitanteId"], raw: true }),
  ]);
  const pastaDe = new Map(pastas.map((p) => [p.donoId, p.id]));
  const enviados = new Map(contagens.map((c) => [c.solicitanteId, Number(c.n)]));
  return usuarios.map((u) => ({ ...u.get({ plain: true }), pastaId: pastaDe.get(u.id) || null, contratosEnviados: enviados.get(u.id) || 0 }));
};

const esquema = z.object({
  nome: z.string().trim().min(3, "Informe o nome completo.").max(120),
  email: z.string().trim().email("E-mail inválido.").max(160),
  papel: z.enum(PAPEIS),
  cargo: z.string().trim().max(80).optional().nullable(),
  telefone: z.string().trim().max(30).optional().nullable(),
  verTodas: z.boolean().optional().default(false),
  criarPasta: z.boolean().optional().default(true),
});

export const criarUsuario = async (dados) => {
  const r = esquema.safeParse(dados);
  if (!r.success) throw erroHttp(400, r.error.issues[0].message);
  const d = r.data;
  if (await Usuario.findOne({ where: { email: d.email.toLowerCase() } })) throw erroHttp(409, "Já existe um usuário com este e-mail.");
  const senha = senhaProvisoria();

  const usuario = await sequelize.transaction(async (transaction) => {
    const u = await Usuario.create({ ...d, senhaHash: await bcrypt.hash(senha, 12), precisaTrocarSenha: true }, { transaction });
    // Cada integrante ganha a sua pasta em "Contratos" (ex.: Contratos > Mário Lorenzi).
    if (d.papel === "INTEGRANTE" && d.criarPasta) {
      let nome = d.nome;
      for (let i = 2; await Pasta.findOne({ where: { parentId: null, nome }, transaction }); i++) nome = `${d.nome} (${i})`;
      await Pasta.create({ nome, tipo: "INTEGRANTE", parentId: null, donoId: u.id }, { transaction });
    }
    return u;
  });
  return { usuario: await Usuario.findByPk(usuario.id, { attributes: PUBLICOS }), senhaProvisoria: senha };
};

export const atualizarUsuario = async (atual, id, dados) => {
  const u = await Usuario.findByPk(id);
  if (!u) throw erroHttp(404, "Usuário não encontrado.");
  const r = esquema.partial().extend({ status: z.enum(["ativo", "inativo"]).optional() }).safeParse(dados);
  if (!r.success) throw erroHttp(400, r.error.issues[0].message);
  const d = r.data;
  if (u.id === atual.id && ((d.papel && d.papel !== u.papel) || d.status === "inativo")) throw erroHttp(400, "Você não pode alterar o próprio acesso.");
  if (d.email && d.email.toLowerCase() !== u.email && (await Usuario.findOne({ where: { email: d.email.toLowerCase() } }))) throw erroHttp(409, "Já existe um usuário com este e-mail.");
  const derrubarSessao = (d.status && d.status !== u.status) || (d.papel && d.papel !== u.papel);
  delete d.criarPasta;
  await u.update({ ...d, ...(derrubarSessao ? { versaoSessao: u.versaoSessao + 1 } : {}) });
  esquecerUsuario(u.id);
  return Usuario.findByPk(u.id, { attributes: PUBLICOS });
};

export const redefinirSenha = async (id) => {
  const u = await Usuario.findByPk(id);
  if (!u) throw erroHttp(404, "Usuário não encontrado.");
  const senha = senhaProvisoria();
  await u.update({ senhaHash: await bcrypt.hash(senha, 12), precisaTrocarSenha: true, versaoSessao: u.versaoSessao + 1 });
  esquecerUsuario(u.id);
  return { senhaProvisoria: senha };
};

export const listarEscritorio = () => Usuario.findAll({ where: { papel: ["ADMIN", "ADVOGADO"], status: "ativo" }, attributes: ["id", "nome", "cargo"], order: [["nome", "ASC"]] });
