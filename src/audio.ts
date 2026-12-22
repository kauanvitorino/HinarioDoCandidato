// Motor de áudio: cordas sintetizadas, clique de metrônomo e a sequência de
// reprodução do hino (ritornelos/casas respeitados, fermata = valor + 3 tempos).
import {
duracaoDoCompasso,
formulaDoCompasso,
freqDoMidi,
midiDaNota,
posicoesDosCompassos,
temposDoCompasso,
ticksDaFormula,
type HinoNotas,
} from "./dados";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

export function audioCtx(): AudioContext {
  if (!ctx) {
    // Safari antigo só expõe o prefixado webkitAudioContext
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AC) throw new Error("Web Audio não suportado neste navegador.");
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 4;
    comp.attack.value = 0.01;
    comp.release.value = 0.18;
    comp.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(comp);
  }
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

function destino(): GainNode {
  audioCtx();
  if (!master) throw new Error("áudio não iniciado");
  return master;
}

// Canal de ganho por parte (0-3): mutar/destacar uma voz mexe no
// canal na hora, inclusive nas notas já agendadas — tirar uma voz
// tira ela do som de verdade, sem esperar o próximo compasso.
const canais: (GainNode | undefined)[] = [];
function canalDaParte(parte: number): GainNode {
  const ac = audioCtx();
  let canal = canais[parte];
  if (!canal) {
    canal = ac.createGain();
    canal.connect(destino());
    canais[parte] = canal;
  }
  return canal;
}
export function definirGanhosCanais(ganhos: number[]): void {
  const ac = audioCtx();
  ganhos.forEach((valor, parte) => {
    const canal = canalDaParte(parte);
    canal.gain.cancelScheduledValues(ac.currentTime);
    canal.gain.setTargetAtTime(valor, ac.currentTime, 0.015);
  });
}

interface VozAtiva {
  ganho: GainNode;
  oscs: OscillatorNode[];
  quando: number; // início agendado (pode ainda não ter soado)
}
const vozesAtivas = new Set<VozAtiva>();

/** Silencia de imediato as notas soando/agendadas (parar ou pular de
 *  compasso não deixa a nota anterior ringing por cima da nova). Nota
 *  ainda agendada para o futuro é cancelada antes de soar — sem isso,
 *  o envelope cancelado deixava o ganho cheio e ela entrava num
 *  estalo por cima do trecho novo. */
export function silenciarNotas(): void {
  if (vozesAtivas.size === 0) return;
  const ac = audioCtx();
  const t = ac.currentTime;
  for (const voz of vozesAtivas) {
    try {
      voz.ganho.gain.cancelScheduledValues(t);
      if (voz.quando > t) {
        voz.ganho.gain.setValueAtTime(0, t);
        for (const osc of voz.oscs) osc.stop(t);
      } else {
        voz.ganho.gain.setValueAtTime(voz.ganho.gain.value, t);
        voz.ganho.gain.linearRampToValueAtTime(0, t + 0.06);
        for (const osc of voz.oscs) osc.stop(t + 0.09);
      }
    } catch {
      // oscilador já parado
    }
  }
  vozesAtivas.clear();
}

/** Nota de corda sintetizada (aproximação: serra dupla + filtro + vibrato).
 *  Com fadeOut > 0 (nota que antecede uma respiração), o som desvanece
 *  nos últimos `fadeOut` segundos em vez de sustentar cheio até o corte:
 *  a frase "solta" a nota e o silêncio do respiro entra limpo. */
export function tocarNota(
  freq: number,
  quando: number,
  duracao: number,
  volume: number,
  fadeOut = 0,
  parte?: number,
): void {
  const ac = audioCtx();
  const out = parte !== undefined ? canalDaParte(parte) : destino();
  const ganho = ac.createGain();
  const filtro = ac.createBiquadFilter();
  filtro.type = "lowpass";
  filtro.frequency.value = Math.min(2600, 900 + freq * 2.2);
  filtro.Q.value = 0.4;
  ganho.connect(filtro).connect(out);
  const ataque = Math.min(0.09, duracao * 0.3);
  const fim = quando + duracao;
  ganho.gain.setValueAtTime(0, quando);
  ganho.gain.linearRampToValueAtTime(volume, quando + ataque);
  if (fadeOut > 0.03) {
    const inicioFade = Math.max(quando + ataque, fim - fadeOut);
    ganho.gain.setValueAtTime(volume, inicioFade);
    // decaimento exponencial: cai rápido no começo e some suave no fim,
    // como o arco aliviando antes de respirar
    ganho.gain.exponentialRampToValueAtTime(volume * 0.02, fim);
    ganho.gain.linearRampToValueAtTime(0, fim + 0.03);
  } else {
    ganho.gain.setValueAtTime(volume, Math.max(quando + ataque, fim - 0.09));
    ganho.gain.linearRampToValueAtTime(0, fim + 0.05);
  }

  const vibrato = ac.createOscillator();
  vibrato.frequency.value = 5.4;
  const vibGanho = ac.createGain();
  vibGanho.gain.setValueAtTime(0, quando);
  vibGanho.gain.linearRampToValueAtTime(
    freq * 0.004,
    quando + Math.min(0.5, duracao),
  );
  vibrato.connect(vibGanho);
  const oscs: OscillatorNode[] = [vibrato];
  for (const detune of [-4, 4]) {
    const osc = ac.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = freq;
    osc.detune.value = detune;
    vibGanho.connect(osc.frequency);
    osc.connect(ganho);
    osc.start(quando);
    osc.stop(fim + 0.1);
    oscs.push(osc);
  }
  vibrato.start(quando);
  vibrato.stop(fim + 0.1);
  const voz: VozAtiva = { ganho, oscs, quando };
  vozesAtivas.add(voz);
  const ultimo = oscs[oscs.length - 1];
  if (ultimo) ultimo.onended = () => vozesAtivas.delete(voz);
}

export function clique(quando: number, acento: boolean, volume = 0.16): void {
  const ac = audioCtx();
  const osc = ac.createOscillator();
  osc.type = "sine";
  osc.frequency.value = acento ? 1760 : 1175;
  const ganho = ac.createGain();
  ganho.gain.setValueAtTime(volume, quando);
  ganho.gain.exponentialRampToValueAtTime(0.001, quando + 0.055);
  // Direto na saída, sem passar pelo compressor das vozes: clique alto
  // no compressor "empurrava" as vozes para baixo a cada tempo, e na
  // pausa do soprano as outras vozes sumiam atrás do metrônomo.
  osc.connect(ganho).connect(ac.destination);
  osc.start(quando);
  osc.stop(quando + 0.07);
  // registrado para o parar/pular de compasso cancelar clique agendado
  const voz: VozAtiva = { ganho, oscs: [osc], quando };
  vozesAtivas.add(voz);
  osc.onended = () => vozesAtivas.delete(voz);
}

/** Tom de referência sustentado (afinador). Retorna função para parar. */
export function tomReferencia(freq: number): () => void {
  const ac = audioCtx();
  const ganho = ac.createGain();
  ganho.gain.setValueAtTime(0, ac.currentTime);
  ganho.gain.linearRampToValueAtTime(0.22, ac.currentTime + 0.08);
  ganho.connect(destino());
  const oscs: OscillatorNode[] = [];
  for (const [mult, vol] of [
    [1, 1],
    [2, 0.35],
    [3, 0.12],
  ] as const) {
    const osc = ac.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq * mult;
    const g = ac.createGain();
    g.gain.value = vol;
    osc.connect(g).connect(ganho);
    osc.start();
    oscs.push(osc);
  }
  return () => {
    const t = ac.currentTime;
    ganho.gain.cancelScheduledValues(t);
    ganho.gain.setValueAtTime(ganho.gain.value, t);
    ganho.gain.linearRampToValueAtTime(0, t + 0.12);
    for (const o of oscs) o.stop(t + 0.15);
  };
}

// ---------------------------------------------------------------------------
// Sequência de reprodução
// ---------------------------------------------------------------------------

export interface EventoNota {
  parte: number;
  midi: number;
  inicioTick: number; // na linha do tempo esticada (com fermatas)
  durTick: number;
  compasso: number; // índice do compasso no hino
  ocorrencia: number; // índice na sequência tocada
  fadeOutTick?: number; // desvanecer no fim (nota antes de respiração)
}
export interface EventoClique {
  tick: number;
  acento: boolean;
  ocorrencia: number;
  tempoNoCompasso: number;
}
/** Ponto de progresso: início de cada ocorrência e cada clique. Um
 *  fragmento entre tempos (ex. colcheia no contratempo) pode não ter
 *  clique próprio, mas o destaque tem que entrar nele na hora certa. */
export interface EventoProgresso {
  tick: number;
  ocorrencia: number;
  tempoNoCompasso: number;
  tempos: number;
}
export interface Sequencia {
  notas: EventoNota[];
  cliques: EventoClique[];
  progresso: EventoProgresso[];
  /** Contagem de entrada na grade certa: se o trecho começa em
   *  anacruse/fragmento, conta só os tempos que faltam para a entrada
   *  cair no tempo dela; se começa no tempo 1, conta o compasso cheio. */
  contagem: {
    ticks: number;
    cliques: { tick: number; acento: boolean }[]; // tick < 0, antes da música
  };
  /** ocorrências: compasso tocado, na ordem */
  ordem: number[];
  /** tick inicial de cada ocorrência */
  inicioOcorrencia: number[];
  totalTick: number;
  temposPorOcorrencia: number[];
}

/** Expande ritornelos e casas: lista de compassos na ordem tocada. */
export function expandirCompassos(hino: HinoNotas): number[] {
  const total = hino.partes[0]?.length ?? 0;
  const barras = hino.barras;
  // Blocos de casa: início (casa) -> fim (compasso do repFim ou último da casa)
  const casaDe = new Map<number, { numeros: number[]; fim: number }>();
  for (let i = 0; i < total; i++) {
    const casa = barras[i]?.casa;
    if (!casa) continue;
    let fim = i;
    for (let j = i; j < total; j++) {
      fim = j;
      if (barras[j]?.repFim || barras[j]?.fim) break;
      if (j > i && barras[j]?.casa) {
        fim = j - 1;
        break;
      }
    }
    casaDe.set(i, {
      numeros: casa.split(",").map((s) => Number(s.trim())),
      fim,
    });
  }

  const ordem: number[] = [];
  let inicioRep = 0;
  let passagem = 1;
  let i = 0;
  let guarda = 0;
  while (i < total && guarda++ < total * 8) {
    const bloco = casaDe.get(i);
    if (bloco && !bloco.numeros.includes(passagem)) {
      // pula esta casa; se ela tinha o repFim, a passagem já foi contada
      i = bloco.fim + 1;
      continue;
    }
    ordem.push(i);
    const repFim = barras[i]?.repFim;
    if (repFim) {
      if (passagem < repFim) {
        passagem++;
        i = inicioRep;
        continue;
      }
      passagem = 1;
      inicioRep = i + 1;
    }
    if (barras[i + 1]?.repIni) {
      inicioRep = i + 1;
      passagem = 1;
    }
    i++;
  }
  return ordem;
}

const FERMATA_EXTRA = 3 * 480; // valor + 3 tempos (regra do usuário)
// Vírgula de respiração: pausinha de verdade entre as frases, com o
// conjunto esperando (metrônomo também). O ponto e o tamanho (menor/
// maior) vêm de `respiros`, revisados contra o Cordas impresso: a frase
// acaba na nota longa, respira, e só então pega a nota de entrada.
// Tempos em ms, convertidos para ticks pelo andamento em que a
// sequência é montada. (Metade do tamanho original, a pedido do
// usuário: menor 100 ms, maior o dobro.)
const RESPIRO_PEQUENO_MS = 100;
const RESPIRO_GRANDE_MS = 200;
// Fade-out das notas que antecedem a respiração: o som desvanece nos
// últimos ~300 ms (no máximo 60% da nota) até o silêncio do respiro.
const FADE_RESPIRO_MS = 300;

export function montarSequencia(
  hino: HinoNotas,
  deCompasso = 0,
  ateCompasso = Number.POSITIVE_INFINITY,
  bpm = 72,
): Sequencia {
  const ordemCompleta = expandirCompassos(hino);
  const ordem = ordemCompleta.filter(
    (c) => c >= deCompasso && c <= ateCompasso,
  );
  const segPorTick = 60 / bpm / 480;
  const respiroPequeno = RESPIRO_PEQUENO_MS / 1000 / segPorTick;
  const respiroGrande = RESPIRO_GRANDE_MS / 1000 / segPorTick;
  const notas: EventoNota[] = [];
  const cliques: EventoClique[] = [];
  const progresso: EventoProgresso[] = [];
  const inicioOcorrencia: number[] = [];
  const temposPorOcorrencia: number[] = [];
  const posicoes = posicoesDosCompassos(hino);
  let tick = 0;
  // Posição métrica da ocorrência na ordem tocada. A divisão escrita é
  // a do impresso/base, com fragmentos de frase fechando incompletos
  // (hino 82, c.21 e c.22 com 1 tempo cada em 2/4): a contagem anda na
  // grade contínua — c.21 tempo 1, c.22 tempo 2 — sem reiniciar o
  // acento a cada fragmento. Ao voltar pelo ritornelo, vale a posição
  // escrita do destino.
  let posAtual = 0;
  let compassoAnterior = -1;
  let contagem: Sequencia["contagem"] = { ticks: 0, cliques: [] };
  // última nota soando por parte+voz+altura, para ligadura atravessar
  // o compasso sem reatacar. A voz entra na chave: no violoncelo o
  // baixo (voz 1) e o tenor dobrado (voz 2, flag 8192) dividem a
  // pauta, e a ligadura de um não pode estender a nota do outro
  // (pedido do Kauan, 2026-12-16, hino 31 c.22)
  const ligaveis = new Map<string, EventoNota>();

  ordem.forEach((compasso, ocorrencia) => {
    const formula = formulaDoCompasso(hino, compasso);
    const { tempos, tickPorTempo } = temposDoCompasso(formula);
    const cheio = ticksDaFormula(formula);
    temposPorOcorrencia.push(tempos);
    inicioOcorrencia.push(tick);

    // Cada voz anda pelo próprio relógio dentro do compasso: pausa numa
    // voz não segura as outras (e vice-versa). A duração do compasso é
    // a maior entre as partes.
    const durCompasso = duracaoDoCompasso(hino, compasso);

    if (ocorrencia === 0 || compasso < compassoAnterior) {
      posAtual = posicoes[compasso] ?? 0;
    }
    posAtual %= cheio;
    if (durCompasso === cheio && posAtual !== 0) posAtual = 0;
    const pos = posAtual;

    if (ocorrencia === 0) {
      // Contagem de entrada: tempos que precedem a posição de entrada
      // dentro do compasso métrico (anacruse entra no tempo dela).
      if (pos === 0) {
        contagem = {
          ticks: cheio,
          cliques: Array.from({ length: tempos }, (_, t) => ({
            tick: -cheio + t * tickPorTempo,
            acento: t === 0,
          })),
        };
      } else {
        const cliquesContagem: { tick: number; acento: boolean }[] = [];
        for (let b = 0; b < pos; b += tickPorTempo) {
          cliquesContagem.push({ tick: -(pos - b), acento: b === 0 });
        }
        contagem = { ticks: pos, cliques: cliquesContagem };
      }
    }
    progresso.push({
      tick,
      ocorrencia,
      tempoNoCompasso: Math.floor(pos / tickPorTempo) % tempos,
      tempos,
    });
    const fermatas = new Set<number>();
    for (let p = 0; p < 4; p++) {
      let onset = 0;
      for (const nota of hino.partes[p]?.[compasso] ?? []) {
        if (nota[5] & 8) fermatas.add(onset);
        if (!(nota[5] & (64 | 8192))) onset += nota[3];
      }
    }
    // pontos de respiração revisados deste compasso (tick -> pausa):
    // a pausa entra depois da nota final da frase e antes da entrada
    // seguinte, mesmo quando a entrada é a colcheia do compasso vizinho
    const respiros = new Map<number, number>();
    for (const [comp, ponto, maior] of hino.respiros) {
      if (comp !== compasso) continue;
      const ehUltimo =
        ocorrencia === ordem.length - 1 && ponto >= durCompasso;
      if (ehUltimo) continue;
      const tamanho = maior ? respiroGrande : respiroPequeno;
      respiros.set(ponto, Math.max(respiros.get(ponto) ?? 0, tamanho));
    }
    // deslocamento acumulado até um onset: fermatas anteriores esticam
    // a nota; respiro insere silêncio antes de quem começa no ponto
    const estica = (onset: number) =>
      [...fermatas].filter((f) => f < onset).length * FERMATA_EXTRA +
      [...respiros.entries()]
        .filter(([ponto]) => ponto <= onset)
        .reduce((s, [, t]) => s + t, 0);
    const respiroTotal = [...respiros.values()].reduce((s, t) => s + t, 0);

    // Cliques nos tempos da grade contínua que caem dentro deste
    // compasso escrito: fragmento que começa no tempo 2 clica o tempo
    // 2, sem acento; fragmento entre tempos pode não ter clique.
    const primeiroTempo =
      (tickPorTempo - (pos % tickPorTempo)) % tickPorTempo;
    for (
      let onset = primeiroTempo;
      onset < durCompasso && pos + onset < cheio;
      onset += tickPorTempo
    ) {
      const tempo = Math.floor((pos + onset) / tickPorTempo) % tempos;
      const tickClique = tick + onset + estica(onset);
      cliques.push({
        tick: tickClique,
        acento: tempo === 0,
        ocorrencia,
        tempoNoCompasso: tempo,
      });
      progresso.push({
        tick: tickClique,
        ocorrencia,
        tempoNoCompasso: tempo,
        tempos,
      });
    }

    for (let p = 0; p < 4; p++) {
      let onset = 0;
      let onsetAnterior = 0;
      for (const nota of hino.partes[p]?.[compasso] ?? []) {
        const ehAcorde = Boolean(nota[5] & (64 | 8192));
        // segunda voz (flag 64) pode atacar depois da nota principal:
        // o deslocamento em ticks diz quanto (tenor dobrado no
        // violoncelo do hino 82, revisado pelo Cordas impresso)
        const inicio = ehAcorde ? onsetAnterior + (nota[6] ?? 0) : onset;
        if (!(nota[5] & 1)) {
          const extra = nota[5] & 8 ? FERMATA_EXTRA : 0;
          const midi = midiDaNota(nota);
          const chave = `${p}-${nota[5] & 8192 ? 2 : 1}-${midi}`;
          const ligada = nota[5] & 4 ? ligaveis.get(chave) : undefined;
          let evAlvo: EventoNota;
          if (ligada) {
            ligada.durTick += nota[3] + extra;
            evAlvo = ligada;
          } else {
            evAlvo = {
              parte: p,
              midi,
              inicioTick: tick + inicio + estica(inicio),
              durTick: nota[3] + extra,
              compasso,
              ocorrencia,
            };
            notas.push(evAlvo);
            ligaveis.set(chave, evAlvo);
          }
          // nota que termina onde há respiração (em qualquer voz):
          // desvanece no fim em vez de cortar cheia
          if (respiros.has(inicio + nota[3])) {
            evAlvo.fadeOutTick = Math.min(
              FADE_RESPIRO_MS / 1000 / segPorTick,
              evAlvo.durTick * 0.6,
            );
          }
        }
        if (!ehAcorde) {
          onsetAnterior = onset;
          onset += nota[3];
        }
      }
    }
    tick += durCompasso + fermatas.size * FERMATA_EXTRA + respiroTotal;
    // Próxima posição na grade: fragmento complementar continua a
    // contagem; barra dupla (seção nova) e compasso que excede a
    // fórmula ressincronizam pela posição escrita do seguinte.
    const proximo = ordem[ocorrencia + 1];
    if (durCompasso > cheio || hino.barras[compasso]?.dupla) {
      posAtual =
        proximo !== undefined ? (posicoes[proximo] ?? 0) : 0;
    } else {
      posAtual = (pos + durCompasso) % cheio;
    }
    compassoAnterior = compasso;
  });

  // O agendador anda em ordem de tempo: sem ordenar, as notas de uma voz
  // ficariam atrás das da voz anterior e soariam atrasadas/em bloco —
  // era isso que fazia a pausa de uma voz segurar as outras.
  notas.sort((a, b) => a.inicioTick - b.inicioTick || a.parte - b.parte);
  cliques.sort((a, b) => a.tick - b.tick);
  progresso.sort((a, b) => a.tick - b.tick || a.ocorrencia - b.ocorrencia);

  return {
    notas,
    cliques,
    progresso,
    contagem,
    ordem,
    inicioOcorrencia,
    totalTick: tick,
    temposPorOcorrencia,
  };
}

// ---------------------------------------------------------------------------
// Reprodutor com agendamento antecipado
// ---------------------------------------------------------------------------

export interface OpcoesPlayer {
  bpm: number; // semínimas por minuto
  vozDestaque: number; // 0-3, ou -1 = todas iguais
  vozesAtivas?: boolean[]; // parte mutada não soa (nem agenda)
  metronomo: boolean;
  contagem: boolean;
  loop: boolean;
  laRef: number;
  onProgresso: (
    ocorrencia: number,
    tempoNoCompasso: number,
    tempos: number,
  ) => void;
  onFim: () => void;
}

export class Reprodutor {
  private timer: number | null = null;
  private raf: number | null = null;
  private seq: Sequencia | null = null;
  private op: OpcoesPlayer | null = null;
  private inicioAudio = 0;
  private proximaNota = 0;
  private proximoClique = 0;
  private contagemTicks = 0;
  tocando = false;
  ocorrenciaAtual = -1;
  private tempoAtual = -1;

  private ganhosCanais(): number[] {
    const ativas = this.op?.vozesAtivas ?? [true, true, true, true];
    const destaque = this.op?.vozDestaque ?? -1;
    return [0, 1, 2, 3].map((parte) =>
      !ativas[parte]
        ? 0
        : destaque === -1
          ? 1
          : parte === destaque
            ? 1.9
            : 0.8,
    );
  }

  /** Mudo/destaque durante a reprodução: vale na hora, pelo canal. */
  atualizarVozes(destaque: number, ativas: boolean[]): void {
    if (!this.op) return;
    this.op = { ...this.op, vozDestaque: destaque, vozesAtivas: ativas };
    definirGanhosCanais(this.ganhosCanais());
  }

  tocar(seq: Sequencia, op: OpcoesPlayer): void {
    this.parar(false);
    const ac = audioCtx();
    this.seq = seq;
    this.op = op;
    definirGanhosCanais(this.ganhosCanais());
    const segPorTick = 60 / op.bpm / 480;
    this.contagemTicks = op.contagem ? seq.contagem.ticks : 0;
    this.inicioAudio = ac.currentTime + 0.08;
    this.proximaNota = 0;
    this.proximoClique = 0;
    this.tocando = true;
    this.ocorrenciaAtual = -1;
    this.tempoAtual = -1;

    if (op.contagem && op.metronomo) {
      for (const cl of seq.contagem.cliques) {
        clique(
          this.inicioAudio + (this.contagemTicks + cl.tick) * segPorTick,
          cl.acento,
          0.16,
        );
      }
    }
    const agendar = () => {
      if (!this.tocando || !this.seq || !this.op) return;
      const horizonte = ac.currentTime + 0.32;
      const tickParaTempo = (tick: number) =>
        this.inicioAudio + (this.contagemTicks + tick) * segPorTick;
      while (this.proximaNota < this.seq.notas.length) {
        const ev = this.seq.notas[this.proximaNota];
        if (!ev || tickParaTempo(ev.inicioTick) > horizonte) break;
        // voz mutada nem agenda; o volume por voz mora no canal da
        // parte (destaque 1.9, fundo 0.8 — fundo audível de verdade:
        // na pausa da voz em destaque as outras continuam presentes)
        if (this.op.vozesAtivas && !this.op.vozesAtivas[ev.parte]) {
          this.proximaNota++;
          continue;
        }
        tocarNota(
          freqDoMidi(ev.midi, this.op.laRef),
          Math.max(ac.currentTime, tickParaTempo(ev.inicioTick)),
          ev.durTick * segPorTick,
          0.16,
          (ev.fadeOutTick ?? 0) * segPorTick,
          ev.parte,
        );
        this.proximaNota++;
      }
      while (this.proximoClique < this.seq.cliques.length) {
        const cl = this.seq.cliques[this.proximoClique];
        if (!cl || tickParaTempo(cl.tick) > horizonte) break;
        if (this.op.metronomo) {
          clique(
            Math.max(ac.currentTime, tickParaTempo(cl.tick)),
            cl.acento,
            cl.acento ? 0.16 : 0.1,
          );
        }
        this.proximoClique++;
      }
    };
    agendar();
    this.timer = window.setInterval(agendar, 30);

    const acompanhar = () => {
      if (!this.tocando || !this.seq || !this.op) return;
      const tickAtual =
        (ac.currentTime - this.inicioAudio) / segPorTick - this.contagemTicks;
      if (tickAtual >= this.seq.totalTick) {
        if (this.op.loop) {
          const seqAtual = this.seq;
          const opAtual = this.op;
          this.tocar(seqAtual, { ...opAtual, contagem: false });
          return;
        }
        this.parar(false);
        this.op?.onFim();
        return;
      }
      let ocorrencia = -1;
      let tempo = 0;
      let tempos = this.seq.temposPorOcorrencia[0] ?? 4;
      for (const ponto of this.seq.progresso) {
        if (ponto.tick <= tickAtual) {
          ocorrencia = ponto.ocorrencia;
          tempo = ponto.tempoNoCompasso;
          tempos = ponto.tempos;
        } else break;
      }
      // só avisa quando compasso ou tempo muda: avisar a cada quadro
      // redesenhava a partitura inteira 60x/s e atrasava o agendamento
      if (
        ocorrencia !== this.ocorrenciaAtual ||
        tempo !== this.tempoAtual
      ) {
        this.ocorrenciaAtual = ocorrencia;
        this.tempoAtual = tempo;
        this.op.onProgresso(ocorrencia, tempo, tempos);
      }
      this.raf = requestAnimationFrame(acompanhar);
    };
    this.raf = requestAnimationFrame(acompanhar);
  }

  parar(avisar = true): void {
    silenciarNotas();
    this.tocando = false;
    if (this.timer !== null) window.clearInterval(this.timer);
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.timer = null;
    this.raf = null;
    this.ocorrenciaAtual = -1;
    this.tempoAtual = -1;
    if (avisar)
      this.op?.onProgresso(-1, 0, this.seq?.temposPorOcorrencia[0] ?? 4);
  }
}
