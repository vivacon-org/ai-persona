export const newId: () => `${string}-${string}-${string}-${string}-${string}` = () => crypto.randomUUID();

export function stripUndefined<T extends object>(record: T): Partial<T> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as Partial<T>;
}
