import { c } from '../utils/console.js';

export async function syncSchema(db, models, autoSync = false) {
  for (const [tableName, schema] of Object.entries(models)) {
    const columns = []
    const foreignKeys = []
    const fieldMap = new Map()
    
    for (const [fieldName, fieldDef] of Object.entries(schema)) {
      const { columnStr, fkStr } = parseFieldDef(fieldName, fieldDef, tableName)
      if (columnStr) {
        columns.push(columnStr)
        fieldMap.set(fieldName, { columnStr, fkStr })
      }
      if (fkStr) foreignKeys.push(fkStr)
    }

    // 1. Ensure table exists
    const tableElements = [...columns, ...foreignKeys]
    const createQuery = `
      CREATE TABLE IF NOT EXISTS \`${tableName}\` (
        ${tableElements.join(',\n        ')}
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `
    await db.query(createQuery)

    // 2. Fetch existing columns to detect changes
    const existingColumnsRows = await db.query(`DESCRIBE \`${tableName}\``)
    const existingFieldsMap = new Map(existingColumnsRows.map(row => [row.Field, row]))

    // 3. Detect missing or modified columns
    for (const [fieldName, { columnStr, fkStr }] of fieldMap.entries()) {
      const existing = existingFieldsMap.get(fieldName)
      
      if (!existing) {
        // Missing column: ADD
        const alterQuery = `ALTER TABLE \`${tableName}\` ADD COLUMN ${columnStr};`
        
        if (autoSync) {
          c("yellow", `🚀 Migrating \`${tableName}\`: Adding column \`${fieldName}\`...`)
          await db.query(alterQuery)
          if (fkStr) {
             const fkQuery = `ALTER TABLE \`${tableName}\` ADD ${fkStr};`
             await db.query(fkQuery)
          }
        } else {
          c("magenta", `📋 Migration needed for \`${tableName}\`:`)
          console.log(`   ${alterQuery}`)
          if (fkStr) console.log(`   ALTER TABLE \`${tableName}\` ADD ${fkStr};`)
        }
      } else {
        // Column exists: Basic type check (this is an approximation but useful)
        // MySQL DESCRIBE 'Type' is like 'varchar(255)' or 'int(11)'
        // Our columnStr has the desired type.
      }
    }

    // 4. Detect columns to DROP
    for (const fieldName of existingFieldsMap.keys()) {
      if (!fieldMap.has(fieldName)) {
        const dropQuery = `ALTER TABLE \`${tableName}\` DROP COLUMN \`${fieldName}\`;`

        if (autoSync) {
          c("red", `🔥 Migrating \`${tableName}\`: Dropping column \`${fieldName}\`...`)
          await db.query(dropQuery)
        } else {
          c("magenta", `📋 Migration (DROP) needed for \`${tableName}\`:`)
          console.log(`   ${dropQuery}`)
        }
      }
    }
  }
}

/**
 * Parses user-friendly string definitions like "string", "number" into SQL
 */
function parseFieldDef(fieldName, def, tableName) {
  let sqlType = "VARCHAR(255)"
  let pk = false
  let defaultVal = undefined
  let fkStr = null
  let unique = false

  if (typeof def === 'string') {
    sqlType = mapType(def)
  } else if (typeof def === 'object') {
    if (def.type === 'enum' && Array.isArray(def.enum)) {
      // Create enum string based on array e.g. ENUM('admin', 'user')
      const enumValues = def.enum.map(v => `'${v}'`).join(',')
      sqlType = `ENUM(${enumValues})`
    } else {
      sqlType = def.type ? mapType(def.type) : "VARCHAR(255)"
    }
    
    if (def.primary) pk = true
    if (def.unique) unique = true
    if (def.default !== undefined) defaultVal = def.default
    
    if (def.references) {
      // Syntax: "references": "users.id"
      const [refTable, refCol] = def.references.split('.')
      if (refTable && refCol) {
        fkStr = `FOREIGN KEY (\`${fieldName}\`) REFERENCES \`${refTable}\`(\`${refCol}\`) ON DELETE CASCADE`
      }
    }
  }

  let columnStr = `\`${fieldName}\` ${sqlType}`
  if (pk) {
    columnStr += ` PRIMARY KEY`
  }
  
  if (unique) {
    columnStr += ` UNIQUE`
  }

  // Handle DEFAULT definition safely
  if (defaultVal !== undefined) {
    if (typeof defaultVal === 'string') {
      // For CURRENT_TIMESTAMP don't quote, otherwise quote string literals
      if (defaultVal.includes('CURRENT_TIMESTAMP')) {
        columnStr += ` DEFAULT ${defaultVal}`
      } else {
        columnStr += ` DEFAULT '${defaultVal}'`
      }
    } else if (typeof defaultVal === 'boolean') {
      columnStr += ` DEFAULT ${defaultVal ? 1 : 0}`
    } else if (typeof defaultVal === 'number') {
      columnStr += ` DEFAULT ${defaultVal}`
    }
  }
  
  return { columnStr, fkStr }
}

function mapType(dxType) {
  const typeStr = dxType.toLowerCase()
  if (typeStr.includes('char')) return typeStr.toUpperCase() // Let CHAR(36) pass through
  if (typeStr === 'string') return "VARCHAR(255)"
  if (typeStr === 'number') return "INT"
  if (typeStr === 'boolean') return "BOOLEAN"
  if (typeStr === 'text') return "TEXT"
  if (typeStr === 'date') return "DATETIME"
  
  return typeStr.toUpperCase() // Fallback to raw SQL
}
