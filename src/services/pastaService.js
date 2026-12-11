import { Op, fn, col } from "sequelize";
import { sequelize, Pasta, Contrato, Usuario } from "../models/index.js";
import { ehEscritorio } from "../middlewares/auth.js";
import { erroHttp } from "../utils/http.js";

// Quem vê o quê: o escritório e integrantes com "ver todas" enxergam a árvore
// inteira; os demais integrantes, só a própria pasta e o que está dentro dela.
export const veTudo = (u) => ehEscritorio(u) || u.verTodas;
export const filtroDono = (u) => (veTudo(u) ? {} : { donoId: u.id });

export const podeVerPasta = (u, pasta) => Boolean(pasta) && (veTudo(u) || pasta.donoId === u.id);

const todasAsPastas = () => Pasta.findAll({ attributes: ["id", "nome", "tipo", "parentId", "donoId", "descricao", "criadoPorId", "createdAt"], order: [["nome", "ASC"]], raw: true });

// Ids da pasta e de todas as subpastas.
export const idsDaSubarvore = async (pastaId, lista) => {
  const pastas = lista || (await Pasta.findAll({ attributes: ["id", "parentId"], raw: true }));
  const filhos = new Map();
  for (const p of pastas) {
    if (!filhos.has(p.parentId)) filhos.set(p.parentId, []);
    filhos.get(p.parentId).push(p.id);
  }
  const ids = [];
  const pilha = [Number(pastaId)];
  while (pilha.length) {
    const id = pilha.pop();
    ids.push(id);
    pilha.push(...(filhos.get(id) || []));
  }
  return ids;
};

// Caminho da raiz até a pasta (para o "breadcrumb").
export const caminhoDaPasta = async (pastaId) => {
  const caminho = [];
  let atual = pastaId ? await Pasta.findByPk(pastaId, { attributes: ["id", "nome", "tipo", "parentId", "donoId"] }) : null;
  let guarda = 0;
  while (atual && guarda++ < 30) {
    caminho.unshift({ id: atual.id, nome: atual.nome, tipo: atual.tipo });
    atual = atual.parentId ? await Pasta.findByPk(atual.parentId, { attributes: ["id", "nome", "tipo", "parentId"] }) : null;
  }
  return caminho;
};

// Lista plana (o front monta a árvore) com contagem de contratos por pasta.
export const arvore = async (usuario) => {
  const [pastas, contagens] = await Promise.all([
    todasAsPastas(),
    Contrato.findAll({ attributes: ["pastaId", "status", [fn("COUNT", col("id")), "n"]], where: filtroDono(usuario), group: ["pastaId", "status"], raw: true }),
  ]);
  const porPasta = new Map();
  for (const c of contagens) {
    const atual = porPasta.get(c.pastaId) || { total: 0, abertos: 0, finalizados: 0 };
    const n = Number(c.n);
    atual.total += n;
    if (c.status === "FINALIZADO") atual.finalizados += n;
    else if (c.status !== "CANCELADO") atual.abertos += n;
    porPasta.set(c.pastaId, atual);
  }
  return pastas
    .filter((p) => podeVerPasta(usuario, p))
    .map((p) => ({ ...p, contratos: porPasta.get(p.id) || { total: 0, abertos: 0, finalizados: 0 } }));
};

const nomeValido = (nome) => {
  const n = String(nome || "").replace(/\s+/g, " ").trim();
  if (n.length < 2) throw erroHttp(400, "Dê um nome à pasta (mínimo 2 caracteres).");
  if (n.length > 120) throw erroHttp(400, "Nome muito longo (máximo 120 caracteres).");
  return n;
};

const garantirNomeLivre = async (nome, parentId, exceto) => {
  const existe = await Pasta.findOne({
    where: { parentId: parentId ?? null, nome: { [Op.iLike]: nome }, ...(exceto ? { id: { [Op.ne]: exceto } } : {}) },
  });
  if (existe) throw erroHttp(409, `Já existe uma pasta chamada "${nome}" neste local.`);
};

export const criarPasta = async (usuario, { nome, parentId, donoId, descricao }, transaction) => {
  const n = nomeValido(nome);
  let pai = null;
  if (parentId) {
    pai = await Pasta.findByPk(parentId, { transaction });
    if (!podeVerPasta(usuario, pai)) throw erroHttp(404, "Pasta de destino não encontrada.");
  } else if (!ehEscritorio(usuario)) {
    throw erroHttp(403, "Escolha a pasta onde a nova pasta será criada.");
  }
  await garantirNomeLivre(n, parentId, null);

  let dono = pai ? pai.donoId : null;
  let tipo = pai ? "CLIENTE" : "PASTA";
  if (!pai && donoId) {
    const u = await Usuario.findByPk(donoId);
    if (!u || u.papel !== "INTEGRANTE") throw erroHttp(400, "Integrante inválido.");
    dono = u.id;
    tipo = "INTEGRANTE";
  }
  if (pai && pai.tipo === "CLIENTE") tipo = "PASTA";
  return Pasta.create({ nome: n, parentId: pai?.id ?? null, donoId: dono, tipo, descricao: descricao?.trim() || null, criadoPorId: usuario.id }, { transaction });
};

export const atualizarPasta = async (usuario, id, { nome, parentId, descricao }) => {
  const pasta = await Pasta.findByPk(id);
  if (!podeVerPasta(usuario, pasta)) throw erroHttp(404, "Pasta não encontrada.");
  const escritorio = ehEscritorio(usuario);
  if (!escritorio && pasta.criadoPorId !== usuario.id) throw erroHttp(403, "Só o escritório pode renomear esta pasta.");

  return sequelize.transaction(async (transaction) => {
    if (nome !== undefined) {
      const n = nomeValido(nome);
      await garantirNomeLivre(n, pasta.parentId, pasta.id);
      pasta.nome = n;
    }
    if (descricao !== undefined) pasta.descricao = descricao?.trim() || null;

    if (parentId !== undefined && (parentId || null) !== pasta.parentId) {
      if (!escritorio) throw erroHttp(403, "Só o escritório pode mover pastas.");
      const subarvore = await idsDaSubarvore(pasta.id);
      if (parentId && subarvore.includes(Number(parentId))) throw erroHttp(400, "Não é possível mover uma pasta para dentro dela mesma.");
      const novoPai = parentId ? await Pasta.findByPk(parentId, { transaction }) : null;
      if (parentId && !novoPai) throw erroHttp(404, "Pasta de destino não encontrada.");
      await garantirNomeLivre(pasta.nome, novoPai?.id ?? null, pasta.id);
      pasta.parentId = novoPai?.id ?? null;
      // O dono acompanha a nova localização (pasta raiz de integrante mantém o seu).
      const novoDono = novoPai ? novoPai.donoId : pasta.tipo === "INTEGRANTE" ? pasta.donoId : null;
      if (novoDono !== pasta.donoId) {
        await Pasta.update({ donoId: novoDono }, { where: { id: subarvore }, transaction });
        await Contrato.update({ donoId: novoDono }, { where: { pastaId: subarvore }, transaction });
        pasta.donoId = novoDono;
      }
      if (novoPai && pasta.tipo === "INTEGRANTE") pasta.tipo = "CLIENTE";
    }
    await pasta.save({ transaction });
    return pasta;
  });
};

export const excluirPasta = async (usuario, id) => {
  const pasta = await Pasta.findByPk(id);
  if (!pasta) throw erroHttp(404, "Pasta não encontrada.");
  const [filhas, contratos] = await Promise.all([Pasta.count({ where: { parentId: id } }), Contrato.count({ where: { pastaId: id } })]);
  if (filhas || contratos) throw erroHttp(409, "A pasta não está vazia. Mova ou exclua o conteúdo antes.");
  if (pasta.tipo === "INTEGRANTE" && pasta.donoId && !ehEscritorio(usuario)) throw erroHttp(403, "Sem permissão.");
  await pasta.destroy();
};
