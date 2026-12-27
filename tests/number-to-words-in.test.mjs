import test from "node:test";
import assert from "node:assert/strict";
import { amountToWordsIn } from "../js/number-to-words-in.js";

test("amountToWordsIn handles zero, negative, NaN, and Infinity", () => {
  assert.equal(amountToWordsIn(0), "Zero Rupees Only");
  assert.equal(amountToWordsIn(-10), "Zero Rupees Only");
  assert.equal(amountToWordsIn(Number.NaN), "Zero Rupees Only");
  assert.equal(amountToWordsIn(Number.POSITIVE_INFINITY), "Zero Rupees Only");
});

test("amountToWordsIn handles singular rupee and paise rounding", () => {
  assert.equal(amountToWordsIn(1), "One Rupee Only");
  assert.equal(amountToWordsIn(1.005), "One Rupee and One Paise Only");
  assert.equal(amountToWordsIn(125.5), "One Hundred Twenty Five Rupees and Fifty Paise Only");
});

test("amountToWordsIn handles Indian numbering up to >= 1000 Crore", () => {
  assert.equal(amountToWordsIn(100000), "One Lakh Rupees Only");
  assert.equal(amountToWordsIn(10000000), "One Crore Rupees Only");
  assert.equal(amountToWordsIn(10000000000), "One Thousand Crore Rupees Only");
});
