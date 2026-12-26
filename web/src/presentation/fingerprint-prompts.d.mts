export type FingerprintChallenge = {
  expected_count: number;
  prompt: string;
  id?: string;
};
export const initialChallenges: FingerprintChallenge[];
export function generateChallenges(count?: number): FingerprintChallenge[];
export function parseNumbers(value: string): number[];
