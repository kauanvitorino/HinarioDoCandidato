// Divide o módulo WASM do Verovio (7,4 MB) em 8 partes de texto em
// public/vendor/: o push pelo conector do GitHub recusa arquivo único
// desse tamanho (413), e o desenho.ts junta as partes no navegador.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const dados = readFileSync("node_modules/verovio/dist/verovio-module.mjs");
mkdirSync("public/vendor", { recursive: true });
const partes = 8;
const passo = Math.ceil(dados.length / partes);
for (let i = 0; i < partes; i++) {
  writeFileSync(
    `public/vendor/verovio-parte-${i + 1}.txt`,
    dados.subarray(i * passo, (i + 1) * passo),
  );
}
console.log(`verovio-module.mjs: ${dados.length} bytes em ${partes} partes`);
