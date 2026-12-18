/** Query parameters preserved while paging the purchases list. */
export interface PurchasesQueryParams {
  from?: string;
  to?: string;
  baseId?: string;
  equipmentTypeId?: string;
  q?: string;
  sort?: string;
  order?: string;
  pageSize?: string;
}

export function purchasesHref(
  query: PurchasesQueryParams,
  page: number,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string" && value.length > 0) params.set(key, value);
  }
  if (page > 1) {
    params.set("page", String(page));
  } else {
    params.delete("page");
  }
  const search = params.toString();
  return search ? `/purchases?${search}` : "/purchases";
}
