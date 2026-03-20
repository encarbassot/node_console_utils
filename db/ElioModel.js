import ElioField from './ElioField.js';

/**
 * ElioModel – Single source of truth for data model definitions.
 *
 * Uses ElioField instances — no Joi dependency.
 *
 * Usage:
 *   const User = new ElioModel("user", {
 *     email: ElioField.string().email().required().unique().public(),
 *     name:  ElioField.string().required().public(),
 *   })
 *
 *   User.fields("public")        // { email: ElioField, name: ElioField }
 *   User.validate("create", body) // { value, errors }
 *   User.schema                  // plain-object for SchemaSyncer
 *
 * Backward compat:
 *   new ElioModel("task", { title: "string", completed: "boolean" })
 */
export default class ElioModel {

  constructor(name, schema) {
    this.name = name;

    const normalizedFields = {};
    for (const [key, def] of Object.entries(schema)) {
      normalizedFields[key] = ElioModel._normalizeField(def);
    }

    // Ordered: id, ...user fields, active, created_at, updated_at
    const { id, active, created_at, updated_at, ...userFields } = {
      ...ElioField._baseFields,
      ...normalizedFields,
    };
    this._fields = { id, ...userFields, active, created_at, updated_at };

    this._populateQueue = [];
  }


  // ─── Field Access ─────────────────────────────────────────────────────

  /**
   * Returns all field definitions, optionally filtered by group.
   * @param {string} [group]
   * @returns {Object} { fieldName: ElioField }
   */
  fields(group) {
    if (!group) return { ...this._fields };
    const result = {};
    for (const [key, field] of Object.entries(this._fields)) {
      if (field._groups.includes(group)) result[key] = field;
    }
    return result;
  }


  // ─── Native Validation ────────────────────────────────────────────────

  /**
   * Validate a request body against a field group (or all fields if no group).
   * Uses ElioField native validation — no Joi.
   *
   * @param {string} [group]  – e.g. "create", "update", "login"
   * @param {Object} body     – Raw request body
   * @returns {{ value: Object, errors: Object|null }}
   */
  validate(group, body = {}) {
    const BASE_FIELD_NAMES = ["id", "active", "created_at", "updated_at"];
    const fieldMap = group ? this.fields(group) : this._fields;

    const filtered = {};
    for (const [key, field] of Object.entries(fieldMap)) {
      if (BASE_FIELD_NAMES.includes(key)) continue;
      filtered[key] = field;
    }

    return ElioField.validateBody(filtered, body);
  }


  // ─── SQL Schema (SchemaSyncer compat) ────────────────────────────────

  get schema() {
    const result = {};
    for (const [key, field] of Object.entries(this._fields)) {
      result[key] = field.toSchemaEntry();
    }
    return result;
  }


  // ─── Seed / Populate ──────────────────────────────────────────────────

  seed(...args) {
    if (args.length === 1) {
      const data = args[0];
      Array.isArray(data) ? this._populateQueue.push(...data) : this._populateQueue.push(data);
    } else {
      this._populateQueue.push(...args);
    }
    return this;
  }

  /** Backward-compat alias */
  populate(...args) { return this.seed(...args); }


  // ─── JSON Metadata ────────────────────────────────────────────────────

  toJSON() {
    const fields = {};
    for (const [key, field] of Object.entries(this._fields)) {
      fields[key] = field.toJSON();
    }
    return { name: this.name, fields };
  }


  // ─── Static Helpers ───────────────────────────────────────────────────

  /**
   * Normalize any field definition into an ElioField instance.
   * Delegates to ElioField.from() for universal format support.
   */
  static _normalizeField(def) {
    try {
      return ElioField.from(def);
    } catch {
      // Final fallback for legacy object format with references/primary/etc.
      return ElioModel._legacyNormalize(def);
    }
  }

  static _legacyNormalize(def) {
    if (typeof def === "string") return ElioModel._fieldFromType(def);

    if (typeof def === "object" && def !== null) {
      let field;
      if (def.type === "enum" && Array.isArray(def.enum)) {
        field = ElioField.enum(def.enum);
      } else {
        field = ElioModel._fieldFromType(def.type || "string");
      }
      if (def.primary)               field.primary();
      if (def.unique)                field.unique();
      if (def.default !== undefined) field.default(def.default);
      if (def.references)            field._rawReferences = def.references;
      return field;
    }

    return ElioField.string();
  }

  static _fieldFromType(typeStr) {
    const t = (typeStr || "string").toLowerCase();
    if (t.includes("char") || t.includes("datetime") || t.includes("timestamp")) {
      return ElioField.raw(typeStr.toUpperCase());
    }
    const factories = {
      string:  () => ElioField.string(),
      number:  () => ElioField.number(),
      int:     () => ElioField.number(),
      boolean: () => ElioField.boolean(),
      date:    () => ElioField.date(),
      text:    () => ElioField.text(),
    };
    return (factories[t] || (() => ElioField.raw(typeStr.toUpperCase())))();
  }


  // ─── Static Base Model Definitions ───────────────────────────────────

  /**
   * Base user fields. Spread into your model:
   *   new ElioModel("user", { ...ElioModel.User, ... })
   */
  static get User() {
    return {
      name:  ElioField.string().required().public(),
      email: ElioField.string().email().required().unique().public(),
      phone: ElioField.string().optional().private(),
      role:  ElioField.enum(["admin", "user"]).default("user").public(),
    };
  }
}

export { ElioModel };
