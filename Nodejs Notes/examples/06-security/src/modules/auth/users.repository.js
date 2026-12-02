// file: src/modules/auth/users.repository.js
// In memory for the example. Emails are stored lower-case and unique.
export function createUsersRepository() {
  const byId = new Map();
  let nextId = 1;
  return {
    async insert({ email, passwordHash, role = 'customer' }) {
      const user = { id: nextId++, email, passwordHash, role };
      byId.set(user.id, user);
      return { ...user };
    },
    async findByEmail(email) {
      for (const u of byId.values()) if (u.email === email) return { ...u };
      return null;
    },
    async findById(id) {
      const u = byId.get(id);
      return u ? { ...u } : null;
    },
    async updatePasswordHash(id, passwordHash) {
      byId.get(id).passwordHash = passwordHash;
    },
  };
}
