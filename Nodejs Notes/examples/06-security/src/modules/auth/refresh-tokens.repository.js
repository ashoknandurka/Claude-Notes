// file: src/modules/auth/refresh-tokens.repository.js
// Stores refresh tokens by hash. Each login starts a "family"; each refresh replaces the token within it.
export function createRefreshTokensRepository() {
  const tokens = new Map();      // hash -> { userId, family, expiresAt, usedAt }
  return {
    async save(hash, data) { tokens.set(hash, { ...data, usedAt: null }); },
    async find(hash) { const t = tokens.get(hash); return t ? { ...t } : null; },
    // Marks a token as used. Returns false if it was already used: the check and the change are one step.
    async markUsed(hash, at) {
      const t = tokens.get(hash);
      if (!t || t.usedAt) return false;
      t.usedAt = at;
      return true;
    },
    async revokeFamily(family) {
      for (const [hash, t] of tokens) if (t.family === family) tokens.delete(hash);
    },
    async revokeUser(userId) {
      for (const [hash, t] of tokens) if (t.userId === userId) tokens.delete(hash);
    },
  };
}
