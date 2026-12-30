const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return RAW_API_BASE ? `${RAW_API_BASE}${normalizedPath}` : normalizedPath;
}

export async function postJson<T>(
  path: string,
  body: unknown,
  fallbackError: string
): Promise<T> {
  const resp = await fetch(apiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const contentType = resp.headers.get("content-type") || "";
  const rawText = await resp.text();
  let data: Record<string, unknown> | null = null;

  if (contentType.includes("application/json") && rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      data = null;
    }
  }

  if (!resp.ok) {
    const serverMessage =
      data && typeof data.error === "string" ? data.error : "";

    if (serverMessage) {
      throw new Error(serverMessage);
    }

    if (resp.status === 404 || resp.status === 405 || !contentType.includes("application/json")) {
      throw new Error(
        "Servidor de IA indisponível neste endereço. Configure a variável VITE_API_BASE_URL apontando para seu backend Node.js (veja DEPLOY.md ou as instruções do repositório)."
      );
    }

    throw new Error(fallbackError);
  }

  if (!data) {
    throw new Error(
      "Resposta inesperada do servidor de IA. Verifique se VITE_API_BASE_URL aponta corretamente para a API do CapStudio."
    );
  }

  return data as T;
}
