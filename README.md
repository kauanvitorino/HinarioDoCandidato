# Hinário do Candidato

Coleção de 486 peças para estudar: partitura desenhada (Verovio/Bravura),
player com metrônomo e vozes, rabiscos sobre a folha, afinador, filtros por
fórmula de compasso, tonalidade, ocasião e expressão, e cabeçalho discreto
com BPM, expressão e teoria dos afetos.

Versão estática para GitHub Pages: sem servidor. Perfil, favoritos e
rabiscos ficam salvos no navegador do aparelho (localStorage), sem
sincronizar entre aparelhos. A folha é desenhada no próprio navegador
(Verovio em WebAssembly), carregado só ao abrir um hino.

## Rodar local

```sh
npm install
npm run dev
```

## Publicar

```sh
npm run build   # gera docs/
```

GitHub Pages: Settings → Pages → Deploy from a branch → `main` / `/docs`.
Site: https://kauanvitorino.github.io/HinarioDoCandidato/
