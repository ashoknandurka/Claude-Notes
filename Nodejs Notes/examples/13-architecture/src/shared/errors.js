// file: src/shared/errors.js
// Business errors carry a stable code. HTTP status is decided at the edge (the controller), not here.
export class DomainError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}
