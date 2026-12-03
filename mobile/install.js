(() => {
  const native=/EntreAgenteAndroid\//.test(navigator.userAgent);
  let promptEvent;
  addEventListener('beforeinstallprompt',e=>{e.preventDefault();promptEvent=e;});
  if(!native && isSecureContext && 'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
  addEventListener('DOMContentLoaded',()=>{
    const footer=document.querySelector('#mobile-actions');if(!footer)return;
    const btn=document.createElement('button');btn.type='button';
    if(native){
      btn.textContent='Conectar ao servidor do condomínio';btn.onclick=()=>location.assign('entreagente://servidor');
    }else{
      if(matchMedia('(display-mode: standalone)').matches||navigator.standalone)return;
      btn.textContent='Instalar no celular';
      btn.onclick=async()=>{
        if(promptEvent){const e=promptEvent;promptEvent=null;await e.prompt();await e.userChoice;return;}
        const apple=/iPad|iPhone/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
        document.querySelector('#install-tip').textContent=!isSecureContext?'Abra o endereço HTTPS do servidor no celular para instalar.':apple?'No Safari, toque em Compartilhar e em Adicionar à Tela de Início. Ative Abrir como App da Web, se aparecer.':'No menu do navegador, escolha Instalar aplicativo ou Adicionar à tela inicial.';
      };
      addEventListener('appinstalled',()=>btn.remove());
    }
    footer.append(btn);
  });
})();
