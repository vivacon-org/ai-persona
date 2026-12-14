/** Small helpers shared by the services. */
export const HOUR: 3600000 = 3_600_000;
export const DAY: 86400000 = 86_400_000;
export const newId: () => `${string}-${string}-${string}-${string}-${string}` = () => crypto.randomUUID();

export function stripUndefined<T extends object>(record: T): Partial<T> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as Partial<T>;
}
