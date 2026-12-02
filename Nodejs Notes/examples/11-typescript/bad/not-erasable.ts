// file: bad/not-erasable.ts
// TypeScript features that generate JavaScript. Node cannot strip them; erasableSyntaxOnly makes tsc reject them too.
export enum Status { Pending, Paid }

export class OrderService {
  constructor(private readonly repo: { save(o: unknown): void }) {}   // a "parameter property"
  place() { this.repo.save({}); }
}

export namespace Money { export const currency = 'INR'; }
