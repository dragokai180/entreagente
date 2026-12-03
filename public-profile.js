const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[ch]);

function publicProfile(profile,home='/') {
  const title = profile ? escape(profile.name) : 'Perfil indisponível';
  const body = profile
    ? `<p class="category">${escape(profile.category)}</p><h1>${title}</h1>
       <h2>Serviços oferecidos</h2><p class="services">${escape(profile.about)}</p>`
    : '<h1>Perfil indisponível</h1><p>Confira o link com quem compartilhou a ficha.</p>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title} · EntreAgente</title><style>
*{box-sizing:border-box}body{margin:0;background:#f4f7fd;color:#182941;font:1rem/1.6 Arial,sans-serif}
main{width:min(36rem,100%);margin:6vh auto;padding:1.2rem}header{font-size:1.4rem;font-weight:700;color:#173e91;margin-bottom:1rem}
article{padding:clamp(1.3rem,4vw,2.5rem);background:white;border:1px solid #cdd8ed;border-top:4px solid #ffda58;border-radius:1rem;overflow-wrap:anywhere}
h1{font-size:clamp(1.7rem,5vw,2.6rem);line-height:1.1;margin:.3rem 0 1.5rem}h2{font-size:1rem;margin:0}
.category{color:#2046a1;font-weight:700;margin:0}.services{white-space:pre-wrap;margin:.4rem 0 1.5rem}a{color:#173e91;font-weight:700}
</style></head><body><main><header>entreagente</header><article>${body}<a href="${escape(home)}">Abrir EntreAgente</a></article></main></body></html>`;
}

module.exports = { publicProfile };
