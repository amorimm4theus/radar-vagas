// Humano via portal: perguntas do agente ficam pendentes até a resposta.
import type { Human } from "@radar/agent";
import type { Logger } from "@radar/core";

export interface PendingQuestion {
  id: number;
  text: string;
  askedAt: string;
}

const CANCEL_MESSAGE = "Execução cancelada pelo usuário. Encerre com finish.";

/**
 * Humano pelo portal: a pergunta fica pendente até ser respondida em /api/agent/answer.
 * Sem resposta em `timeoutMs`, o agente recebe instrução para encerrar.
 */
export class PortalHuman implements Human {
  private seq = 0;
  private cancelled = false;
  private current: {
    q: PendingQuestion;
    resolve: (a: { answer: string; remember?: boolean }) => void;
  } | null = null;

  constructor(
    private readonly logger: Logger,
    private readonly timeoutMs = 10 * 60_000,
  ) {}

  get pending(): PendingQuestion | null {
    return this.current?.q ?? null;
  }

  ask(question: string): Promise<{ answer: string; remember?: boolean }> {
    if (this.cancelled) return Promise.resolve({ answer: CANCEL_MESSAGE });
    this.release();
    const q = { id: ++this.seq, text: question, askedAt: new Date().toISOString() };
    this.logger.warn("agent", `pergunta para você: ${question}`, { questionId: q.id });
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.current?.q.id !== q.id) return;
        this.current = null;
        resolve({ answer: "Sem resposta do usuário. Encerre com finish explicando o que falta." });
      }, this.timeoutMs);
      this.current = {
        q,
        resolve: (a) => {
          clearTimeout(timer);
          resolve(a);
        },
      };
    });
  }

  answer(id: number, answer: string, remember = false): boolean {
    if (!this.current || this.current.q.id !== id) return false;
    const { resolve } = this.current;
    this.current = null;
    this.logger.info("agent", `você respondeu: ${answer}`, { questionId: id });
    resolve({ answer, remember });
    return true;
  }

  /** Cancela de vez: libera a pergunta pendente e recusa novas (agente parado). */
  cancel(): void {
    this.cancelled = true;
    this.release();
  }

  private release(): void {
    if (!this.current) return;
    const { resolve } = this.current;
    this.current = null;
    resolve({ answer: CANCEL_MESSAGE });
  }
}
