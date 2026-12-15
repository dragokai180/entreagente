# entreagente

O EntreAgente organiza os prestadores de serviços de cada condomínio. Moradores encontram profissionais por nome, categoria ou serviço, consultam avaliações de vizinhos, salvam contatos e indicam quem já contrataram. Prestadores mantêm a própria ficha e divulgam seus serviços. A administração gerencia participantes e modera as avaliações.

## Como usar o diretório

- **Prestadores** mostra os profissionais que participam do condomínio selecionado e os indicados pelos moradores. Quem ainda não recebeu avaliações aparece identificado. Troque o condomínio no seletor para consultar outra lista.
- **Indicar profissional** abre o formulário para indicar alguém de fora do aplicativo ou escolher uma ficha existente. **Pedir indicação** abre uma publicação no mural para pedir sugestões aos vizinhos.
- **Minhas indicações** reúne as indicações que você publicou. **Salvos** reúne os profissionais marcados com o coração no condomínio selecionado.
- **Meu perfil** permite ao prestador editar a ficha, conferir quantas avaliações e recomendações recebeu em cada condomínio e divulgar um serviço no mural. A administração pode convidar participantes e remover avaliações do seu condomínio. Um prestador que participa da comunidade continua listado após a remoção das avaliações.

O **Mural**, as **Conversas**, as **Atividades** e a **Agenda** ficam nas outras abas. Usuários autorizados acessam a portaria pelo topo.

## Executar no VS Code

Use Node.js 22.13 ou superior. No terminal da pasta do projeto, execute `npm test` e depois `npm start`. No PowerShell do Windows, também é possível usar `npm.cmd test` e `npm.cmd start`. Abra http://localhost:3000. O servidor usa apenas módulos incluídos no Node.js, entre eles SQLite.

Para testar com duas pessoas no mesmo computador, use uma janela normal e outra anônima ou dois perfis do navegador. Cadastre um moderador e um morador, crie o condomínio na conta do moderador e convide o e-mail do morador. Aceite o convite na outra janela. Para testar reservas e piscina, vincule a unidade em **Agenda**.

## Compartilhar entre dispositivos

1. No computador que ficará ligado, abra um terminal nesta pasta e execute npm start.
2. Nesse computador, acesse http://localhost:3000.
3. Nos outros dispositivos da mesma rede, acesse http://IP-DO-COMPUTADOR:3000, substituindo pelo endereço de rede do computador que executa o servidor.
4. Se a conexão for bloqueada, libere a porta 3000 no firewall da rede local.

Os dados compartilhados ficam em `entreagente-data.json`. Contas e sessões ficam em `entreagente-auth.json`, com senhas protegidas por hash. Cada conta tem um ID permanente (UUID), um e-mail único, um celular e uma senha. O login aceita o e-mail ou o ID junto com a senha. Alterar o e-mail mantém o ID e a ficha profissional. O nome no topo abre a edição da conta e mostra o ID de acesso.

## Testar o cadastro e o perfil

1. Em **Cadastro**, informe nome, e-mail, celular com DDD e senha. Escolha **Morador**, **Moderador de condomínio** ou **Prestador de serviços**. O prestador informa também a categoria e os serviços oferecidos.
2. Entre com o e-mail ou o ID e a senha. Moradores e moderadores com condomínio entram em **Prestadores**. O prestador entra em **Meu perfil profissional**. Quem ainda não participa de um condomínio encontra os convites em **Meus condomínios**.
3. Como moderador, clique em **Criar nova comunidade**. Depois, em **Convidar**, informe o e-mail cadastrado do convidado. Em outro perfil de navegador, entre na conta convidada e aceite em **Ver convites**. O diretório do condomínio será aberto.
4. Em **Prestadores**, escolha **Pedir indicação**, escreva a mensagem e publique. Abra o **Mural** do mesmo condomínio na conta convidada para responder com uma indicação.
5. Em **Meu perfil**, o prestador pode selecionar **Editar perfil profissional** para atualizar dados. E-mail e celular aparecem separadamente no contato profissional para usuários conectados. O botão **Copiar link do perfil** gera um endereço estável com nome, categoria e serviços que também abre sem login. Para compartilhar dentro da rede, abra o sistema pelo IP ou nome do servidor antes de copiar o link. Um endereço com `localhost` aponta para o dispositivo de quem o abre.
6. Uma conta de morador pode escolher **Criar meu perfil profissional** mantendo o mesmo ID. Na atualização de dados antigos, moradores que já criavam ou moderavam uma comunidade recebem o perfil de moderador. O sistema mantém os vínculos de participação e reconhece números de celular no campo de contato anterior.

No código, o campo `account.id` identifica a conta. A ficha tem seu próprio `id` para receber indicações e guarda o ID da conta em `ownerId`. O índice de e-mails é reconstruído ao iniciar o servidor usando os arquivos existentes.

Em **Prestadores → Indicar profissional**, o morador informa o nome, a categoria e a experiência com alguém de fora do aplicativo. E-mail e celular profissionais são opcionais. A indicação fica no condomínio selecionado e não cria uma conta de acesso. Para recomendar alguém que já tem perfil ou já foi indicado nessa comunidade, use **Escolher profissional já cadastrado ou indicado**. Imagens JPG, PNG ou WebP de até 2 MB ficam em entreagente-images/ no servidor. Esses arquivos são ignorados pelo Git.

Cada morador pode excluir suas próprias experiências pelo perfil do profissional. Convites aparecem nas notificações da conta com o email informado. A página consulta novidades a cada três segundos. Os registros locais da versão anterior são descartados ao abrir a página atualizada.

O cadastro e o login exigem que a página seja aberta pelo servidor; abrir o HTML diretamente não permite entrar. O servidor precisa continuar ligado para os outros dispositivos acessarem o aplicativo. A conexão HTTP local não criptografa senhas em trânsito e o email não é verificado: use apenas em uma rede de teste confiável, sem dados reais, e não exponha o servidor à internet. Para uso público, configure HTTPS, verificação de email e controles de acesso no servidor.

## Usar o feed

- **Publicações e stories.** Os três perfis podem publicar texto ou uma foto JPG, PNG ou WebP de até 2 MB. A foto aceita legenda e descrição para leitores de tela. Os stories duram 24 horas. As publicações seguem a ordem da mais recente para a mais antiga, com avisos oficiais fixados no topo até a data escolhida pela moderação.
- **Pedidos de indicação e serviços.** Ao comentar um pedido, selecione um profissional do catálogo para vincular a ficha e as avaliações da comunidade. O prestador pode publicar uma oferta vinculada à própria ficha. O filtro permite exibir apenas serviços ou ocultá-los do feed.
- **Achados, doações e trocas.** O autor pode marcar um achado como devolvido, ou uma doação ou troca como reservada ou entregue. Nos eventos, os participantes podem confirmar ou cancelar a presença antes do horário de início.
- **Notificações.** Em **Preferências**, cada pessoa escolhe se quer receber avisos oficiais, respostas às suas publicações e ofertas de serviço. As notificações ficam no aplicativo.
- **Moderação.** Participantes podem denunciar uma publicação, um story ou um comentário. Em **Denúncias do feed**, a moderação local consulta o motivo e decide se mantém ou oculta o conteúdo.

## Estrutura do projeto

| Arquivo | Responsabilidade |
| --- | --- |
| `entreagente_mockup.html` | Tela de acesso, navegação, perfil, comunidades e catálogo |
| `community-feed.js`, `social-dialogs.js`, `feed.css` | Feed, interações, formulários e apresentação em celular e computador |
| `server.js`, `auth.js`, `communities.js` | Servidor, armazenamento, autenticação e participação nas comunidades |
| `social-api.js`, `social-model.js` | Rotas do feed e regras para publicação, interação, expiração e moderação |
| `image-format.js`, `public-profile.js`, `http-json.js` | Validação de imagens, página pública do prestador e leitura das requisições |
| `server.test.js`, `client.test.js` | Testes de integração, regras de acesso, migração e interface |

Execute `npm test` para verificar cadastro, sessão, perfis, convites, publicações, fotos, interações, notificações, moderação, expiração e migração dos dados anteriores.
## Atividades do condomínio

Abra **Atividades** para escolher uma categoria, criar um grupo ou entrar nele. Os participantes podem marcar encontros com data, horário e local. O sino no topo abre as notificações. Os dados de gestão ficam em `entreagente-condominio.sqlite`, na mesma pasta dos dados compartilhados. Execute uma instância do servidor por pasta de dados.
## Conversas

Em **Conversas**, abra um dos grupos de que participa ou envie uma mensagem privada à administração. O síndico acompanha os atendimentos nesse mesmo lugar. O histórico é persistente e novas mensagens aparecem na atualização automática.
## Agenda e reservas

Em **Agenda**, a administração vincula cada morador à sua unidade e cadastra os espaços, escolhendo confirmação automática ou aprovação. O morador reserva para sua unidade. O síndico também pode reservar em nome de uma unidade, bloquear horários de manutenção e decidir solicitações. A agenda reúne eventos do feed e encontros dos grupos de que você participa. Vincular um encontro a uma reserva usa o mesmo período.
Horários ocupados aceitam fila de espera por unidade. Ao solicitar a reserva, marque a opção de fila para ver sua posição. Um cancelamento ou recusa libera a vaga para a primeira solicitação compatível. Espaços com aprovação continuam exigindo a decisão do síndico.
## Convites da piscina

Em **Agenda → Visitantes da piscina**, o síndico abre períodos e define lotação de visitantes e limite por unidade. O morador emite um convite nominal e compartilha o código. A administração pode emitir em nome de uma unidade, revogar um convite e conferir a entrada. O código vale apenas no condomínio e no período indicados e permite uma única entrada.
## Portaria

O funcionário cria uma conta e informa ao síndico seu ID ou e-mail. Em **Agenda → Visitantes da piscina → Autorizar portaria**, a administração concede acesso à conferência daquele condomínio. O botão **Portaria** no topo permite escolher o condomínio, consultar um código e confirmar a entrada. O funcionário pode receber essa permissão sem participar da comunidade. A administração pode revogá-la na tela da piscina.

## Começar vazio ou explorar um condomínio preenchido

Abra **Ambientes**. **Meu condomínio** permite criar sua conta e cadastrar tudo do zero. Dados já salvos continuam disponíveis. **Explorar demonstração** abre o Residencial Ipê Amarelo com quatro perfis de teste. A demonstração tem seu próprio banco, arquivos e sessão. No servidor compartilhado, quem entra na demonstração tem acesso aos mesmos dados fictícios.

Na primeira carga, escolha **Moradora** para explorar seis profissionais com sete avaliações em seis categorias. Procure por “luminárias”, abra a ficha de Rui e salve o contato. Use **Trocar perfil → Prestador de serviços** para ver a experiência de Rui, editar a ficha ou divulgar um serviço. Em **Síndica**, confira os participantes e as opções de moderação.

## Script para preencher qualquer condomínio

Com o servidor em execução, abra outro terminal na pasta do projeto. Use uma conta que administra o condomínio desejado.

```powershell
npm.cmd run preencher -- --listar
npm.cmd run preencher -- --condominio "Jardim das Flores"
```

O script pede e-mail ou ID de acesso e senha. Para nomes repetidos, use `--id UUID`. Para outro servidor, acrescente `--servidor https://seu-endereco`. Em um terminal automatizado, use `--email` e a variável de ambiente `ENTREAGENTE_SENHA`. Também é possível executar diretamente `node scripts/preencher-condominio.js`.

O preenchimento acrescenta publicações e comentários, indicações, grupos de atividades, conversas, reservas e um registro histórico da piscina. Todos os exemplos são de texto. A primeira execução registra a carga pelo ID do condomínio. Repetir o comando preserva tanto os dados anteriores quanto as edições feitas depois. Em um condomínio que você administra, a ação **Preencher com exemplos** na aba **Prestadores** executa a mesma operação.

## Aplicativo para celular

**Android.** Instale o APK e escolha **Explorar demonstração** ou **Meu condomínio**. O APK executa o servidor local e guarda os dados no armazenamento privado do aplicativo. Você pode testar os perfis de demonstração e preencher seu próprio condomínio inclusive sem internet. No ambiente próprio, a ação **Preencher com exemplos** na aba **Prestadores** executa a mesma carga do script para o condomínio selecionado.

O aplicativo de teste **EntreAgente Serviços** usa o identificador `br.com.entreagente.prestadores`. Ele pode ser instalado junto com a versão anterior, `br.com.entreagente.mobile`. Cada instalação mantém dados separados. As contas locais da versão anterior permanecem nela.

Para vários celulares compartilharem o mesmo condomínio, escolha **Conectar ao servidor do condomínio** e informe o endereço HTTPS da instalação da equipe. Os registros criados apenas no aparelho continuam locais. Desinstalar o app ou limpar seu armazenamento remove os dados locais.

**iPhone e Android pelo navegador.** Abra o endereço HTTPS do servidor seguido de `/ambientes`. No Safari, use **Compartilhar → Adicionar à Tela de Início**. No Chrome, use **Instalar no celular** ou o menu do navegador. A versão web precisa de conexão com o servidor para consultar e alterar os dados. Para HTTPS direto no Node, configure `TLS_CERT_FILE` e `TLS_KEY_FILE` com um certificado confiável no celular e sua chave. Um proxy HTTPS também pode encaminhar o acesso ao servidor Node.

### Gerar o APK

Use Python 3.10+, JDK 17+ e o Android SDK, com `platforms;android-35`, `build-tools;35.0.0` e `ndk;27.2.12479018`. O APK inclui ARM de 32 bits, ARM64 e x86-64 e declara Android 8 ou superior. Use Android System WebView atualizado. No terminal na raiz do projeto, execute:

```powershell
py -3 android/build.py --sdk "$env:LOCALAPPDATA\Android\Sdk"
```

O arquivo gerado é `android/build/EntreAgente.apk`. O build verifica os pacotes do Node embarcado e do SQLite e assina o APK com uma chave de teste da máquina. Para a assinatura da equipe, defina `EA_ANDROID_KEYSTORE` e `EA_ANDROID_KEY_PASSWORD`. Conserve a chave para atualizar instalações existentes. O build inclui somente o código e os recursos estáticos do projeto.
