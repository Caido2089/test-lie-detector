import ts from 'typescript'

const swaps: Record<string, string> = {
  '>=': '>',
  '<=': '<',
  '>': '>=',
  '<': '<=',
  '===': '!==',
  '!==': '===',
  '==': '!=',
  '!=': '==',
  '&&': '||',
  '||': '&&',
  '+': '-',
  '-': '+',
  '*': '/',
  '/': '*',
  '%': '*',
  '**': '*',
  '&': '|',
  '|': '&',
  '^': '&',
}
export type Mutation = {
  file: string
  start: number
  end: number
  line: number
  column: number
  from: string
  to: string
  hint: string
}
function hint(op: string, right: string) {
  if (['<', '>', '<=', '>='].includes(op)) {
    const n = Number(right)
    if (right.trim() && Number.isSafeInteger(n))
      return (
        'Test the exact boundary ' +
        n +
        ' and neighbours ' +
        (n - 1) +
        ' and ' +
        (n + 1) +
        '.'
      )
    return 'Test equality at the boundary, then one value on each side.'
  }
  if (['==', '!=', '===', '!=='].includes(op))
    return 'Assert the outcome for both equal and different operands.'
  if (op === '&&' || op === '||')
    return 'Make exactly one operand truthy. Repeat with the operands reversed.'
  if (['&', '|', '^'].includes(op))
    return 'Choose masks with overlapping and distinct bits. Assert the exact bits.'
  return 'Use distinct nonzero operands and assert the exact result. Avoid 0 and 1.'
}

export function mutations(file: string, text: string) {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const items: Mutation[] = []
  function add(node: ts.Node, to: string, advice: string) {
    const start = node.getStart(tree)
    const { line, character } = tree.getLineAndCharacterOfPosition(start)
    items.push({
      file,
      start,
      end: node.end,
      line: line + 1,
      column: character + 1,
      from: node.getText(tree),
      to,
      hint: advice,
    })
  }
  function visit(node: ts.Node) {
    if (ts.isTypeNode(node)) return
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.getText(tree)
      if (Object.hasOwn(swaps, op))
        add(node.operatorToken, swaps[op], hint(op, node.right.getText(tree)))
    }
    if (
      ts.isPrefixUnaryExpression(node) &&
      node.operator === ts.SyntaxKind.ExclamationToken
    ) {
      add(
        node.getFirstToken(tree)!,
        '',
        'Check the negated branch with both true and false inputs.',
      )
    }
    if (
      (node.kind === ts.SyntaxKind.TrueKeyword ||
        node.kind === ts.SyntaxKind.FalseKeyword) &&
      !ts.isPropertyAccessExpression(node.parent) &&
      !ts.isImportSpecifier(node.parent) &&
      !ts.isExportSpecifier(node.parent) &&
      !('name' in node.parent && node.parent.name === node)
    ) {
      add(
        node,
        node.kind === ts.SyntaxKind.TrueKeyword ? 'false' : 'true',
        'Assert the returned flag or the side effect it controls.',
      )
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return items.sort((a, b) => a.start - b.start)
}
