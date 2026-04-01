# Gestor Tati Encantos

Sistema web para controle de estoque, encomendas, caixa, gastos, materiais e alertas operacionais.

## Rodar localmente

```bash
npm install
npm start
```

Aplicacao local: `http://localhost:3000`

## Publicar no GitHub

```bash
git init
git add .
git commit -m "feat: prepara gestor para deploy e pwa"
git branch -M main
git remote add origin <URL_DO_SEU_REPOSITORIO>
git push -u origin main
```

## Publicar online

Este projeto usa servidor Node/Express e armazenamento em arquivo, entao a opcao mais adequada e hospedar o backend em plataforma com suporte a processo Node e disco persistente.

Opcao recomendada: Render usando o arquivo `render.yaml`.

## PWA

O projeto foi preparado para instalacao pelo navegador com:

- manifesto web
- service worker
- icones do app
- modo standalone

Depois de publicado em HTTPS, o usuario pode instalar pelo navegador no celular e no computador.

## Transformar em app de verdade depois

- Celular: Capacitor
- Desktop: Electron ou Tauri
- Se quiser manter base web com instalacao simples: continuar como PWA
