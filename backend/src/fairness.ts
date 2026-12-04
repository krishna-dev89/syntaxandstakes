import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';

export const fairnessAlgorithm = 'hmac-sha256-u32-v1';

export function seedCommitment(seed: string) {
  return createHash('sha256').update(Buffer.from(seed, 'hex')).digest('hex');
}

export function newProof() {
  const seed = randomBytes(32).toString('hex');
  return { id: randomUUID(), seed, commitment: seedCommitment(seed) };
}

export function fairDraw(seed: string, roundId: string) {
  const key = Buffer.from(seed, 'hex');
  let counter = 0;
  return (minOrMax: number, max?: number) => {
    const min = max === undefined ? 0 : minOrMax;
    const range = (max ?? minOrMax) - min;
    const limit = 2 ** 32 - (2 ** 32 % range);
    let value: number;
    do {
      value = createHmac('sha256', key).update(`${roundId}:${counter++}`).digest().readUInt32BE();
    } while (value >= limit);
    return min + value % range;
  };
}
