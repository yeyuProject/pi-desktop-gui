export const parseArgumentHint = (hint: string) =>
  [...hint.matchAll(/<([^<>]+)>|\[([^[\]]+)\]/g)].map((m) => ({
    label: m[1] ?? m[2],
    required: Boolean(m[1]),
  }));
/** Pi 1.1 parseCommandArgs: quotes concatenate; backslashes remain literal. */
export function parsePromptArguments(text: string): string[] {
  const args: string[] = [];
  let current = '',
    quote = '';
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = '';
      else current += ch;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (/\s/.test(ch)) {
      if (current) {
        args.push(current);
        current = '';
      }
    } else current += ch;
  }
  if (current) args.push(current);
  return args;
}
/**
 * Pi 1.5.1 起改了模板参数的读法：引号只在参数开头生效，引号里 \" 或 \' 表示引号本身。
 * 1.4 及更早则是引号可在中途打开并拼接、反斜杠原样保留。桌面端只写两种读法结果相同的格式：
 * 整段用值里没有的那种引号包住，结尾的反斜杠放在引号外。同时含两种引号的值没有这样的写法。
 */
export function formatPromptArguments(values: string[]): string {
  const last = values.findLastIndex((value) => Boolean(value));
  return values
    .slice(0, last + 1)
    .map((value) => {
      if (!value) throw new Error('请按顺序填写模板参数；后面有内容时，前面的参数不能留空。');
      if (!/[\s"']/.test(value)) return value;
      if (value.includes('"') && value.includes("'"))
        throw new Error('一个模板参数里不能同时有单引号和双引号，请只保留一种。');
      const quote = value.includes('"') ? "'" : '"';
      const [, body, tail] = /^([\s\S]*?)(\\*)$/.exec(value)!;
      return quote + body + quote + tail;
    })
    .join(' ');
}
