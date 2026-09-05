/**
 * AST-based TDZ guard: flags identifier references that execute synchronously
 * before the binding's declaration (=> "Cannot access 'x' before
 * initialization" ReferenceError). Honours block scoping; skips references
 * inside nested closures (they run later — legal).
 *
 * Per block: phase 1 collects direct-level declarations, phase 2 checks
 * references against the enclosing scope stack — so a reference anywhere in a
 * block is compared against ALL of that block's declarations regardless of
 * source order.
 *
 * Usage: node scripts/tdz_check.js <file...>   — exit 1 on any TDZ finding.
 */
const fs = require('fs');
const parser = require('@babel/parser');

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: node scripts/tdz_check.js <file...>');
  process.exit(2);
}

const FN_BOUNDARY_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ClassMethod',
  'ClassPrivateMethod',
  'ObjectMethod',
]);
const SKIP_KEYS = new Set(['parent', 'loc', 'start', 'end', 'leadingComments', 'trailingComments', 'innerComments']);

function collectPatternNames(pattern, out, declaredAt) {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier':
      out.set(pattern.name, declaredAt);
      break;
    case 'ObjectPattern':
      for (const prop of pattern.properties) {
        collectPatternNames(prop.type === 'RestElement' ? prop.argument : prop.value, out, declaredAt);
      }
      break;
    case 'ArrayPattern':
      for (const el of pattern.elements) {
        if (el) collectPatternNames(el.type === 'RestElement' ? el.argument : el, out, declaredAt);
      }
      break;
    case 'AssignmentPattern':
      collectPatternNames(pattern.left, out, declaredAt);
      break;
    case 'RestElement':
      collectPatternNames(pattern.argument, out, declaredAt);
      break;
    default:
      break;
  }
}

function childNodes(node) {
  const out = [];
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const v of value) if (v && typeof v.type === 'string') out.push(v);
    } else if (value && typeof value.type === 'string') {
      out.push(value);
    }
  }
  return out;
}

/** Direct-level declarations of this block (no descent into nested
 * blocks/functions). */
function collectDirectDecls(node, out) {
  if (!node || typeof node.type !== 'string') return;
  if (FN_BOUNDARY_TYPES.has(node.type)) return;
  if (node.type === 'BlockStatement' || node.type === 'CatchClause' ||
      node.type === 'ForStatement' || node.type === 'ForOfStatement' || node.type === 'ForInStatement' ||
      node.type === 'SwitchStatement') {
    if (node !== out.__owner) return; // don't descend into sibling blocks
  }
  if (node.type === 'VariableDeclaration') {
    for (const d of node.declarations) collectPatternNames(d.id, out.map, node.start);
    return; // don't descend into declarator inits for declaration purposes
  }
  if (node.type === 'FunctionDeclaration' && node.id) {
    out.map.set(node.id.name, node.start);
    return;
  }
  if (node.type === 'CatchClause' && node.param) {
    collectPatternNames(node.param, out.map, node.start);
  }
  for (const child of childNodes(node)) collectDirectDecls(child, out);
}

function checkBlock(node, label, issues, scopes) {
  // Push this block's scope and collect its direct-level declarations first.
  scopes.push({ map: new Map(), __owner: node });
  const bucket = { map: scopes[scopes.length - 1].map, __owner: node };
  collectDirectDecls(node, bucket);

  const resolve = (name) => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const v = scopes[i].map.get(name);
      if (v !== undefined) return v;
    }
    return undefined;
  };

  const checkRefs = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (FN_BOUNDARY_TYPES.has(node.type)) return; // separate closure — recurse later
    if (node !== scopes[scopes.length - 1].__owner &&
        (node.type === 'BlockStatement' || node.type === 'ForStatement' || node.type === 'ForOfStatement' ||
         node.type === 'ForInStatement' || node.type === 'SwitchStatement' || node.type === 'CatchClause')) {
      return; // nested block — handled by checkBlock recursion below
    }
    if (node.type === 'Identifier') {
      const p = node.parent;
      const isNonRef =
        (p && p.type === 'MemberExpression' && p.property === node && !p.computed) ||
        (p && p.type === 'OptionalMemberExpression' && p.property === node && !p.computed) ||
        (p && p.type === 'ObjectProperty' && p.key === node && !p.computed) ||
        (p && FN_BOUNDARY_TYPES.has(p.type));
      if (!isNonRef) {
        const declaredAt = resolve(node.name);
        if (declaredAt !== undefined && node.start < declaredAt) {
          issues.push({ name: node.name, usedAt: node.start, file: label });
        }
      }
    }
    for (const child of childNodes(node)) checkRefs(child);
  };
  checkRefs(node);

  // Recurse: nested blocks (same scope chain) and closures (fresh chain)
  const recurse = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (FN_BOUNDARY_TYPES.has(node.type)) {
      const fnScope = new Map();
      for (const param of node.params || []) collectPatternNames(param, fnScope, node.start);
      if (node.id) fnScope.set(node.id.name, node.start);
      if (node.body && typeof node.body.type === 'string') {
        if (node.body.type === 'BlockStatement') {
          checkBlock(node.body, label, issues, scopes.slice(0, scopes.length - scopes.length) ); // fresh chain
        } else {
          checkBlock(node.body, label, issues, []);
        }
      }
      return;
    }
    if (node !== scopes[scopes.length - 1].__owner &&
        (node.type === 'BlockStatement' || node.type === 'ForStatement' || node.type === 'ForOfStatement' ||
         node.type === 'ForInStatement' || node.type === 'SwitchStatement' || node.type === 'CatchClause')) {
      checkBlock(node, label, issues, scopes);
      return;
    }
    for (const child of childNodes(node)) recurse(child);
  };
  recurse(node);

  scopes.pop();
}

let bad = 0;
for (const file of files) {
  const code = fs.readFileSync(file, 'utf8');
  const ast = parser.parse(code, { sourceType: 'module', plugins: ['jsx'] });

  const assignParents = (node, parent) => {
    if (!node || typeof node.type !== 'string') return;
    node.parent = parent;
    for (const key of Object.keys(node)) {
      if (SKIP_KEYS.has(key)) continue;
      const value = node[key];
      if (Array.isArray(value)) {
        for (const v of value) if (v && typeof v.type === 'string') assignParents(v, node);
      } else if (value && typeof value.type === 'string') {
        assignParents(value, node);
      }
    }
  };
  assignParents(ast.program, null);

  const issues = [];
  checkBlock(ast.program, file, issues, []);

  const seen = new Set();
  const unique = issues.filter((it) => {
    const k = `${it.name}@${it.usedAt}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  if (unique.length > 0) {
    bad += unique.length;
    console.log(`FAIL ${file}`);
    for (const it of unique) {
      const line = code.slice(0, it.usedAt).split('\n').length;
      console.log(`  TDZ: "${it.name}" referenced before declaration (line ~${line})`);
    }
  } else {
    console.log(`OK   ${file}`);
  }
}
process.exit(bad === 0 ? 0 : 1);
