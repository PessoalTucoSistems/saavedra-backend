# Saavedra Advogados — API de contratos

API do sistema interno de contratos da Saavedra Advogados.

**Fluxo:** o integrante do cliente envia a minuta (.docx) e preenche o formulário → o escritório recebe o aviso (no sistema e por e-mail) → a advogada revisa no Word e anexa as revisões (o sistema monta o **histórico de cláusulas**: incluídas, alteradas, removidas e renumeradas) → pede ajustes ou segue para assinatura → anexa a **minuta final assinada**, e o integrante é avisado e baixa o arquivo.

**Pastas:** Contratos → pasta do integrante (criada junto com o usuário) → pasta do cliente → contratos e histórico.

## Stack
Node 20+, Express, Sequelize/PostgreSQL, JWT, multer (arquivos guardados no próprio Postgres), mammoth (leitura do .docx), jsdiff (comparação), nodemailer (e-mail opcional).

## Rodando local
```bash
cp .env.example .env   # ajuste banco e ADMIN_*
npm install
npm run dev            # cria/atualiza as tabelas e a administradora inicial
npm test
```

## Papéis
| Papel | Pode |
|---|---|
| ADMIN | tudo, inclusive usuários e exclusão de contratos |
| ADVOGADO | revisar, mudar status, anexar versões e a minuta final, configurar o formulário |
| INTEGRANTE | enviar minutas, acompanhar status, conversar, baixar a minuta final. Vê só a própria pasta (ou todas, com "ver todas") |

Revisões do escritório podem ficar **ocultas** do cliente (rascunho interno) e ser compartilhadas depois. Notas internas e downloads ficam só no histórico do escritório.

## Deploy (Render)
`render.yaml` cria o serviço e o banco. Defina `FRONTEND_URL` (domínio da Vercel), `ADMIN_*` e, se quiser e-mail, `SMTP_*`.
