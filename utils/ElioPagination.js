/**
 * ElioPagination – Isomorphic pagination metadata class.
 *
 * Shared between backend (to wrap DB results) and frontend (to drive UI pagination).
 *
 * Backend usage:
 *   const pagination = new ElioPagination({ page: 1, elementsPerPage: 20, totalElements: 120 })
 *   return ElioResponse.ok(rows, pagination)
 *
 * Frontend usage:
 *   const result = await api.bikes.get().pagination(20).exec()
 *   result.pagination.hasNextPage   // true
 *   result.pagination.next()        // fetch next page
 */
export default class ElioPagination {

  /**
   * @param {Object} opts
   * @param {number} opts.page            – Current page (1-indexed).
   * @param {number} opts.elementsPerPage – Items per page.
   * @param {number} opts.totalElements  – Total number of items in the full dataset.
   * @param {Function} [opts.fetchFn]    – Optional: function(page) to fetch a new page (frontend only).
   */
  constructor({ page = 1, elementsPerPage = 20, totalElements = 0, fetchFn = null } = {}) {
    this.page = page;
    this.elementsPerPage = elementsPerPage;
    this.totalElements = totalElements;
    this._fetchFn = fetchFn; // only used on frontend
  }

  // ─── Computed Properties ──────────────────────────────────────────────

  get hasNextPage() {
    return this.page * this.elementsPerPage < this.totalElements;
  }

  get hasPrevPage() {
    return this.page > 1;
  }

  get totalPages() {
    return Math.ceil(this.totalElements / this.elementsPerPage);
  }

  get offset() {
    return (this.page - 1) * this.elementsPerPage;
  }

  // ─── Navigation (frontend) ────────────────────────────────────────────

  /**
   * Fetch the next page. Returns a new result with updated pagination.
   * Requires a fetchFn to have been attached to this instance.
   */
  async next() {
    if (!this.hasNextPage) throw new Error("No next page available");
    if (!this._fetchFn) throw new Error("No fetch function attached to pagination");
    return this._fetchFn(this.page + 1);
  }

  /**
   * Fetch the previous page.
   */
  async prev() {
    if (!this.hasPrevPage) throw new Error("No previous page available");
    if (!this._fetchFn) throw new Error("No fetch function attached to pagination");
    return this._fetchFn(this.page - 1);
  }

  /**
   * Fetch a specific page.
   */
  async goTo(pageNumber) {
    if (pageNumber < 1 || pageNumber > this.totalPages) {
      throw new Error(`Page ${pageNumber} is out of range (1–${this.totalPages})`);
    }
    if (!this._fetchFn) throw new Error("No fetch function attached to pagination");
    return this._fetchFn(pageNumber);
  }

  // ─── Serialization ────────────────────────────────────────────────────

  /**
   * Returns a plain-object representation for JSON serialization.
   * Matches the philosophy.md pagination structure.
   */
  toJSON() {
    return {
      page: this.page,
      elementsPerPage: this.elementsPerPage,
      totalElements: this.totalElements,
      hasNextPage: this.hasNextPage,
      totalPages: this.totalPages,
    };
  }

  /**
   * Reconstruct an ElioPagination from a serialized toJSON() object.
   * @param {Object}   json
   * @param {Function} [fetchFn] – Optional fetch function for frontend navigation.
   */
  static fromJSON(json, fetchFn = null) {
    return new ElioPagination({
      page: json.page,
      elementsPerPage: json.elementsPerPage,
      totalElements: json.totalElements,
      fetchFn,
    });
  }
}

export { ElioPagination };
