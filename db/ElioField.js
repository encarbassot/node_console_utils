/**
 * ElioField – Chainable field definition builder.
 *
 * Replaces Joi entirely. ElioField has:
 *   - Type system (string, number, boolean, date, ref, img, file, hex, enum, raw)
 *   - Validation rules (required, optional, email, min, max, pattern)
 *   - Field groups (public, private, create, update, login, ...)
 *   - SQL schema generation (toSQL, toSchemaEntry)
 *   - Frontend metadata (toJSON)
 *   - Native validation (validate)
 *
 * Usage:
 *   ElioField.string().email().required().unique()
 *   ElioField.number().default(0).optional()
 *   ElioField.ref(CompanyModel).private()
 *   ElioField.hex(6)
 *   ElioField.enum(["admin", "user"]).default("user")
 */
export default class ElioField {

  // ─── Constructor ──────────────────────────────────────────────────────
  constructor(type, meta = {}) {
    this._type     = type;
    this._required = false;
    this._optional = false;
    this._groups   = [];
    this._unique   = false;
    this._primary  = false;
    this._default  = undefined;
    this._rules    = [];           // [{ name, args }]
    this._ref      = meta.model || null;
    this._meta     = { ...meta };
    this._sqlOverride = null;
    delete this._meta.model;
  }

  // ─── Static Type Factories ────────────────────────────────────────────

  static string()      { return new ElioField("string"); }
  static number()      { return new ElioField("number"); }
  static boolean()     { return new ElioField("boolean"); }
  static date()        { return new ElioField("date"); }
  static text()        { return new ElioField("text"); }
  static ref(model)    { return new ElioField("ref", { model }); }
  static img()         { return new ElioField("img"); }
  static file()        { return new ElioField("file"); }
  static hex(length=6) { return new ElioField("hex", { length }); }

  static enum(values) {
    const f = new ElioField("enum");
    f._meta.enumValues = values;
    return f;
  }

  /** UUID field — CHAR(36) with auto-generation on insert when absent. */
  static uuid() {
    const f = new ElioField("uuid");
    f._autoUUID = true;
    return f;
  }

  /** Raw SQL type passthrough — for id (CHAR(36)), DATETIME, etc. */
  static raw(sqlType) {
    const f = new ElioField("raw");
    f._sqlOverride = sqlType;
    return f;
  }

  // ─── Base Fields ──────────────────────────────────────────────────────

  static get _baseFields() {
    return {
      id:         ElioField.uuid().primary(),
      active:     ElioField.boolean().default(true),
      created_at: ElioField.raw("DATETIME").default("CURRENT_TIMESTAMP"),
      updated_at: ElioField.raw("DATETIME").default("CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"),
    };
  }

  // ─── Chainable Modifiers ──────────────────────────────────────────────

  required() { this._required = true;  this._optional = false; return this; }
  optional() { this._optional = true;  this._required = false; return this; }
  unique()   { this._unique   = true;  return this; }
  primary()  { this._primary  = true;  return this; }
  /** Mark field as immutable — cannot be changed after creation. */
  immutable() { this._immutable = true; return this; }

  /** Mark field as read-only — cannot be set by the client (server-managed). */
  readonly() { this._readonly = true; return this; }

  /** Mark field as editable — explicit opt-in for clarity (default behavior). */
  editable() { this._editable = true; return this; }
  default(value) { this._default = value; return this; }

  group(name) {
    if (!this._groups.includes(name)) this._groups.push(name);
    return this;
  }

  /** Shorthand for .group("private") */
  private() { return this.group("private"); }

  /** Shorthand for .group("public") */
  public()  { return this.group("public"); }

  // ─── Validation Rule Modifiers ────────────────────────────────────────

  email()                  { this._rules.push({ name: "email"   }); return this; }
  min(n)                   { this._rules.push({ name: "min",     args: [n] }); return this; }
  max(n)                   { this._rules.push({ name: "max",     args: [n] }); return this; }
  pattern(regex, label)    { this._rules.push({ name: "pattern", args: [regex, label] }); return this; }


  // ─── Native Validation ────────────────────────────────────────────────

  /**
   * Validate a single value against this field's rules.
   *
   * @param   {*}      rawValue  – The value to validate.
   * @param   {string} fieldName – Field name (for error messages).
   * @returns {{ value: *, error: string|null }}
   */
  validate(rawValue, fieldName = "field") {
    const absent = rawValue === undefined || rawValue === null || rawValue === "";

    // Required / optional
    if (absent) {
      if (this._required) return { value: undefined, error: `${fieldName} is required` };
      if (this._default !== undefined) return { value: this._default, error: null };
      return { value: undefined, error: null }; // optional and absent → skip
    }

    let value = rawValue;

    // Type coercion + base type check
    const typeError = this._checkType(value, fieldName);
    if (typeError) return { value: undefined, error: typeError };

    // Coerce types for usability
    value = this._coerce(value);

    // Rule-based validation
    for (const rule of this._rules) {
      const ruleError = this._checkRule(rule, value, fieldName);
      if (ruleError) return { value: undefined, error: ruleError };
    }

    return { value, error: null };
  }

  _checkType(value, fieldName) {
    switch (this._type) {
      case "string":
      case "text":
      case "img":
      case "file":
      case "hex":
        if (typeof value !== "string") return `${fieldName} must be a string`;
        break;
      case "number":
        if (typeof value !== "number" && isNaN(Number(value)))
          return `${fieldName} must be a number`;
        break;
      case "boolean":
        if (typeof value !== "boolean" && value !== "true" && value !== "false" && value !== 0 && value !== 1)
          return `${fieldName} must be a boolean`;
        break;
      case "date":
        if (isNaN(Date.parse(value))) return `${fieldName} must be a valid date`;
        break;
      case "ref":
        if (typeof value !== "string") return `${fieldName} must be a string (UUID ref)`;
        break;
      case "uuid":
        if (typeof value !== "string") return `${fieldName} must be a string`;
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
          return `${fieldName} must be a valid UUID`;
        break;
      case "enum":
        if (this._meta.enumValues && !this._meta.enumValues.includes(value))
          return `${fieldName} must be one of: ${this._meta.enumValues.join(", ")}`;
        break;
    }
    return null;
  }

  _coerce(value) {
    switch (this._type) {
      case "number":  return Number(value);
      case "boolean": return value === true || value === "true" || value === 1;
      case "date":    return new Date(value);
      default:        return value;
    }
  }

  _checkRule(rule, value, fieldName) {
    switch (rule.name) {
      case "email": {
        const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRe.test(value)) return `${fieldName} must be a valid email`;
        break;
      }
      case "min": {
        const [n] = rule.args;
        const len = typeof value === "string" ? value.length : value;
        if (len < n) return `${fieldName} must be at least ${n}${typeof value === "string" ? " characters" : ""}`;
        break;
      }
      case "max": {
        const [n] = rule.args;
        const len = typeof value === "string" ? value.length : value;
        if (len > n) return `${fieldName} must be at most ${n}${typeof value === "string" ? " characters" : ""}`;
        break;
      }
      case "pattern": {
        const [regex] = rule.args;
        if (!regex.test(value)) return `${fieldName} has an invalid format`;
        break;
      }
    }
    return null;
  }


  // ─── Batch Validation (for a full model field map) ────────────────────

  /**
   * Validate a body object against a map of ElioField instances.
   *
   * @param {Object} fieldMap  – { fieldName: ElioField }
   * @param {Object} body      – Raw request body
   * @returns {{ value: Object, errors: Object|null }}
   *   errors is null if valid, or { fieldName: errorMessage } if invalid.
   */
  static validateBody(fieldMap, body = {}) {
    const value  = {};
    const errors = {};
    let   hasErrors = false;

    for (const [key, field] of Object.entries(fieldMap)) {
      if (!(field instanceof ElioField)) continue;

      const result = field.validate(body[key], key);

      if (result.error) {
        errors[key]  = result.error;
        hasErrors    = true;
      } else if (result.value !== undefined) {
        value[key] = result.value;
      }
    }

    return { value, errors: hasErrors ? errors : null };
  }


  // ─── SQL Generation ───────────────────────────────────────────────────

  toSQL() {
    if (this._sqlOverride) return this._sqlOverride;
    const map = {
      string:  "VARCHAR(255)",
      number:  "INT",
      boolean: "BOOLEAN",
      date:    "DATETIME",
      text:    "TEXT",
      uuid:    "CHAR(36)",
      ref:     "CHAR(36)",
      img:     "VARCHAR(512)",
      file:    "VARCHAR(512)",
      hex:     `VARCHAR(${(this._meta.length || 6) + 1})`,
      enum:    this._meta.enumValues
                 ? `ENUM(${this._meta.enumValues.map(v => `'${v}'`).join(",")})`
                 : "VARCHAR(255)",
      raw:     "VARCHAR(255)",
    };
    return map[this._type] || "VARCHAR(255)";
  }

  toSchemaEntry() {
    const entry = { type: this.toSQL() };
    if (this._primary)               entry.primary   = true;
    if (this._unique)                entry.unique    = true;
    if (this._default !== undefined) entry.default   = this._default;
    if (this._type === "ref" && this._ref) {
      const refName = typeof this._ref === "string" ? this._ref : this._ref.name;
      entry.references = `${refName}.id`;
    }
    if (this._rawReferences) entry.references = this._rawReferences;
    return entry;
  }


  // ─── Serialization Metadata ───────────────────────────────────────────

  /**
   * Returns a JSON-serializable description for frontend consumption.
   */
  toJSON() {
    const json = {
      type:     this._type,
      required: this._required,
      groups:   [...this._groups],
    };
    if (this._unique)                json.unique    = true;
    if (this._immutable)             json.immutable = true;
    if (this._readonly)              json.readonly  = true;
    if (this._default !== undefined) json.default   = this._default;
    if (this._rules.length > 0)      json.rules     = this._rules.map(r => r.name);
    if (this._type === "ref" && this._ref) {
      json.ref = typeof this._ref === "string" ? this._ref : this._ref.name;
    }
    if (this._type === "enum" && this._meta.enumValues) json.enum   = this._meta.enumValues;
    if (this._type === "hex")                            json.length = this._meta.length;
    return json;
  }


  // ── Universal Field Factory ───────────────────────────────────────────

  /**
   * Normalize any input into an ElioField instance.
   * Accepts:
   *   - ElioField instance         → returned as-is
   *   - "string", "number", etc.   → ElioField.string(), .number(), etc.
   *   - String, Number, Boolean, Date constructors → corresponding factory
   *   - RegExp                     → ElioField.string().pattern(regex)
   *   - "string:5:30"             → ElioField.string().min(5).max(30)
   *   - { type, required, ... }   → normalized to ElioField
   *   - Joi schema (.describe)    → mapped to ElioField equivalent
   *   - Zod schema (._def)       → mapped to ElioField equivalent
   *
   * @param {*} input
   * @returns {ElioField}
   */
  static from(input) {
    if (input instanceof ElioField) return input;

    // Native constructors
    if (input === String)  return ElioField.string();
    if (input === Number)  return ElioField.number();
    if (input === Boolean) return ElioField.boolean();
    if (input === Date)    return ElioField.date();

    // RegExp → string with pattern
    if (input instanceof RegExp) {
      return ElioField.string().pattern(input);
    }

    // String inputs
    if (typeof input === "string") {
      // Colon syntax: "string:5:30" → string().min(5).max(30)
      const parts = input.split(":");
      const typeName = parts[0].toLowerCase();

      const factories = {
        string:  () => ElioField.string(),
        number:  () => ElioField.number(),
        int:     () => ElioField.number(),
        boolean: () => ElioField.boolean(),
        bool:    () => ElioField.boolean(),
        date:    () => ElioField.date(),
        text:    () => ElioField.text(),
        uuid:    () => ElioField.uuid(),
      };

      const factory = factories[typeName];
      if (factory) {
        const field = factory();
        // Apply min/max from colon syntax: "string:5:30"
        if (parts[1] !== undefined) field.min(Number(parts[1]));
        if (parts[2] !== undefined) field.max(Number(parts[2]));
        return field;
      }

      // Raw SQL type passthrough for unknown types
      return ElioField.raw(input.toUpperCase());
    }

    // Object with type key (legacy config format)
    if (typeof input === "object" && input !== null && !Array.isArray(input)) {
      // Joi detection: Joi schemas have a .describe() method and a .type property
      if (typeof input.describe === "function" && input.type) {
        return ElioField._fromJoi(input);
      }

      // Zod detection: Zod schemas have a ._def property
      if (input._def && input._def.typeName) {
        return ElioField._fromZod(input);
      }

      // Plain object: { type: "string", required: true, min: 5, ... }
      if (input.type) {
        const field = ElioField.from(input.type);
        if (input.required)              field.required();
        if (input.optional)              field.optional();
        if (input.unique)                field.unique();
        if (input.primary)               field.primary();
        if (input.immutable)             field.immutable();
        if (input.readonly)              field.readonly();
        if (input.default !== undefined) field.default(input.default);
        if (input.min !== undefined)     field.min(input.min);
        if (input.max !== undefined)     field.max(input.max);
        if (input.pattern)               field.pattern(new RegExp(input.pattern));
        if (input.email)                 field.email();
        if (input.references)            field._rawReferences = input.references;
        if (input.enum)                  { field._type = "enum"; field._meta.enumValues = input.enum; }
        if (input.groups) input.groups.forEach(g => field.group(g));
        return field;
      }
    }

    // Array → enum
    if (Array.isArray(input)) {
      return ElioField.enum(input);
    }

    throw new Error(
      `[ElioField.from] Cannot normalize: ${JSON.stringify(input)}. ` +
      `Expected ElioField, string ("string", "number:0:100"), constructor (String, Number), RegExp, or config object.`
    );
  }


  // ── Joi/Zod Interop ──────────────────────────────────────────────────

  /**
   * Convert a Joi schema to an ElioField (best-effort mapping).
   * @param {object} joiSchema – e.g. Joi.string().email().min(3).max(50)
   * @returns {ElioField}
   */
  static _fromJoi(joiSchema) {
    const desc = joiSchema.describe();
    const typeMap = { string: "string", number: "number", boolean: "boolean", date: "date" };
    const field = ElioField.from(typeMap[desc.type] || "string");

    if (desc.flags?.presence === "required") field.required();
    if (desc.flags?.presence === "optional") field.optional();
    if (desc.flags?.default !== undefined)   field.default(desc.flags.default);

    for (const rule of desc.rules || []) {
      if (rule.name === "min")     field.min(rule.args?.limit);
      if (rule.name === "max")     field.max(rule.args?.limit);
      if (rule.name === "email")   field.email();
      if (rule.name === "pattern") field.pattern(new RegExp(rule.args?.regex));
    }

    return field;
  }

  /**
   * Convert a Zod schema to an ElioField (best-effort mapping).
   * @param {object} zodSchema – e.g. z.string().email().min(3).max(50)
   * @returns {ElioField}
   */
  static _fromZod(zodSchema) {
    const def = zodSchema._def;
    const typeMap = {
      ZodString:  "string",
      ZodNumber:  "number",
      ZodBoolean: "boolean",
      ZodDate:    "date",
      ZodEnum:    "enum",
    };
    const typeName = typeMap[def.typeName] || "string";

    if (typeName === "enum" && def.values) {
      return ElioField.enum(def.values);
    }

    const field = ElioField.from(typeName);

    // Walk Zod checks
    for (const check of def.checks || []) {
      if (check.kind === "min")   field.min(check.value);
      if (check.kind === "max")   field.max(check.value);
      if (check.kind === "email") field.email();
      if (check.kind === "regex") field.pattern(check.regex);
    }

    return field;
  }

  /**
   * Convert this ElioField to a Joi schema.
   * Pass the Joi library as argument — no hard dependency.
   * @param {object} Joi – The Joi module
   * @returns {object} Joi schema
   */
  toJoi(Joi) {
    const typeMap = {
      string:  () => Joi.string(),
      number:  () => Joi.number(),
      boolean: () => Joi.boolean(),
      date:    () => Joi.date(),
      text:    () => Joi.string(),
      uuid:    () => Joi.string().uuid(),
      ref:     () => Joi.string(),
      hex:     () => Joi.string(),
      enum:    () => Joi.string().valid(...(this._meta.enumValues || [])),
    };

    let schema = (typeMap[this._type] || (() => Joi.string()))();

    for (const rule of this._rules) {
      if (rule.name === "email" && schema.email)   schema = schema.email();
      if (rule.name === "min" && schema.min)       schema = schema.min(rule.args[0]);
      if (rule.name === "max" && schema.max)       schema = schema.max(rule.args[0]);
      if (rule.name === "pattern" && schema.pattern) schema = schema.pattern(rule.args[0]);
    }

    if (this._required) schema = schema.required();
    if (this._optional) schema = schema.optional();
    if (this._default !== undefined) schema = schema.default(this._default);

    return schema;
  }

  /**
   * Convert this ElioField to a Zod schema.
   * Pass the z function from Zod as argument — no hard dependency.
   * @param {object} z – The Zod module
   * @returns {object} Zod schema
   */
  toZod(z) {
    const typeMap = {
      string:  () => z.string(),
      number:  () => z.number(),
      boolean: () => z.boolean(),
      date:    () => z.date(),
      text:    () => z.string(),
      uuid:    () => z.string().uuid(),
      ref:     () => z.string(),
      hex:     () => z.string(),
      enum:    () => z.enum(this._meta.enumValues || []),
    };

    let schema = (typeMap[this._type] || (() => z.string()))();

    for (const rule of this._rules) {
      if (rule.name === "email" && schema.email)   schema = schema.email();
      if (rule.name === "min" && schema.min)       schema = schema.min(rule.args[0]);
      if (rule.name === "max" && schema.max)       schema = schema.max(rule.args[0]);
      if (rule.name === "pattern" && schema.regex) schema = schema.regex(rule.args[0]);
    }

    if (this._optional) schema = schema.optional();
    if (this._default !== undefined) schema = schema.default(this._default);

    return schema;
  }
}

export { ElioField };
