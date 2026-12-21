// Keep the project in the path and preserve reusable query parameters on navigation.

export function canvasPageHref(
  projectId: string,
  search: string | URLSearchParams | Record<string, string | string[] | undefined> = "",
): string {
  return `/app/canvas/${encodeURIComponent(projectId)}${canvasQuery(search)}`;
}

export function canvasDashboardHref(search: string | URLSearchParams = ""): string {
  return `/app/canvas${canvasQuery(search)}`;
}

function canvasQuery(search: Parameters<typeof searchParamsOf>[0]): string {
  const params = searchParamsOf(search);
  params.delete("template");
  params.delete("id");
  const query = params.toString();
  return query ? `?${query}` : "";
}

function searchParamsOf(
  search: string | URLSearchParams | Record<string, string | string[] | undefined>,
): URLSearchParams {
  if (typeof search === "string") return new URLSearchParams(search.replace(/^\?/, ""));
  if (search instanceof URLSearchParams) return new URLSearchParams(search);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (typeof value === "string") params.append(key, value);
    else if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    }
  }
  return params;
}
