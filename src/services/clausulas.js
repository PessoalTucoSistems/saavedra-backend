import { diffArrays } from "diff";

// Histórico de cláusulas: divide o texto de cada versão da minuta em
// cláusulas e compara duas versões cláusula a cláusula (alinhando por título
// e por semelhança de conteúdo, para que incluir uma cláusula no meio não
// faça todas as seguintes parecerem "alteradas" só porque mudou a numeração).

const RX_CLAUSULA = /^(cl[áa]usula)\s+\S+/i;
// "1. DO OBJETO", "2) PRAZO", "3 – VALOR" (mas não "1.1", que é subitem).
const RX_NUMERADA = /^(\d{1,2})\s*[.)\-–—]\s*(?!\d)\S/;
// Ordinal/número do início do título ("CLÁUSULA DÉCIMA PRIMEIRA –", "4.").
const ORDINAIS =
  "primeira|segunda|terceira|quarta|quinta|sexta|s[ée]tima|oitava|nona|d[ée]cima|vig[ée]sima|trig[ée]sima|quadrag[ée]sima|quinquag[ée]sima|[uú]nica";
const RX_PREFIXO = new RegExp(`^(cl[áa]usula\\s+)?((${ORDINAIS})(\\s*[-–]?\\s*(${ORDINAIS}))*|\\d+\\s*[ºª°o]?\\.?)\\s*[-–—:.)]*\\s*`, "i");

const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const normalizar = (s) => semAcento(String(s || "")).toLowerCase().replace(/\s+/g, " ").trim();
const chaveTitulo = (titulo) => normalizar(titulo).replace(RX_PREFIXO, "").replace(/[^a-z0-9 ]/g, "").trim();
const semNumeracao = (texto) =>
  normalizar(texto)
    .split("\n")
    .map((linha, i) => (i === 0 ? linha.replace(RX_PREFIXO, "") : linha))
    .join("\n");

const palavras = (s) => new Set(normalizar(s).split(/[^a-z0-9]+/).filter((p) => p.length > 2));
const semelhanca = (a, b) => {
  const A = palavras(a);
  const B = palavras(b);
  if (!A.size && !B.size) return 1;
  let comuns = 0;
  for (const p of A) if (B.has(p)) comuns++;
  return comuns / (A.size + B.size - comuns);
};

const resumirTitulo = (paragrafo) => {
  const t = paragrafo.replace(/\s+/g, " ").trim();
  return t.length > 110 ? `${t.slice(0, 107)}…` : t;
};

export const paragrafosDe = (texto) =>
  String(texto || "")
    .replace(/\r/g, "")
    .split(/\n+/)
    .map((p) => p.replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean);

// Divide o texto em blocos { titulo, texto }. O que vem antes da primeira
// cláusula (título do contrato, qualificação das partes) vira "Preâmbulo".
export const dividirClausulas = (texto) => {
  const paragrafos = paragrafosDe(texto);
  if (!paragrafos.length) return [];

  let ehTitulo = (p) => RX_CLAUSULA.test(p);
  if (!paragrafos.some(ehTitulo)) ehTitulo = (p) => RX_NUMERADA.test(p);
  const modoParagrafo = !paragrafos.some(ehTitulo);

  if (modoParagrafo) {
    // Sem cláusulas identificáveis: cada parágrafo é comparado isoladamente.
    return paragrafos.map((p, i) => ({ titulo: `Parágrafo ${i + 1}`, chave: "", texto: p }));
  }

  const blocos = [];
  let atual = null;
  for (const p of paragrafos) {
    if (ehTitulo(p)) {
      atual = { titulo: resumirTitulo(p), chave: chaveTitulo(p), linhas: [p] };
      blocos.push(atual);
    } else if (atual) {
      atual.linhas.push(p);
    } else {
      atual = { titulo: "Preâmbulo e qualificação das partes", chave: "__preambulo", linhas: [p] };
      blocos.push(atual);
    }
  }
  return blocos.map((b) => ({ titulo: b.titulo, chave: b.chave, texto: b.linhas.join("\n") }));
};

const mesmaClausula = (a, b) => {
  if (normalizar(a.texto) === normalizar(b.texto)) return true;
  if (a.chave && a.chave.length > 2 && a.chave === b.chave) return true;
  return semelhanca(a.texto, b.texto) >= 0.45;
};

// Palavras e valores ("R$", "5.000,00", "10%", "12/2026") viram um token só,
// para a marcação mostrar "5.000,00 → 6.500,00" e não dígitos soltos.
const RX_TOKEN = /\s+|[\p{L}\p{N}]+(?:[.,/\-][\p{L}\p{N}]+)*[%ºª°]?|[^\s\p{L}\p{N}]/gu;
const tokens = (t) => t.match(RX_TOKEN) || [];

const partesDiff = (antes, depois) => {
  const brutas = diffArrays(tokens(antes), tokens(depois)).map((b) => ({ valor: b.value.join(""), tipo: b.added ? "+" : b.removed ? "-" : "=" }));
  // Agrupa trechos alterados separados só por espaço: "- a b + c d" em vez de "-a +c -b +d".
  const saida = [];
  let grupo = null;
  const fechar = () => {
    if (!grupo) return;
    if (grupo.rem) saida.push({ valor: grupo.rem, tipo: "-" });
    if (grupo.add) saida.push({ valor: grupo.add, tipo: "+" });
    grupo = null;
  };
  brutas.forEach((p, i) => {
    const espacoEntreMudancas = p.tipo === "=" && !p.valor.trim() && grupo && brutas[i + 1] && brutas[i + 1].tipo !== "=";
    if (p.tipo === "=" && !espacoEntreMudancas) {
      fechar();
      saida.push(p);
      return;
    }
    grupo = grupo || { rem: "", add: "" };
    if (p.tipo !== "+") grupo.rem += p.valor;
    if (p.tipo !== "-") grupo.add += p.valor;
  });
  fechar();
  return saida;
};

// Compara duas versões. Retorna os itens na ordem da versão nova (removidas
// aparecem onde estavam) e um resumo com as contagens.
export const compararTextos = (textoAntes, textoDepois) => {
  const A = dividirClausulas(textoAntes);
  const B = dividirClausulas(textoDepois);
  const blocos = diffArrays(A, B, { comparator: mesmaClausula });

  const itens = [];
  let ia = 0;
  let ib = 0;
  for (const bloco of blocos) {
    const n = bloco.count ?? bloco.value.length;
    if (bloco.added) {
      for (const c of B.slice(ib, ib + n)) itens.push({ tipo: "incluida", titulo: c.titulo, depois: c.texto });
      ib += n;
      continue;
    }
    if (bloco.removed) {
      for (const c of A.slice(ia, ia + n)) itens.push({ tipo: "removida", titulo: c.titulo, antes: c.texto });
      ia += n;
      continue;
    }
    // Trecho em comum: pares (antiga, nova) considerados a mesma cláusula.
    for (let k = 0; k < n; k++) {
      const velho = A[ia + k];
      const novo = B[ib + k];
      if (normalizar(velho.texto) === normalizar(novo.texto)) {
        itens.push({ tipo: "igual", titulo: novo.titulo, depois: novo.texto });
      } else if (semNumeracao(velho.texto) === semNumeracao(novo.texto)) {
        itens.push({ tipo: "renumerada", titulo: novo.titulo, tituloAntes: velho.titulo, depois: novo.texto });
      } else {
        itens.push({ tipo: "alterada", titulo: novo.titulo, tituloAntes: velho.titulo, antes: velho.texto, depois: novo.texto, partes: partesDiff(velho.texto, novo.texto) });
      }
    }
    ia += n;
    ib += n;
  }

  const resumo = { alteradas: 0, incluidas: 0, removidas: 0, renumeradas: 0, iguais: 0, total: B.length };
  for (const i of itens) {
    if (i.tipo === "alterada") resumo.alteradas++;
    else if (i.tipo === "incluida") resumo.incluidas++;
    else if (i.tipo === "removida") resumo.removidas++;
    else if (i.tipo === "renumerada") resumo.renumeradas++;
    else resumo.iguais++;
  }
  return { itens, resumo };
};
