import { compare } from 'bcrypt';

/** How much work a hash takes. */
export const hashRounds = 10;

/** Of a random value that nobody kept, made with `hashRounds`. */
const hashOfNothing =
  '$2b$10$pa7ZbegNz3V9f8Psj6rO8eT2EhG1xokyYgkoY8ryqdm2JpBVEFAAK';

/**
 * Compares a password or a code with its hash. It takes as long when there is
 * no hash, so that the time doesn't tell whether someone has an account.
 */
export async function compareSecret(secret: string, hash: string | undefined) {
  const matches = await compare(secret, hash ?? hashOfNothing);
  return hash != null && matches;
}
