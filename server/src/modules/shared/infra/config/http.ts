/** The JSON body of a request, or {} when there is none. */
export const body = async <T>(context: { req: { json: () => Promise<T> } }): Promise<T> => ((await context.req.json().catch(() => ({}))) ?? {}) as T;
