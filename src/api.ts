export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(path: string, options?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(path, {
    method: options?.method ?? (options?.body ? "POST" : "GET"),
    credentials: "same-origin",
    headers: options?.body ? { "Content-Type": "application/json" } : undefined,
    body: options?.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  const data = text ? (JSON.parse(text) as { error?: string; code?: string }) : {};
  if (!response.ok) throw new ApiError(data.error || "No se ha podido conectar.", response.status, data.code);
  return data as T;
}
