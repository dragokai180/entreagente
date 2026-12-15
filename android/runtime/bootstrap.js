// Alguns emuladores x86-64 convertem um início omitido em -1 no Node embarcado.
// Só normalizamos o argumento se a leitura de teste falhar nesse ambiente.
try {
  Buffer.from('a').toString('utf8');
} catch (error) {
  if (!(error instanceof RangeError)) throw error;
  const original = Buffer.prototype.toString;
  Buffer.prototype.toString = function (encoding, start = 0, end) {
    return original.call(this, encoding, start, end);
  };
}
require(process.argv[1]);
