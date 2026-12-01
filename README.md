# entreagente

Mockup de indicações para comunidades. O servidor usa apenas o Node.js, sem instalação de dependências.

## Compartilhar entre dispositivos

1. No computador que ficará ligado, abra um terminal nesta pasta e execute npm start.
2. Nesse computador, acesse http://localhost:3000.
3. Nos outros dispositivos da mesma rede, acesse http://IP-DO-COMPUTADOR:3000, substituindo pelo endereço de rede do computador que executa o servidor.
4. Se a conexão for bloqueada, libere a porta 3000 no firewall da rede local.

Os dados compartilhados ficam em `entreagente-data.json`. Contas e sessões ficam em `entreagente-auth.json`, com senhas protegidas por hash. Cada conta tem um ID permanente (UUID), um e-mail único, um celular e uma senha. O login aceita o e-mail ou o ID junto com a senha. Alterar o e-mail mantém o ID e a ficha profissional. O nome no topo abre a edição da conta e mostra o ID de acesso.

## Testar o cadastro e o perfil

1. Em **Cadastro**, informe nome, e-mail, celular com DDD e senha. Escolha **Morador**, **Moderador de condomínio** ou **Prestador de serviços**. O prestador informa também a categoria e os serviços oferecidos.
2. Entre com o e-mail ou o ID e a senha. O aplicativo abre a tela do papel gravado na conta. O moderador vê **Painel de moderação**, o morador vê sua comunidade e o prestador vê **Meu perfil profissional**.
3. Como moderador, clique em **Criar nova comunidade**. Selecione-a e clique em **Convidar participante**. Em outra janela ou perfil do navegador, entre como convidado e aceite nas notificações. A criação de comunidades cabe ao perfil de moderador. O criador e seus moderadores locais podem convidar participantes para a comunidade que administram.
4. Na tela inicial, selecione uma comunidade e escreva em **Feed da comunidade**. Os três perfis participantes podem ler e publicar texto de até 1.000 caracteres. As publicações mais recentes aparecem primeiro e ficam salvas no servidor.
5. No perfil do prestador, clique em **Editar perfil profissional** para atualizar dados. E-mail e celular aparecem separadamente no contato profissional para usuários conectados. O botão **Copiar link do perfil** gera um endereço estável com nome, categoria e serviços que também abre sem login. Para compartilhar dentro da rede, abra o sistema pelo IP ou nome do servidor antes de copiar o link. Um endereço com `localhost` aponta para o dispositivo de quem o abre.
6. Uma conta de morador pode escolher **Criar meu perfil profissional** mantendo o mesmo ID. Na atualização de dados antigos, moradores que já criavam ou moderavam uma comunidade recebem o perfil de moderador. O sistema mantém os vínculos de participação e reconhece números de celular no campo de contato anterior.

No código, o campo `account.id` identifica a conta. A ficha tem seu próprio `id` para receber indicações e guarda o ID da conta em `ownerId`. O índice de e-mails é reconstruído ao iniciar o servidor usando os arquivos existentes.

Os profissionais cadastrados aparecem para indicação em qualquer comunidade. Ao indicar, o morador escolhe um profissional e registra sua experiência. Imagens JPG, PNG ou WebP de até 2 MB ficam em entreagente-images/ no servidor. Esses arquivos são ignorados pelo Git.

Cada morador pode excluir suas próprias experiências pelo perfil do profissional. Convites aparecem nas notificações da conta com o email informado. A página consulta novidades a cada três segundos. Os registros locais da versão anterior são descartados ao abrir a página atualizada.

O cadastro e o login exigem que a página seja aberta pelo servidor; abrir o HTML diretamente não permite entrar. O servidor precisa continuar ligado para os outros dispositivos acessarem o aplicativo. A conexão HTTP local não criptografa senhas em trânsito e o email não é verificado: use apenas em uma rede de teste confiável, sem dados reais, e não exponha o servidor à internet. Para uso público, configure HTTPS, verificação de email e controles de acesso no servidor.

Execute `npm test` para verificar cadastro, sessão, perfis, convites, publicação, compartilhamento e migração.
