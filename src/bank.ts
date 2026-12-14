export interface BankBrandInfo {
  bankKey: string;
  bankName: string;
  bankColor: string;
}

const BANK_RULES: Array<{ pattern: RegExp; info: BankBrandInfo }> = [
  { pattern: /\b(nu\s*pagamentos|nubank|nuconta|ultravioleta|platinum)\b/i, info: { bankKey: 'nubank', bankName: 'Nubank', bankColor: '#820AD1' } },
  { pattern: /\b(itau|itaú|uniclass|personnalite|iti|click\s+multiplo)\b/i, info: { bankKey: 'itau', bankName: 'Itaú', bankColor: '#EC7000' } },
  { pattern: /\b(mercado\s*pago|mercadopago|meli)\b/i, info: { bankKey: 'mercado-pago', bankName: 'Mercado Pago', bankColor: '#009EE3' } },
  { pattern: /\b(bradesco|next|digio)\b/i, info: { bankKey: 'bradesco', bankName: 'Bradesco', bankColor: '#CC092F' } },
  { pattern: /\b(banco\s*inter|inter\b)/i, info: { bankKey: 'inter', bankName: 'Inter', bankColor: '#FF7A00' } },
  { pattern: /\b(santander|sx|way)\b/i, info: { bankKey: 'santander', bankName: 'Santander', bankColor: '#EC0000' } },
  { pattern: /\b(c6\s*bank|c6\b)/i, info: { bankKey: 'c6', bankName: 'C6 Bank', bankColor: '#1E1E1E' } },
  { pattern: /\b(btg|pactual)\b/i, info: { bankKey: 'btg', bankName: 'BTG Pactual', bankColor: '#002E8A' } },
  { pattern: /\b(banco\s*do\s*brasil|bb\b|ourocard)\b/i, info: { bankKey: 'bb', bankName: 'Banco do Brasil', bankColor: '#0038A8' } },
  { pattern: /\b(caixa\s*economica|caixa\b)/i, info: { bankKey: 'caixa', bankName: 'Caixa', bankColor: '#005CA9' } },
  { pattern: /\b(xp\s*investimentos|xp\b|rico|clear)\b/i, info: { bankKey: 'xp', bankName: 'XP', bankColor: '#111111' } },
  { pattern: /\b(picpay)\b/i, info: { bankKey: 'picpay', bankName: 'PicPay', bankColor: '#11C76F' } },
];

function stripAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function inferBankBrand(
  accountName: string,
  institutionName?: string | null,
  fallback?: BankBrandInfo | null,
): BankBrandInfo {
  const candidates = [accountName, institutionName ?? '']
    .map((s) => stripAccents(s))
    .filter(Boolean);

  for (const text of candidates) {
    for (const rule of BANK_RULES) {
      if (rule.pattern.test(text)) {
        return rule.info;
      }
    }
  }

  if (fallback) {
    return fallback;
  }

  const cleanInst = (institutionName || accountName || 'Banco').trim();
  const slug = stripAccents(cleanInst)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'banco';

  return {
    bankKey: slug,
    bankName: cleanInst,
    bankColor: '#145935',
  };
}
