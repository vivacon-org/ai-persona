export const DAY: 86400000 = 86_400_000;

export interface Clock {
  now(): number;
}
