/**
 * Évaluateur mathématique scientifique 100% déterministe sans eval() ni new Function() (CWE-95).
 * Supporte : +, -, *, /, ^, parenthèses, pi, e, sqrt, sin, cos, tan, log, ln, abs.
 */

type Token =
  | { type: "number"; value: number }
  | { type: "ident"; value: string }
  | { type: "op"; value: string }
  | { type: "lparen" }
  | { type: "rparen" };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = expr.replace(/,/g, ".").trim();

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      while (i < s.length && /[0-9.]/.test(s[i])) {
        numStr += s[i++];
      }
      const value = Number(numStr);
      if (Number.isNaN(value)) {
        throw new Error("Nombre invalide");
      }
      tokens.push({ type: "number", value });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let ident = "";
      while (i < s.length && /[a-zA-Z]/.test(s[i])) {
        ident += s[i++];
      }
      tokens.push({ type: "ident", value: ident.toLowerCase() });
      continue;
    }
    if ("+-*/^".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    throw new Error(`Caractère non pris en charge : ${ch}`);
  }
  return tokens;
}

export function evaluateSafeMath(expression: string): number {
  const tokens = tokenize(expression);
  if (tokens.length === 0) {
    throw new Error("Expression vide");
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { type: "op"; value: string }).value;
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value.match(/^[*/]$/)) {
      const op = (consume() as { type: "op"; value: string }).value;
      const right = parsePower();
      if (op === "/") {
        if (right === 0) throw new Error("Division par zéro");
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "^") {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "-") {
      consume();
      return -parseUnary();
    }
    if (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "+") {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error("Fin d'expression inattendue");

    if (tok.type === "number") {
      consume();
      return tok.value;
    }

    if (tok.type === "ident") {
      consume();
      if (tok.value === "pi") return Math.PI;
      if (tok.value === "e") return Math.E;

      if (peek()?.type !== "lparen") {
        throw new Error(`Fonction inconnue : ${tok.value}`);
      }
      consume();
      const arg = parseExpression();
      if (peek()?.type !== "rparen") {
        throw new Error("Parenthèse fermante manquante");
      }
      consume();

      switch (tok.value) {
        case "sqrt":
          if (arg < 0) throw new Error("Racine d'un nombre négatif");
          return Math.sqrt(arg);
        case "sin":
          return Math.sin(arg);
        case "cos":
          return Math.cos(arg);
        case "tan":
          return Math.tan(arg);
        case "log":
          if (arg <= 0) throw new Error("Logarithme invalide");
          return Math.log10(arg);
        case "ln":
          if (arg <= 0) throw new Error("Logarithme invalide");
          return Math.log(arg);
        case "abs":
          return Math.abs(arg);
        default:
          throw new Error(`Fonction non autorisée : ${tok.value}`);
      }
    }

    if (tok.type === "lparen") {
      consume();
      const val = parseExpression();
      if (peek()?.type !== "rparen") {
        throw new Error("Parenthèse fermante manquante");
      }
      consume();
      return val;
    }

    throw new Error("Syntaxe invalide");
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error("Syntaxe invalide");
  }
  if (!Number.isFinite(result)) {
    throw new Error("Résultat hors limites");
  }
  return Math.round(result * 1e10) / 1e10;
}
