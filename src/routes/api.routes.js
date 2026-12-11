import { Router } from "express";
import { rota } from "../utils/http.js";
import { autenticar, senhaDefinitiva, somenteEscritorio, somenteAdmin } from "../middlewares/auth.js";
import { umArquivo } from "../middlewares/upload.js";
import * as contratos from "../services/contratoService.js";
import * as pastas from "../services/pastaService.js";
import * as campos from "../services/campoService.js";
import * as usuarios from "../services/usuarioService.js";
import * as notificacoes from "../services/notificacaoService.js";
import { painel } from "../services/painelService.js";

const r = Router();
r.use(autenticar, senhaDefinitiva);

const id = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// ------------------------------------------------------------ painel e avisos
r.get("/painel", rota(async (req, res) => res.json(await painel(req.usuario))));
r.get("/notificacoes", rota(async (req, res) => res.json(await notificacoes.listar(req.usuario.id))));
r.post("/notificacoes/lidas", rota(async (req, res) => { await notificacoes.marcarTodas(req.usuario.id); res.status(204).end(); }));
r.post("/notificacoes/:id/lida", rota(async (req, res) => { await notificacoes.marcarLida(req.usuario.id, id(req.params.id)); res.status(204).end(); }));

// ------------------------------------------------------------ pastas
r.get("/pastas", rota(async (req, res) => res.json(await pastas.arvore(req.usuario))));
r.post("/pastas", rota(async (req, res) => res.status(201).json(await pastas.criarPasta(req.usuario, req.body))));
r.put("/pastas/:id", rota(async (req, res) => res.json(await pastas.atualizarPasta(req.usuario, id(req.params.id), req.body))));
r.delete("/pastas/:id", somenteEscritorio, rota(async (req, res) => { await pastas.excluirPasta(req.usuario, id(req.params.id)); res.status(204).end(); }));

// ------------------------------------------------------------ formulário
r.get("/campos", rota(async (req, res) => res.json(await campos.listarCampos({ incluirInativos: req.query.todos === "true" && req.usuario.papel !== "INTEGRANTE" }))));
r.post("/campos", somenteEscritorio, rota(async (req, res) => res.status(201).json(await campos.criarCampo(req.body))));
r.put("/campos/ordem", somenteEscritorio, rota(async (req, res) => { await campos.reordenarCampos(req.body.ids); res.status(204).end(); }));
r.put("/campos/:id", somenteEscritorio, rota(async (req, res) => res.json(await campos.atualizarCampo(id(req.params.id), req.body))));
r.delete("/campos/:id", somenteEscritorio, rota(async (req, res) => { await campos.excluirCampo(id(req.params.id)); res.status(204).end(); }));

// ------------------------------------------------------------ contratos
r.get("/contratos", rota(async (req, res) => res.json(await contratos.listar(req.usuario, req.query))));
r.post("/contratos", umArquivo(), rota(async (req, res) => res.status(201).json(await contratos.criar(req.usuario, { arquivo: req.file, dados: req.body.dados }))));
r.get("/contratos/:id", rota(async (req, res) => res.json(await contratos.obter(req.usuario, id(req.params.id)))));
r.put("/contratos/:id", somenteEscritorio, rota(async (req, res) => res.json(await contratos.atualizar(req.usuario, id(req.params.id), req.body))));
r.delete("/contratos/:id", somenteAdmin, rota(async (req, res) => { await contratos.excluir(req.usuario, id(req.params.id)); res.status(204).end(); }));
r.put("/contratos/:id/status", somenteEscritorio, rota(async (req, res) => res.json(await contratos.alterarStatus(req.usuario, id(req.params.id), req.body))));
r.post("/contratos/:id/final", somenteEscritorio, umArquivo(), rota(async (req, res) => res.json(await contratos.anexarFinal(req.usuario, id(req.params.id), { arquivo: req.file, mensagem: req.body.mensagem }))));
r.post("/contratos/:id/versoes", umArquivo(), rota(async (req, res) => res.status(201).json(await contratos.novaVersao(req.usuario, id(req.params.id), { arquivo: req.file, nota: req.body.nota, compartilhada: req.body.compartilhada }))));
r.put("/contratos/:id/versoes/:versaoId", somenteEscritorio, rota(async (req, res) => res.json(await contratos.alternarCompartilhamento(req.usuario, id(req.params.id), id(req.params.versaoId), req.body.compartilhada))));
r.get("/contratos/:id/versoes/:versaoId/previa", rota(async (req, res) => res.json(await contratos.previa(req.usuario, id(req.params.id), id(req.params.versaoId)))));
r.get("/contratos/:id/comparar", rota(async (req, res) => res.json(await contratos.comparar(req.usuario, id(req.params.id), id(req.query.de), id(req.query.para)))));
r.post("/contratos/:id/mensagens", rota(async (req, res) => res.status(201).json(await contratos.enviarMensagem(req.usuario, id(req.params.id), req.body))));

r.get("/arquivos/:id", rota(async (req, res) => {
  const { arquivo, dados } = await contratos.baixar(req.usuario, id(req.params.id));
  res.set({
    "Content-Type": arquivo.mime,
    "Content-Length": dados.length,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(arquivo.nome)}`,
    "Cache-Control": "private, no-store",
  });
  res.end(dados);
}));

// ------------------------------------------------------------ equipe
r.get("/escritorio", rota(async (_req, res) => res.json(await usuarios.listarEscritorio())));
r.get("/usuarios", somenteEscritorio, rota(async (_req, res) => res.json(await usuarios.listarUsuarios())));
r.post("/usuarios", somenteAdmin, rota(async (req, res) => res.status(201).json(await usuarios.criarUsuario(req.body))));
r.put("/usuarios/:id", somenteAdmin, rota(async (req, res) => res.json(await usuarios.atualizarUsuario(req.usuario, id(req.params.id), req.body))));
r.post("/usuarios/:id/senha", somenteAdmin, rota(async (req, res) => res.json(await usuarios.redefinirSenha(id(req.params.id)))));

export default r;
