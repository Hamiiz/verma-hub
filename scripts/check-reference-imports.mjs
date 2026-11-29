import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'coverage', 'uitokens']);
const FORBIDDEN_SEGMENTS = new Set(['legacy', 'reference']);

const root = path.resolve(process.argv[2] ?? 'src');

function* walk(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Error(`Source directory not found: ${dir}`);
    throw error;
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) yield* walk(fullPath);
      continue;
    }
    if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) yield fullPath;
  }
}

function isForbiddenSpecifier(specifier) {
  return specifier
    .replace(/\\/g, '/')
    .split('/')
    .some((segment) => FORBIDDEN_SEGMENTS.has(segment));
}

function moduleSpecifier(node) {
  if (
    ts.isImportDeclaration(node) ||
    ts.isExportDeclaration(node)
  ) {
    return node.moduleSpecifier;
  }

  if (
    ts.isImportEqualsDeclaration(node) &&
    ts.isExternalModuleReference(node.moduleReference)
  ) {
    return node.moduleReference.expression;
  }

  if (ts.isCallExpression(node)) {
    const expression = node.expression;
    const isRequire = ts.isIdentifier(expression) && expression.text === 'require';
    const isDynamicImport = expression.kind === ts.SyntaxKind.ImportKeyword;
    if ((isRequire || isDynamicImport) && node.arguments.length > 0) {
      return node.arguments[0];
    }
  }

  return undefined;
}

function collectViolations(sourceFile) {
  const violations = [];

  const visit = (node) => {
    const specifierNode = moduleSpecifier(node);
    if (specifierNode && ts.isStringLiteralLike(specifierNode)) {
      const specifier = specifierNode.text;
      if (isForbiddenSpecifier(specifier)) {
        const { line, character } = sourceFile.getLineAndCharacterOfPosition(
          node.getStart(sourceFile),
        );
        violations.push({ line: line + 1, column: character + 1, specifier });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return violations;
}

function scriptKindFor(filePath) {
  if (filePath.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (filePath.endsWith('.ts')) return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

const violations = [];
for (const file of walk(root)) {
  const source = fs.readFileSync(file, 'utf8');
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(file),
  );

  for (const violation of collectViolations(sourceFile)) {
    violations.push({ file, ...violation });
  }
}

if (violations.length > 0) {
  console.error('Runtime code must not import from legacy/ or reference/:');
  for (const violation of violations) {
    console.error(
      `  ${path.relative(process.cwd(), violation.file)}:${violation.line}:${violation.column} -> ${violation.specifier}`,
    );
  }
  process.exit(1);
}

console.log('No runtime imports from legacy/ or reference/.');
