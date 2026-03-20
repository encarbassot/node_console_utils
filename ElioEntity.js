/**
 * ElioEntity – Shared model class factory for ElioApi.
 *
 * Creates a base class from an ElioModel instance (or schema) that can be
 * extended and used in both frontend and backend. Provides validation,
 * serialization, and field access with mutability controls.
 *
 * Isomorphic — no Node.js or browser dependencies.
 *
 * Usage in shared models/:
 *
 *   export const Task = (ElioModel, ElioField, ElioEntity) => {
 *     const model = new ElioModel("task", {
 *       title: ElioField.string().required().public(),
 *       completed: ElioField.boolean().default(false).public(),
 *     })
 *
 *     class Task extends ElioEntity(model) {
 *       get isComplete() { return this.completed }
 *       toggle() { this.set('completed', !this.completed) }
 *     }
 *
 *     return { model, Task }
 *   }
 *
 * Usage standalone:
 *
 *   import { ElioEntity, ElioModel, ElioField } from 'elioapi'
 *
 *   const UserModel = new ElioModel("user", { name: ElioField.string().public(), ... })
 *   class User extends ElioEntity(UserModel) { ... }
 *
 *   const user = new User({ name: 'Alice', email: 'alice@test.com' })
 *   user.toJSON()          // → { name: 'Alice' }  (only public fields)
 *   user.toJSON('all')     // → { name, email, id, ... }
 *   user.validate()        // → { valid: true, errors: null }
 *   user.set('name', 'Bob')
 */

import ElioField from './db/ElioField.js';

/**
 * Factory that returns a base class wired to an ElioModel.
 *
 * @param {ElioModel} model – An ElioModel instance (or any object with
 *   ._fields / .name / .fields() / .validate())
 * @returns {class} A constructable base class
 */
export default function ElioEntity(model) {
  const modelFields = model._fields || {};
  const modelName   = model.name || 'entity';

  // Pre-compute field groups for fast serialization
  const publicFieldNames = Object.entries(modelFields)
    .filter(([, f]) => f._groups?.includes('public'))
    .map(([k]) => k);

  const immutableFieldNames = new Set(
    Object.entries(modelFields)
      .filter(([, f]) => f._immutable)
      .map(([k]) => k)
  );

  const readonlyFieldNames = new Set(
    Object.entries(modelFields)
      .filter(([, f]) => f._readonly)
      .map(([k]) => k)
  );

  class Entity {
    /**
     * @param {object} data – Plain object with field values
     */
    constructor(data = {}) {
      // Assign all known model fields (+ any extra data keys)
      const allKeys = new Set([...Object.keys(modelFields), ...Object.keys(data)]);
      for (const key of allKeys) {
        if (data[key] !== undefined) {
          this[key] = data[key];
        } else if (modelFields[key]?._default !== undefined) {
          const def = modelFields[key]._default;
          // Don't expand SQL expressions like CURRENT_TIMESTAMP
          if (typeof def === 'string' && def.includes('CURRENT_TIMESTAMP')) continue;
          this[key] = def;
        }
      }

      // Freeze the set of fields that were assigned at creation time
      // (used by immutability checks)
      this._initialFields = new Set(Object.keys(data));
    }

    /**
     * Get a field value.
     * @param {string} fieldName
     * @returns {*}
     */
    get(fieldName) {
      return this[fieldName];
    }

    /**
     * Set a field value with mutability checks.
     * @param {string} fieldName
     * @param {*} value
     * @returns {this}
     */
    set(fieldName, value) {
      if (immutableFieldNames.has(fieldName) && this._initialFields.has(fieldName)) {
        throw new Error(`[ElioEntity] Field "${fieldName}" is immutable and cannot be changed after creation.`);
      }
      if (readonlyFieldNames.has(fieldName)) {
        throw new Error(`[ElioEntity] Field "${fieldName}" is read-only.`);
      }
      this[fieldName] = value;
      return this;
    }

    /**
     * Validate all fields against the model's ElioField rules.
     * @returns {{ valid: boolean, errors: object|null }}
     */
    validate() {
      const errors = {};
      let hasErrors = false;

      for (const [key, field] of Object.entries(modelFields)) {
        if (!(field instanceof ElioField)) continue;
        // Skip auto-managed base fields
        if (['id', 'created_at', 'updated_at'].includes(key)) continue;

        const result = field.validate(this[key], key);
        if (result.error) {
          errors[key] = result.error;
          hasErrors = true;
        }
      }

      return { valid: !hasErrors, errors: hasErrors ? errors : null };
    }

    /**
     * Serialize to a plain object.
     * @param {'all'|'public'|string} [mode='public'] – 'public' returns only
     *   fields tagged .public(). 'all' returns everything. A string returns
     *   fields in that group.
     * @returns {object}
     */
    toJSON(mode) {
      if (mode === 'all') {
        const result = {};
        for (const key of Object.keys(modelFields)) {
          if (this[key] !== undefined) result[key] = this[key];
        }
        return result;
      }

      if (mode && mode !== 'public') {
        // Custom group
        const result = {};
        for (const [key, field] of Object.entries(modelFields)) {
          if (field._groups?.includes(mode) && this[key] !== undefined) {
            result[key] = this[key];
          }
        }
        return result;
      }

      // Default: public fields only
      if (publicFieldNames.length === 0) {
        // No public fields defined — return all non-internal fields
        const result = {};
        for (const key of Object.keys(this)) {
          if (!key.startsWith('_')) result[key] = this[key];
        }
        return result;
      }

      const result = {};
      for (const key of publicFieldNames) {
        if (this[key] !== undefined) result[key] = this[key];
      }
      // Always include id if present
      if (this.id !== undefined && !result.id) result.id = this.id;
      return result;
    }

    /**
     * Create a new instance from a subset of fields.
     * @param {...string} fieldNames    – field names to extract
     * @returns {object} plain object with selected fields
     */
    with(...fieldNames) {
      const result = {};
      for (const key of fieldNames) {
        if (this[key] !== undefined) result[key] = this[key];
      }
      return result;
    }

    // ── Static accessors ─────────────────────────────────────────────────

    /** The underlying ElioModel instance. */
    static get model() { return model; }

    /** Model name (e.g. 'user', 'task'). */
    static get modelName() { return modelName; }

    /** Access field definitions, optionally filtered by group. */
    static fields(group) {
      if (model.fields) return model.fields(group);
      return { ...modelFields };
    }

    /** The raw schema (for SchemaSyncer). */
    static get schema() {
      return model.schema;
    }
  }

  // Set a useful class name for debugging
  Object.defineProperty(Entity, 'name', { value: modelName.charAt(0).toUpperCase() + modelName.slice(1) + 'Entity' });

  return Entity;
}

export { ElioEntity };
