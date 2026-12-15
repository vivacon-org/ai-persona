export function placeholders(count: number): string {
  return Array(count).fill("?").join(",");
}
