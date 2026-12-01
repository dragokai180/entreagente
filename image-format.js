const types = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const maxBytes = 2_000_000;

function validImage(buffer, type) {
  if (type === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (type === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (type === 'image/webp') return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

module.exports = { types, maxBytes, validImage };
