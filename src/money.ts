/**
 * Utilitários monetários estritamente em centavos (inteiros).
 * Regra de ouro: nunca acumular dinheiro em float/double.
 */

export function parseMoneyStringToCents(input: string): number {
  const trimmed = input.trim();
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new RangeError(`Formato monetário inválido: "${input}"`);
  }
  const sign = match[1] === '-' ? -1 : 1;
  const whole = Number(match[2]);
  const fracRaw = match[3] ?? '';
  const fracPadded = (fracRaw + '00').slice(0, 2);
  const cents = whole * 100 + Number(fracPadded);
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`Valor monetário excede inteiro seguro: "${input}"`);
  }
  return sign * cents;
}

export function providerAmountToCents(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new RangeError(`Valor numérico inválido recebido da Pluggy: ${amount}`);
  }
  return parseMoneyStringToCents(amount.toFixed(2));
}

export function formatCentsToBrl(cents: number): string {
  const isNegative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const reais = Math.floor(abs / 100);
  const centavos = String(abs % 100).padStart(2, '0');
  const reaisFormatted = reais.toLocaleString('pt-BR');
  return `${isNegative ? '-' : ''}R$ ${reaisFormatted},${centavos}`;
}

/**
 * Calcula taxa em basis points (bps): 10000 = 100,00%, 2500 = 25,00%.
 */
export function calculateRateBps(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator * 10000) / denominator);
}

export function formatBps(bps: number): string {
  const pct = (bps / 100).toFixed(1).replace('.', ',');
  return `${pct}%`;
}

/**
 * Converte uma data (Date ou string ISO) para YYYY-MM-DD no fuso informado.
 * Importante: nunca usar toISOString().slice(0, 10) para datas bancárias,
 * pois isso corta em UTC e desloca transações noturnas no Brasil para o dia/mês seguinte.
 */
export function formatDateInTimezone(dateInput: Date | string, timezone: string): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Data inválida recebida da Pluggy: ${String(dateInput)}`);
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function getTodayIsoInTimezone(timezone: string): string {
  return formatDateInTimezone(new Date(), timezone);
}

export function addMonthsToCompetence(competenceMonth: string, deltaMonths: number): string {
  const [yStr, mStr] = competenceMonth.split('-');
  const totalMonths = Number(yStr) * 12 + (Number(mStr) - 1) + deltaMonths;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function daysInCompetenceMonth(competenceMonth: string): number {
  const [yStr, mStr] = competenceMonth.split('-');
  return new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate();
}
