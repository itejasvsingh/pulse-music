export function generateJamRoomCode(length = 8): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const maxValidByte = 256 - (256 % alphabet.length);
  let code = "";
  while (code.length < length) {
    const bytes = new Uint8Array(length - code.length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length && code.length < length; i++) {
      if (bytes[i] < maxValidByte) {
        code += alphabet[bytes[i] % alphabet.length];
      }
    }
  }
  return code;
}
