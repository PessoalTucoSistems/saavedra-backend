import { test } from "node:test";
import assert from "node:assert/strict";
import { dividirClausulas, compararTextos } from "../src/services/clausulas.js";

const V1 = `CONTRATO DE PRESTAÇÃO DE SERVIÇOS
Pelo presente instrumento, ACME LTDA e JOÃO DA SILVA.
CLÁUSULA PRIMEIRA – DO OBJETO
O presente contrato tem por objeto a prestação de serviços de consultoria.
CLÁUSULA SEGUNDA – DO PREÇO
O valor mensal será de R$ 5.000,00, pago até o dia 10.
CLÁUSULA TERCEIRA – DO PRAZO
O prazo é de 12 meses.
CLÁUSULA QUARTA – DA MULTA
Multa de 10% em caso de atraso.
CLÁUSULA QUINTA – DO FORO
Fica eleito o foro de São Paulo.`;

const V2 = `CONTRATO DE PRESTAÇÃO DE SERVIÇOS
Pelo presente instrumento, ACME LTDA e JOÃO DA SILVA.
CLÁUSULA PRIMEIRA – DO OBJETO
O presente contrato tem por objeto a prestação de serviços de consultoria.
CLÁUSULA SEGUNDA – DA CONFIDENCIALIDADE
As partes manterão sigilo absoluto sobre todas as informações trocadas durante a vigência.
CLÁUSULA TERCEIRA – DO PREÇO
O valor mensal será de R$ 6.500,00, pago até o dia 5.
CLÁUSULA QUARTA – DO PRAZO
O prazo é de 12 meses.
CLÁUSULA QUINTA – DO FORO
Fica eleito o foro de São Paulo.`;

test("divide em preâmbulo + cláusulas", () => {
  const c = dividirClausulas(V1);
  assert.equal(c.length, 6);
  assert.equal(c[0].chave, "__preambulo");
  assert.equal(c[1].chave, "do objeto");
  assert.equal(c[5].chave, "do foro");
});

test("compara: inclusão, alteração, renumeração e remoção", () => {
  const { itens, resumo } = compararTextos(V1, V2);
  const porTitulo = Object.fromEntries(itens.map((i) => [i.titulo, i.tipo]));
  assert.equal(porTitulo["CLÁUSULA SEGUNDA – DA CONFIDENCIALIDADE"], "incluida");
  assert.equal(porTitulo["CLÁUSULA TERCEIRA – DO PREÇO"], "alterada");
  assert.equal(porTitulo["CLÁUSULA QUARTA – DO PRAZO"], "renumerada");
  assert.equal(porTitulo["CLÁUSULA QUARTA – DA MULTA"], "removida");
  assert.equal(porTitulo["CLÁUSULA QUINTA – DO FORO"], "igual");
  assert.deepEqual([resumo.alteradas, resumo.incluidas, resumo.removidas, resumo.renumeradas], [1, 1, 1, 1]);
  const preco = itens.find((i) => i.tipo === "alterada");
  assert.ok(preco.partes.some((p) => p.tipo === "+" && p.valor.includes("6.500,00")));
  assert.ok(preco.partes.some((p) => p.tipo === "-" && p.valor.includes("5.000,00")));
});

test("documento numerado (1., 2.) e sem estrutura", () => {
  assert.equal(dividirClausulas("Acordo\n1. OBJETO\ntexto\n1.1 sub\n2. PREÇO\nvalor").length, 3);
  assert.equal(dividirClausulas("linha a\nlinha b").length, 2);
  assert.equal(compararTextos("", "").itens.length, 0);
});
