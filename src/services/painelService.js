import { Op, fn, col } from "sequelize";
import { Contrato, Evento, Pasta, Usuario } from "../models/index.js";
import { ehEscritorio } from "../middlewares/auth.js";
import { filtroVisiveis } from "./contratoService.js";

const ATRIB_LISTA = ["id", "codigo", "titulo", "status", "prioridade", "prazoDesejado", "versaoAtual", "vistoEm", "ultimaAtividadeEm", "finalizadoEm", "finalArquivoId", "createdAt"];
const INCLUI = [
  { model: Pasta, as: "pasta", attributes: ["id", "nome"] },
  { model: Usuario, as: "solicitante", attributes: ["id", "nome"] },
];

const hojeISO = () => new Date().toLocaleDateString("en-CA");
const emDias = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA");

export const painel = async (usuario) => {
  const visiveis = filtroVisiveis(usuario);
  const abertos = { ...visiveis, status: { [Op.notIn]: ["FINALIZADO", "CANCELADO"] } };
  const inicioMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

  const [porStatus, recentes, prazos, finalizadosMes, novos, urgentes] = await Promise.all([
    Contrato.findAll({ where: visiveis, attributes: ["status", [fn("COUNT", col("id")), "n"]], group: ["status"], raw: true }),
    Contrato.findAll({ where: visiveis, attributes: ATRIB_LISTA, include: INCLUI, order: [["ultimaAtividadeEm", "DESC"]], limit: 8 }),
    Contrato.findAll({ where: { ...abertos, prazoDesejado: { [Op.ne]: null, [Op.lte]: emDias(7) } }, attributes: ATRIB_LISTA, include: INCLUI, order: [["prazoDesejado", "ASC"]], limit: 8 }),
    Contrato.count({ where: { ...visiveis, status: "FINALIZADO", finalizadoEm: { [Op.gte]: inicioMes } } }),
    ehEscritorio(usuario) ? Contrato.findAll({ where: { vistoEm: null, status: { [Op.ne]: "CANCELADO" } }, attributes: ATRIB_LISTA, include: INCLUI, order: [["createdAt", "DESC"]], limit: 10 }) : [],
    Contrato.count({ where: { ...abertos, prioridade: "URGENTE" } }),
  ]);

  const status = Object.fromEntries(porStatus.map((s) => [s.status, Number(s.n)]));

  // Tempo médio (dias) entre o recebimento e a minuta final, últimos 180 dias.
  const finalizados = await Contrato.findAll({ where: { ...visiveis, status: "FINALIZADO", finalizadoEm: { [Op.gte]: new Date(Date.now() - 180 * 86_400_000) } }, attributes: ["createdAt", "finalizadoEm"], raw: true });
  const tempoMedioDias = finalizados.length
    ? Math.round((finalizados.reduce((s, c) => s + (new Date(c.finalizadoEm) - new Date(c.createdAt)), 0) / finalizados.length / 86_400_000) * 10) / 10
    : null;

  const escritorio = ehEscritorio(usuario);
  const ids = escritorio ? null : (await Contrato.findAll({ where: visiveis, attributes: ["id"], raw: true })).map((c) => c.id);
  const atividade = await Evento.findAll({
    where: escritorio ? { tipo: { [Op.ne]: "DOWNLOAD" } } : { contratoId: ids, interno: false },
    include: [
      { model: Usuario, as: "usuario", attributes: ["id", "nome", "papel"] },
      { model: Contrato, attributes: ["id", "codigo", "titulo"] },
    ],
    order: [["createdAt", "DESC"]],
    limit: 12,
  });

  return {
    status,
    totais: { abertos: Object.entries(status).filter(([s]) => !["FINALIZADO", "CANCELADO"].includes(s)).reduce((s, [, n]) => s + n, 0), finalizadosMes, urgentes, tempoMedioDias, novos: novos.length },
    novos,
    recentes,
    prazos: prazos.map((c) => ({ ...c.get({ plain: true }), vencido: c.prazoDesejado < hojeISO() })),
    atividade,
  };
};
