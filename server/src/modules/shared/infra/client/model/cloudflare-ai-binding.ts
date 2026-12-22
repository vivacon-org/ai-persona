export type CloudflareAiMultipart = {
  multipart: {
    body: ReadableStream<Uint8Array>;
    contentType: string;
  };
};

export type CloudflareAiBinding = {
  run(model: string, input: CloudflareAiMultipart): Promise<{ image?: string }>;
};

export type CloudflareAiRestConfig = {
  accountId: string;
  apiToken: string;
};
