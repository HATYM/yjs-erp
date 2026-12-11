import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Tx } from "../db";
import type { Role } from "../permissions";

export async function createUser(tx: Tx, u: { name: string; phone?: string; email: string; role: Role; password: string; mustChangePassword?: boolean }) {
  const id = randomUUID();
  return tx.user.create({
    data: {
      id, name: u.name, phone: u.phone ?? "", email: u.email.toLowerCase(), role: u.role, emailVerified: true, mustChangePassword: u.mustChangePassword ?? true,
      accounts: { create: { accountId: id, providerId: "credential", password: await hashPassword(u.password) } },
    },
  });
}
