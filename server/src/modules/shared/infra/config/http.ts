/** The JSON body of a request, or {} when there is none. */
export const body = async <T>(ctx: { req: { json: () => Promise<T> } }): Promise<T> => ((await ctx.req.json().catch(() => ({}))) ?? {}) as T;
