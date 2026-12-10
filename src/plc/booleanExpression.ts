export type PlcBooleanExpression =
  | { type: 'symbol'; symbol: string }
  | { type: 'constant'; value: boolean }
  | { type: 'not'; operand: PlcBooleanExpression }
  | { type: 'and' | 'or' | 'xor'; left: PlcBooleanExpression; right: PlcBooleanExpression }
  | { type: 'edge'; kind: 'R_TRIG' | 'F_TRIG'; symbol: string };

const TOKEN_RE = /\s*(\(|\)|R_TRIG|F_TRIG|AND|OR|XOR|NOT|[!&|^~]|[IQ]\d+\.\d+|M\d+(?:\.\d+)?|[TC]\d+(?:\.Q)?|TRUE|FALSE|1|0)\s*/iy;

function tokenize(expression: string): string[] {
  const tokens: string[] = [];
  let offset = 0;
  while (offset < expression.length) {
    TOKEN_RE.lastIndex = offset;
    const match = TOKEN_RE.exec(expression);
    if (!match) {
      if (/^\s*$/.test(expression.slice(offset))) break;
      throw new SyntaxError(`Unexpected token near "${expression.slice(offset, offset + 16)}"`);
    }
    const token = match[1].toUpperCase();
    const leadingWhitespace = match[0].match(/^\\s*/)?.[0].length ?? 0;
    const trailingWhitespace = match[0].match(/\\s*$/)?.[0].length ?? 0;
    const tokenStart = offset + leadingWhitespace;
    const tokenEnd = TOKEN_RE.lastIndex - trailingWhitespace;
    const previousChar = expression[tokenStart - 1];
    const nextChar = expression[tokenEnd];
    const isSymbolicToken = /^[()&|^!~]$/.test(token);
    const hasLeadingSeparator = leadingWhitespace > 0 || !previousChar || /[\\s(&|^!~)]/.test(previousChar);
    const hasTrailingSeparator = trailingWhitespace > 0 || !nextChar || /[(),&|^!~]/.test(nextChar);
    if (!isSymbolicToken && !hasLeadingSeparator) {
      throw new SyntaxError('Missing separator before "' + token + '"');
    }
    if (!isSymbolicToken && !hasTrailingSeparator) {
      throw new SyntaxError('Missing separator after "' + token + '"');
    }
    tokens.push(token);
    offset = TOKEN_RE.lastIndex;
  }
  if (tokens.length === 0) throw new SyntaxError('Boolean expression is empty');
  return tokens;
}

export function parsePlcBooleanExpression(expression: string): PlcBooleanExpression {
  const tokens = tokenize(expression);
  let position = 0;
  const peek = () => tokens[position];
  const consume = () => tokens[position++];

  const parseOr = (): PlcBooleanExpression => {
    let left = parseXor();
    while (peek() === 'OR' || peek() === '|') {
      consume();
      left = { type: 'or', left, right: parseXor() };
    }
    return left;
  };

  const parseXor = (): PlcBooleanExpression => {
    let left = parseAnd();
    while (peek() === 'XOR' || peek() === '^') {
      consume();
      left = { type: 'xor', left, right: parseAnd() };
    }
    return left;
  };

  const parseAnd = (): PlcBooleanExpression => {
    let left = parseUnary();
    while (peek() === 'AND' || peek() === '&') {
      consume();
      left = { type: 'and', left, right: parseUnary() };
    }
    return left;
  };

  const parseUnary = (): PlcBooleanExpression => {
    if (peek() === 'NOT' || peek() === '!' || peek() === '~') {
      consume();
      return { type: 'not', operand: parseUnary() };
    }
    if (peek() === 'R_TRIG' || peek() === 'F_TRIG') {
      const kind = consume() as 'R_TRIG' | 'F_TRIG';
      if (consume() !== '(') throw new SyntaxError(`${kind} requires parentheses`);
      const symbol = consume();
      if (!symbol || !/^(?:[IQ]\d+\.\d+|M\d+(?:\.\d+)?|[TC]\d+(?:\.Q)?|TRUE|FALSE|1|0)$/.test(symbol)) {
        throw new SyntaxError(`${kind} requires one bit address or boolean constant`);
      }
      if (consume() !== ')') throw new SyntaxError(`${kind} is missing a closing parenthesis`);
      return { type: 'edge', kind, symbol };
    }
    if (peek() === '(') {
      consume();
      const value = parseOr();
      if (consume() !== ')') throw new SyntaxError('Missing closing parenthesis');
      return value;
    }
    const token = consume();
    if (!token) throw new SyntaxError('Expected a boolean operand');
    if (token === 'TRUE' || token === '1') return { type: 'constant', value: true };
    if (token === 'FALSE' || token === '0') return { type: 'constant', value: false };
    if (/^(?:[IQ]\d+\.\d+|M\d+(?:\.\d+)?|[TC]\d+(?:\.Q)?)$/.test(token)) {
      return { type: 'symbol', symbol: token };
    }
    throw new SyntaxError(`Unexpected token "${token}"`);
  };

  const ast = parseOr();
  if (position !== tokens.length) throw new SyntaxError(`Unexpected token "${tokens[position]}"`);
  return ast;
}

const parsedCache = new Map<string, PlcBooleanExpression>();
export function getPlcBooleanExpression(expression: string): PlcBooleanExpression {
  const cached = parsedCache.get(expression);
  if (cached) return cached;
  const parsed = parsePlcBooleanExpression(expression);
  if (parsedCache.size >= 512) parsedCache.clear();
  parsedCache.set(expression, parsed);
  return parsed;
}

export function evaluatePlcBooleanExpression(
  expression: PlcBooleanExpression,
  lookup: (symbol: string) => boolean,
  edgeEval?: (kind: 'R_TRIG' | 'F_TRIG', symbol: string, index: number) => boolean
): boolean {
  let edgeIndex = 0;
  const evaluate = (node: PlcBooleanExpression): boolean => {
    switch (node.type) {
      case 'constant':
        return node.value;
      case 'symbol':
        return lookup(node.symbol);
      case 'not':
        return !evaluate(node.operand);
      case 'and': {
        const left = evaluate(node.left);
        const right = evaluate(node.right);
        return left && right;
      }
      case 'or': {
        const left = evaluate(node.left);
        const right = evaluate(node.right);
        return left || right;
      }
      case 'xor': {
        const left = evaluate(node.left);
        const right = evaluate(node.right);
        return left !== right;
      }
      case 'edge': {
        const index = edgeIndex++;
        if (edgeEval) return edgeEval(node.kind, node.symbol, index);
        return lookup(node.symbol);
      }
    }
  };
  return evaluate(expression);
}

export function evaluatePlcBooleanExpr(
  expression: string,
  lookup: (symbol: string) => boolean,
  edgeEval?: (kind: 'R_TRIG' | 'F_TRIG', symbol: string, index: number) => boolean
): boolean {
  return evaluatePlcBooleanExpression(getPlcBooleanExpression(expression), lookup, edgeEval);
}
