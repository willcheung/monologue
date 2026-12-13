export function actionDateBounds(fromValue?: string, toValue?: string) {
  function parse(value?: string) {
    if (!value) return undefined;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  const from = parse(fromValue);
  const to = parse(toValue);
  // Date-only inputs parse at UTC midnight, regardless of the server's time zone.
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(toValue ?? "")) to.setUTCHours(23, 59, 59, 999);
  return { from, to };
}
