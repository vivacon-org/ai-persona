import { queryClient } from "./query-client";
import { request, type RequestOptions } from "./request";

export function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method: string = (options.method ?? (options.json === undefined ? "GET" : "POST")).toUpperCase();
  if (method === "GET") {
    // Requests with custom headers or cancellation have independent lifetimes.
    if (path.startsWith("/api/auth/") || options.signal || options.headers || options.body)
      return request<T>(path, options);
    return queryClient.fetchQuery({ queryKey: ["api", path], queryFn: () => request<T>(path, options) });
  }
  return request<T>(path, options).then(async (data) => {
    await queryClient.invalidateQueries({ queryKey: ["api"], refetchType: "none" });
    return data;
  });
}
