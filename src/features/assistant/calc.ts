// A small, safe arithmetic evaluator for the `calculate` tool: a recursive-descent parser over a
// fixed grammar, never `eval`. Numbers, + - * / % ^, parentheses, unary minus, the constants pi
// and e, and a handful of functions. `×`, `x` between numbers, and `÷` are accepted as the user
// would write them.

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: (x, digits = 0) => {
    const f = 10 ** digits;
    return Math.round(x * f) / f;
  },
  floor: Math.floor,
  ceil: Math.ceil,
  min: Math.min,
  max: Math.max,
  log: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  pow: Math.pow,
};

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

type Token = { kind: "num"; value: number } | { kind: "id"; value: string } | { kind: "op"; value: string };

function tokenize(source: string): Token[] {
  const text = source
    .replace(/[×✕✖]/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/(\d)\s*x\s*(?=[\d(.])/gi, "$1*")
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/_/g, "");
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      i += 1;
    } else if (/[\d.]/.test(c)) {
      const match = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(text.slice(i));
      if (!match) throw new Error(`bad number at "${text.slice(i, i + 8)}"`);
      tokens.push({ kind: "num", value: Number(match[0]) });
      i += match[0].length;
    } else if (/[a-z]/i.test(c)) {
      const match = /^[a-z]+/i.exec(text.slice(i))!;
      tokens.push({ kind: "id", value: match[0].toLowerCase() });
      i += match[0].length;
    } else if ("+-*/%^(),".includes(c)) {
      if (c === "*" && text[i + 1] === "*") {
        tokens.push({ kind: "op", value: "^" });
        i += 2;
      } else {
        tokens.push({ kind: "op", value: c });
        i += 1;
      }
    } else {
      throw new Error(`unexpected "${c}"`);
    }
  }
  return tokens;
}

export function evaluateExpression(source: string): number {
  const tokens = tokenize(source);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (value: string) => peek()?.kind === "op" && peek()!.value === value;
  const expect = (value: string) => {
    if (!isOp(value)) throw new Error(`expected "${value}"`);
    pos += 1;
  };

  // expr := term (("+"|"-") term)*
  const expr = (): number => {
    let value = term();
    while (isOp("+") || isOp("-")) {
      const op = tokens[pos++].value;
      value = op === "+" ? value + term() : value - term();
    }
    return value;
  };
  // term := unary (("*"|"/"|"%") unary)*
  const term = (): number => {
    let value = unary();
    while (isOp("*") || isOp("/") || isOp("%")) {
      const op = tokens[pos++].value;
      const rhs = unary();
      value = op === "*" ? value * rhs : op === "/" ? value / rhs : value % rhs;
    }
    return value;
  };
  // unary := ("-"|"+") unary | power
  const unary = (): number => {
    if (isOp("-")) {
      pos += 1;
      return -unary();
    }
    if (isOp("+")) {
      pos += 1;
      return unary();
    }
    return power();
  };
  // power := atom ("^" unary)?   (right-associative, binds tighter than unary minus on its left)
  const power = (): number => {
    const base = atom();
    if (isOp("^")) {
      pos += 1;
      return base ** unary();
    }
    return base;
  };
  const atom = (): number => {
    const token = peek();
    if (!token) throw new Error("unexpected end of expression");
    if (token.kind === "num") {
      pos += 1;
      return token.value;
    }
    if (token.kind === "id") {
      pos += 1;
      if (isOp("(")) {
        const fn = FUNCTIONS[token.value];
        if (!fn) throw new Error(`unknown function "${token.value}"`);
        pos += 1;
        const args = [expr()];
        while (isOp(",")) {
          pos += 1;
          args.push(expr());
        }
        expect(")");
        return fn(...args);
      }
      if (token.value in CONSTANTS) return CONSTANTS[token.value];
      throw new Error(`unknown name "${token.value}"`);
    }
    if (isOp("(")) {
      pos += 1;
      const value = expr();
      expect(")");
      return value;
    }
    throw new Error(`unexpected "${token.value}"`);
  };

  if (tokens.length === 0) throw new Error("empty expression");
  const value = expr();
  if (pos < tokens.length) throw new Error(`unexpected "${String(tokens[pos].value)}"`);
  if (!Number.isFinite(value)) throw new Error("the result is not a finite number");
  return value;
}

/** The result as a person would read it: no float noise, thousands grouped. */
export function formatNumber(value: number): string {
  const rounded = Number.parseFloat(value.toPrecision(12));
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 10 });
}
