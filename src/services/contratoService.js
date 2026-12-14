import { Op } from "sequelize";
import { z } from "zod";
import { sequelize, Contrato, Versao, Evento, Mensagem, Pasta, Usuario, Arquivo, STATUS } from "../models/index.js";
import { ehEscritorio } from "../middlewares/auth.js";
import { erroHttp } from "../utils/http.js";
import { validarArquivo, salvarArquivo, lerConteudo } from "./arquivoService.js";
import { extrairDocumento } from "./documentoService.js";
import { compararTextos } from "./clausulas.js";
import { validarRespostas } from "./campoService.js";
import { podeVerPasta, filtroDono, idsDaSubarvore, caminhoDaPasta, criarPasta, veTudo } from "./pastaService.js";
import { notificar, idsEscritorio } from "./notificacaoService.js";

export const ROTULO_STATUS = {
  RECEBIDO: "Recebido",
  EM_ANALISE: "Em análise",
  AJUSTES: "Aguardando ajustes",
  ASSINATURA: "Em assinatura",
  FINALIZADO: "Finalizado",
  CANCELADO: "Cancelado",
};

const MINUTA = ["docx", "doc"];
const FINAL = ["pdf", "docx", "doc"];
const ATRIB_USUARIO = ["id", "nome", "papel", "cargo"];
const ATRIB_ARQUIVO = ["id", "nome", "mime", "tamanho", "createdAt"];

// ---------------------------------------------------------------- acesso
const podeVerContrato = (u, c) => Boolean(c) && (veTudo(u) || c.donoId === u.id || c.solicitanteId === u.id);

const filtroVisiveis = (u) => (veTudo(u) ? {} : { [Op.or]: [{ donoId: u.id }, { solicitanteId: u.id }] });

const carregar = async (usuario, id, opcoes = {}) => {
  const contrato = await Contrato.findByPk(id, opcoes);
  if (!podeVerContrato(usuario, contrato)) throw erroHttp(404, "Contrato não encontrado.");
  return contrato;
};

// Revisão do escritório não compartilhada fica invisível para o cliente.
const versaoVisivel = (u, v) => ehEscritorio(u) || v.origem === "SOLICITANTE" || v.compartilhada;

const interessados = (c) => [c.solicitanteId, c.donoId];

const registrar = (contratoId, usuarioId, tipo, descricao, { dados, interno = false } = {}, transaction) =>
  Evento.create({ contratoId, usuarioId, tipo, descricao, dados, interno }, { transaction });

// ---------------------------------------------------------------- código
const proximoCodigo = async (transaction) => {
  const ano = new Date().getFullYear();
  const prefixo = `SA-${ano}-`;
  const ultimo = await Contrato.findOne({ where: { codigo: { [Op.like]: `${prefixo}%` } }, order: [["codigo", "DESC"]], attributes: ["codigo"], transaction });
  const n = ultimo ? Number(ultimo.codigo.slice(prefixo.length)) + 1 : 1;
  return `${prefixo}${String(n).padStart(4, "0")}`;
};

// ---------------------------------------------------------------- listagem
export const listar = async (usuario, q) => {
  const where = { ...filtroVisiveis(usuario) };
  if (q.pastaId) {
    const pasta = await Pasta.findByPk(q.pastaId);
    if (!podeVerPasta(usuario, pasta)) throw erroHttp(404, "Pasta não encontrada.");
    where.pastaId = q.subpastas === "false" ? pasta.id : await idsDaSubarvore(pasta.id);
  }
  if (q.status) {
    const lista = String(q.status).split(",").filter((s) => STATUS.includes(s));
    if (lista.length) where.status = lista;
  } else if (q.situacao === "abertos") {
    where.status = { [Op.notIn]: ["FINALIZADO", "CANCELADO"] };
  }
  if (q.prioridade === "URGENTE") where.prioridade = "URGENTE";
  if (q.novos === "true") where.vistoEm = null;
  if (q.busca) {
    const termo = `%${String(q.busca).trim().slice(0, 80)}%`;
    where[Op.and] = [
      {
        [Op.or]: [
          { titulo: { [Op.iLike]: termo } },
          { codigo: { [Op.iLike]: termo } },
          sequelize.where(sequelize.cast(sequelize.col("Contrato.campos"), "text"), { [Op.iLike]: termo }),
        ],
      },
    ];
  }
  const pagina = Math.max(1, Number.parseInt(q.pagina, 10) || 1);
  const porPagina = Math.min(100, Math.max(1, Number.parseInt(q.porPagina, 10) || 25));
  const ordem = q.ordem === "prazo" ? [[sequelize.literal('"Contrato"."prazo_desejado" IS NULL'), "ASC"], ["prazoDesejado", "ASC"]] : [["ultimaAtividadeEm", "DESC"]];

  const { rows, count } = await Contrato.findAndCountAll({
    where,
    attributes: ["id", "codigo", "titulo", "status", "prioridade", "pastaId", "solicitanteId", "prazoDesejado", "versaoAtual", "finalArquivoId", "finalizadoEm", "vistoEm", "ultimaAtividadeEm", "createdAt"],
    include: [
      { model: Pasta, as: "pasta", attributes: ["id", "nome"] },
      { model: Usuario, as: "solicitante", attributes: ["id", "nome"] },
      { model: Usuario, as: "responsavel", attributes: ["id", "nome"] },
    ],
    order: ordem,
    limit: porPagina,
    offset: (pagina - 1) * porPagina,
  });
  return { itens: rows, total: count, pagina, porPagina, paginas: Math.max(1, Math.ceil(count / porPagina)) };
};

// ---------------------------------------------------------------- detalhe
export const obter = async (usuario, id) => {
  const contrato = await carregar(usuario, id, {
    include: [
      { model: Pasta, as: "pasta", attributes: ["id", "nome", "tipo"] },
      { model: Usuario, as: "solicitante", attributes: [...ATRIB_USUARIO, "email"] },
      { model: Usuario, as: "responsavel", attributes: ATRIB_USUARIO },
      { model: Arquivo, as: "arquivoFinal", attributes: ATRIB_ARQUIVO },
    ],
  });
  const escritorio = ehEscritorio(usuario);

  if (escritorio && !contrato.vistoEm) {
    contrato.vistoEm = new Date();
    await contrato.save({ silent: true });
    await registrar(contrato.id, usuario.id, "VISTO", "Minuta aberta pelo escritório");
  }

  const [versoes, eventos, mensagens, caminho] = await Promise.all([
    Versao.findAll({
      where: { contratoId: contrato.id },
      attributes: ["id", "numero", "origem", "nota", "resumo", "compartilhada", "createdAt", [sequelize.literal("texto IS NOT NULL"), "comparavel"]],
      include: [
        { model: Usuario, as: "autor", attributes: ATRIB_USUARIO },
        { model: Arquivo, as: "arquivo", attributes: ATRIB_ARQUIVO },
      ],
      order: [["numero", "DESC"]],
    }),
    Evento.findAll({
      where: { contratoId: contrato.id, ...(escritorio ? {} : { interno: false }) },
      include: [{ model: Usuario, as: "usuario", attributes: ATRIB_USUARIO }],
      order: [["createdAt", "DESC"]],
      limit: 200,
    }),
    Mensagem.findAll({
      where: { contratoId: contrato.id, ...(escritorio ? {} : { interna: false }) },
      include: [{ model: Usuario, as: "autor", attributes: ATRIB_USUARIO }],
      order: [["createdAt", "ASC"]],
    }),
    caminhoDaPasta(contrato.pastaId),
  ]);

  return {
    ...contrato.get({ plain: true }),
    caminho,
    versoes: versoes.filter((v) => versaoVisivel(usuario, v)),
    eventos,
    mensagens,
    permissoes: {
      gerenciar: escritorio,
      enviarVersao: escritorio || ["RECEBIDO", "AJUSTES"].includes(contrato.status),
      conversar: contrato.status !== "CANCELADO" || escritorio,
    },
  };
};

// ---------------------------------------------------------------- criação
const esquemaCriacao = z.object({
  titulo: z.string().trim().min(3, "Dê um título ao contrato (ex.: Prestação de serviços – Empresa X).").max(200),
  pastaId: z.coerce.number().int().positive().optional(),
  novaPasta: z.object({ parentId: z.coerce.number().int().positive(), nome: z.string() }).optional(),
  prioridade: z.enum(["NORMAL", "URGENTE"]).optional().default("NORMAL"),
  prazoDesejado: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  respostas: z.record(z.any()).optional().default({}),
  observacao: z.string().trim().max(3000).optional().nullable(),
});

const lerJson = (texto) => {
  try {
    return JSON.parse(texto || "{}");
  } catch {
    throw erroHttp(400, "Dados do formulário inválidos.");
  }
};

export const criar = async (usuario, { arquivo, dados }) => {
  const r = esquemaCriacao.safeParse(lerJson(dados));
  if (!r.success) throw erroHttp(400, r.error.issues[0].message);
  const d = r.data;
  if (!d.pastaId && !d.novaPasta) throw erroHttp(400, "Escolha a pasta do cliente.");
  const tipo = validarArquivo(arquivo, MINUTA);
  const campos = await validarRespostas(d.respostas);
  const documento = await extrairDocumento(arquivo.buffer, tipo);

  const contrato = await sequelize.transaction(async (transaction) => {
    let pasta;
    if (d.novaPasta) {
      pasta = await criarPasta(usuario, { nome: d.novaPasta.nome, parentId: d.novaPasta.parentId }, transaction);
    } else {
      pasta = await Pasta.findByPk(d.pastaId, { transaction });
      if (!podeVerPasta(usuario, pasta)) throw erroHttp(404, "Pasta não encontrada.");
    }
    const c = await Contrato.create(
      {
        codigo: await proximoCodigo(transaction),
        titulo: d.titulo,
        pastaId: pasta.id,
        donoId: pasta.donoId,
        solicitanteId: usuario.id,
        campos,
        prioridade: d.prioridade,
        prazoDesejado: d.prazoDesejado || null,
        versaoAtual: 1,
        // Enviado pelo próprio escritório já nasce "visto".
        vistoEm: ehEscritorio(usuario) ? new Date() : null,
      },
      { transaction },
    );
    const arq = await salvarArquivo({ arquivo, tipo, contratoId: c.id, usuarioId: usuario.id }, transaction);
    await Versao.create({ contratoId: c.id, numero: 1, origem: ehEscritorio(usuario) ? "ESCRITORIO" : "SOLICITANTE", autorId: usuario.id, arquivoId: arq.id, nota: d.observacao || null, ...documento }, { transaction });
    await registrar(c.id, usuario.id, "CRIADO", "Minuta enviada para revisão", { dados: { versao: 1 } }, transaction);
    if (d.observacao) await Mensagem.create({ contratoId: c.id, autorId: usuario.id, texto: d.observacao }, { transaction });
    return c;
  });

  await notificar({
    usuarioIds: await idsEscritorio(),
    excetoId: usuario.id,
    contratoId: contrato.id,
    tipo: "NOVO_CONTRATO",
    titulo: `${d.prioridade === "URGENTE" ? "URGENTE · " : ""}Nova minuta recebida: ${contrato.titulo}`,
    texto: `${usuario.nome} enviou o contrato ${contrato.codigo} para revisão.`,
    botao: "Abrir contrato",
  });
  return contrato;
};

// ---------------------------------------------------------------- versões
export const novaVersao = async (usuario, id, { arquivo, nota, compartilhada }) => {
  const contrato = await carregar(usuario, id);
  const escritorio = ehEscritorio(usuario);
  if (!escritorio && !["RECEBIDO", "AJUSTES"].includes(contrato.status)) throw erroHttp(409, "O contrato está com o escritório. Envie uma mensagem se precisar alterar algo.");
  const tipo = validarArquivo(arquivo, MINUTA);
  const documento = await extrairDocumento(arquivo.buffer, tipo);
  const notaLimpa = String(nota || "").trim().slice(0, 3000) || null;
  const compartilhar = escritorio ? compartilhada !== "false" && compartilhada !== false : true;

  const anterior = await Versao.findOne({ where: { contratoId: contrato.id, texto: { [Op.ne]: null } }, order: [["numero", "DESC"]], attributes: ["numero", "texto"] });
  const resumo = anterior && documento.texto ? { ...compararTextos(anterior.texto, documento.texto).resumo, comparadaCom: anterior.numero } : null;

  const versao = await sequelize.transaction(async (transaction) => {
    await contrato.reload({ transaction, lock: transaction.LOCK.UPDATE });
    const numero = contrato.versaoAtual + 1;
    const arq = await salvarArquivo({ arquivo, tipo, contratoId: contrato.id, usuarioId: usuario.id }, transaction);
    const v = await Versao.create({ contratoId: contrato.id, numero, origem: escritorio ? "ESCRITORIO" : "SOLICITANTE", autorId: usuario.id, arquivoId: arq.id, nota: notaLimpa, resumo, compartilhada: compartilhar, ...documento }, { transaction });
    contrato.versaoAtual = numero;
    contrato.ultimaAtividadeEm = new Date();
    const descricao = escritorio ? `Revisão v${numero} anexada pelo escritório` : `Nova versão v${numero} enviada`;
    await registrar(contrato.id, usuario.id, "VERSAO", descricao, { dados: { versao: numero, resumo }, interno: escritorio && !compartilhar }, transaction);
    // Ajuste devolvido pelo cliente volta para a mesa da advogada.
    if (!escritorio && contrato.status === "AJUSTES") {
      contrato.status = "EM_ANALISE";
      await registrar(contrato.id, usuario.id, "STATUS", `Status: ${ROTULO_STATUS.EM_ANALISE}`, { dados: { de: "AJUSTES", para: "EM_ANALISE" } }, transaction);
    }
    await contrato.save({ transaction });
    return v;
  });

  if (escritorio) {
    if (compartilhar) {
      await notificar({ usuarioIds: interessados(contrato), excetoId: usuario.id, contratoId: contrato.id, tipo: "VERSAO", titulo: `Nova revisão disponível: ${contrato.titulo}`, texto: notaLimpa || `O escritório anexou a versão v${versao.numero} do contrato ${contrato.codigo}.` });
    }
  } else {
    await notificar({ usuarioIds: await idsEscritorio(), excetoId: usuario.id, contratoId: contrato.id, tipo: "VERSAO", titulo: `Nova versão recebida: ${contrato.titulo}`, texto: `${usuario.nome} enviou a versão v${versao.numero} do contrato ${contrato.codigo}.` });
  }
  return versao;
};

export const alternarCompartilhamento = async (usuario, contratoId, versaoId, compartilhada) => {
  const contrato = await carregar(usuario, contratoId);
  const v = await Versao.findOne({ where: { id: versaoId, contratoId } });
  if (!v) throw erroHttp(404, "Versão não encontrada.");
  if (v.origem !== "ESCRITORIO") throw erroHttp(400, "Versões enviadas pelo cliente são sempre visíveis para ele.");
  if (v.compartilhada === Boolean(compartilhada)) return v;
  v.compartilhada = Boolean(compartilhada);
  await v.save();
  if (v.compartilhada) {
    await registrar(contratoId, usuario.id, "VERSAO", `Revisão v${v.numero} disponibilizada pelo escritório`, { dados: { versao: v.numero } });
    await notificar({ usuarioIds: interessados(contrato), excetoId: usuario.id, contratoId, tipo: "VERSAO", titulo: `Nova revisão disponível: ${contrato.titulo}`, texto: v.nota || `O escritório disponibilizou a versão v${v.numero} do contrato ${contrato.codigo}.` });
  } else {
    await registrar(contratoId, usuario.id, "VERSAO", `Versão v${v.numero} ocultada do cliente`, { interno: true });
  }
  return v;
};

const versaoComTexto = async (usuario, contratoId, versaoId) => {
  const v = await Versao.findOne({ where: { id: versaoId, contratoId }, attributes: ["id", "numero", "origem", "compartilhada", "texto", "previaHtml", "createdAt"] });
  if (!v || !versaoVisivel(usuario, v)) throw erroHttp(404, "Versão não encontrada.");
  return v;
};

export const previa = async (usuario, contratoId, versaoId) => {
  await carregar(usuario, contratoId);
  const v = await versaoComTexto(usuario, contratoId, versaoId);
  if (!v.previaHtml) throw erroHttp(422, "Prévia indisponível para este arquivo (somente .docx). Baixe o arquivo para ler.");
  return { numero: v.numero, html: v.previaHtml };
};

export const comparar = async (usuario, contratoId, deId, paraId) => {
  await carregar(usuario, contratoId);
  const [de, para] = await Promise.all([versaoComTexto(usuario, contratoId, deId), versaoComTexto(usuario, contratoId, paraId)]);
  if (!de.texto || !para.texto) throw erroHttp(422, "Comparação disponível apenas entre arquivos .docx.");
  return { de: { id: de.id, numero: de.numero, origem: de.origem, createdAt: de.createdAt }, para: { id: para.id, numero: para.numero, origem: para.origem, createdAt: para.createdAt }, ...compararTextos(de.texto, para.texto) };
};

// ---------------------------------------------------------------- status
export const alterarStatus = async (usuario, id, { status, mensagem }) => {
  if (!STATUS.includes(status)) throw erroHttp(400, "Status inválido.");
  const contrato = await carregar(usuario, id);
  if (status === contrato.status) return contrato;
  if (status === "FINALIZADO" && !contrato.finalArquivoId) throw erroHttp(400, "Anexe a minuta final assinada para finalizar o contrato.");
  const texto = String(mensagem || "").trim().slice(0, 3000);
  if (status === "AJUSTES" && !texto) throw erroHttp(400, "Explique ao cliente quais ajustes são necessários.");

  const de = contrato.status;
  await sequelize.transaction(async (transaction) => {
    contrato.status = status;
    contrato.ultimaAtividadeEm = new Date();
    if (status !== "FINALIZADO") contrato.finalizadoEm = null;
    if (status === "FINALIZADO") contrato.finalizadoEm = new Date();
    if (!contrato.responsavelId) contrato.responsavelId = usuario.id;
    await contrato.save({ transaction });
    await registrar(contrato.id, usuario.id, "STATUS", `Status: ${ROTULO_STATUS[status]}`, { dados: { de, para: status, mensagem: texto || null } }, transaction);
    if (texto) await Mensagem.create({ contratoId: contrato.id, autorId: usuario.id, texto }, { transaction });
  });

  await notificar({
    usuarioIds: interessados(contrato),
    excetoId: usuario.id,
    contratoId: contrato.id,
    tipo: "STATUS",
    titulo: status === "AJUSTES" ? `Ajustes solicitados: ${contrato.titulo}` : `${contrato.titulo}: ${ROTULO_STATUS[status]}`,
    texto: texto || `O contrato ${contrato.codigo} passou para "${ROTULO_STATUS[status]}".`,
  });
  return contrato;
};

export const anexarFinal = async (usuario, id, { arquivo, mensagem }) => {
  const contrato = await carregar(usuario, id);
  const tipo = validarArquivo(arquivo, FINAL);
  const texto = String(mensagem || "").trim().slice(0, 3000);
  const substituindo = Boolean(contrato.finalArquivoId);

  await sequelize.transaction(async (transaction) => {
    const arq = await salvarArquivo({ arquivo, tipo, contratoId: contrato.id, usuarioId: usuario.id }, transaction);
    const de = contrato.status;
    contrato.finalArquivoId = arq.id;
    contrato.status = "FINALIZADO";
    contrato.finalizadoEm = new Date();
    contrato.ultimaAtividadeEm = new Date();
    if (!contrato.responsavelId) contrato.responsavelId = usuario.id;
    await contrato.save({ transaction });
    await registrar(contrato.id, usuario.id, "FINAL", substituindo ? "Minuta final assinada substituída" : "Minuta final assinada disponível", { dados: { de, para: "FINALIZADO", arquivo: arq.nome } }, transaction);
    if (texto) await Mensagem.create({ contratoId: contrato.id, autorId: usuario.id, texto }, { transaction });
  });

  await notificar({
    usuarioIds: interessados(contrato),
    excetoId: usuario.id,
    contratoId: contrato.id,
    tipo: "FINAL",
    titulo: `Contrato finalizado: ${contrato.titulo}`,
    texto: texto || `A minuta final assinada do contrato ${contrato.codigo} já está disponível para download.`,
    botao: "Baixar minuta final",
  });
  return contrato;
};

// ---------------------------------------------------------------- edição
const esquemaEdicao = z.object({
  titulo: z.string().trim().min(3).max(200).optional(),
  prioridade: z.enum(["NORMAL", "URGENTE"]).optional(),
  prazoDesejado: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  responsavelId: z.number().int().positive().nullable().optional(),
  pastaId: z.number().int().positive().optional(),
  respostas: z.record(z.any()).optional(),
});

export const atualizar = async (usuario, id, dados) => {
  const r = esquemaEdicao.safeParse(dados);
  if (!r.success) throw erroHttp(400, r.error.issues[0].message);
  const d = r.data;
  const contrato = await carregar(usuario, id);
  const mudancas = [];

  await sequelize.transaction(async (transaction) => {
    if (d.titulo !== undefined && d.titulo !== contrato.titulo) { contrato.titulo = d.titulo; mudancas.push("título"); }
    if (d.prioridade && d.prioridade !== contrato.prioridade) { contrato.prioridade = d.prioridade; mudancas.push("prioridade"); }
    if (d.prazoDesejado !== undefined && d.prazoDesejado !== contrato.prazoDesejado) { contrato.prazoDesejado = d.prazoDesejado; mudancas.push("prazo"); }
    if (d.responsavelId !== undefined && d.responsavelId !== contrato.responsavelId) {
      if (d.responsavelId) {
        const resp = await Usuario.findByPk(d.responsavelId);
        if (!ehEscritorio(resp)) throw erroHttp(400, "O responsável precisa ser do escritório.");
      }
      contrato.responsavelId = d.responsavelId;
      mudancas.push("responsável");
    }
    if (d.respostas) { contrato.campos = await validarRespostas(d.respostas); mudancas.push("informações"); }
    if (d.pastaId && d.pastaId !== contrato.pastaId) {
      const pasta = await Pasta.findByPk(d.pastaId, { transaction });
      if (!pasta) throw erroHttp(404, "Pasta não encontrada.");
      contrato.pastaId = pasta.id;
      contrato.donoId = pasta.donoId;
      await registrar(contrato.id, usuario.id, "MOVIDO", `Contrato movido para a pasta "${pasta.nome}"`, {}, transaction);
    }
    if (mudancas.length) await registrar(contrato.id, usuario.id, "EDICAO", `Atualizado: ${mudancas.join(", ")}`, { interno: true }, transaction);
    await contrato.save({ transaction });
  });
  return contrato;
};

export const excluir = async (usuario, id) => {
  const contrato = await carregar(usuario, id);
  await sequelize.transaction(async (transaction) => {
    await Versao.destroy({ where: { contratoId: contrato.id }, transaction });
    await Arquivo.destroy({ where: { contratoId: contrato.id }, transaction });
    await contrato.destroy({ transaction });
  });
};

// ---------------------------------------------------------------- conversa
export const enviarMensagem = async (usuario, id, { texto, interna }) => {
  const contrato = await carregar(usuario, id);
  const escritorio = ehEscritorio(usuario);
  const t = String(texto || "").trim();
  if (!t) throw erroHttp(400, "Escreva a mensagem.");
  if (t.length > 5000) throw erroHttp(400, "Mensagem muito longa (máximo 5.000 caracteres).");
  const ehInterna = escritorio && Boolean(interna);
  const msg = await Mensagem.create({ contratoId: contrato.id, autorId: usuario.id, texto: t, interna: ehInterna });
  contrato.ultimaAtividadeEm = new Date();
  await contrato.save();

  if (!ehInterna) {
    const destino = escritorio ? interessados(contrato) : await idsEscritorio();
    await notificar({ usuarioIds: destino, excetoId: usuario.id, contratoId: contrato.id, tipo: "MENSAGEM", titulo: `Mensagem de ${usuario.nome}: ${contrato.titulo}`, texto: t.length > 240 ? `${t.slice(0, 237)}…` : t });
  }
  return Mensagem.findByPk(msg.id, { include: [{ model: Usuario, as: "autor", attributes: ATRIB_USUARIO }] });
};

// ---------------------------------------------------------------- download
export const baixar = async (usuario, arquivoId) => {
  const arquivo = await Arquivo.findByPk(arquivoId);
  if (!arquivo?.contratoId) throw erroHttp(404, "Arquivo não encontrado.");
  const contrato = await carregar(usuario, arquivo.contratoId);
  if (contrato.finalArquivoId !== arquivo.id) {
    const versao = await Versao.findOne({ where: { arquivoId: arquivo.id }, attributes: ["origem", "compartilhada"] });
    if (versao && !versaoVisivel(usuario, versao)) throw erroHttp(404, "Arquivo não encontrado.");
  }
  if (!ehEscritorio(usuario)) await registrar(contrato.id, usuario.id, "DOWNLOAD", `Arquivo baixado: ${arquivo.nome}`, { interno: true });
  return { arquivo, dados: await lerConteudo(arquivo.id) };
};

// ---------------------------------------------------------------- assistente de IA
// Texto da versão mais recente que o usuário pode ver, com os dados do envio,
// para o assistente ler a minuta sem o usuário precisar baixar e reenviar.
export const textoParaIa = async (usuario, id) => {
  const contrato = await carregar(usuario, id);
  const versoes = await Versao.findAll({ where: { contratoId: id }, attributes: ["numero", "origem", "compartilhada", "texto"], order: [["numero", "DESC"]] });
  const v = versoes.find((x) => versaoVisivel(usuario, x) && x.texto);
  if (!v) throw erroHttp(422, "Esta minuta não tem texto legível (somente .docx é lido). Baixe e envie o arquivo em PDF ou Word.");
  const campos = (contrato.campos || []).filter((c) => c.valor !== null && c.valor !== undefined && c.valor !== "").map((c) => `- ${c.rotulo}: ${c.valor}`);
  const cabecalho = [
    `Contrato ${contrato.codigo} – ${contrato.titulo}`,
    `Status: ${ROTULO_STATUS[contrato.status]} · Versão lida: v${v.numero} (${v.origem === "ESCRITORIO" ? "revisão do escritório" : "enviada pelo cliente"})`,
    ...(campos.length ? ["Dados informados no envio:", ...campos] : []),
  ].join("\n");
  return { nome: `${contrato.codigo} · v${v.numero} – ${contrato.titulo}`, texto: `${cabecalho}\n\n--- TEXTO DA MINUTA ---\n${v.texto}` };
};

export { filtroVisiveis, filtroDono };
