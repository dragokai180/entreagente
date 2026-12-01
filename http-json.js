const readJson = (req, maxBytes = 32_000) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', chunk => { size += chunk.length; if (size <= maxBytes) chunks.push(chunk); });
  req.on('end', () => {
    if (size > maxBytes) return reject(Object.assign(new Error('Dados muito grandes'), { status: 413 }));
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('JSON inválido');
      resolve(body);
    } catch { reject(Object.assign(new Error('JSON inválido'), { status: 400 })); }
  });
  req.on('error', reject);
});

module.exports = { readJson };
