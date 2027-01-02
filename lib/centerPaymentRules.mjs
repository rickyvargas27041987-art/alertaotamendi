export function exactCents(value) {
  const input = String(value ?? "");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(input)) return null;
  const [whole, fraction = ""] = input.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function invoiceDecision(invoice, expectedAgreement, expectedCents, plan) {
  const status = String(invoice.payment?.status || "").toLowerCase();
  const paymentId = String(invoice.payment?.id || "");
  const amount = exactCents(invoice.transaction_amount);
  const date = new Date(invoice.debit_date || invoice.date_created || "");
  const verified = String(invoice.preapproval_id || "") === expectedAgreement &&
    Boolean(expectedAgreement && invoice.id && paymentId) && status === "approved" &&
    invoice.payment?.status_detail === "accredited" && amount !== null && amount > 0 &&
    amount === expectedCents && invoice.currency_id === "ARS" &&
    (plan === "MONTHLY" || plan === "ANNUAL") && Number.isFinite(date.getTime());
  return { verified, status, paymentId, amount, date };
}
