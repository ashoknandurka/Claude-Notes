// Deliberate violations for scripts/check-architecture.js. Not part of the app.
import { DatabaseSync } from 'node:sqlite';
import { DomainError } from '../../shared/errors.js';
export const db = new DatabaseSync(':memory:'); export { DomainError };
