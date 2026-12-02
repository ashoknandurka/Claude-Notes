// file: src/modules/auth/auth.service.js
import { randomUUID } from 'node:crypto';
import { AppError, unauthenticated } from '#lib/errors';
import { hashPassword, needsRehash, verifyPassword } from '#lib/passwords';
import { hashToken, newRefreshToken, signAccessToken } from '#lib/tokens';

export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 3600 * 1000;

export function createAuthService({ users, refreshTokens, config, now = Date.now }) {
  // Verifying against this when the email is unknown makes both cases take the same time.
  const dummyHash = hashPassword(randomUUID());

  async function issueTokens(user, family = randomUUID()) {
    const refreshToken = newRefreshToken();
    await refreshTokens.save(hashToken(refreshToken), { userId: user.id, family, expiresAt: now() + REFRESH_TOKEN_TTL_MS });
    return { accessToken: await signAccessToken(user, config.accessTokenKey, { now: now() }), refreshToken };
  }

  return {
    async register({ email, password }) {
      if (await users.findByEmail(email)) {
        // Saying "already registered" reveals who has an account. A real app sends an email instead
        // and answers the same way in both cases. Here the conflict is reported to keep the example small.
        throw new AppError(409, 'EMAIL_TAKEN', 'This email is already registered');
      }
      const user = await users.insert({ email, passwordHash: await hashPassword(password) });
      return { id: user.id, email: user.email, role: user.role };
    },

    async login({ email, password }) {
      const user = await users.findByEmail(email);
      const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
      // One message for both "no such user" and "wrong password".
      if (!user || !ok) throw unauthenticated('Invalid email or password');
      if (needsRehash(user.passwordHash)) await users.updatePasswordHash(user.id, await hashPassword(password));
      return { user, ...(await issueTokens(user)) };
    },

    // Rotation: every refresh token works once. Reusing one means it was stolen, so the whole family is revoked.
    async refresh(refreshToken) {
      const hash = hashToken(refreshToken ?? '');
      const stored = await refreshTokens.find(hash);
      if (!stored || stored.expiresAt <= now()) throw unauthenticated('Invalid refresh token');
      if (!(await refreshTokens.markUsed(hash, now()))) {
        await refreshTokens.revokeFamily(stored.family);
        throw unauthenticated('Refresh token reuse detected; please log in again');
      }
      const user = await users.findById(stored.userId);
      if (!user) throw unauthenticated('Invalid refresh token');
      return issueTokens(user, stored.family);
    },

    async logout(refreshToken) {
      const stored = refreshToken && (await refreshTokens.find(hashToken(refreshToken)));
      if (stored) await refreshTokens.revokeFamily(stored.family);
    },

    async logoutEverywhere(userId) {
      await refreshTokens.revokeUser(userId);
    },
  };
}
