#!/usr/bin/env node
/**
 * Zero-dependency OpenAPI 3.1.0 -> TypeScript type generator.
 * Reads docs/openapi/v1.yaml and generates canonical TypeScript types for:
 *   - packages/contracts/src/generated/openapi-types.ts
 *   - apps/web-client/src/lib/api-types.generated.ts
 *   - apps/web-admin/src/app/core/api-types.generated.ts
 *
 * Pass --check to fail with exit code 1 if any generated file is out of date.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SPEC_PATH = path.join(ROOT, 'docs/openapi/v1.yaml');
const CHECK_MODE = process.argv.includes('--check');

function parseScalar(raw) {
  const s = raw.trim();
  if (s === '') return '';
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  if (/^-?\d+$/.test(s)) return Number.parseInt(s, 10);
  if (/^-?\d+\.\d+$/.test(s)) return Number.parseFloat(s);
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((item) => parseScalar(item));
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return {};
    const obj = {};
    for (const part of inner.split(',')) {
      const idx = part.indexOf(':');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      obj[k] = parseScalar(v);
    }
    return obj;
  }
  return s;
}

/**
 * Parses the structured YAML subset used in docs/openapi/v1.yaml.
 * Handles nested maps, block sequences, folded '>' scalars, quoted strings,
 * and flow arrays/objects.
 */
export function parseSimpleYaml(text) {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  const lines = [];
  for (const line of rawLines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.search(/\S/);
    lines.push({ indent, content: line.trim() });
  }

  let i = 0;

  function parseBlock(minIndent) {
    if (i >= lines.length) return null;
    if (lines[i].content.startsWith('- ')) {
      const arr = [];
      while (i < lines.length && lines[i].indent === minIndent && lines[i].content.startsWith('- ')) {
        const rest = lines[i].content.slice(2).trim();
        i += 1;
        if (!rest) {
          arr.push(parseBlock(lines[i]?.indent ?? minIndent + 2));
        } else {
          const colonIdx = findKeyValueColon(rest);
          if (colonIdx !== -1) {
            const k = stripQuotes(rest.slice(0, colonIdx).trim());
            const v = rest.slice(colonIdx + 1).trim();
            const obj = {};
            if (v === '' || v === '>') {
              obj[k] = v === '>' ? parseFolded(minIndent + 2) : parseBlock(lines[i]?.indent ?? minIndent + 2);
            } else {
              obj[k] = parseScalar(v);
            }
            while (i < lines.length && lines[i].indent > minIndent && !lines[i].content.startsWith('- ')) {
              const subLine = lines[i].content;
              const subColon = findKeyValueColon(subLine);
              if (subColon === -1) break;
              const sk = stripQuotes(subLine.slice(0, subColon).trim());
              const sv = subLine.slice(subColon + 1).trim();
              const subIndent = lines[i].indent;
              i += 1;
              if (sv === '>') {
                obj[sk] = parseFolded(subIndent);
              } else if (sv === '') {
                obj[sk] = i < lines.length && lines[i].indent > subIndent ? parseBlock(lines[i].indent) : null;
              } else {
                obj[sk] = parseScalar(sv);
              }
            }
            arr.push(obj);
          } else {
            arr.push(parseScalar(rest));
          }
        }
      }
      return arr;
    }

    const obj = {};
    while (i < lines.length && lines[i].indent === minIndent && !lines[i].content.startsWith('- ')) {
      const colonIdx = findKeyValueColon(lines[i].content);
      if (colonIdx === -1) {
        throw new Error(`Invalid YAML line: "${lines[i].content}"`);
      }
      const key = stripQuotes(lines[i].content.slice(0, colonIdx).trim());
      const val = lines[i].content.slice(colonIdx + 1).trim();
      const curIndent = lines[i].indent;
      i += 1;
      if (val === '>') {
        obj[key] = parseFolded(curIndent);
      } else if (val === '') {
        obj[key] = i < lines.length && lines[i].indent > curIndent ? parseBlock(lines[i].indent) : null;
      } else {
        obj[key] = parseScalar(val);
      }
    }
    return obj;
  }

  function parseFolded(parentIndent) {
    const parts = [];
    while (i < lines.length && lines[i].indent > parentIndent) {
      parts.push(lines[i].content);
      i += 1;
    }
    return parts.join(' ');
  }

  return parseBlock(0);
}

function stripQuotes(s) {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function findKeyValueColon(str) {
  let inSingle = false;
  let inDouble = false;
  for (let idx = 0; idx < str.length; idx += 1) {
    const ch = str[idx];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === ':' && !inSingle && !inDouble) {
      if (idx === str.length - 1 || str[idx + 1] === ' ') return idx;
    }
  }
  return -1;
}

function schemaToTs(schema, indent = 2) {
  if (!schema || typeof schema !== 'object') return 'unknown';
  if (typeof schema.$ref === 'string') {
    const refName = schema.$ref.split('/').pop();
    return refName || 'unknown';
  }
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    const union = schema.enum.map((v) => (typeof v === 'string' ? JSON.stringify(v) : String(v))).join(' | ');
    return schema.nullable ? `${union} | null` : union;
  }
  const nullable = schema.nullable ? ' | null' : '';
  if (schema.type === 'string') return `string${nullable}`;
  if (schema.type === 'integer' || schema.type === 'number') return `number${nullable}`;
  if (schema.type === 'boolean') return `boolean${nullable}`;
  if (schema.type === 'array') {
    const itemType = schemaToTs(schema.items, indent);
    const arr = itemType.includes(' | ') ? `Array<${itemType}>` : `${itemType}[]`;
    return `${arr}${nullable}`;
  }
  if (schema.type === 'object') {
    if (!schema.properties || typeof schema.properties !== 'object') {
      return `Record<string, unknown>${nullable}`;
    }
    const req = new Set(Array.isArray(schema.required) ? schema.required : []);
    const pad = ' '.repeat(indent);
    const closePad = ' '.repeat(Math.max(0, indent - 2));
    const fields = Object.entries(schema.properties).map(([prop, propSchema]) => {
      const opt = req.has(prop) ? '' : '?';
      return `${pad}${prop}${opt}: ${schemaToTs(propSchema, indent + 2)};`;
    });
    return `{\n${fields.join('\n')}\n${closePad}}${nullable}`;
  }
  return `unknown${nullable}`;
}

function generateTypes(spec) {
  const schemas = spec?.components?.schemas ?? {};
  const paths = spec?.paths ?? {};
  const lines = [
    '// AUTO-GENERATED FROM docs/openapi/v1.yaml — DO NOT EDIT MANUALLY.',
    '// Run `npm run generate:api-types` after updating the OpenAPI spec.',
    '',
    `export const OPENAPI_VERSION = ${JSON.stringify(spec.openapi)};`,
    `export const API_SPEC_VERSION = ${JSON.stringify(spec.info?.version ?? '0.0.0')};`,
    `export const API_BASE_PATH = '/api/v1' as const;`,
    '',
  ];

  for (const [name, schema] of Object.entries(schemas)) {
    if (schema.type === 'object' && schema.properties) {
      lines.push(`export interface ${name} ${schemaToTs(schema, 2)}`);
    } else {
      lines.push(`export type ${name} = ${schemaToTs(schema, 2)};`);
    }
    lines.push('');
  }

  lines.push('export interface ApiEnvelope<T> {');
  lines.push('  success: boolean;');
  lines.push('  data: T;');
  lines.push('  meta?: Record<string, unknown>;');
  lines.push('  message?: string;');
  lines.push('}');
  lines.push('');
  lines.push('export interface CursorPageEnvelope<T> {');
  lines.push('  success: boolean;');
  lines.push('  data: T[];');
  lines.push('  meta: PageMeta;');
  lines.push('}');
  lines.push('');

  lines.push('export type ApiPathMethodMap = {');
  for (const [routePath, methods] of Object.entries(paths)) {
    const httpMethods = Object.keys(methods || {})
      .filter((m) => ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(m.toLowerCase()))
      .map((m) => `'${m.toUpperCase()}'`);
    if (httpMethods.length > 0) {
      lines.push(`  '${routePath}': ${httpMethods.join(' | ')};`);
    }
  }
  lines.push('};');
  lines.push('');
  lines.push('export type ApiPath = keyof ApiPathMethodMap;');
  lines.push('');

  return lines.join('\n');
}

function main() {
  const raw = fs.readFileSync(SPEC_PATH, 'utf8');
  const spec = parseSimpleYaml(raw);
  if (!spec || spec.openapi !== '3.1.0') {
    throw new Error('docs/openapi/v1.yaml must declare openapi: 3.1.0');
  }

  const generated = generateTypes(spec);
  const targets = [
    path.join(ROOT, 'packages/contracts/src/generated/openapi-types.ts'),
    path.join(ROOT, 'apps/web-client/src/lib/api-types.generated.ts'),
    path.join(ROOT, 'apps/web-admin/src/app/core/api-types.generated.ts'),
  ];

  let drift = false;
  for (const target of targets) {
    const rel = path.relative(ROOT, target);
    if (CHECK_MODE) {
      const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
      if (existing !== generated) {
        console.error(`Generated API types out of date: ${rel}. Run 'npm run generate:api-types'.`);
        drift = true;
      }
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, generated, 'utf8');
      console.log(`Generated ${rel}`);
    }
  }

  if (CHECK_MODE) {
    if (drift) process.exit(1);
    console.log(`Verified ${targets.length} generated API type files match docs/openapi/v1.yaml.`);
  }
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isDirect) {
  main();
}
