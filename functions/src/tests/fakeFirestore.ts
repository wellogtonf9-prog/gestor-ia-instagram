/**
 * Firestore FALSO em memória, só para testes (o emulador oficial não baixa neste ambiente).
 *
 * Reproduz o que importa para provar o orçamento:
 *  - transações OTIMISTAS: leem versões, gravam no commit e REPETEM se outro mudou o mesmo documento;
 *  - leituras cedem o controle (setImmediate) para que transações paralelas realmente se intercalem;
 *  - "todas as leituras antes das escritas", como no Firestore real;
 *  - FieldValue.increment / arrayUnion / delete, Timestamp, collectionGroup com where/limit.
 * NÃO reproduz regras de segurança nem índices.
 */
type Data = Record<string, any>;

const isPlain = (v: unknown): v is Data =>
  typeof v === "object" && v !== null && Object.getPrototypeOf(v) === Object.prototype;

function clone<T>(v: T): T {
  if (Array.isArray(v)) return v.map(clone) as unknown as T;
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) as T;
  return v; // Timestamp e primitivos são imutáveis
}

const DELETE = Symbol("delete");

function resolveValue(existing: any, v: any, merge: boolean): any {
  const name = v?.constructor?.name;
  if (name === "NumericIncrementTransform") return (typeof existing === "number" ? existing : 0) + v.operand;
  if (name === "ArrayUnionTransform") {
    const base: any[] = Array.isArray(existing) ? [...existing] : [];
    for (const e of v.elements) if (!base.includes(e)) base.push(e);
    return base;
  }
  if (name === "DeleteTransform") return DELETE;
  if (name === "ServerTimestampTransform") return new Date();
  if (isPlain(v)) return resolveObject(merge && isPlain(existing) ? existing : {}, v, merge);
  return v;
}

function resolveObject(existing: Data, patch: Data, merge: boolean): Data {
  const out: Data = merge ? clone(existing) : {};
  for (const [k, v] of Object.entries(patch)) {
    const r = resolveValue(out[k], v, merge);
    if (r === DELETE) delete out[k];
    else out[k] = r;
  }
  return out;
}

interface Stored {
  data: Data;
  version: number;
}

class Snap {
  constructor(
    public ref: DocRef,
    private stored: Stored | undefined,
  ) {}
  get id() {
    return this.ref.id;
  }
  get exists() {
    return this.stored !== undefined;
  }
  data(): Data | undefined {
    return this.stored ? clone(this.stored.data) : undefined;
  }
}

export class DocRef {
  constructor(
    public db: FakeFirestore,
    public path: string,
  ) {}
  get id() {
    return this.path.split("/").pop()!;
  }
  get parent(): ColRef {
    return new ColRef(this.db, this.path.split("/").slice(0, -1).join("/"));
  }
  async get() {
    await this.db.jitter();
    return new Snap(this, this.db.store.get(this.path));
  }
  async set(data: Data, opts?: { merge?: boolean }) {
    await this.db.jitter(); // latência de rede até o servidor gravar
    this.db.commit([{ kind: "set", ref: this, data, merge: !!opts?.merge }]);
  }
  async delete() {
    await this.db.jitter();
    this.db.commit([{ kind: "delete", ref: this }]);
  }
}

export class ColRef {
  constructor(
    public db: FakeFirestore,
    public path: string,
  ) {}
  get id() {
    return this.path.split("/").pop()!;
  }
  get parent(): DocRef | null {
    const segs = this.path.split("/");
    return segs.length < 2 ? null : new DocRef(this.db, segs.slice(0, -1).join("/"));
  }
  doc(id?: string) {
    return new DocRef(this.db, `${this.path}/${id ?? Math.random().toString(36).slice(2, 12) + Date.now().toString(36)}`);
  }
}

type Op =
  | { kind: "set"; ref: DocRef; data: Data; merge: boolean }
  | { kind: "update"; ref: DocRef; data: Data }
  | { kind: "delete"; ref: DocRef };

class Query {
  private filters: { field: string; op: string; value: any }[] = [];
  private max = Infinity;
  constructor(
    private db: FakeFirestore,
    private groupId: string,
  ) {}
  where(field: string, op: string, value: any) {
    this.filters.push({ field, op, value });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  async get() {
    const docs: Snap[] = [];
    for (const [path, stored] of this.db.store) {
      const segs = path.split("/");
      if (segs[segs.length - 2] !== this.groupId) continue;
      const ok = this.filters.every((f) => {
        const v = f.field.split(".").reduce((o: any, k) => o?.[k], stored.data);
        const a = typeof v?.toMillis === "function" ? v.toMillis() : v;
        const b = typeof f.value?.toMillis === "function" ? f.value.toMillis() : f.value;
        if (f.op === "==") return a === b;
        if (f.op === "<") return a < b;
        if (f.op === ">") return a > b;
        throw new Error(`operador não suportado no fake: ${f.op}`);
      });
      if (ok) docs.push(new Snap(new DocRef(this.db, path), stored));
      if (docs.length >= this.max) break;
    }
    return { docs, size: docs.length };
  }
}

class Tx {
  reads = new Map<string, number>();
  ops: Op[] = [];
  constructor(private db: FakeFirestore) {}
  async get(ref: DocRef) {
    if (this.ops.length > 0) throw new Error("Firestore: todas as leituras devem vir antes das escritas.");
    await this.db.jitter(); // cede o controle: permite intercalar transações
    const stored = this.db.store.get(ref.path);
    this.reads.set(ref.path, stored?.version ?? 0);
    return new Snap(ref, stored ? { data: clone(stored.data), version: stored.version } : undefined);
  }
  set(ref: DocRef, data: Data, opts?: { merge?: boolean }) {
    this.ops.push({ kind: "set", ref, data, merge: !!opts?.merge });
    return this;
  }
  update(ref: DocRef, data: Data) {
    this.ops.push({ kind: "update", ref, data });
    return this;
  }
  delete(ref: DocRef) {
    this.ops.push({ kind: "delete", ref });
    return this;
  }
  conflicts(): boolean {
    for (const [path, version] of this.reads) {
      if ((this.db.store.get(path)?.version ?? 0) !== version) return true;
    }
    return false;
  }
}

export class FakeFirestore {
  store = new Map<string, Stored>();
  private seed = 42;
  /** Atraso variável (0–3 ms, determinístico) em cada leitura: força transações a se intercalarem de verdade. */
  async jitter() {
    this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff;
    await new Promise((r) => setTimeout(r, this.seed % 4));
  }
  /** Quantas vezes uma transação precisou ser repetida por conflito (prova que houve intercalação). */
  conflicts = 0;

  doc(path: string) {
    return new DocRef(this, path);
  }
  collection(path: string) {
    return new ColRef(this, path);
  }
  collectionGroup(id: string) {
    return new Query(this, id);
  }

  /** Aplica as operações de forma atômica (JS é single-thread). */
  commit(ops: Op[]) {
    for (const op of ops) {
      const prev = this.store.get(op.ref.path);
      if (op.kind === "delete") {
        this.store.delete(op.ref.path);
        continue;
      }
      if (op.kind === "update") {
        if (!prev) throw new Error(`update em documento inexistente: ${op.ref.path}`);
        this.store.set(op.ref.path, { data: resolveObject(prev.data, op.data, true), version: prev.version + 1 });
        continue;
      }
      const data = resolveObject(prev?.data ?? {}, op.data, op.merge);
      this.store.set(op.ref.path, { data, version: (prev?.version ?? 0) + 1 });
    }
  }

  async runTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 30; attempt++) {
      const tx = new Tx(this);
      const result = await fn(tx);
      await this.jitter(); // latência entre a última leitura e o commit no servidor
      if (tx.conflicts()) {
        this.conflicts++;
        continue;
      }
      this.commit(tx.ops);
      return result;
    }
    throw new Error("Contenção excessiva: transação não conseguiu confirmar.");
  }

  /** Helper de teste: lê o documento direto. */
  read(path: string): Data | undefined {
    const s = this.store.get(path);
    return s ? clone(s.data) : undefined;
  }
}
