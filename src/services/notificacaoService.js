import { Op } from "sequelize";
import { env } from "../config/env.js";
import { Notificacao, Usuario } from "../models/index.js";
import { ESCRITORIO } from "../middlewares/auth.js";
import { enviarEmail } from "./emailService.js";

const linkContrato = (contratoId) => (contratoId ? `${env.frontendUrls[0]}/contratos/${contratoId}` : env.frontendUrls[0]);

// Grava o aviso (sino) para cada destinatário e manda e-mail a quem aceita.
// O autor da ação nunca é notificado da própria ação.
export const notificar = async ({ usuarioIds, excetoId, contratoId, tipo, titulo, texto, botao }) => {
  const ids = [...new Set(usuarioIds.filter((id) => id && id !== excetoId))];
  if (!ids.length) return;
  const usuarios = await Usuario.findAll({ where: { id: ids, status: "ativo" }, attributes: ["id", "email", "notificarEmail"] });
  await Notificacao.bulkCreate(usuarios.map((u) => ({ usuarioId: u.id, contratoId, tipo, titulo, texto })));
  for (const u of usuarios) {
    if (u.notificarEmail) enviarEmail({ para: u.email, assunto: titulo, titulo, texto, link: linkContrato(contratoId), botao }).catch(() => {});
  }
};

export const idsEscritorio = async () =>
  (await Usuario.findAll({ where: { papel: { [Op.in]: ESCRITORIO }, status: "ativo" }, attributes: ["id"] })).map((u) => u.id);

export const listar = async (usuarioId) => {
  const [itens, naoLidas] = await Promise.all([
    Notificacao.findAll({ where: { usuarioId }, order: [["createdAt", "DESC"]], limit: 30 }),
    Notificacao.count({ where: { usuarioId, lidaEm: null } }),
  ]);
  return { itens, naoLidas };
};

export const marcarLida = (usuarioId, id) => Notificacao.update({ lidaEm: new Date() }, { where: { id, usuarioId, lidaEm: null } });
export const marcarTodas = (usuarioId) => Notificacao.update({ lidaEm: new Date() }, { where: { usuarioId, lidaEm: null } });
