// Glifos musicais da MESMA fonte do desenho da folha (Bravura, via
// Verovio): caminhos copiados verbatim de
// ~/workspace/omr-app/app/client/src/glifos-bravura.ts (material do
// app de transcrição, extraídos dos <defs> do SVG do Verovio) — só
// os quatro que este app usa fora da partitura: cabeça de mínima
// (E0A3), cabeça de semínima/colcheia (E0A4), bandeirola (E240) e
// sustenido (E262). Coordenadas em unidades da fonte (espaço da
// pauta = 250), y para cima; `caixa` é [minX, minY, maxX, maxY].
export interface GlifoBravura {
  caixa: [number, number, number, number];
  d: string;
}

export const GLIFOS_BRAVURA: Record<string, GlifoBravura> = {
  E0A3: { caixa: [0, -132, 314, 138], d: "M278 64c0 22 -17 39 -43 39c-12 0 -26 -3 -41 -10c-85 -43 -165 -94 -165 -156c5 -25 15 -32 49 -32c67 11 200 95 200 159zM0 -36c0 68 73 174 200 174c66 0 114 -39 114 -97c0 -84 -106 -173 -218 -173c-64 0 -96 32 -96 96z" },
  E0A4: { caixa: [0, -133, 314, 133], d: "M0 -39c0 68 73 172 200 172c66 0 114 -37 114 -95c0 -84 -106 -171 -218 -171c-64 0 -96 30 -96 94z" },
  E240: { caixa: [0, -694, 276, 0], d: "M179 -646c15 29 29 55 46 102c18 49 30 108 30 138c0 105 -80 173 -168 200c-18 5 -47 9 -87 16v190h22c8 0 33 -61 71 -95c4 -3 -2 3 61 -56c62 -58 122 -137 122 -241c0 -38 -13 -106 -35 -163c-20 -51 -43 -99 -66 -132c-6 -5 -10 -7 -13 -7s-5 2 -5 5l4 10 c1 3 14 25 18 33z" },
  E262: { caixa: [0, -339, 197, 355], d: "M136 186v169h17v-164l44 14v-91l-44 -14v-165l44 12v-91l-44 -13v-155h-17v150l-76 -22v-155h-17v149l-43 -13v90l43 14v167l-43 -14v92l43 13v169h17v-163zM60 73v-167l76 22v168z" },
};
