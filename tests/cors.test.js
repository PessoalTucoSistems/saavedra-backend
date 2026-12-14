import { test } from "node:test";
import assert from "node:assert/strict";
process.env.FRONTEND_URL = "https://meudominio.com.br/";
const { origemPermitida } = await import("../src/app.js");

test("origens permitidas", () => {
  assert.ok(origemPermitida("https://saavedra-frontend.vercel.app"));
  assert.ok(origemPermitida("https://saavedra-frontend-git-main-pessoaltucosistems.vercel.app"));
  assert.ok(origemPermitida("https://meudominio.com.br"));
  assert.ok(origemPermitida(undefined));
  assert.ok(!origemPermitida("https://saavedra-frontend.vercel.app.evil.com"));
  assert.ok(!origemPermitida("https://outro.vercel.app"));
});
