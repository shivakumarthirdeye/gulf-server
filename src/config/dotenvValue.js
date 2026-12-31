// dotenv supports quoted multiline strings. Prefer literal quoting so passwords
// containing #, double quotes or backslash-n sequences retain their exact value.
export const quoteDotenvValue = (value = "") => {
  const text = String(value).replace(/\r\n/g, "\n");
  for (const quote of ["'", "`"]) {
    if (!text.includes(quote)) return `${quote}${text}${quote}`;
  }
  if (!text.includes('"') && !/[\r\n]|\\[nr]/.test(text)) {
    return `"${text}"`;
  }
  throw new Error("Value cannot be represented losslessly in dotenv; use a value without all quote styles");
};
