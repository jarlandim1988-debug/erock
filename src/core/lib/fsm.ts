/** Tabela de transições: para cada estado, quais podem vir depois. */
export type Transitions<S extends string> = { readonly [K in S]: readonly S[] };

export type StateListener<S extends string> = (to: S, from: S) => void;

/**
 * Máquina de estados finita.
 *
 * A mesma classe governa as telas do app e as fases da partida. Transição que
 * não está na tabela é erro na hora, com origem e destino na mensagem, em vez
 * de virar uma tela travada difícil de reproduzir.
 */
export class StateMachine<S extends string> {
  private state: S;
  private readonly transitions: Transitions<S>;
  private readonly listeners = new Set<StateListener<S>>();

  constructor(initial: NoInfer<S>, transitions: Transitions<S>) {
    this.state = initial;
    this.transitions = transitions;
  }

  get current(): S {
    return this.state;
  }

  can(to: S): boolean {
    return this.transitions[this.state].includes(to);
  }

  go(to: S): void {
    const from = this.state;
    if (!this.can(to)) throw new Error(`Transição inválida: ${from} -> ${to}`);
    this.state = to;
    for (const listener of [...this.listeners]) listener(to, from);
  }

  onChange(listener: StateListener<S>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
