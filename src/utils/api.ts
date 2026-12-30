const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/api$/i, "");

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return RAW_API_BASE ? `${RAW_API_BASE}${normalizedPath}` : normalizedPath;
}

export async function postJson<T>(
  path: string,
  body: unknown,
  fallbackError: string
): Promise<T> {
  const targetUrl = apiUrl(path);
  let resp: Response;

  try {
    resp = await fetch(targetUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    if (!RAW_API_BASE) {
      throw new Error(
        "Não foi possível conectar ao servidor de IA local. Verifique se o backend está rodando."
      );
    }
    throw new Error(
      `Não foi possível conectar ao servidor de IA (${RAW_API_BASE}). Ele pode estar iniciando (aguarde 30–60s) ou com CORS bloqueado.`
    );
  }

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
      if (!RAW_API_BASE) {
        throw new Error(
          "VITE_API_BASE_URL não está incluída neste build do site. Crie o secret VITE_API_BASE_URL no GitHub com a URL do servidor (ex.: https://sua-api.onrender.com) e rode novamente o workflow em Actions."
        );
      }
      throw new Error(
        `O endereço configurado (${targetUrl}) não respondeu como API do CapStudio (HTTP ${resp.status}). Teste abrir ${RAW_API_BASE}/api/health no navegador.`
      );
    }

    throw new Error(fallbackError);
  }

  if (!data) {
    throw new Error(
      `Resposta inesperada de ${RAW_API_BASE || "localhost"}. Teste abrir ${RAW_API_BASE || ""}/api/health no navegador.`
    );
  }

  return data as T;
}
