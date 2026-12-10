/** Small helpers shared by the services. */
export const HOUR = 3_600_000;
export const DAY = 86_400_000;
export const newId = () => crypto.randomUUID();

export function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
