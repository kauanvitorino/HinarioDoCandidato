// Gera o MusicXML de um hino a partir da base corrigida pelo Cordas
// impresso (base-hino.ts), para o Verovio desenhar a folha no servidor
// (desenho.ts) igual ao app de
// transcrição. Nada aqui muda o conteúdo: notas duplas do violoncelo
// (tenor dobrado = voz 2), ligaduras, arcos, arcadas, vírgulas de
// respiração nas 4 pautas, rótulos impressos e nenhuma dinâmica
// inventada (a base traz `din` vazio; só entra se um dia houver).
import {
  armadura,
  duracaoDoCompasso,
  formulaDoCompasso,
  posicoesDosCompassos,
  temposDoCompasso,
  type HinoNotas,
  type Nota,
} from "./base-hino";

const PASSOS = "CDEFGAB";
const TIPOS = ["whole", "half", "quarter", "eighth", "16th"];
const DUR_BASE = [1920, 960, 480, 240, 120];
const PARTES = [
  { id: "P1", nome: "Violino 1", clave: "G", linha: 2 },
  { id: "P2", nome: "Violino 2", clave: "G", linha: 2 },
  { id: "P3", nome: "Viola", clave: "C", linha: 3 },
  { id: "P4", nome: "Violoncelo", clave: "F", linha: 4 },
] as const;
const ACIDENTE: Record<number, string> = {
  [-2]: "double-flat",
  [-1]: "flat",
  0: "natural",
  1: "sharp",
  2: "double-sharp",
};

function esc(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

interface NotaNaVoz {
  indice: number; // índice no compasso da parte (identidade)
  nota: Nota;
  onset: number;
  voz: 1 | 2;
}

/** Separa o compasso em voz principal (com acordes da própria voz) e
 *  segunda voz (tenor dobrado no violoncelo, flag 8192 — a sequência é
 *  exatamente a linha do tenor, então os ataques são cumulativos). */
function vozesDoCompasso(medida: Nota[]): {
  principal: NotaNaVoz[];
  segunda: NotaNaVoz[];
} {
  const principal: NotaNaVoz[] = [];
  const segunda: NotaNaVoz[] = [];
  let onset = 0;
  let onsetAnterior = 0;
  let onsetSegunda = 0;
  medida.forEach((nota, indice) => {
    if (nota[5] & 8192) {
      segunda.push({ indice, nota, onset: onsetSegunda, voz: 2 });
      onsetSegunda += nota[3];
      return;
    }
    if (nota[5] & 64) {
      principal.push({ indice, nota, onset: onsetAnterior, voz: 1 });
      return;
    }
    principal.push({ indice, nota, onset, voz: 1 });
    onsetAnterior = onset;
    onset += nota[3];
  });
  return { principal, segunda };
}

/** Feixes de colcheias/semicolcheias dentro do tempo métrico real —
 *  a mesma grade contínua do player e do desenhador antigo: fragmento
 *  de frase que começa no contratempo não junta colcheias de tempos
 *  diferentes. Tercina fica junta. Mas fermata ou vírgula de
 *  respiração no meio do grupo quebra o feixe (pedido do Kauan,
 *  2026-12-16): `cortes` traz os ticks do compasso onde o feixe não
 *  atravessa — o ponto da vírgula e o início/fim de cada nota com
 *  fermata (em qualquer voz: o conjunto espera junto), então as
 *  colcheias dos dois lados saem separadas, com bandeirola própria. */
function feixesDaVoz(
  voz: NotaNaVoz[],
  posicaoCompasso: number,
  tickPorTempo: number,
  cortes: Set<number>,
): Map<number, string> {
  const feixes = new Map<number, string>();
  const grupos: NotaNaVoz[][] = [];
  let grupo: NotaNaVoz[] = [];
  let tempoAtual = -1;
  const fechar = () => {
    if (grupo.length >= 2) grupos.push(grupo);
    grupo = [];
  };
  for (const item of voz) {
    const { nota } = item;
    const ehCurta =
      (nota[4] === 3 || nota[4] === 4) &&
      nota[0] >= 0 &&
      !(nota[5] & 64);
    if (!ehCurta) {
      fechar();
      tempoAtual = -1;
      continue;
    }
    const tempo = Math.floor((posicaoCompasso + item.onset) / tickPorTempo);
    const anterior = grupo[grupo.length - 1];
    const tercinaJunta = Boolean(
      anterior && nota[5] & 128 && anterior.nota[5] & 128,
    );
    // fermata/vírgula entre a nota anterior e esta: feixe quebrado,
    // mesmo dentro do tempo e mesmo em tercina
    const corteAqui = Boolean(
      anterior &&
        (cortes.has(item.onset) ||
          cortes.has(anterior.onset + anterior.nota[3])),
    );
    if (
      grupo.length > 0 &&
      (corteAqui || (tempo !== tempoAtual && !tercinaJunta))
    ) {
      fechar();
    }
    grupo.push(item);
    tempoAtual = tempo;
  }
  fechar();

  for (const g of grupos) {
    g.forEach((item, i) => {
      const nivel1 =
        i === 0 ? "begin" : i === g.length - 1 ? "end" : "continue";
      let xml = `<beam number="1">${nivel1}</beam>`;
      if (item.nota[4] === 4) {
        const ant = g[i - 1];
        const prox = g[i + 1];
        const ant16 = ant?.nota[4] === 4;
        const prox16 = prox?.nota[4] === 4;
        const nivel2 =
          ant16 && prox16
            ? "continue"
            : ant16
              ? "end"
              : prox16
                ? "begin"
                : prox
                  ? "forward hook"
                  : "backward hook";
        xml += `<beam number="2">${nivel2}</beam>`;
      }
      feixes.set(item.indice, xml);
    });
  }
  return feixes;
}

/** Colchete da tercina: início na primeira nota da sequência, fim na
 *  última (sequências de 2 = semínima+colcheia de tercina, etc.). */
function tercinasDaVoz(voz: NotaNaVoz[]): Map<number, string> {
  const marcas = new Map<number, string>();
  let sequencia: NotaNaVoz[] = [];
  const fechar = () => {
    const primeira = sequencia[0];
    const ultima = sequencia[sequencia.length - 1];
    if (primeira && ultima) {
      marcas.set(
        primeira.indice,
        (marcas.get(primeira.indice) ?? "") +
          '<tuplet type="start" number="1"/>',
      );
      marcas.set(
        ultima.indice,
        (marcas.get(ultima.indice) ?? "") +
          '<tuplet type="stop" number="1"/>',
      );
    }
    sequencia = [];
  };
  for (const item of voz) {
    if (item.nota[5] & 128 && !(item.nota[5] & 64)) {
      sequencia.push(item);
    } else {
      fechar();
    }
  }
  fechar();
  return marcas;
}

function pontosDaNota(nota: Nota): number {
  if (nota[5] & 128) return 0; // tercina: duração já é 2/3 do tipo
  const base = DUR_BASE[nota[4]] ?? 480;
  const razao = nota[3] / base;
  if (Math.abs(razao - 1.75) < 0.01) return 2;
  if (Math.abs(razao - 1.5) < 0.01) return 1;
  return 0;
}

interface ContextoNota {
  acidente: number | null;
  cortesia: boolean;
  feixe: string;
  tercina: string;
  respiro: number | null; // 1 maior, 0 menor
  arcoInicio: number | null; // número do arco de frase que abre aqui
  arcoFim: number | null; // número do arco de frase que fecha aqui
}

/** Número de cada arco de frase, por parte. Baixo e tenor dobrado
 *  moram na mesma pauta do violoncelo e os arcos dos dois se
 *  sobrepõem no tempo: com o mesmo `number="1"` o desenhador pareava
 *  o início de um com o fim do outro e o arco do baixo pegava na nota
 *  do tenor (hino 31, c.22 — pedido do Kauan, 2026-12-16). Cada arco
 *  aberto ganha um número livre (1–6), a pilha é por voz, e um fim
 *  órfão (ritornelo) ganha número livre para não fechar o arco da
 *  outra voz. Chave: `${compasso}:${índice na medida}`. */
function numerosDosArcos(
  hino: HinoNotas,
  parte: number,
): Map<string, { inicio: number | null; fim: number | null }> {
  const numeros = new Map<
    string,
    { inicio: number | null; fim: number | null }
  >();
  const abertos = new Set<number>();
  const pilhas: Record<number, number[]> = { 1: [], 2: [] };
  const livre = () => {
    for (let n = 1; n <= 6; n++) if (!abertos.has(n)) return n;
    return 1;
  };
  const total = hino.partes[parte]?.length ?? 0;
  for (let mi = 0; mi < total; mi++) {
    const { principal, segunda } = vozesDoCompasso(
      hino.partes[parte]?.[mi] ?? [],
    );
    const cronologico = [...principal, ...segunda].sort(
      (a, b) => a.onset - b.onset || a.voz - b.voz || a.indice - b.indice,
    );
    for (const item of cronologico) {
      const flags = item.nota[5];
      if (!(flags & (1024 | 2048))) continue;
      const registro = { inicio: null as number | null, fim: null as number | null };
      if (flags & 2048) {
        const numero = pilhas[item.voz]?.pop() ?? livre();
        abertos.delete(numero);
        registro.fim = numero;
      }
      if (flags & 1024) {
        const numero = livre();
        abertos.add(numero);
        pilhas[item.voz]?.push(numero);
        registro.inicio = numero;
      }
      numeros.set(`${mi}:${item.indice}`, registro);
    }
  }
  return numeros;
}

function notaXml(
  item: NotaNaVoz,
  parte: number,
  ctx: ContextoNota,
): string {
  const [grau, alt, oitava, dur, tipo, flags] = item.nota;
  const out: string[] = ["<note>"];
  if (flags & 64) out.push("<chord/>");
  if (grau < 0) {
    out.push("<rest/>");
  } else {
    out.push(`<pitch><step>${PASSOS[grau] ?? "C"}</step>`);
    if (alt !== 0) out.push(`<alter>${alt}</alter>`);
    out.push(`<octave>${oitava}</octave></pitch>`);
  }
  out.push(`<duration>${dur}</duration>`);
  if (flags & 4) out.push('<tie type="stop"/>');
  if (flags & 2) out.push('<tie type="start"/>');
  out.push(`<voice>${item.voz}</voice>`);
  out.push(`<type>${TIPOS[tipo] ?? "quarter"}</type>`);
  for (let i = 0; i < pontosDaNota(item.nota); i++) out.push("<dot/>");
  if (ctx.acidente !== null && grau >= 0) {
    const nome = ACIDENTE[ctx.acidente] ?? "natural";
    out.push(
      ctx.cortesia
        ? `<accidental cautionary="yes">${nome}</accidental>`
        : `<accidental>${nome}</accidental>`,
    );
  }
  if (flags & 128) {
    out.push(
      "<time-modification><actual-notes>3</actual-notes>" +
        "<normal-notes>2</normal-notes></time-modification>",
    );
  }
  // violoncelo como no impresso: baixo com haste para baixo, tenor
  // dobrado com haste para cima
  if (parte === 3 && !(flags & 64) && tipo !== 0 && grau >= 0) {
    out.push(`<stem>${item.voz === 2 ? "up" : "down"}</stem>`);
  }
  if (ctx.feixe) out.push(ctx.feixe);
  const notacoes: string[] = [];
  if (flags & 4) notacoes.push('<tied type="stop"/>');
  if (flags & 2) notacoes.push('<tied type="start"/>');
  if (flags & 1024)
    notacoes.push(`<slur type="start" number="${ctx.arcoInicio ?? 1}"/>`);
  if (flags & 2048)
    notacoes.push(`<slur type="stop" number="${ctx.arcoFim ?? 1}"/>`);
  if (ctx.tercina) notacoes.push(ctx.tercina);
  if (flags & 8) notacoes.push("<fermata/>");
  const articulacoes: string[] = [];
  // sinal de arcada sempre acima da haste/cabeça da nota, nunca
  // abaixo da pauta nem no meio dela (pedido do Kauan, 2026-12-16):
  // sem placement o desenhador punha o sinal do lado da cabeça
  // conforme a direção da haste
  if (flags & 256) articulacoes.push('<down-bow placement="above"/>');
  if (flags & 512) articulacoes.push('<up-bow placement="above"/>');
  if (ctx.respiro !== null) {
    // vírgula maior/menor do impresso: tamanho distinto quando o
    // desenhador respeita o font-size
    articulacoes.push(
      `<breath-mark font-size="${ctx.respiro ? "150%" : "105%"}">comma</breath-mark>`,
    );
  }
  if (articulacoes.length) {
    notacoes.push(
      `<articulations>${articulacoes.join("")}</articulations>`,
    );
  }
  if (notacoes.length) {
    out.push(`<notations>${notacoes.join("")}</notations>`);
  }
  out.push("</note>");
  return out.join("");
}

/** Fim de cada bloco de casa -> número da casa (para fechar o
 *  colchete da volta; o Verovio só importa a volta com número e
 *  texto no elemento ending). */
function finsDeCasa(hino: HinoNotas): Map<number, string> {
  const total = hino.partes[0]?.length ?? 0;
  const fins = new Map<number, string>();
  for (let i = 0; i < total; i++) {
    const casa = hino.barras[i]?.casa;
    if (!casa) continue;
    let fim = i;
    for (let j = i; j < total; j++) {
      fim = j;
      if (hino.barras[j]?.repFim || hino.barras[j]?.fim) break;
      if (j > i && hino.barras[j]?.casa) {
        fim = j - 1;
        break;
      }
    }
    fins.set(fim, casa);
  }
  return fins;
}

export interface DinamicaAutomatica {
  inicial: string;
  climax: string | null;
}

interface SinalDinamica {
  compasso: number;
  tick: number;
  xml: string;
}

/** Camada "Dinâmica automática", mesma regra da coleção da
 *  Transcrição: marca de abertura, marca de clímax na frase do meio
 *  com o pico mais alto do soprano (empate: a última), abertura de
 *  novo na última frase; regulador < até o clímax e > até o retorno.
 *  Frases pelas vírgulas maiores do impresso (respiros maior=1); sem
 *  elas, menores; sem vírgula, blocos de 4 compassos. Desenha só na
 *  última pauta, abaixo, como lá. */
function sinaisDinamicaAutomatica(
  hino: HinoNotas,
  dinamica: DinamicaAutomatica,
): SinalDinamica[] {
  const total = hino.partes[0]?.length ?? 0;
  if (total === 0) return [];
  const inicio: number[] = [];
  let acumulado = 0;
  for (let mi = 0; mi < total; mi++) {
    inicio.push(acumulado);
    acumulado += duracaoDoCompasso(hino, mi) || 1920;
  }
  const totalTicks = acumulado;
  const fronteiras = (maior: number) =>
    [
      ...new Set(
        hino.respiros
          .filter(([, , m]) => m === maior)
          .map(([comp, tick]) => (inicio[comp] ?? 0) + tick),
      ),
    ]
      .filter((f) => f > 0 && f < totalTicks)
      .sort((a, b) => a - b);
  let inicios = [0, ...fronteiras(1)];
  if (inicios.length < 2) inicios = [0, ...fronteiras(0)];
  if (inicios.length < 2) {
    inicios = [0];
    for (let mi = 4; mi < total; mi += 4) inicios.push(inicio[mi] ?? 0);
    if (inicios.length < 2 && total >= 2) {
      inicios.push(inicio[Math.floor(total / 2)] ?? 0);
    }
  }
  const SEMITONS = [0, 2, 4, 5, 7, 9, 11];
  const soprano: { onset: number; midi: number }[] = [];
  for (let mi = 0; mi < total; mi++) {
    let onset = inicio[mi] ?? 0;
    for (const nota of hino.partes[0]?.[mi] ?? []) {
      const [grau, alt, oitava, dur, , flags] = nota;
      if (grau >= 0) {
        soprano.push({
          onset,
          midi: 12 * (oitava + 1) + (SEMITONS[grau] ?? 0) + alt,
        });
      }
      if (!(flags & 64)) onset += dur;
    }
  }
  const frases = inicios.map((ini, i) => {
    const fim = inicios[i + 1] ?? totalTicks;
    return {
      inicio: ini,
      pico: Math.max(
        -1,
        ...soprano
          .filter((n) => n.onset >= ini && n.onset < fim)
          .map((n) => n.midi),
      ),
    };
  });
  const pontos: { valor: string; posicao: number }[] = [
    { valor: dinamica.inicial, posicao: 0 },
  ];
  let posClimax: number | null = null;
  let posRetorno: number | null = null;
  if (dinamica.climax) {
    if (frases.length >= 3) {
      const meio = frases.slice(1, -1);
      const melhor = Math.max(...meio.map((f) => f.pico));
      posClimax =
        [...meio].reverse().find((f) => f.pico === melhor)?.inicio ??
        null;
      posRetorno = frases[frases.length - 1]?.inicio ?? null;
    } else if (frases.length === 2) {
      posClimax = frases[1]?.inicio ?? null;
    } else {
      const mi = Math.min(
        total - 1,
        Math.max(1, Math.floor((total * 2) / 3)),
      );
      posClimax = inicio[mi] ?? null;
    }
    if (posClimax !== null && posClimax > 0) {
      pontos.push({ valor: dinamica.climax, posicao: posClimax });
    } else {
      posClimax = null;
    }
    if (
      posClimax !== null &&
      posRetorno !== null &&
      posRetorno > posClimax
    ) {
      pontos.push({ valor: dinamica.inicial, posicao: posRetorno });
    } else {
      posRetorno = null;
    }
  }
  const localizar = (posicao: number) => {
    let mi = 0;
    for (let i = 0; i < total; i++) {
      if ((inicio[i] ?? 0) <= posicao) mi = i;
    }
    return { compasso: mi, tick: posicao - (inicio[mi] ?? 0) };
  };
  const sinais: SinalDinamica[] = pontos.map((ponto) => ({
    ...localizar(ponto.posicao),
    xml:
      '<direction placement="below"><direction-type>' +
      `<dynamics><${ponto.valor}/></dynamics></direction-type>` +
      `<offset>${localizar(ponto.posicao).tick}</offset></direction>`,
  }));
  const regulador = (
    tipo: "crescendo" | "diminuendo",
    de: number,
    ate: number,
    numero: number,
  ) => {
    sinais.push({
      ...localizar(de),
      xml:
        '<direction placement="below"><direction-type>' +
        `<wedge type="${tipo}" number="${numero}"/></direction-type>` +
        `<offset>${localizar(de).tick}</offset></direction>`,
    });
    sinais.push({
      ...localizar(ate),
      xml:
        '<direction placement="below"><direction-type>' +
        `<wedge type="stop" number="${numero}"/></direction-type>` +
        `<offset>${localizar(ate).tick}</offset></direction>`,
    });
  };
  if (posClimax !== null) {
    regulador("crescendo", 0, posClimax, 1);
    if (posRetorno !== null) {
      regulador("diminuendo", posClimax, posRetorno, 2);
    }
  }
  return sinais;
}

function compassoXml(
  hino: HinoNotas,
  parte: number,
  mi: number,
  posicaoCompasso: number,
  finsCasa: Map<number, string>,
  arcos: Map<string, { inicio: number | null; fim: number | null }>,
  sinaisDinamica: SinalDinamica[],
): string {
  const medida = hino.partes[parte]?.[mi] ?? [];
  const barra = hino.barras[mi] ?? {};
  const out: string[] = [`<measure number="${mi + 1}">`];
  const definicao = PARTES[parte] ?? PARTES[0];
  if (mi === 0) {
    out.push(
      "<attributes><divisions>480</divisions>" +
        `<key><fifths>${hino.fifths}</fifths></key>` +
        `<time><beats>${hino.formula[0]}</beats>` +
        `<beat-type>${hino.formula[1]}</beat-type></time>` +
        `<clef><sign>${definicao.clave}</sign>` +
        `<line>${definicao.linha}</line></clef></attributes>`,
    );
  } else if (barra.formula) {
    out.push(
      "<attributes><time>" +
        `<beats>${barra.formula[0]}</beats>` +
        `<beat-type>${barra.formula[1]}</beat-type></time></attributes>`,
    );
  }
  if (barra.repIni || barra.casa) {
    out.push('<barline location="left">');
    if (barra.repIni) {
      out.push(
        "<bar-style>heavy-light</bar-style>" +
          '<repeat direction="forward"/>',
      );
    }
    if (barra.casa) {
      out.push(
        `<ending number="${esc(barra.casa)}" type="start">${esc(barra.casa)}.</ending>`,
      );
    }
    out.push("</barline>");
  }
  // rótulos impressos (andamento, "Coro", "Final", asterisco) só na
  // pauta superior, no ponto do compasso em que estão no Cordas
  if (parte === 0) {
    for (const [comp, tick, texto] of hino.rotulos ?? []) {
      if (comp !== mi) continue;
      const negrito = texto === "Coro" || texto === "Final" || texto === "*";
      out.push(
        '<direction placement="above"><direction-type>' +
          `<words${negrito ? ' font-weight="bold"' : ""}>${esc(texto)}</words>` +
          `</direction-type><offset>${tick}</offset></direction>`,
      );
    }
    if (mi === 0 && hino.din) {
      const conhecida = ["ppp", "pp", "p", "mp", "mf", "f", "ff", "fff"];
      out.push(
        '<direction placement="below"><direction-type>' +
          (conhecida.includes(hino.din)
            ? `<dynamics><${hino.din}/></dynamics>`
            : `<words>${esc(hino.din)}</words>`) +
          "</direction-type><offset>0</offset></direction>",
      );
    }
  }

  // dinâmica automática só na última pauta, abaixo (como na
  // Transcrição: uma cópia desenhada, na pauta do violoncelo)
  if (parte === 3) {
    for (const sinal of sinaisDinamica) {
      if (sinal.compasso === mi) out.push(sinal.xml);
    }
  }

  const { principal, segunda } = vozesDoCompasso(medida);
  const formula = formulaDoCompasso(hino, mi);
  const { tickPorTempo } = temposDoCompasso(formula);
  // pontos onde o feixe não atravessa: vírgula de respiração e
  // início/fim de nota com fermata em qualquer pauta (o conjunto
  // espera junto, então nenhuma voz liga colcheias por cima)
  const cortes = new Set<number>();
  for (const [comp, tick] of hino.respiros) {
    if (comp === mi) cortes.add(tick);
  }
  for (let p = 0; p < 4; p++) {
    let onset = 0;
    for (const nota of hino.partes[p]?.[mi] ?? []) {
      if (nota[5] & (64 | 8192)) continue;
      if (nota[5] & 8) {
        cortes.add(onset);
        cortes.add(onset + nota[3]);
      }
      onset += nota[3];
    }
  }
  const feixes = new Map<number, string>([
    ...feixesDaVoz(
      principal.filter((i) => !(i.nota[5] & 64)),
      posicaoCompasso,
      tickPorTempo,
      cortes,
    ),
    ...feixesDaVoz(
      segunda.filter((i) => !(i.nota[5] & 64)),
      posicaoCompasso,
      tickPorTempo,
      cortes,
    ),
  ]);
  const tercinas = new Map<number, string>([
    ...tercinasDaVoz(principal),
    ...tercinasDaVoz(segunda),
  ]);

  // acidentes: estado da pauta no compasso, em ordem cronológica das
  // duas vozes (a armadura é o ponto de partida; cortesia marcada)
  const acidentes = new Map<number, { alt: number; cortesia: boolean }>();
  const vigentes = new Map<string, number>();
  const arm = armadura(hino.fifths);
  const cronologico = [...principal, ...segunda].sort(
    (a, b) => a.onset - b.onset || a.voz - b.voz || a.indice - b.indice,
  );
  for (const item of cronologico) {
    const [grau, alt, oitava, , , flags] = item.nota;
    if (grau < 0) continue;
    const chave = `${grau}-${oitava}`;
    const vigente = vigentes.get(chave) ?? arm.get(grau) ?? 0;
    if (alt !== vigente || flags & 4096) {
      acidentes.set(item.indice, {
        alt,
        cortesia: Boolean(flags & 4096) && alt === vigente,
      });
    }
    vigentes.set(chave, alt);
  }

  // vírgulas de respiração: na nota da voz principal que termina no
  // ponto revisado (se a voz atravessa o ponto com nota longa, na nota
  // que o atravessa) — nas 4 pautas, como no impresso
  const respiros = new Map<number, number>();
  for (const [comp, tick, maior] of hino.respiros) {
    if (comp !== mi) continue;
    const candidatas = principal.filter((i) => !(i.nota[5] & 64));
    const alvo =
      candidatas.find((i) => i.onset + i.nota[3] === tick) ??
      candidatas.find((i) => i.onset < tick && tick < i.onset + i.nota[3]) ??
      [...candidatas].reverse().find((i) => i.onset + i.nota[3] <= tick);
    if (alvo) respiros.set(alvo.indice, maior);
  }

  const contexto = (item: NotaNaVoz): ContextoNota => ({
    acidente: acidentes.get(item.indice)?.alt ?? null,
    cortesia: acidentes.get(item.indice)?.cortesia ?? false,
    feixe: feixes.get(item.indice) ?? "",
    tercina: tercinas.get(item.indice) ?? "",
    respiro: respiros.get(item.indice) ?? null,
    arcoInicio: arcos.get(`${mi}:${item.indice}`)?.inicio ?? null,
    arcoFim: arcos.get(`${mi}:${item.indice}`)?.fim ?? null,
  });

  for (const item of principal) out.push(notaXml(item, parte, contexto(item)));
  if (segunda.length) {
    const totalPrincipal = principal
      .filter((i) => !(i.nota[5] & 64))
      .reduce((s, i) => s + i.nota[3], 0);
    out.push(`<backup><duration>${totalPrincipal}</duration></backup>`);
    for (const item of segunda) out.push(notaXml(item, parte, contexto(item)));
  }

  const fechaCasa = finsCasa.get(mi);
  if (barra.dupla || barra.fim || barra.repFim || fechaCasa) {
    out.push('<barline location="right">');
    if (barra.fim || barra.repFim) {
      out.push("<bar-style>light-heavy</bar-style>");
    } else if (barra.dupla) {
      out.push("<bar-style>light-light</bar-style>");
    }
    if (fechaCasa) {
      out.push(`<ending number="${esc(fechaCasa)}" type="stop"/>`);
    }
    if (barra.repFim) {
      out.push(`<repeat direction="backward" times="${barra.repFim}"/>`);
    }
    out.push("</barline>");
  }
  out.push("</measure>");
  return out.join("");
}

export function gerarMusicXml(
  hino: HinoNotas,
  dinamicaAutomatica?: DinamicaAutomatica | null,
): string {
  const sinaisDinamica = dinamicaAutomatica
    ? sinaisDinamicaAutomatica(hino, dinamicaAutomatica)
    : [];
  const posicoes = posicoesDosCompassos(hino);
  const finsCasa = finsDeCasa(hino);
  const lista = PARTES.map(
    (p) =>
      `<score-part id="${p.id}"><part-name>${esc(p.nome)}</part-name></score-part>`,
  ).join("");
  const partes = PARTES.map((definicao, parte) => {
    const total = hino.partes[parte]?.length ?? 0;
    const arcos = numerosDosArcos(hino, parte);
    let compassos = "";
    for (let mi = 0; mi < total; mi++) {
      compassos += compassoXml(
        hino,
        parte,
        mi,
        posicoes[mi] ?? 0,
        finsCasa,
        arcos,
        sinaisDinamica,
      );
    }
    return `<part id="${definicao.id}">${compassos}</part>`;
  }).join("");
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<score-partwise version="3.1">' +
    `<part-list>${lista}</part-list>${partes}</score-partwise>`
  );
}
