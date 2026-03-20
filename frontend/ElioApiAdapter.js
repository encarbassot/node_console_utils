// ElioApiAdapter.js
// Frontend adapter for ElioApi
// Stateful, JWT-aware, DX-friendly – makes the backend feel like a local ORM.
//
// Usage:
//   import { ElioApiAdapter } from 'elioapi/frontend'
//
//   const api = ElioApiAdapter.create({ apiUrl: 'http://localhost:3000' })
//
//   // Auth
//   const { success, data, error } = await api.auth.login({ email, password })
//   await api.auth.logout()
//
//   // Models via Proxy (any model name works)
//   const { data: users } = await api.users.get()
//   const { data: user  } = await api.users.find(id)
//   const { data: entry } = await api.users.create({ name, email })
//   await api.users.update(id, { name })
//   await api.users.delete(id)
//
//   // Query builder
//   const { data, pagination } = await api.users
//     .where('active', true)
//     .orderBy('name')
//     .paginate()
//
//   // Custom routes
//   const result = await api.entries.route('export').input({ format: 'csv' }).execRoute()

// ─── Token helpers ────────────────────────────────────────────────────────────
// Access token: stored in localStorage (read by JS to attach Authorization header)
// Refresh token: httpOnly cookie set by the server – JS never touches it

const ACCESS_KEY = 'elioapi_access_token';

function getAccessToken()       { return localStorage.getItem(ACCESS_KEY); }
function setAccessToken(token)  { localStorage.setItem(ACCESS_KEY, token); }
function clearAccessToken()     { localStorage.removeItem(ACCESS_KEY); }

// ─── Default transport (fetch) ────────────────────────────────────────────────
// credentials: 'include' is required so the browser sends the httpOnly
// refresh_token cookie on cross-origin requests (e.g. :5173 → :3000)

async function defaultTransport({ url, method = 'GET', headers = {}, body, timeout = 15000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'include',
      signal: controller.signal,
    });
    return res.json();
  } catch (err) {
    if (err.name === 'AbortError') {
      return { success: false, error: { code: 'TIMEOUT', message: 'Request timed out' } };
    }
    return { success: false, error: { code: 'NETWORK_ERROR', message: err.message } };
  } finally {
    clearTimeout(timer);
  }
}

// ─── Response normalizer ──────────────────────────────────────────────────────
// Every public method returns { success, data, error, pagination }

function normalize(json) {
  return {
    success:    json?.success    ?? false,
    data:       json?.data       ?? null,
    error:      json?.error      ?? null,
    pagination: json?.pagination ?? null,
  };
}

// ─── Auth namespace ───────────────────────────────────────────────────────────

class AuthNamespace {
  constructor(adapter) {
    this._a = adapter;
  }

  /**
   * Login with email + password.
   * Tokens are stored automatically – no manual handling needed.
   * @returns {{ success, data: { user, accessToken, refreshToken, ... }, error }}
   */
  async login({ email, password }) {
    const json = await this._a._request({
      path:   '/auth/login',
      method: 'POST',
      body:   { email, password },
      auth:   false,
    });
    // Server sets httpOnly refresh_token cookie automatically.
    // We only store the access token on the client side.
    if (json.success && json.data?.accessToken) {
      setAccessToken(json.data.accessToken);
      this._a._notifyUser(json.data.user ?? null);
    }
    return normalize(json);
  }

  /**
   * Try to restore a session on app startup using the httpOnly refresh_token
   * cookie. The browser sends it automatically – no JS interaction needed.
   * Call this once on mount (ElioAuthProvider does it for you).
   * @returns {{ success: boolean, user: object|null }}
   */
  async tryAutoLogin() {
    const json = await this._a._request({
      path:   '/auth/refresh',
      method: 'POST',
      auth:   false,
    });
    if (json?.success && json.data?.accessToken) {
      setAccessToken(json.data.accessToken);
      const user = json.data.user ?? null;
      if (user) this._a._notifyUser(user);
      return { success: true, user };
    }
    return { success: false, user: null };
  }

  /**
   * Subscribe to auth state changes (login / logout / silent refresh).
   * Returns an unsubscribe function.
   *
   * @param {(user: object|null) => void} fn
   * @returns {() => void} unsubscribe
   */
  onUserChange(fn) {
    this._a._userListeners.push(fn);
    return () => {
      this._a._userListeners = this._a._userListeners.filter(l => l !== fn);
    };
  }

  /**
   * Login with an existing JWT (e.g. restored from localStorage).
   * Stores the token and fetches current user info.
   * @returns {{ success, data: user, error }}
   */
  async loginWithToken(token) {
    setAccessToken(token);
    const json = await this._a._request({ path: '/auth/me' });
    if (!json.success) clearAccessToken();
    return normalize(json);
  }

  /**
   * Exchange refresh token for a new access token.
   * The refresh token is sent automatically via the httpOnly cookie –
   * no manual token handling needed.
   * Called automatically on 401 – you rarely need this directly.
   * @returns {{ success, data: { accessToken, ... }, error }}
   */
  async refresh() {
    const json = await this._a._request({
      path:   '/auth/refresh',
      method: 'POST',
      auth:   false,  // no Authorization header needed; cookie is sent by browser
    });
    if (json.success && json.data?.accessToken) {
      setAccessToken(json.data.accessToken);
    } else {
      clearAccessToken();
    }
    return normalize(json);
  }

  /**
   * Fetch the currently authenticated user.
   * @returns {{ success, data: user, error }}
   */
  async me() {
    return normalize(await this._a._request({ path: '/auth/me' }));
  }

  /**
   * Logout: clears the access token from localStorage and asks the server
   * to clear the httpOnly refresh_token cookie.
   */
  async logout() {
    clearAccessToken();
    this._a._cache = {};
    this._a._notifyUser(null);
    // Best-effort: tell the server to clear the cookie (fire-and-forget)
    await this._a._request({ path: '/auth/logout', method: 'POST', auth: false }).catch(() => {});
    return { success: true, data: null, error: null, pagination: null };
  }

  /** Returns true if an access token is currently stored. */
  isAuthenticated() {
    return Boolean(getAccessToken());
  }

  /** Raw access token – useful for legacy code that needs to pass it manually. */
  getToken() {
    return getAccessToken();
  }
}

// ─── Query builder ────────────────────────────────────────────────────────────

class QueryBuilder {
  constructor(adapter, modelName) {
    this._a         = adapter;
    this._model     = modelName;
    this._filters   = [];
    this._sort      = [];
    this._limit     = null;
    this._offset    = null;
    this._page      = null;
    this._select    = null;
    this._with      = [];
    this._route     = null;
    this._input     = undefined;
    this._asClass   = null;      // hydration class
  }

  // ── Hydration ──────────────────────────────────────────────────────────────

  /**
   * Hydrate response data into class instances.
   * Works with ElioEntity subclasses or any class whose constructor accepts a plain object.
   *
   * @param {Function} ModelClass – Constructor to instantiate
   * @returns {this}
   *
   * @example
   *   const { data: tasks } = await api.tasks.get().as(Task)
   *   tasks[0].toggle()  // class method works
   */
  as(ModelClass) {
    this._asClass = ModelClass;
    return this;
  }

  /** @internal Apply hydration to a normalized response */
  _hydrate(response) {
    if (!this._asClass || !response.success || !response.data) return response;
    const Cls = this._asClass;
    if (Array.isArray(response.data)) {
      response.data = response.data.map(item => new Cls(item));
    } else if (typeof response.data === 'object') {
      response.data = new Cls(response.data);
    }
    return response;
  }

  // ── Filters ────────────────────────────────────────────────────────────────

  /** .where('field', value)  or  .where('field', 'op', value) */
  where(field, opOrValue, value) {
    if (value === undefined) {
      this._filters.push({ field, op: 'eq', value: opOrValue });
    } else {
      this._filters.push({ field, op: opOrValue, value });
    }
    return this;
  }

  /** .filter({ field: value, ... })  – shorthand for multiple where() calls */
  filter(obj) {
    Object.entries(obj).forEach(([field, val]) => {
      this._filters.push({ field, op: 'eq', value: val });
    });
    return this;
  }

  whereIn(field, values) {
    this._filters.push({ field, op: 'in', value: values });
    return this;
  }

  whereNull(field) {
    this._filters.push({ field, op: 'null' });
    return this;
  }

  // ── Sorting / paging ───────────────────────────────────────────────────────

  orderBy(field, dir = 'asc') { this._sort.push({ field, dir }); return this; }
  limit(n)   { this._limit  = n; return this; }
  offset(n)  { this._offset = n; return this; }
  page(n)    { this._page   = n; return this; }
  select(fields) { this._select = fields; return this; }
  with(relation) { this._with.push(relation); return this; }

  // ── Reads ──────────────────────────────────────────────────────────────────

  /** Fetch all matching records.
   *  @returns {{ success, data: T[], error }}
   */
  async get() {
    return this._hydrate(normalize(await this._query('get')));
  }

  /** Fetch the first matching record.
   *  @returns {{ success, data: T|null, error }}
   */
  async first() {
    const json = await this._query('get');
    const normalized = normalize(json);
    if (normalized.success && Array.isArray(normalized.data)) {
      normalized.data = normalized.data[0] ?? null;
    }
    return this._hydrate(normalized);
  }

  /** Fetch by primary key.
   *  @returns {{ success, data: T, error }}
   */
  async find(id) {
    return this._hydrate(normalize(await this._a._request({ path: `/${this._model}/${id}` })));
  }

  /** Fetch with pagination metadata.
   *  @returns {{ success, data: T[], error, pagination }}
   */
  async paginate() {
    return this._hydrate(normalize(await this._query('paginate')));
  }

  // ── Writes ─────────────────────────────────────────────────────────────────

  async create(data) {
    return this._hydrate(normalize(await this._a._request({ path: `/${this._model}/create`, method: 'POST', body: data })));
  }

  async update(id, data) {
    return normalize(await this._a._request({ path: `/${this._model}/update`, method: 'POST', body: { id, ...data } }));
  }

  async delete(id) {
    return normalize(await this._a._request({ path: `/${this._model}/delete`, method: 'POST', body: { id } }));
  }

  async deleteMany(ids) {
    return normalize(await this._a._request({ path: `/${this._model}/deleteMany`, method: 'POST', body: { ids } }));
  }

  async updateMany({ filter, data }) {
    return normalize(await this._a._request({ path: `/${this._model}/updateMany`, method: 'POST', body: { filter, data } }));
  }

  // ── Custom routes ──────────────────────────────────────────────────────────

  route(name) { this._route = name; return this; }
  input(data) { this._input = data; return this; }

  async execRoute() {
    if (!this._route) throw new Error('No route specified. Call .route(name) first.');
    return normalize(await this._a._request({
      path:   `/${this._model}/route/${this._route}`,
      method: 'POST',
      body:   this._input,
    }));
  }

  // ── Internal ───────────────────────────────────────────────────────────────

  async _query(type) {
    return this._a._request({
      path:   `/${this._model}/query`,
      method: 'POST',
      body: {
        type,
        filters: this._filters,
        sort:    this._sort,
        limit:   this._limit,
        offset:  this._offset,
        page:    this._page,
        select:  this._select,
        with:    this._with,
      },
    });
  }
}

// ─── Main adapter ─────────────────────────────────────────────────────────────

export class ElioApiAdapter {
  /**
   * @param {Object}   options
   * @param {string}   options.apiUrl          - Base URL, e.g. 'http://localhost:3000'
   * @param {Function} [options.transport]     - Custom fetch function (for testing / SSR)
   * @param {Function} [options.onUnauthorized]- Called when refresh token is also expired
   */
  constructor({ apiUrl, transport = defaultTransport, onUnauthorized = null }) {
    this._baseUrl        = apiUrl;
    this._transport      = transport;
    this._onUnauthorized = onUnauthorized;
    this._refreshing     = null;   // in-flight refresh promise (deduplicated)
    this._cache          = {};
    this._userListeners  = [];     // auth-state subscribers

    this.auth = new AuthNamespace(this);
  }

  /** Push a new user (or null on logout) to all registered listeners. */
  _notifyUser(user) {
    this._userListeners.forEach(fn => fn(user));
  }

  // ── Public factory ─────────────────────────────────────────────────────────

  /**
   * Create an adapter instance wrapped in a Proxy so that any unknown property
   * access returns a QueryBuilder for that model name.
   *
   *   const api = ElioApiAdapter.create({ apiUrl: '...' })
   *   api.users.where('active', true).get()  // ← no .model() needed
   */
  static create({ apiUrl, transport, onUnauthorized } = {}) {
    const adapter = new ElioApiAdapter({ apiUrl, transport, onUnauthorized });
    return new Proxy(adapter, {
      get(target, prop, receiver) {
        // Expose real properties first (auth, _baseUrl, model, …)
        if (prop in target) return Reflect.get(target, prop, receiver);
        // Map unknown string props to model query builders: api.users → QueryBuilder('users')
        if (typeof prop === 'string' && !prop.startsWith('_')) {
          return new QueryBuilder(target, prop);
        }
        return undefined;
      },
    });
  }

  // ── Model shorthand (no Proxy needed) ─────────────────────────────────────

  /** @returns {QueryBuilder} */
  model(name) {
    return new QueryBuilder(this, name);
  }

  // ── Auth helpers ───────────────────────────────────────────────────────────

  isAuthenticated() { return this.auth.isAuthenticated(); }
  getAccessToken()  { return getAccessToken(); }

  // ── Raw request helpers ───────────────────────────────────────────────────
  // For calling hand-written backend routes (not model query endpoints).
  //
  //   const { success, data } = await api.get('/tasks')
  //   const { success, data } = await api.get('/tasks', { page: 2 })  // query params
  //   const { success, data } = await api.post('/tasks', { title: 'hello' })

  /** GET /{path}[?params] */
  async get(path, params) {
    let url = path;
    if (params && Object.keys(params).length) {
      url += '?' + new URLSearchParams(params).toString();
    }
    return normalize(await this._request({ path: url, method: 'GET' }));
  }

  /** POST /{path} with optional body */
  async post(path, body) {
    return normalize(await this._request({ path, method: 'POST', body }));
  }

  // ── Core request (with auto-refresh) ──────────────────────────────────────

  async _request({ path, method = 'GET', body, auth = true, _retry = false }) {
    const headers = { 'Content-Type': 'application/json' };
    if (auth) {
      const token = getAccessToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }

    const json = await this._transport({
      url: `${this._baseUrl}${path}`,
      method,
      headers,
      body,
    });

    // Auto-refresh: if access token expired, try once with a fresh token
    const isUnauthorized = !json?.success &&
      (json?.error?.code === 'UNAUTHORIZED' || json?.httpStatus === 401);

    if (isUnauthorized && auth && !_retry) {
      const refreshed = await this._tryRefresh();
      if (refreshed) {
        return this._request({ path, method, body, auth, _retry: true });
      }
      if (this._onUnauthorized) this._onUnauthorized();
    }

    return json;
  }

  /**
   * Deduplicated token refresh – multiple concurrent 401s won't spam /auth/refresh.
   * The httpOnly refresh_token cookie is sent automatically by the browser.
   */
  async _tryRefresh() {
    if (this._refreshing) return this._refreshing;

    this._refreshing = (async () => {
      try {
        const json = await this._transport({
          url:     `${this._baseUrl}/auth/refresh`,
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          // No body – refresh token arrives via httpOnly cookie
        });
        if (json?.success && json.data?.accessToken) {
          setAccessToken(json.data.accessToken);
          // Propagate refreshed user to any listeners (e.g. auth context)
          if (json.data?.user) this._notifyUser(json.data.user);
          return true;
        }
        clearAccessToken();
        return false;
      } catch {
        clearAccessToken();
        return false;
      } finally {
        this._refreshing = null;
      }
    })();

    return this._refreshing;
  }
}

// ─── Re-export utilities ──────────────────────────────────────────────────────
export { ElioApiAdapter as default };
