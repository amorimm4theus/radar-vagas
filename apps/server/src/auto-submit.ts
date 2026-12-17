import {
  AUTO_SUBMIT_ATS,
  type AutoSubmit,
  eligibleAtsDomain,
  findJobByUrl,
  isNeverAutoSubmit,
  type Profile,
  REVIEWED_STATUSES,
  tabMatchesJob,
  volumeGate,
} from "@radar/contracts";
import type { Clock, JobRepository } from "@radar/core";
import type { ProfileStore } from "@radar/storage-sql";

/** Erro com status HTTP e texto em pt-BR para o usuário. */
export class AutoSubmitError extends Error {
  constructor(
    readonly status: 400 | 409,
    message: string,
  ) {
    super(message);
    this.name = "AutoSubmitError";
  }
}

export interface AutoSubmitStatus {
  mode: AutoSubmit["mode"];
  minScore: number;
  dailyLimit: number;
  usedToday: number;
  requireReviewedCount: number;
  domains: Array<{ domain: string; enabled: boolean; reviewed: number; canEnable: boolean }>;
}

/** Mínimo efetivo de candidaturas revisadas: nunca menos que 3, mesmo com perfil adulterado. */
const need = (cfg: AutoSubmit) => Math.max(3, cfg.requireReviewedCount);

const today = (clock: Clock) => clock.now().toLocaleDateString("sv-SE");

/** Envio automático: o estado vive em `Profile.autoSubmit` (sem tabela própria). */
export class AutoSubmitService {
  private chain: Promise<unknown> = Promise.resolve();
  /** Vagas do limite diário reservadas e ainda sem confirmação (só existe neste processo). */
  private pending = 0;

  constructor(
    private readonly profile: ProfileStore,
    private readonly jobs: JobRepository,
    private readonly clock: Clock,
  ) {}

  /** Serializa leituras-e-escritas do perfil feitas por aqui (contador e liga/desliga). */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  async reviewedCount(domain: string): Promise<number> {
    return (await this.jobs.all()).filter(
      (j) =>
        (REVIEWED_STATUSES as readonly string[]).includes(j.status) &&
        // só conta o que VOCÊ marcou: status definido pelo agente ou pelo envio automático não vale
        (j.statusBy ?? "user") === "user" &&
        eligibleAtsDomain(j.url) === domain,
    ).length;
  }

  usedToday(cfg: AutoSubmit): number {
    return cfg.history?.date === today(this.clock) ? cfg.history.count : 0;
  }

  /** Recusa domínios fora da lista de ATS e liberações sem o mínimo de candidaturas revisadas. */
  async assertCanEnable(domain: string, cfg: AutoSubmit): Promise<void> {
    if (isNeverAutoSubmit(domain)) {
      throw new AutoSubmitError(
        400,
        "Este site nunca pode ter envio automático (LinkedIn, Indeed e Catho são sempre manuais).",
      );
    }
    if (eligibleAtsDomain(domain) !== domain) {
      throw new AutoSubmitError(
        400,
        `Envio automático só existe para ${AUTO_SUBMIT_ATS.join(", ")}.`,
      );
    }
    const reviewed = await this.reviewedCount(domain);
    if (reviewed < need(cfg)) {
      throw new AutoSubmitError(
        409,
        `Você revisou ${reviewed} de ${need(cfg)} candidaturas em ${domain}. Envie ${need(cfg)} manualmente (status enviada, processo, entrevista ou oferta) antes de ligar o envio automático.`,
      );
    }
  }

  /**
   * Valida um perfil vindo do PUT: domínios novos passam pelo portão, o contador do dia
   * continua o do servidor e domínios repetidos/inválidos nunca entram.
   */
  async prepareProfile(incoming: Profile): Promise<Profile> {
    const before = (await this.profile.get()).autoSubmit;
    const next = incoming.autoSubmit;
    const domains = [...new Set(next.domains.map((d) => d.trim().toLowerCase()))];
    for (const d of domains) {
      // no modo volume o portão é a nota da vaga, não as revisões por site
      if (next.mode !== "volume" && !before.domains.includes(d))
        await this.assertCanEnable(d, next);
    }
    const { history: _ignored, ...rest } = next;
    return {
      ...incoming,
      autoSubmit: { ...rest, domains, ...(before.history ? { history: before.history } : {}) },
    };
  }

  async status(): Promise<AutoSubmitStatus> {
    const cfg = (await this.profile.get()).autoSubmit;
    const domains = await Promise.all(
      AUTO_SUBMIT_ATS.map(async (domain) => {
        const reviewed = await this.reviewedCount(domain);
        return {
          domain,
          enabled: cfg.domains.includes(domain),
          reviewed,
          canEnable: reviewed >= need(cfg),
        };
      }),
    );
    return {
      mode: cfg.mode,
      minScore: cfg.minScore,
      dailyLimit: cfg.dailyLimit,
      usedToday: this.usedToday(cfg),
      requireReviewedCount: need(cfg),
      domains,
    };
  }

  setEnabled(rawDomain: string, enabled: boolean): Promise<AutoSubmitStatus> {
    return this.exclusive(async () => {
      const domain = rawDomain.trim().toLowerCase();
      const p = await this.profile.get();
      const has = p.autoSubmit.domains.includes(domain);
      if (enabled && !has) {
        await this.assertCanEnable(domain, p.autoSubmit);
        p.autoSubmit.domains.push(domain);
        if (p.autoSubmit.mode === "off") p.autoSubmit.mode = "por-site";
      } else if (!enabled) {
        p.autoSubmit.domains = p.autoSubmit.domains.filter((d) => d !== domain);
      }
      await this.profile.set(p);
      return this.status();
    });
  }

  /**
   * O domínio está liberado e há limite diário sobrando? No modo por site, o domínio precisa estar
   * ligado e cumprir o portão de revisões; no modo volume basta ser um ATS elegível. Com `url`
   * (modo volume), a vaga correspondente também passa pelo portão de nota.
   */
  async check(
    domain: string,
    url?: string,
    jobId?: string,
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    const d = eligibleAtsDomain(domain);
    const cfg = (await this.profile.get()).autoSubmit;
    if (cfg.mode === "off" || !d)
      return { ok: false, reason: "o envio automático não está ligado para este site" };
    if (cfg.mode === "por-site") {
      if (!cfg.domains.includes(d))
        return { ok: false, reason: "o envio automático não está ligado para este site" };
      const reviewed = await this.reviewedCount(d);
      if (reviewed < need(cfg))
        return { ok: false, reason: `faltam candidaturas revisadas por você em ${d}` };
    } else if (url) {
      const all = await this.jobs.all();
      let job = null;
      if (jobId) {
        job = all.find((j) => j.id === jobId) ?? null;
        // a vaga da tarefa precisa ser do mesmo ATS da aba
        if (job && eligibleAtsDomain(job.url) !== d)
          return { ok: false, reason: "a aba não é do site da vaga" };
        const other = findJobByUrl(all, url);
        if (job && (!tabMatchesJob(job.url, url) || (other && other.id !== jobId)))
          return { ok: false, reason: "a aba não é da vaga desta tarefa" };
      } else job = findJobByUrl(all, url) ?? null;
      const gate = await this.gateJob(job);
      if (!gate.ok) return gate;
    }
    if (this.usedToday(cfg) >= cfg.dailyLimit)
      return {
        ok: false,
        reason: `limite diário de ${cfg.dailyLimit} envios automáticos atingido`,
      };
    return { ok: true };
  }

  /**
   * Decisão de envio (usada pela extensão): no modo volume a URL da aba é obrigatória, pois
   * é ela que identifica a vaga e sua nota. Sem URL, nega.
   */
  async checkSubmit(
    domain: string,
    url?: string,
    jobId?: string,
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    const cfg = (await this.profile.get()).autoSubmit;
    if (cfg.mode === "volume" && !url)
      return { ok: false, reason: "sem a URL da vaga não há como conferir a nota" };
    return this.check(domain, url, jobId);
  }

  /** Portão por vaga: só existe no modo volume (nota mínima, sem parecida, nova ou interesse). */
  async gateJob(
    job: { score: number; status: string; notes?: string } | null | undefined,
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    const cfg = (await this.profile.get()).autoSubmit;
    if (cfg.mode !== "volume") return { ok: true };
    return volumeGate(job, cfg.minScore);
  }

  async minScore(): Promise<number> {
    return (await this.profile.get()).autoSubmit.minScore;
  }

  /** Reserva uma vaga do limite diário de forma atômica (fila serial + contador em memória). */
  reserve(domain: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    return this.exclusive(async () => {
      const gate = await this.check(domain);
      if (!gate.ok) return gate;
      const cfg = (await this.profile.get()).autoSubmit;
      if (this.usedToday(cfg) + this.pending >= cfg.dailyLimit)
        return {
          ok: false as const,
          reason: `limite diário de ${cfg.dailyLimit} envios automáticos atingido`,
        };
      this.pending++;
      return { ok: true as const };
    });
  }

  release(_domain: string): Promise<void> {
    return this.exclusive(async () => {
      this.pending = Math.max(0, this.pending - 1);
    });
  }

  /** Confirma a reserva: grava +1 no contador do dia. */
  record(_domain: string): Promise<void> {
    return this.exclusive(async () => {
      this.pending = Math.max(0, this.pending - 1);
      const p = await this.profile.get();
      p.autoSubmit.history = { date: today(this.clock), count: this.usedToday(p.autoSubmit) + 1 };
      await this.profile.set(p);
    });
  }

  async anyEnabled(): Promise<boolean> {
    const { mode, domains } = (await this.profile.get()).autoSubmit;
    return mode === "volume" || (mode === "por-site" && domains.length > 0);
  }
}
