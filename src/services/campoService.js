import { z } from "zod";
import { CampoFormulario, TIPOS_CAMPO } from "../models/index.js";
import { erroHttp } from "../utils/http.js";

// Campos iniciais da solicitação. A advogada ajusta tudo em Configurações > Formulário.
export const CAMPOS_PADRAO = [
  { chave: "tipo_contrato", rotulo: "Tipo de contrato", tipo: "selecao", obrigatorio: true, opcoes: ["Prestação de serviços", "Compra e venda", "Locação", "Parceria / sociedade", "Confidencialidade (NDA)", "Representação comercial", "Outro"] },
  { chave: "contratante", rotulo: "Contratante (nome ou razão social)", tipo: "texto", obrigatorio: true },
  { chave: "contratante_documento", rotulo: "CPF/CNPJ do contratante", tipo: "documento" },
  { chave: "contratada", rotulo: "Contratada (nome ou razão social)", tipo: "texto", obrigatorio: true },
  { chave: "contratada_documento", rotulo: "CPF/CNPJ da contratada", tipo: "documento" },
  { chave: "objeto", rotulo: "Objeto do contrato", tipo: "texto_longo", obrigatorio: true, ajuda: "Descreva em poucas linhas o que está sendo contratado." },
  { chave: "valor", rotulo: "Valor do contrato", tipo: "moeda" },
  { chave: "vigencia", rotulo: "Vigência", tipo: "texto", ajuda: "Ex.: 12 meses a partir da assinatura." },
  { chave: "pontos_atencao", rotulo: "Pontos de atenção para a revisão", tipo: "texto_longo", ajuda: "Algo que a advogada precisa saber ou conferir com cuidado." },
];

export const semearCampos = async () => {
  if (await CampoFormulario.count()) return;
  await CampoFormulario.bulkCreate(CAMPOS_PADRAO.map((c, i) => ({ ...c, ordem: i + 1 })));
};

export const listarCampos = ({ incluirInativos = false } = {}) =>
  CampoFormulario.findAll({ where: incluirInativos ? {} : { ativo: true }, order: [["ordem", "ASC"], ["id", "ASC"]] });

const esquema = z.object({
  rotulo: z.string().trim().min(2, "Informe o nome do campo.").max(120),
  tipo: z.enum(TIPOS_CAMPO),
  opcoes: z.array(z.string().trim().min(1).max(120)).max(40).optional().default([]),
  obrigatorio: z.boolean().optional().default(false),
  ajuda: z.string().trim().max(250).optional().nullable(),
  ativo: z.boolean().optional(),
});

const gerarChave = async (rotulo) => {
  const base =
    rotulo
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 50) || "campo";
  let chave = base;
  for (let i = 2; await CampoFormulario.findOne({ where: { chave } }); i++) chave = `${base}_${i}`;
  return chave;
};

const validar = (dados) => {
  const r = esquema.safeParse(dados);
  if (!r.success) throw erroHttp(400, r.error.issues[0].message);
  if (r.data.tipo === "selecao" && !r.data.opcoes.length) throw erroHttp(400, "Campos de seleção precisam de pelo menos uma opção.");
  return r.data;
};

export const criarCampo = async (dados) => {
  const d = validar(dados);
  const ordem = ((await CampoFormulario.max("ordem")) || 0) + 1;
  return CampoFormulario.create({ ...d, chave: await gerarChave(d.rotulo), ordem });
};

export const atualizarCampo = async (id, dados) => {
  const campo = await CampoFormulario.findByPk(id);
  if (!campo) throw erroHttp(404, "Campo não encontrado.");
  const d = validar({ ...campo.get({ plain: true }), ...dados });
  return campo.update(d);
};

export const excluirCampo = async (id) => {
  // As respostas antigas continuam legíveis: cada contrato guarda uma cópia
  // do rótulo junto com o valor.
  const n = await CampoFormulario.destroy({ where: { id } });
  if (!n) throw erroHttp(404, "Campo não encontrado.");
};

export const reordenarCampos = async (ids) => {
  if (!Array.isArray(ids)) throw erroHttp(400, "Ordem inválida.");
  await Promise.all(ids.map((id, i) => CampoFormulario.update({ ordem: i + 1 }, { where: { id } })));
};

const RX_DATA = /^\d{4}-\d{2}-\d{2}$/;

// Valida as respostas e devolve a "fotografia" gravada no contrato.
export const validarRespostas = async (respostas = {}) => {
  const campos = await listarCampos();
  const resultado = [];
  for (const c of campos) {
    let valor = respostas[c.chave];
    if (typeof valor === "string") valor = valor.trim();
    const vazio = valor === undefined || valor === null || valor === "";
    if (vazio) {
      if (c.obrigatorio) throw erroHttp(400, `Preencha o campo "${c.rotulo}".`);
      continue;
    }
    if (c.tipo === "data" && !RX_DATA.test(String(valor))) throw erroHttp(400, `Data inválida em "${c.rotulo}".`);
    if ((c.tipo === "moeda" || c.tipo === "numero") && !Number.isFinite(Number(valor))) throw erroHttp(400, `Número inválido em "${c.rotulo}".`);
    if (c.tipo === "selecao" && !c.opcoes.includes(valor)) throw erroHttp(400, `Opção inválida em "${c.rotulo}".`);
    const texto = String(valor);
    if (texto.length > 5000) throw erroHttp(400, `Texto muito longo em "${c.rotulo}".`);
    resultado.push({ chave: c.chave, rotulo: c.rotulo, tipo: c.tipo, valor: c.tipo === "moeda" || c.tipo === "numero" ? Number(valor) : texto });
  }
  return resultado;
};
