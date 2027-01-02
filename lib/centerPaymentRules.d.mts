export function exactCents(value: unknown): number | null;
export function invoiceDecision(invoice: any, expectedAgreement: string, expectedCents: number | null, plan: string | null):
  { verified: boolean; status: string; paymentId: string; amount: number | null; date: Date };
