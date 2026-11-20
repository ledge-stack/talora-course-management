#!/usr/bin/env node
/* eslint-disable no-console */
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..');
const OPENAPI_PATH = path.join(ROOT, 'packages/contracts/openapi.yaml');
const API_ROOT = path.join(ROOT, 'apps/web/src/app/api/v1');
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function walkRouteFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkRouteFiles(full));
    } else if (entry.name === 'route.ts') {
      results.push(full);
    }
  }
  return results;
}

function discoverCodeRoutes(apiRoot = API_ROOT) {
  return walkRouteFiles(apiRoot)
    .sort()
    .map(filePath => {
      const relDir = path.relative(apiRoot, path.dirname(filePath));
      const url = '/' + relDir.replace(/\\/g, '/').replace(/\[([^\]]+)\]/g, '{$1}');
      const source = fs.readFileSync(filePath, 'utf8');
      const methods = [
        ...source.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g),
      ].map(m => m[1].toUpperCase());
      return {
        file: path.relative(ROOT, filePath),
        url,
        methods: [...new Set(methods)],
      };
    });
}

function normalizePathTemplate(pathTemplate) {
  return pathTemplate.replace(/\{[^}]+\}/g, '{}');
}

function resolveJsonPointer(doc, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) {
    return null;
  }
  const parts = ref
    .slice(2)
    .split('/')
    .map(segment => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
  let current = doc;
  for (const part of parts) {
    if (current && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, part)) {
      current = current[part];
    } else {
      return undefined;
    }
  }
  return current;
}

function collectRefs(node, trail = [], refs = []) {
  if (Array.isArray(node)) {
    node.forEach((item, index) => collectRefs(item, [...trail, `[${index}]`], refs));
    return refs;
  }
  if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref') {
        refs.push({ ref: value, location: trail.join('.') || '<root>' });
      } else {
        collectRefs(value, [...trail, key], refs);
      }
    }
  }
  return refs;
}

function validateOpenApiContracts(options = {}) {
  const openApiPath = options.openApiPath || OPENAPI_PATH;
  const apiRoot = options.apiRoot || API_ROOT;
  const errors = [];

  if (!fs.existsSync(openApiPath)) {
    return { valid: false, errors: [`OpenAPI specification not found at ${openApiPath}`], routeCount: 0, specPathCount: 0 };
  }

  let doc;
  try {
    doc = yaml.load(fs.readFileSync(openApiPath, 'utf8'));
  } catch (err) {
    return {
      valid: false,
      errors: [`Invalid YAML in OpenAPI spec: ${err instanceof Error ? err.message : String(err)}`],
      routeCount: 0,
      specPathCount: 0,
    };
  }

  if (!doc || typeof doc !== 'object') {
    return { valid: false, errors: ['OpenAPI document must be a YAML mapping'], routeCount: 0, specPathCount: 0 };
  }

  if (typeof doc.openapi !== 'string' || !doc.openapi.startsWith('3.0.')) {
    errors.push(`Expected openapi version 3.0.x, got ${String(doc.openapi)}`);
  }
  if (!doc.info?.title || !doc.info?.version) {
    errors.push('OpenAPI info.title and info.version are required');
  }
  if (!Array.isArray(doc.servers) || doc.servers[0]?.url !== '/api/v1') {
    errors.push("OpenAPI servers[0].url must equal '/api/v1'");
  }
  if (!doc.components?.securitySchemes || Object.keys(doc.components.securitySchemes).length === 0) {
    errors.push('OpenAPI components.securitySchemes must be defined');
  }
  if (!doc.paths || typeof doc.paths !== 'object') {
    errors.push('OpenAPI paths mapping is required');
  }

  for (const { ref, location } of collectRefs(doc)) {
    if (typeof ref !== 'string' || !ref.startsWith('#/')) {
      errors.push(`Non-local or invalid $ref '${String(ref)}' at ${location}`);
      continue;
    }
    const target = resolveJsonPointer(doc, ref);
    if (target === undefined) {
      errors.push(`Unresolved $ref '${ref}' at ${location}`);
    }
  }

  const codeRoutes = discoverCodeRoutes(apiRoot);
  const specPaths = doc.paths || {};
  const specByNorm = new Map();

  for (const [specPath, pathDef] of Object.entries(specPaths)) {
    if (!pathDef || typeof pathDef !== 'object') {
      errors.push(`Invalid path definition for ${specPath}`);
      continue;
    }

    const norm = normalizePathTemplate(specPath);
    if (specByNorm.has(norm)) {
      errors.push(`Duplicate normalized path template in spec: ${specPath} conflicts with ${specByNorm.get(norm).specPath}`);
    }

    const templateParams = [...specPath.matchAll(/\{([^}]+)\}/g)].map(m => m[1]);
    const sharedPathParams = new Set(
      (Array.isArray(pathDef.parameters) ? pathDef.parameters : [])
        .filter(p => p && p.in === 'path' && p.required === true)
        .map(p => p.name),
    );

    const specMethods = [];
    for (const method of HTTP_METHODS) {
      const op = pathDef[method];
      if (!op) continue;
      specMethods.push(method.toUpperCase());

      if (typeof op.summary !== 'string' || op.summary.trim().length === 0) {
        errors.push(`Missing non-empty summary for ${method.toUpperCase()} ${specPath}`);
      }
      if (!op.responses || typeof op.responses !== 'object' || Object.keys(op.responses).length === 0) {
        errors.push(`Missing responses for ${method.toUpperCase()} ${specPath}`);
      } else {
        for (const statusCode of Object.keys(op.responses)) {
          if (!/^[1-5]\d\d$/.test(String(statusCode))) {
            errors.push(`Invalid HTTP status key '${statusCode}' in ${method.toUpperCase()} ${specPath}`);
          }
        }
      }

      const opPathParams = new Set([
        ...sharedPathParams,
        ...(Array.isArray(op.parameters) ? op.parameters : [])
          .filter(p => p && p.in === 'path' && p.required === true)
          .map(p => p.name),
      ]);
      for (const paramName of templateParams) {
        if (!opPathParams.has(paramName)) {
          errors.push(`Path parameter '{${paramName}}' is not declared with in=path, required=true for ${method.toUpperCase()} ${specPath}`);
        }
      }
    }

    if (specMethods.length === 0) {
      errors.push(`Path ${specPath} defines no HTTP operations`);
    }

    specByNorm.set(norm, { specPath, methods: specMethods });
  }

  const codeByNorm = new Map();
  for (const route of codeRoutes) {
    const norm = normalizePathTemplate(route.url);
    codeByNorm.set(norm, route);
    const specEntry = specByNorm.get(norm);
    if (!specEntry) {
      errors.push(`Undocumented API route in code: ${route.url} [${route.methods.join(', ')}] (${route.file})`);
      continue;
    }
    for (const method of route.methods) {
      if (!specEntry.methods.includes(method)) {
        errors.push(`Undocumented HTTP method ${method} on ${route.url} (spec path: ${specEntry.specPath})`);
      }
    }
  }

  for (const [norm, specEntry] of specByNorm.entries()) {
    const route = codeByNorm.get(norm);
    if (!route) {
      errors.push(`Stale OpenAPI path with no route implementation: ${specEntry.specPath}`);
      continue;
    }
    for (const method of specEntry.methods) {
      if (!route.methods.includes(method)) {
        errors.push(`Stale HTTP method ${method} on OpenAPI path ${specEntry.specPath} (implemented: ${route.methods.join(', ')})`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    routeCount: codeRoutes.length,
    specPathCount: Object.keys(specPaths).length,
  };
}

function main() {
  const result = validateOpenApiContracts();
  if (!result.valid) {
    console.error(`OpenAPI contract validation failed with ${result.errors.length} error(s):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`OpenAPI contract validation passed: ${result.routeCount} route files matched ${result.specPathCount} spec paths (100% parity).`);
}

if (require.main === module) {
  main();
}

module.exports = {
  discoverCodeRoutes,
  normalizePathTemplate,
  validateOpenApiContracts,
};
