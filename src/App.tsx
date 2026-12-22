// Hinário do Candidato — a coleção para estudar: tocar com metrônomo, rabiscar
// sobre a partitura como no papel, afinar e filtrar por fórmula/tonalidade.
// Não se vende o hino: vende-se a experiência do estudo.
import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
ArrowLeft,
BookOpen,
ChevronRight,
Gauge,
Home,
Library,
LogOut,
Menu as MenuIcon,
Music4,
PenLine,
Search,
Settings2,
SlidersHorizontal,
Star,
Timer,
X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import {
cabecalhoHino,
ehJovensEMenores,
EXPRESSOES,
FORMULAS,
INDICE,
infoPorNumero,
OCASIOES,
TONALIDADES,
vozDoInstrumento,
type HinoInfo,
} from "./dados";
import { TelaHino } from "./hino";
import { TelaAfinador, TelaMetronomo } from "./afinador";

type Estado = ApiResponse<typeof api, "getState">;
type Perfil = NonNullable<Estado["profile"]>;
type Tela =
  | "inicio"
  | "hinos"
  | "filtros"
  | "hino"
  | "afinador"
  | "metronomo"
  | "colecao"
  | "menu";

const INSTRUMENTOS = [
  { valor: "violino", rotulo: "Violino", cordas: "Sol · Ré · Lá · Mi" },
  { valor: "viola", rotulo: "Viola", cordas: "Dó · Sol · Ré · Lá" },
  { valor: "violoncelo", rotulo: "Violoncelo", cordas: "Dó · Sol · Ré · Lá" },
] as const;
const NIVEIS = [
  { valor: "iniciante", rotulo: "Iniciante" },
  { valor: "intermediario", rotulo: "Intermediário" },
  { valor: "avancado", rotulo: "Avançado" },
  { valor: "experiente", rotulo: "Experiente" },
] as const;

function normalizar(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function App() {
  const estado = useQuery({
    queryKey: ["estado"],
    queryFn: () => api.getState({}),
  });
  const [tela, setTela] = useState<Tela>("inicio");
  const [hinoAberto, setHinoAberto] = useState<string | null>(null);
  const [colecaoAba, setColecaoAba] = useState<"favoritos" | "rabiscos">(
    "rabiscos",
  );
  const [filtros, setFiltros] = useState<{
    formula: string | null;
    tom: string | null;
    ocasiao: string | null;
    expressao: string | null;
  }>({ formula: null, tom: null, ocasiao: null, expressao: null });
  const [busca, setBusca] = useState("");

  const queryClient = useQueryClient();
  const favoritar = useMutation({
    mutationFn: (args: { hino: string; favorito: boolean }) =>
      api.toggleFavorite(args),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["estado"] }),
  });

  if (estado.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <p className="font-serif text-xl">Abrindo a estante…</p>
      </div>
    );
  }
  if (estado.isError || !estado.data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
        <p>Não consegui carregar seus dados.</p>
        <button
          type="button"
          onClick={() => estado.refetch()}
          className="rounded-full bg-[var(--accent)] px-5 py-2.5 font-medium text-[var(--on-accent)]"
        >
          Tentar de novo
        </button>
      </div>
    );
  }

  const { profile, favoritos, rabiscados } = estado.data;
  if (!profile || !profile.logado) {
    return <TelaEntrada perfilExistente={profile} />;
  }

  const abrirHino = (n: string) => {
    setHinoAberto(n);
    setTela("hino");
  };
  const filtrosAtivos = Object.values(filtros).filter(Boolean).length;

  const tituloTela: Record<Tela, string> = {
    inicio: "Início",
    hinos: "Hinos",
    filtros: "Filtrar hinos",
    hino: hinoAberto
      ? `${hinoAberto} – ${infoPorNumero.get(hinoAberto)?.t ?? ""}`
      : "Hino",
    afinador: "Afinador",
    metronomo: "Metrônomo",
    colecao: "Minha coleção",
    menu: "Menu",
  };
  const infoAberto = hinoAberto ? infoPorNumero.get(hinoAberto) : undefined;
  const voltarPara: Partial<Record<Tela, Tela>> = {
    filtros: "hinos",
    hino: "hinos",
    metronomo: "menu",
    colecao: "menu",
  };

  return (
    <div className="mx-auto flex h-dvh w-full max-w-3xl flex-col">
      {/* barra superior */}
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-[var(--border)] bg-[var(--bg)]/95 px-4 pt-safe backdrop-blur">
        {voltarPara[tela] ? (
          <button
            type="button"
            aria-label="Voltar"
            onClick={() => setTela(voltarPara[tela] ?? "inicio")}
            className="rounded-full p-2"
          >
            <ArrowLeft size={21} />
          </button>
        ) : (
          <Music4 size={21} className="text-[var(--accent)]" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          {/* No hino, título + cabeçalho discreto cabem na MESMA
              altura da barra de uma linha só (52px): a segunda linha
              não pode empurrar nem encolher a partitura em tela
              cheia (regressão de 2026-12-21). */}
          <h1
            className={`truncate font-serif ${
              tela === "hino"
                ? "pt-1.5 text-[17px] leading-5"
                : "py-3 text-xl"
            }`}
          >
            {tituloTela[tela]}
          </h1>
          {/* cabeçalho discreto, igual ao da transcrição: BPM
              primeiro, expressão e afeto depois */}
          {tela === "hino" && infoAberto && (
            <p className="truncate pb-1.5 font-serif text-[11px] leading-4 tracking-tight text-[var(--dim)] italic">
              {cabecalhoHino(infoAberto)}
              {infoAberto.rev && (
                <span className="not-italic">
                  {" "}
                  · {infoAberto.rev === "divergencia" ? "⚠" : "◐"} só
                  conferir
                </span>
              )}
            </p>
          )}
        </div>
        {tela === "hino" && hinoAberto && (
          <button
            type="button"
            aria-label={
              favoritos.includes(hinoAberto)
                ? "Desfavoritar hino"
                : "Favoritar hino"
            }
            aria-pressed={favoritos.includes(hinoAberto)}
            onClick={() =>
              favoritar.mutate({
                hino: hinoAberto,
                favorito: !favoritos.includes(hinoAberto),
              })
            }
            className="shrink-0 rounded-full p-2"
          >
            <Star
              size={20}
              className={
                favoritos.includes(hinoAberto)
                  ? "fill-[var(--accent)] text-[var(--accent)]"
                  : "text-[var(--dim)]"
              }
            />
          </button>
        )}
        {tela === "hinos" && (
          <button
            type="button"
            onClick={() => setTela("filtros")}
            className={`relative flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium ${
              filtrosAtivos
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "bg-[var(--surface-alt)]"
            }`}
          >
            <SlidersHorizontal size={16} />
            Filtrar
            {filtrosAtivos > 0 && (
              <span className="rounded-full bg-black/25 px-1.5 text-xs">
                {filtrosAtivos}
              </span>
            )}
          </button>
        )}
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        {tela === "inicio" && (
          <TelaInicio
            perfil={profile}
            favoritos={favoritos}
            rabiscados={rabiscados}
            onAbrirHino={abrirHino}
            onIr={setTela}
            onColecao={(aba) => {
              setColecaoAba(aba);
              setTela("colecao");
            }}
          />
        )}
        {tela === "hinos" && (
          <TelaBiblioteca
            busca={busca}
            setBusca={setBusca}
            filtros={filtros}
            limparFiltros={() =>
              setFiltros({
                formula: null,
                tom: null,
                ocasiao: null,
                expressao: null,
              })
            }
            favoritos={favoritos}
            rabiscados={rabiscados.map((r) => r.hino)}
            onAbrirHino={abrirHino}
            onFavoritar={(hino, favorito) =>
              favoritar.mutate({ hino, favorito })
            }
          />
        )}
        {tela === "filtros" && (
          <TelaFiltros
            filtros={filtros}
            setFiltros={setFiltros}
            onMostrar={() => setTela("hinos")}
          />
        )}
        {tela === "hino" && hinoAberto && (
          <TelaHino
            key={hinoAberto}
            numero={hinoAberto}
            vozInicial={vozDoInstrumento(profile.instrumento)}
            corInicial={profile.corRabisco}
            laRef={profile.laReferencia}
          />
        )}
        {tela === "afinador" && (
          <div className="overflow-y-auto">
            <TelaAfinador
              instrumentoInicial={profile.instrumento}
              laRef={profile.laReferencia}
            />
          </div>
        )}
        {tela === "metronomo" && (
          <div className="overflow-y-auto">
            <TelaMetronomo />
          </div>
        )}
        {tela === "colecao" && (
          <TelaColecao
            aba={colecaoAba}
            setAba={setColecaoAba}
            favoritos={favoritos}
            rabiscados={rabiscados}
            onAbrirHino={abrirHino}
            onIrHinos={() => setTela("hinos")}
          />
        )}
        {tela === "menu" && (
          <TelaMenu
            perfil={profile}
            onIr={setTela}
            onColecao={(aba) => {
              setColecaoAba(aba);
              setTela("colecao");
            }}
          />
        )}
      </main>

      {/* navegação inferior (some no hino: a partitura manda) */}
      {tela !== "hino" && (
      <nav
        className="sticky bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)] pb-safe"
        aria-label="Navegação principal"
      >
        <div className="grid grid-cols-4">
          {(
            [
              ["inicio", "Início", Home],
              ["hinos", "Hinos", Library],
              ["afinador", "Afinador", Gauge],
              ["menu", "Menu", MenuIcon],
            ] as const
          ).map(([destino, rotulo, Icone]) => {
            const ativo =
              tela === destino ||
              (destino === "hinos" && tela === "filtros") ||
              (destino === "menu" &&
                (tela === "metronomo" || tela === "colecao"));
            return (
              <button
                key={destino}
                type="button"
                aria-current={ativo ? "page" : undefined}
                onClick={() => setTela(destino)}
                className={`flex flex-col items-center gap-0.5 py-2.5 text-xs ${
                  ativo
                    ? "font-semibold text-[var(--accent)]"
                    : "text-[var(--dim)]"
                }`}
              >
                <Icone size={22} />
                {rotulo}
              </button>
            );
          })}
        </div>
      </nav>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Login / cadastro
// ---------------------------------------------------------------------------

function TelaEntrada({ perfilExistente }: { perfilExistente: Perfil | null }) {
  const [modo, setModo] = useState<"login" | "cadastro">(
    perfilExistente ? "login" : "cadastro",
  );
  const [nome, setNome] = useState(perfilExistente?.nome ?? "");
  const [email, setEmail] = useState(perfilExistente?.email ?? "");
  const [instrumento, setInstrumento] = useState<string>(
    perfilExistente?.instrumento ?? "violino",
  );
  const [nivel, setNivel] = useState<string>(
    perfilExistente?.nivel ?? "intermediario",
  );
  const [erro, setErro] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const entrar = useMutation({
    mutationFn: async () => {
      if (modo === "login" && perfilExistente) {
        if (normalizar(email) !== normalizar(perfilExistente.email)) {
          throw new Error(
            "Este e-mail não é o do perfil neste aparelho. Confira ou crie um perfil novo.",
          );
        }
        await api.setLoggedIn({ logado: true });
        return;
      }
      await api.saveProfile({
        nome: nome.trim(),
        email: email.trim(),
        instrumento: instrumento as Perfil["instrumento"],
        nivel: nivel as Perfil["nivel"],
      });
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["estado"] }),
    onError: (e) =>
      setErro(e instanceof Error ? e.message : "Não consegui entrar."),
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (modo === "cadastro" && !nome.trim()) {
      setErro("Escreva seu nome.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErro("Escreva um e-mail válido.");
      return;
    }
    entrar.mutate();
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <div className="text-center">
        <Music4 size={44} className="mx-auto text-[var(--accent)]" aria-hidden />
        <h1 className="mt-3 font-serif text-4xl">Hinário do Candidato</h1>
        <p className="mx-auto mt-2 max-w-sm text-[var(--dim)]">
          A coleção para estudar como no papel: toque com metrônomo, rabisque
          arcadas e acidentes sobre a partitura e guarde suas marcações —
          do iniciante ao experiente.
        </p>
      </div>

      <form
        onSubmit={enviar}
        className="mt-8 rounded-3xl bg-[var(--surface)] p-5 shadow-sm"
      >
        <div
          className="mb-5 grid grid-cols-2 rounded-full bg-[var(--surface-alt)] p-1"
          role="group"
          aria-label="Entrar ou criar perfil"
        >
          {(
            [
              ["login", "Entrar"],
              ["cadastro", "Criar perfil"],
            ] as const
          ).map(([m, rotulo]) => (
            <button
              key={m}
              type="button"
              aria-pressed={modo === m}
              onClick={() => setModo(m)}
              className={`rounded-full py-2 text-sm font-medium ${
                modo === m
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "text-[var(--dim)]"
              }`}
            >
              {rotulo}
            </button>
          ))}
        </div>

        {modo === "cadastro" && (
          <div className="mb-4">
            <label htmlFor="nome" className="mb-1 block text-sm font-medium">
              Nome
            </label>
            <input
              name="nome"
              id="nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              autoComplete="name"
              placeholder="Seu nome"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5"
            />
          </div>
        )}
        <div className="mb-4">
          <label htmlFor="email" className="mb-1 block text-sm font-medium">
            E-mail
          </label>
          <input
            name="email"
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            placeholder="voce@exemplo.com"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3.5 py-2.5"
          />
        </div>

        {modo === "cadastro" && (
          <>
            <fieldset className="mb-4">
              <legend className="mb-2 text-sm font-medium">
                Seu instrumento
              </legend>
              <div className="grid grid-cols-3 gap-2">
                {INSTRUMENTOS.map((inst) => (
                  <button
                    key={inst.valor}
                    type="button"
                    aria-pressed={instrumento === inst.valor}
                    onClick={() => setInstrumento(inst.valor)}
                    className={`rounded-2xl px-2 py-3 text-center ${
                      instrumento === inst.valor
                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                        : "bg-[var(--surface-alt)]"
                    }`}
                  >
                    <span className="block font-serif text-base">
                      {inst.rotulo}
                    </span>
                    <span className="mt-0.5 block text-[11px] opacity-80">
                      {inst.cordas}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-[var(--dim)]">
                Define o afinador e a voz em destaque ao abrir um hino.
              </p>
            </fieldset>
            <fieldset className="mb-2">
              <legend className="mb-2 text-sm font-medium">Seu nível</legend>
              <div className="flex flex-wrap gap-2">
                {NIVEIS.map((n) => (
                  <button
                    key={n.valor}
                    type="button"
                    aria-pressed={nivel === n.valor}
                    onClick={() => setNivel(n.valor)}
                    className={`rounded-full px-3.5 py-2 text-sm ${
                      nivel === n.valor
                        ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                        : "bg-[var(--surface-alt)]"
                    }`}
                  >
                    {n.rotulo}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}

        {erro && (
          <p className="mt-3 text-sm text-red-600 dark:text-red-400" role="alert">
            {erro}
          </p>
        )}
        <button
          type="submit"
          disabled={entrar.isPending}
          className="mt-5 w-full rounded-full bg-[var(--accent)] py-3 font-semibold text-[var(--on-accent)] disabled:opacity-60"
        >
          {entrar.isPending
            ? "Entrando…"
            : modo === "login"
              ? "Entrar"
              : "Criar perfil e começar"}
        </button>
        <p className="mt-3 text-center text-xs text-[var(--dim)]">
          Perfil local provisório: seus rabiscos e favoritos ficam
          guardados neste aparelho. A conta com senha entra na versão da
          loja.
        </p>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------

function TelaInicio({
  perfil,
  favoritos,
  rabiscados,
  onAbrirHino,
  onIr,
  onColecao,
}: {
  perfil: Perfil;
  favoritos: string[];
  rabiscados: Estado["rabiscados"];
  onAbrirHino: (n: string) => void;
  onIr: (t: Tela) => void;
  onColecao: (aba: "favoritos" | "rabiscos") => void;
}) {
  const ultimo = perfil.ultimoHino
    ? infoPorNumero.get(perfil.ultimoHino)
    : undefined;
  const primeiroNome = perfil.nome.split(" ")[0] ?? perfil.nome;
  const atalhos: {
    rotulo: string;
    detalhe: string;
    Icone: typeof Library;
    acao: () => void;
  }[] = [
    {
      rotulo: "Hinos",
      detalhe: "A coleção completa",
      Icone: Library,
      acao: () => onIr("hinos"),
    },
    {
      rotulo: "Meus rabiscos",
      detalhe:
        rabiscados.length > 0
          ? `${rabiscados.length} ${rabiscados.length === 1 ? "hino marcado" : "hinos marcados"}`
          : "Suas marcações na partitura",
      Icone: PenLine,
      acao: () => onColecao("rabiscos"),
    },
    {
      rotulo: "Favoritos",
      detalhe:
        favoritos.length > 0
          ? `${favoritos.length} ${favoritos.length === 1 ? "hino" : "hinos"}`
          : "Os que você marcar com estrela",
      Icone: Star,
      acao: () => onColecao("favoritos"),
    },
    {
      rotulo: "Afinador",
      detalhe:
        INSTRUMENTOS.find((i) => i.valor === perfil.instrumento)?.cordas ??
        "",
      Icone: Gauge,
      acao: () => onIr("afinador"),
    },
    {
      rotulo: "Metrônomo",
      detalhe: "Só o clique, para estudar",
      Icone: Timer,
      acao: () => onIr("metronomo"),
    },
    {
      rotulo: "Ajustes",
      detalhe: "Instrumento, Lá de referência, cor",
      Icone: Settings2,
      acao: () => onIr("menu"),
    },
  ];
  return (
    <div className="overflow-y-auto px-4 py-5">
      <h2 className="font-serif text-3xl">Olá, {primeiroNome}</h2>
      <p className="mt-1 text-[var(--dim)]">
        {INSTRUMENTOS.find((i) => i.valor === perfil.instrumento)?.rotulo} ·{" "}
        {NIVEIS.find((n) => n.valor === perfil.nivel)?.rotulo}
      </p>

      {ultimo && (
        <button
          type="button"
          onClick={() => onAbrirHino(ultimo.n)}
          className="mt-5 flex w-full items-center gap-3 rounded-3xl bg-[var(--accent)] p-4 text-left text-[var(--on-accent)] shadow-sm"
        >
          <BookOpen size={26} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-medium tracking-wide uppercase opacity-80">
              Continuar estudando
            </span>
            <span className="block truncate font-serif text-xl">
              {ultimo.n} – {ultimo.t}
            </span>
          </span>
          <ChevronRight size={22} aria-hidden />
        </button>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3">
        {atalhos.map(({ rotulo, detalhe, Icone, acao }) => (
          <button
            key={rotulo}
            type="button"
            onClick={acao}
            className="rounded-3xl bg-[var(--surface)] p-4 text-left shadow-sm"
          >
            <Icone size={24} className="text-[var(--accent)]" aria-hidden />
            <span className="mt-2 block font-serif text-lg">{rotulo}</span>
            <span className="block text-sm text-[var(--dim)]">{detalhe}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Biblioteca
// ---------------------------------------------------------------------------

function LinhaHino({
  hino,
  favorito,
  rabiscado,
  onAbrir,
  onFavoritar,
}: {
  hino: HinoInfo;
  favorito: boolean;
  rabiscado: boolean;
  onAbrir: () => void;
  onFavoritar?: () => void;
}) {
  return (
    <li className="flex items-center gap-1 border-b border-[var(--border)]/60">
      <button
        type="button"
        onClick={onAbrir}
        className="flex min-w-0 flex-1 items-baseline gap-2.5 px-4 py-3 text-left"
      >
        <span className="w-10 shrink-0 text-right font-serif text-lg text-[var(--accent)]">
          {hino.n}
        </span>
        <span className="min-w-0 flex-1 truncate font-serif text-lg">
          {hino.t}
        </span>
        {hino.rev && (
          <span
            className="shrink-0 self-center text-sm text-amber-600 dark:text-amber-400"
            title={hino.revNota ?? "Só conferir na base"}
            aria-label={
              hino.rev === "divergencia"
                ? "Divergência na base, só conferir"
                : "Incerteza na base, só conferir"
            }
          >
            {hino.rev === "divergencia" ? "⚠" : "◐"}
          </span>
        )}
        {rabiscado && (
          <PenLine
            size={15}
            className="shrink-0 self-center text-red-600 dark:text-red-400"
            aria-label="Tem rabiscos seus"
          />
        )}
      </button>
      {onFavoritar && (
        <button
          type="button"
          aria-label={
            favorito
              ? `Desfavoritar ${hino.n} – ${hino.t}`
              : `Favoritar ${hino.n} – ${hino.t}`
          }
          aria-pressed={favorito}
          onClick={onFavoritar}
          className="mr-2 shrink-0 rounded-full p-2"
        >
          <Star
            size={19}
            className={
              favorito
                ? "fill-[var(--accent)] text-[var(--accent)]"
                : "text-[var(--dim)]"
            }
          />
        </button>
      )}
    </li>
  );
}

function TelaBiblioteca({
  busca,
  setBusca,
  filtros,
  limparFiltros,
  favoritos,
  rabiscados,
  onAbrirHino,
  onFavoritar,
}: {
  busca: string;
  setBusca: (s: string) => void;
  filtros: {
    formula: string | null;
    tom: string | null;
    ocasiao: string | null;
    expressao: string | null;
  };
  limparFiltros: () => void;
  favoritos: string[];
  rabiscados: string[];
  onAbrirHino: (n: string) => void;
  onFavoritar: (hino: string, favorito: boolean) => void;
}) {
  const resultados = useMemo(() => {
    const termo = normalizar(busca.trim());
    return INDICE.filter((h) => {
      if (filtros.formula && h.formula !== filtros.formula) return false;
      if (filtros.tom && h.tom !== filtros.tom) return false;
      if (filtros.expressao && h.ex !== filtros.expressao) return false;
      if (filtros.ocasiao) {
        if (filtros.ocasiao === "Jovens e menores") {
          if (!ehJovensEMenores(h.n)) return false;
        } else if (!h.oc.includes(filtros.ocasiao)) return false;
      }
      if (!termo) return true;
      if (/^\d+$/.test(termo)) return h.n.startsWith(termo);
      // coros: "coro"/"coros"/"c" lista os seis; "c-1"/"c1"/"coro 1"
      // isola o Coro 1 (idem 2–6)
      const coro = /^c(?:oros?)?[\s-]?(\d)?$/.exec(termo);
      if (coro) {
        return coro[1] ? h.n === `C-${coro[1]}` : h.n.startsWith("C-");
      }
      return (
        normalizar(h.t).includes(termo) || normalizar(h.c).includes(termo)
      );
    });
  }, [busca, filtros]);

  const ativos = [
    filtros.formula,
    filtros.tom,
    filtros.ocasiao,
    filtros.expressao,
  ].filter(Boolean) as string[];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-4 pt-3">
        <div className="relative">
          <Search
            size={19}
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--dim)]"
            aria-hidden
          />
          <input
            aria-label="Buscar por número ou nome da composição"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Número ou nome da composição…"
            className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] py-3 pr-11 pl-11"
          />
          {busca && (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => setBusca("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-2"
            >
              <X size={17} />
            </button>
          )}
        </div>
        {ativos.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-3">
            {ativos.map((a) => (
              <span
                key={a}
                className="rounded-full bg-[var(--accent)] px-3 py-1 text-sm font-medium text-[var(--on-accent)]"
              >
                {a}
              </span>
            ))}
            <button
              type="button"
              onClick={limparFiltros}
              className="rounded-full bg-[var(--surface-alt)] px-3 py-1 text-sm"
            >
              Limpar filtros
            </button>
          </div>
        )}
        <p className="pt-3 pb-1 text-sm text-[var(--dim)]" aria-live="polite">
          {resultados.length}{" "}
          {resultados.length === 1 ? "peça" : "peças"}
          {ativos.length > 0 || busca ? " neste recorte" : " na coleção"}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {resultados.length === 0 ? (
          <p className="px-6 py-10 text-center text-[var(--dim)]">
            Nenhum hino neste recorte. Afrouxe um filtro ou limpe a busca.
          </p>
        ) : (
          <ul>
            {resultados.map((h) => (
              <LinhaHino
                key={h.n}
                hino={h}
                favorito={favoritos.includes(h.n)}
                rabiscado={rabiscados.includes(h.n)}
                onAbrir={() => onAbrirHino(h.n)}
                onFavoritar={() =>
                  onFavoritar(h.n, !favoritos.includes(h.n))
                }
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

function GrupoFiltro({
  titulo,
  opcoes,
  valor,
  onEscolher,
  serif = false,
}: {
  titulo: string;
  opcoes: string[];
  valor: string | null;
  onEscolher: (v: string | null) => void;
  serif?: boolean;
}) {
  return (
    <fieldset className="mt-6">
      <legend className="font-serif text-lg">{titulo}</legend>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {opcoes.map((opcao) => (
          <button
            key={opcao}
            type="button"
            aria-pressed={valor === opcao}
            onClick={() => onEscolher(valor === opcao ? null : opcao)}
            className={`rounded-full px-4 py-2 ${serif ? "font-serif text-base" : "text-sm"} ${
              valor === opcao
                ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                : "bg-[var(--surface)]"
            }`}
          >
            {opcao}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function TelaFiltros({
  filtros,
  setFiltros,
  onMostrar,
}: {
  filtros: {
    formula: string | null;
    tom: string | null;
    ocasiao: string | null;
    expressao: string | null;
  };
  setFiltros: (f: typeof filtros) => void;
  onMostrar: () => void;
}) {
  const algum = Object.values(filtros).some(Boolean);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <GrupoFiltro
          titulo="Fórmula de compasso"
          opcoes={FORMULAS}
          valor={filtros.formula}
          onEscolher={(v) => setFiltros({ ...filtros, formula: v })}
          serif
        />
        <GrupoFiltro
          titulo="Tonalidade"
          opcoes={TONALIDADES}
          valor={filtros.tom}
          onEscolher={(v) => setFiltros({ ...filtros, tom: v })}
        />
        <GrupoFiltro
          titulo="Ocasião"
          opcoes={OCASIOES}
          valor={filtros.ocasiao}
          onEscolher={(v) => setFiltros({ ...filtros, ocasiao: v })}
        />
        <GrupoFiltro
          titulo="Expressão"
          opcoes={EXPRESSOES}
          valor={filtros.expressao}
          onEscolher={(v) => setFiltros({ ...filtros, expressao: v })}
        />
        {algum && (
          <button
            type="button"
            onClick={() =>
              setFiltros({
                formula: null,
                tom: null,
                ocasiao: null,
                expressao: null,
              })
            }
            className="mt-7 rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm"
          >
            Limpar tudo
          </button>
        )}
      </div>
      <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 pt-3 pb-safe">
        <button
          type="button"
          onClick={onMostrar}
          className="mb-3 w-full rounded-full bg-[var(--accent)] py-3 font-semibold text-[var(--on-accent)]"
        >
          Mostrar hinos
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Minha coleção (favoritos / rabiscos)
// ---------------------------------------------------------------------------

function TelaColecao({
  aba,
  setAba,
  favoritos,
  rabiscados,
  onAbrirHino,
  onIrHinos,
}: {
  aba: "favoritos" | "rabiscos";
  setAba: (a: "favoritos" | "rabiscos") => void;
  favoritos: string[];
  rabiscados: Estado["rabiscados"];
  onAbrirHino: (n: string) => void;
  onIrHinos: () => void;
}) {
  const lista =
    aba === "favoritos"
      ? favoritos
          .map((n) => infoPorNumero.get(n))
          .filter((h): h is HinoInfo => Boolean(h))
      : rabiscados
          .map((r) => infoPorNumero.get(r.hino))
          .filter((h): h is HinoInfo => Boolean(h));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-4 pt-3">
        <div
          className="grid grid-cols-2 rounded-full bg-[var(--surface-alt)] p-1"
          role="group"
          aria-label="Favoritos ou meus rabiscos"
        >
          {(
            [
              ["rabiscos", "Meus rabiscos"],
              ["favoritos", "Favoritos"],
            ] as const
          ).map(([a, rotulo]) => (
            <button
              key={a}
              type="button"
              aria-pressed={aba === a}
              onClick={() => setAba(a)}
              className={`rounded-full py-2 text-sm font-medium ${
                aba === a
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "text-[var(--dim)]"
              }`}
            >
              {rotulo}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pt-2">
        {lista.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-[var(--dim)]">
              {aba === "rabiscos"
                ? "Nenhum hino rabiscado ainda. Abra um hino e marque a partitura como faria no papel — arcadas, acidentes, dedilhados."
                : "Nenhum favorito ainda. Toque na estrela ao lado de um hino para guardá-lo aqui."}
            </p>
            <button
              type="button"
              onClick={onIrHinos}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2.5 font-medium text-[var(--on-accent)]"
            >
              Ver os hinos
            </button>
          </div>
        ) : (
          <ul>
            {lista.map((h) => (
              <LinhaHino
                key={h.n}
                hino={h}
                favorito={favoritos.includes(h.n)}
                rabiscado={rabiscados.some((r) => r.hino === h.n)}
                onAbrir={() => onAbrirHino(h.n)}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Menu / perfil / ajustes
// ---------------------------------------------------------------------------

function TelaMenu({
  perfil,
  onIr,
  onColecao,
}: {
  perfil: Perfil;
  onIr: (t: Tela) => void;
  onColecao: (aba: "favoritos" | "rabiscos") => void;
}) {
  const queryClient = useQueryClient();
  const ajustar = useMutation({
    mutationFn: (args: Parameters<typeof api.updateSettings>[0]) =>
      api.updateSettings(args),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["estado"] }),
  });
  const sair = useMutation({
    mutationFn: () => api.setLoggedIn({ logado: false }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["estado"] }),
  });

  const itens: { rotulo: string; Icone: typeof Library; acao: () => void }[] =
    [
      { rotulo: "Hinos", Icone: Library, acao: () => onIr("hinos") },
      {
        rotulo: "Meus rabiscos",
        Icone: PenLine,
        acao: () => onColecao("rabiscos"),
      },
      {
        rotulo: "Favoritos",
        Icone: Star,
        acao: () => onColecao("favoritos"),
      },
      { rotulo: "Afinador", Icone: Gauge, acao: () => onIr("afinador") },
      { rotulo: "Metrônomo avulso", Icone: Timer, acao: () => onIr("metronomo") },
    ];

  return (
    <div className="overflow-y-auto px-4 py-5">
      <div className="flex items-center gap-3.5">
        <div
          className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] font-serif text-2xl text-[var(--on-accent)]"
          aria-hidden
        >
          {perfil.nome.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="truncate font-serif text-2xl">{perfil.nome}</p>
          <p className="truncate text-sm text-[var(--dim)]">{perfil.email}</p>
        </div>
      </div>

      <nav className="mt-6 overflow-hidden rounded-3xl bg-[var(--surface)] shadow-sm" aria-label="Menu">
        {itens.map(({ rotulo, Icone, acao }, i) => (
          <button
            key={rotulo}
            type="button"
            onClick={acao}
            className={`flex w-full items-center gap-3 px-4 py-3.5 text-left ${
              i > 0 ? "border-t border-[var(--border)]/60" : ""
            }`}
          >
            <Icone size={20} className="text-[var(--accent)]" aria-hidden />
            <span className="flex-1">{rotulo}</span>
            <ChevronRight size={18} className="text-[var(--dim)]" aria-hidden />
          </button>
        ))}
      </nav>

      <h2 className="mt-7 font-serif text-xl">Ajustes</h2>
      <div className="mt-3 rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
        <p className="text-sm font-medium">Instrumento</p>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Instrumento">
          {INSTRUMENTOS.map((inst) => (
            <button
              key={inst.valor}
              type="button"
              aria-pressed={perfil.instrumento === inst.valor}
              onClick={() => ajustar.mutate({ instrumento: inst.valor })}
              className={`rounded-full px-4 py-2 text-sm ${
                perfil.instrumento === inst.valor
                  ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                  : "bg-[var(--surface-alt)]"
              }`}
            >
              {inst.rotulo}
            </button>
          ))}
        </div>
        <p className="mt-5 text-sm font-medium">Nível</p>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Nível">
          {NIVEIS.map((n) => (
            <button
              key={n.valor}
              type="button"
              aria-pressed={perfil.nivel === n.valor}
              onClick={() => ajustar.mutate({ nivel: n.valor })}
              className={`rounded-full px-4 py-2 text-sm ${
                perfil.nivel === n.valor
                  ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                  : "bg-[var(--surface-alt)]"
              }`}
            >
              {n.rotulo}
            </button>
          ))}
        </div>
        <div className="mt-5 flex items-center justify-between gap-3">
          <label htmlFor="la-ref" className="text-sm font-medium">
            Lá de referência
          </label>
          <span className="flex items-center gap-1.5">
            <input
              id="la-ref"
              type="number"
              min={415}
              max={466}
              defaultValue={perfil.laReferencia}
              key={perfil.laReferencia}
              onBlur={(e) => {
                const v = Math.max(
                  415,
                  Math.min(466, Number(e.target.value) || 440),
                );
                if (v !== perfil.laReferencia)
                  ajustar.mutate({ laReferencia: v });
              }}
              className="w-20 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-2 text-center"
            />
            <span className="text-sm text-[var(--dim)]">Hz</span>
          </span>
        </div>
        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="text-sm font-medium" id="cor-rabisco-rotulo">
            Cor padrão do rabisco
          </span>
          <div
            className="flex gap-1.5"
            role="group"
            aria-labelledby="cor-rabisco-rotulo"
          >
            {["#d43a2f", "#1d4ed8", "#15803d", "#7c2d12", "#111827"].map(
              (c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Cor padrão ${c}`}
                  aria-pressed={perfil.corRabisco === c}
                  onClick={() => ajustar.mutate({ corRabisco: c })}
                  className={`h-8 w-8 rounded-full border-2 ${
                    perfil.corRabisco === c
                      ? "border-[var(--text)]"
                      : "border-transparent"
                  }`}
                  style={{ background: c }}
                />
              ),
            )}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => sair.mutate()}
        className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--surface)] py-3 font-medium text-red-600 shadow-sm dark:text-red-400"
      >
        <LogOut size={18} /> Sair
      </button>
      <p className="mt-5 pb-2 text-center text-xs text-[var(--dim)]">
        Hinário do Candidato · a experiência do estudo: rabiscar, ouvir e afinar.
      </p>
    </div>
  );
}
