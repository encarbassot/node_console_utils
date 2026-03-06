
export async function paginateQuery(db,{ baseQuery, countQuery, params = [], page = 1, limit = 10, maxLimit = 100 }) {
  const safePage = Number.isFinite(page) && page > 0 ? page : 1;
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, maxLimit) : 10;
  const offset = (safePage - 1) * safeLimit;

  const dataQuery = `${baseQuery} LIMIT ? OFFSET ?`;
  const rows = await db.query(dataQuery, [...params, safeLimit, offset]);
  const countResult = await db.query(countQuery, params);
  const total = countResult?.[0]?.total ?? 0;

  return {
    rows,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.ceil(total / safeLimit),
    offset,
  };
}
