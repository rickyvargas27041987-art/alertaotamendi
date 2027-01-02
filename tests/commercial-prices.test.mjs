import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const { outputText } = ts.transpileModule(readFileSync(new URL("../lib/customPricing.ts", import.meta.url), "utf8"), {compilerOptions:{module:ts.ModuleKind.ESNext}});
const {parsePrice, recurringTerms} = await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
test("Argentine amounts preserve exact cents, including thousands", () => {
  for (const [input, expected] of [["200000",20000000],["200.000",20000000],["200.000,50",20000050],["200000.50",20000050],["200000,50",20000050],["20.000.000",2000000000]]) assert.equal(parsePrice(input),expected);
  assert.equal(parsePrice(""),null);
});
test("invalid or ambiguous prices do not silently charge a different amount", () => {
  for(const input of ["200,000","200.00.0","-5","0","20.000.001","abc"]) assert.throws(()=>parsePrice(input));
  assert.deepEqual(recurringTerms("ANNUAL",20000050),{frequency:12,frequency_type:"months",transaction_amount:200000.5,currency_id:"ARS"});
});
