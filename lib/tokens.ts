import { encode, decode, countTokens } from "gpt-tokenizer/encoding/o200k_base";
import { budgets, type Budget } from "./schema";

const options = { disallowedSpecial: new Set<string>() };

export function tokens(value: string) {
  return countTokens(value, options);
}

export function truncate(value: string, maximum?: number) {
  if (maximum === undefined) return value;
  return prefix(value, encode(value, options), maximum);
}

export function previewBudgets(value: string) {
  const ids = encode(value, options);
  return Object.fromEntries(budgets.map(limit => [limit, prefix(value, ids, limit)])) as Record<Budget, string>;
}

function prefix(value: string, ids: number[], maximum: number) {
  if (ids.length <= maximum) return value;
  // A token boundary may split a multibyte character.
  let end = maximum;
  while (end) {
    const prefix = decode(ids.slice(0, end));
    if (value.startsWith(prefix) && tokens(prefix) <= maximum) return prefix;
    end--;
  }
  return "";
}
