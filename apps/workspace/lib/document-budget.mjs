// The AES-GCM envelope has fixed-size IV/tag plus base64 ciphertext.
export function encryptedRecordBytes(value) {
  return Buffer.byteLength(JSON.stringify({v:1,iv:"a".repeat(16),tag:"a".repeat(24),data:""})) +
    4 * Math.ceil(Buffer.byteLength(JSON.stringify(value)) / 3);
}
export function documentBudget(textBytes) {
  // Effective extracted text, not ZIP/PDF/image bytes, determines the budget.
  const size = Math.sqrt(Math.max(0, textBytes));
  return { suggestedBytes: Math.min(32768, Math.ceil(2048 + 40 * size)),
    maxBytes: Math.min(100 * 1024, Math.ceil(4096 + 120 * size)) };
}
