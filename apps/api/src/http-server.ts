type ApiServerOptions = {
  hostname: string;
  port: number;
  fetch: (request: Request, server: Bun.Server<unknown>) => Response | Promise<Response>;
};

export const apiRequestBodyLimitBytes = 5 * 1024 * 1024;

export function serveApi(options: ApiServerOptions) {
  return Bun.serve({ ...options, maxRequestBodySize: apiRequestBodyLimitBytes });
}
