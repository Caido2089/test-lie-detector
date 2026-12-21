import ts from 'typescript'
import type { Mutation } from './mutations.js'

// Parse both versions independently. Replacing an operator may change precedence.
function model(
  file: string,
  text: string,
  offset: number,
  values: Set<number>,
) {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  if ((tree as any).parseDiagnostics.length) throw Error()
  let node: ts.Node = tree
  while (true) {
    const child: ts.Node | undefined = ts.forEachChild(node, (c) =>
      c.pos <= offset && offset < c.end ? c : undefined,
    )
    if (!child) break
    node = child
  }
  while (node.parent && !ts.isFunctionLike(node)) node = node.parent
  if (
    !(
      ts.isArrowFunction(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node)
    ) ||
    !node.body ||
    node.asteriskToken ||
    node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ||
    node.parameters.length > 2
  )
    throw Error()
  const names = node.parameters.map((p) => {
    if (
      !ts.isIdentifier(p.name) ||
      p.initializer ||
      p.dotDotDotToken ||
      (p.type && p.type.kind !== ts.SyntaxKind.NumberKeyword)
    )
      throw Error()
    return p.name.text
  })
  let expr: ts.Expression
  if (ts.isBlock(node.body)) {
    const [s] = node.body.statements
    if (
      node.body.statements.length !== 1 ||
      !ts.isReturnStatement(s) ||
      !s.expression
    )
      throw Error()
    expr = s.expression
  } else expr = node.body
  if (expr.getWidth() > 1024 || offset < expr.getStart() || offset >= expr.end)
    throw Error()
  function compile(n: ts.Expression): (args: number[]) => number | boolean {
    if (ts.isParenthesizedExpression(n)) return compile(n.expression)
    if (ts.isNumericLiteral(n)) {
      const v = Number(n.text)
      if (!Number.isFinite(v)) throw Error()
      for (const x of [v, -v, v - 1, v + 1]) if (values.size < 24) values.add(x)
      return () => v
    }
    if (ts.isIdentifier(n) && names.includes(n.text)) {
      const i = names.indexOf(n.text)
      return (a) => a[i]
    }
    if (
      n.kind === ts.SyntaxKind.TrueKeyword ||
      n.kind === ts.SyntaxKind.FalseKeyword
    )
      return () => n.kind === ts.SyntaxKind.TrueKeyword
    if (ts.isPrefixUnaryExpression(n)) {
      const f = compile(n.operand)
      if (n.operator === ts.SyntaxKind.ExclamationToken) return (a) => !f(a)
      if (n.operator === ts.SyntaxKind.MinusToken) return (a) => -f(a)
    }
    if (ts.isConditionalExpression(n)) {
      const c = compile(n.condition),
        y = compile(n.whenTrue),
        z = compile(n.whenFalse)
      return (a) => (c(a) ? y(a) : z(a))
    }
    if (ts.isBinaryExpression(n)) {
      const l = compile(n.left),
        r = compile(n.right),
        op = n.operatorToken.getText()
      return (a) => {
        const x = l(a),
          y = r(a)
        switch (op) {
          case '>':
            return x > y
          case '<':
            return x < y
          case '>=':
            return x >= y
          case '<=':
            return x <= y
          case '===':
            return x === y
          case '!==':
            return x !== y
          case '&&':
            return x && y
          case '||':
            return x || y
          case '+':
            return +x + +y
          case '-':
            return +x - +y
          case '*':
            return +x * +y
          case '/':
            return +x / +y
          case '%':
            return +x % +y
          default:
            throw Error()
        }
      }
    }
    throw Error()
  }
  return { names, compute: compile(expr) }
}
export function witness(text: string, m: Mutation) {
  if (text.length > 300000 || m.file.endsWith('.py')) return
  try {
    const values = new Set([0, 1, -1, 2])
    const a = model(m.file, text, m.start, values)
    const b = model(
      m.file,
      text.slice(0, m.start) + ' ' + m.to + ' ' + text.slice(m.end),
      m.start + 1,
      values,
    )
    let tried = 0
    const usable = (v: number | boolean) =>
      typeof v === 'boolean' || (Number.isFinite(v) && !Object.is(v, -0))
    for (const x of a.names.length ? values : [0])
      for (const y of a.names.length === 2 ? values : [0]) {
        const args = [x, y].slice(0, a.names.length)
        const original = a.compute(args),
          mutated = b.compute(args)
        if (!usable(original) || !usable(mutated)) continue
        tried++
        if (original !== mutated)
          return { tried, parameters: a.names, args, original, mutated }
      }
    if (tried) return { tried }
  } catch {
    /* Unsupported syntax stays unclassified. */
  }
}
