import { isDeepStrictEqual } from 'node:util';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function matchesType(value, type) {
  if (type === 'null') return value === null;
  if (type === 'array') return Array.isArray(value);
  if (type === 'object') return isObject(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'string') return typeof value === 'string';
  if (type === 'boolean') return typeof value === 'boolean';
  return false;
}

function resolveRef(rootSchema, ref) {
  if (!ref.startsWith('#/')) throw new Error(`Unsupported $ref: ${ref}`);
  return ref
    .slice(2)
    .split('/')
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce((node, part) => node?.[part], rootSchema);
}

/**
 * Small dependency-free JSON Schema subset used by data/schema.json.
 * Supports $ref, type, const, enum, required, properties, additionalProperties,
 * items, minItems/maxItems, minLength, pattern, minimum/maximum/exclusiveMinimum.
 */
export function validateJsonSchema(rootSchema, value) {
  const errors = [];

  const visit = (schema, current, path) => {
    if (schema === true || schema === undefined) return;
    if (schema === false) {
      errors.push(`${path}: value is not allowed`);
      return;
    }

    if (schema.$ref) {
      const target = resolveRef(rootSchema, schema.$ref);
      if (!target) {
        errors.push(`${path}: unresolved schema reference ${schema.$ref}`);
        return;
      }
      visit(target, current, path);
    }

    if (schema.type) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      if (!types.some((type) => matchesType(current, type))) {
        errors.push(`${path}: expected ${types.join(' | ')}, got ${JSON.stringify(current)}`);
        return;
      }
    }

    if ('const' in schema && !isDeepStrictEqual(current, schema.const)) {
      errors.push(`${path}: expected const ${JSON.stringify(schema.const)}, got ${JSON.stringify(current)}`);
    }
    if (schema.enum && !schema.enum.some((candidate) => isDeepStrictEqual(current, candidate))) {
      errors.push(`${path}: ${JSON.stringify(current)} is not one of ${JSON.stringify(schema.enum)}`);
    }

    if (typeof current === 'string') {
      if (schema.minLength !== undefined && current.length < schema.minLength) {
        errors.push(`${path}: string length ${current.length} < ${schema.minLength}`);
      }
      if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(current)) {
        errors.push(`${path}: ${JSON.stringify(current)} does not match ${schema.pattern}`);
      }
    }

    if (typeof current === 'number' && Number.isFinite(current)) {
      if (schema.minimum !== undefined && current < schema.minimum) {
        errors.push(`${path}: ${current} < minimum ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && current > schema.maximum) {
        errors.push(`${path}: ${current} > maximum ${schema.maximum}`);
      }
      if (schema.exclusiveMinimum !== undefined && current <= schema.exclusiveMinimum) {
        errors.push(`${path}: ${current} <= exclusiveMinimum ${schema.exclusiveMinimum}`);
      }
    }

    if (Array.isArray(current)) {
      if (schema.minItems !== undefined && current.length < schema.minItems) {
        errors.push(`${path}: array length ${current.length} < ${schema.minItems}`);
      }
      if (schema.maxItems !== undefined && current.length > schema.maxItems) {
        errors.push(`${path}: array length ${current.length} > ${schema.maxItems}`);
      }
      if (schema.items !== undefined) {
        current.forEach((item, index) => visit(schema.items, item, `${path}[${index}]`));
      }
    }

    if (isObject(current)) {
      for (const key of schema.required ?? []) {
        if (!Object.hasOwn(current, key)) errors.push(`${path}: missing required property "${key}"`);
      }
      for (const [key, childSchema] of Object.entries(schema.properties ?? {})) {
        if (Object.hasOwn(current, key)) visit(childSchema, current[key], `${path}.${key}`);
      }
      if (schema.additionalProperties !== undefined) {
        for (const [key, child] of Object.entries(current)) {
          if (Object.hasOwn(schema.properties ?? {}, key)) continue;
          const childPath = `${path}.${key}`;
          if (schema.additionalProperties === false) {
            errors.push(`${childPath}: unknown property`);
          } else {
            visit(schema.additionalProperties, child, childPath);
          }
        }
      }
    }
  };

  visit(rootSchema, value, '$');
  return errors;
}
