import { DataTypes } from "sequelize";
import { sequelize } from "../database/connection.js";

// ---------------------------------------------------------------- usuários
// ADMIN: a advogada titular (tudo). ADVOGADO: equipe do escritório (revisa,
// muda status, anexa versões e minuta final). INTEGRANTE: equipe do cliente
// (envia minutas, acompanha o status e baixa a minuta final assinada).
export const PAPEIS = ["ADMIN", "ADVOGADO", "INTEGRANTE"];

export const Usuario = sequelize.define(
  "Usuario",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    nome: { type: DataTypes.STRING(120), allowNull: false },
    email: { type: DataTypes.STRING(160), allowNull: false, unique: true, set(v) { this.setDataValue("email", String(v || "").trim().toLowerCase()); } },
    senhaHash: { type: DataTypes.STRING(100), allowNull: false },
    papel: { type: DataTypes.ENUM(...PAPEIS), allowNull: false, defaultValue: "INTEGRANTE" },
    status: { type: DataTypes.ENUM("ativo", "inativo"), allowNull: false, defaultValue: "ativo" },
    cargo: { type: DataTypes.STRING(80) },
    telefone: { type: DataTypes.STRING(30) },
    // Integrante que enxerga todas as pastas (ex.: diretoria do cliente).
    verTodas: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    notificarEmail: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    precisaTrocarSenha: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    // Incrementar invalida todos os tokens emitidos (troca de senha, bloqueio).
    versaoSessao: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    ultimoAcessoEm: { type: DataTypes.DATE },
  },
  { tableName: "usuarios" },
);

// ---------------------------------------------------------------- pastas
// Árvore: Contratos (raiz virtual) → pasta do integrante → pasta do cliente → …
// donoId é herdado da pasta do integrante por toda a subárvore, o que permite
// checar acesso sem subir a árvore.
export const Pasta = sequelize.define(
  "Pasta",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    nome: { type: DataTypes.STRING(120), allowNull: false },
    tipo: { type: DataTypes.ENUM("INTEGRANTE", "CLIENTE", "PASTA"), allowNull: false, defaultValue: "CLIENTE" },
    parentId: { type: DataTypes.INTEGER },
    donoId: { type: DataTypes.INTEGER },
    descricao: { type: DataTypes.STRING(300) },
    criadoPorId: { type: DataTypes.INTEGER },
  },
  { tableName: "pastas", name: { singular: "Pasta", plural: "Pastas" }, indexes: [{ fields: ["parent_id"] }, { fields: ["dono_id"] }] },
);

// ---------------------------------------------------------------- arquivos
// Metadados separados do conteúdo: listagens nunca carregam os bytes.
export const Arquivo = sequelize.define(
  "Arquivo",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    nome: { type: DataTypes.STRING(255), allowNull: false },
    mime: { type: DataTypes.STRING(120), allowNull: false },
    tamanho: { type: DataTypes.INTEGER, allowNull: false },
    sha256: { type: DataTypes.STRING(64), allowNull: false },
    contratoId: { type: DataTypes.INTEGER },
    enviadoPorId: { type: DataTypes.INTEGER },
  },
  { tableName: "arquivos" },
);

export const ArquivoConteudo = sequelize.define(
  "ArquivoConteudo",
  {
    arquivoId: { type: DataTypes.INTEGER, primaryKey: true },
    dados: { type: DataTypes.BLOB, allowNull: false },
  },
  { tableName: "arquivo_conteudos", timestamps: false },
);

// ---------------------------------------------------------------- contratos
export const STATUS = ["RECEBIDO", "EM_ANALISE", "AJUSTES", "ASSINATURA", "FINALIZADO", "CANCELADO"];

export const Contrato = sequelize.define(
  "Contrato",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    codigo: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    titulo: { type: DataTypes.STRING(200), allowNull: false },
    status: { type: DataTypes.ENUM(...STATUS), allowNull: false, defaultValue: "RECEBIDO" },
    prioridade: { type: DataTypes.ENUM("NORMAL", "URGENTE"), allowNull: false, defaultValue: "NORMAL" },
    pastaId: { type: DataTypes.INTEGER, allowNull: false },
    // Dono da pasta do integrante (copiado da pasta): base do controle de acesso.
    donoId: { type: DataTypes.INTEGER },
    solicitanteId: { type: DataTypes.INTEGER, allowNull: false },
    responsavelId: { type: DataTypes.INTEGER },
    // Respostas do formulário: [{ chave, rotulo, tipo, valor }] (cópia do rótulo, para o histórico).
    campos: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
    prazoDesejado: { type: DataTypes.DATEONLY },
    versaoAtual: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    finalArquivoId: { type: DataTypes.INTEGER },
    finalizadoEm: { type: DataTypes.DATE },
    // Primeira abertura pelo escritório (tira o selo "novo").
    vistoEm: { type: DataTypes.DATE },
    ultimaAtividadeEm: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  },
  {
    tableName: "contratos",
    indexes: [{ fields: ["pasta_id"] }, { fields: ["dono_id"] }, { fields: ["solicitante_id"] }, { fields: ["status"] }, { fields: ["ultima_atividade_em"] }],
  },
);

export const Versao = sequelize.define(
  "Versao",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    contratoId: { type: DataTypes.INTEGER, allowNull: false },
    numero: { type: DataTypes.INTEGER, allowNull: false },
    // SOLICITANTE: minuta enviada pelo cliente. ESCRITORIO: revisão da advogada.
    origem: { type: DataTypes.ENUM("SOLICITANTE", "ESCRITORIO"), allowNull: false },
    autorId: { type: DataTypes.INTEGER, allowNull: false },
    arquivoId: { type: DataTypes.INTEGER, allowNull: false },
    nota: { type: DataTypes.TEXT },
    // Texto extraído do .docx (base do histórico de cláusulas) e prévia em HTML.
    texto: { type: DataTypes.TEXT },
    previaHtml: { type: DataTypes.TEXT },
    // Resumo da comparação com a versão anterior: { alteradas, incluidas, removidas }.
    resumo: { type: DataTypes.JSONB },
    // Revisões do escritório só aparecem para o cliente quando compartilhadas.
    compartilhada: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  },
  { tableName: "versoes", name: { singular: "Versao", plural: "Versoes" }, indexes: [{ unique: true, fields: ["contrato_id", "numero"] }] },
);

// Linha do tempo: tudo que acontece com o contrato. interno=true só o escritório vê.
export const Evento = sequelize.define(
  "Evento",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    contratoId: { type: DataTypes.INTEGER, allowNull: false },
    usuarioId: { type: DataTypes.INTEGER },
    tipo: { type: DataTypes.STRING(30), allowNull: false },
    descricao: { type: DataTypes.STRING(500), allowNull: false },
    dados: { type: DataTypes.JSONB },
    interno: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  },
  { tableName: "eventos", indexes: [{ fields: ["contrato_id"] }, { fields: ["created_at"] }] },
);

export const Mensagem = sequelize.define(
  "Mensagem",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    contratoId: { type: DataTypes.INTEGER, allowNull: false },
    autorId: { type: DataTypes.INTEGER, allowNull: false },
    texto: { type: DataTypes.TEXT, allowNull: false },
    // Nota interna do escritório: o cliente não vê.
    interna: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  },
  { tableName: "mensagens", indexes: [{ fields: ["contrato_id"] }] },
);

export const Notificacao = sequelize.define(
  "Notificacao",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    usuarioId: { type: DataTypes.INTEGER, allowNull: false },
    contratoId: { type: DataTypes.INTEGER },
    tipo: { type: DataTypes.STRING(30), allowNull: false },
    titulo: { type: DataTypes.STRING(200), allowNull: false },
    texto: { type: DataTypes.STRING(500) },
    lidaEm: { type: DataTypes.DATE },
  },
  { tableName: "notificacoes", name: { singular: "Notificacao", plural: "Notificacoes" }, indexes: [{ fields: ["usuario_id", "lida_em"] }] },
);

// Campos que o integrante preenche ao enviar uma minuta (configuráveis pela advogada).
export const TIPOS_CAMPO = ["texto", "texto_longo", "data", "moeda", "numero", "selecao", "documento"];

export const CampoFormulario = sequelize.define(
  "CampoFormulario",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    chave: { type: DataTypes.STRING(60), allowNull: false, unique: true },
    rotulo: { type: DataTypes.STRING(120), allowNull: false },
    tipo: { type: DataTypes.ENUM(...TIPOS_CAMPO), allowNull: false, defaultValue: "texto" },
    opcoes: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
    obrigatorio: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    ajuda: { type: DataTypes.STRING(250) },
    ordem: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    ativo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  },
  { tableName: "campos_formulario", name: { singular: "CampoFormulario", plural: "CamposFormulario" } },
);

// ---------------------------------------------------------------- relações
Pasta.belongsTo(Pasta, { as: "pai", foreignKey: "parentId", onDelete: "RESTRICT" });
Pasta.hasMany(Pasta, { as: "filhas", foreignKey: "parentId" });
Pasta.belongsTo(Usuario, { as: "dono", foreignKey: "donoId", onDelete: "SET NULL" });

Arquivo.hasOne(ArquivoConteudo, { as: "conteudo", foreignKey: "arquivoId", onDelete: "CASCADE" });
ArquivoConteudo.belongsTo(Arquivo, { foreignKey: "arquivoId", onDelete: "CASCADE" });

Contrato.belongsTo(Pasta, { as: "pasta", foreignKey: "pastaId", onDelete: "RESTRICT" });
Contrato.belongsTo(Usuario, { as: "solicitante", foreignKey: "solicitanteId", onDelete: "RESTRICT" });
Contrato.belongsTo(Usuario, { as: "responsavel", foreignKey: "responsavelId", onDelete: "SET NULL" });
Contrato.belongsTo(Arquivo, { as: "arquivoFinal", foreignKey: "finalArquivoId", constraints: false });
Contrato.hasMany(Versao, { as: "versoes", foreignKey: "contratoId", onDelete: "CASCADE" });
Contrato.hasMany(Evento, { as: "eventos", foreignKey: "contratoId", onDelete: "CASCADE" });
Contrato.hasMany(Mensagem, { as: "mensagens", foreignKey: "contratoId", onDelete: "CASCADE" });

Versao.belongsTo(Contrato, { foreignKey: "contratoId", onDelete: "CASCADE" });
Versao.belongsTo(Usuario, { as: "autor", foreignKey: "autorId", onDelete: "RESTRICT" });
Versao.belongsTo(Arquivo, { as: "arquivo", foreignKey: "arquivoId", onDelete: "RESTRICT" });

Evento.belongsTo(Usuario, { as: "usuario", foreignKey: "usuarioId", onDelete: "SET NULL" });
Evento.belongsTo(Contrato, { foreignKey: "contratoId", onDelete: "CASCADE" });
Mensagem.belongsTo(Usuario, { as: "autor", foreignKey: "autorId", onDelete: "CASCADE" });
Notificacao.belongsTo(Usuario, { foreignKey: "usuarioId", onDelete: "CASCADE" });
Notificacao.belongsTo(Contrato, { as: "contrato", foreignKey: "contratoId", onDelete: "CASCADE" });

export { sequelize };
