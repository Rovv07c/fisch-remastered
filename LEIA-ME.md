# Fisch Remastered v0.8

## Jogar no navegador

1. Extraia o ZIP inteiro. Abra a pasta no VS Code e use **Live Server** no `index.html`. Também funciona com `python -m http.server 8000` na pasta extraída, em [localhost:8000](http://localhost:8000).
2. Entre como mestre ou escolha uma ficha local. Uma campanha nova inclui três fichas de demonstração, equipamento inicial, três regiões, uma loja e uma missão.
3. Use **Mapa e ações** para ver a posição, os serviços e as missões. O mestre conduz a pescaria em **Pesca** e organiza clima e eventos em **Mundo**. Os resultados vêm dos dados físicos.
4. Use **Backup da campanha** para exportar ou restaurar um JSON. Para continuar um salvamento local do checkpoint, abra o site na mesma origem do navegador (mesmo protocolo, endereço e porta) ou importe o JSON exportado na versão anterior. A chave de salvamento `fisch-demo` e as chaves antigas de catálogo continuam compatíveis.

## Instalar no Supabase

Faça o primeiro teste em um projeto Supabase separado e publique o site estático em uma URL de teste ou use o servidor local.

1. No **SQL Editor**, execute **`supabase/migracao-v08.sql`**. O script instala as estruturas da v0.8 em uma transação, pode ser reaplicado, mantém as tabelas da v0.7 disponíveis e configura avisos seguros do Realtime. Se você já instalou uma versão anterior da v0.8, execute este arquivo atualizado uma vez para ativar os avisos; ele adiciona uma tabela de sinais sem substituir a campanha.
2. Em **Authentication → Users**, crie ou identifique uma conta com e-mail confirmado, copie seu UUID e conceda o papel de mestre uma vez pelo SQL Editor:

   ```sql
   insert into public.fisch_v08_masters (user_id)
   values ('SUBSTITUA_PELO_UUID_DO_MESTRE'::uuid)
   on conflict do nothing;
   ```

   Use esse passo também para um mestre da v0.7. Contas confirmadas fora da lista entram como jogadores.
3. Abra `online.html`. Em **Conexão Supabase**, informe a URL HTTPS do projeto e a chave pública **publishable** ou **anon**. Você também pode preencher `config.js` para definir os valores padrão no site. Chaves de servidor ficam fora desses arquivos.
4. Habilite login por e-mail e senha em **Authentication**. Para cadastro público, abra **Cadastrar** no site e configure o endereço do site e os redirecionamentos permitidos no Supabase. Se a confirmação de e-mail estiver ativa, o jogador confirma a mensagem antes de entrar. O envio de e-mails depende da configuração do projeto.
5. Entre como mestre. Selecione **Criar campanha inicial** ou consulte a revisão e publique um JSON exportado. Em **Vincular jogadores à campanha**, carregue as contas confirmadas. Escolha **Criar ficha inicial** ou **Usar ficha de …** para conservar o progresso de uma ficha já importada.
6. Abra **Painel integrado do mestre** e deixe-o aberto durante a sessão. As alterações salvas e ações enviadas avisam as telas em tempo real; há uma checagem de segurança a cada 60 segundos para recuperar uma conexão interrompida. A ficha online permite enviar ações, inclusive o D20 do jogador durante as puxadas. O mestre informa o D20 do peixe e controla os dados que devem ficar em segredo.
7. Teste com duas contas. Confira a vez de cada jogador, um envio de ação, uma compra aprovada, o inventário, o bestiário e o backup. Em caso de conflito, baixe a cópia de recuperação e consulte a revisão atual antes de publicar qualquer substituição.

### Fluxo do jogador online

- A ficha tem abas de **Resumo, Ações, Compras, Inventário, Bestiário, Avisos, Moradores, Manual e Jornais**. Em **Compras**, o jogador escolhe ilha, região, loja, oferta e quantidade. A tela mostra horário, estoque e total, e só envia o pedido quando ele está na região da loja, a loja está aberta e é o turno dele.
- O pedido aparece na fila do mestre. Ao confirmar presença e aprovar, o site desconta o dinheiro, reduz o estoque e entrega o item automaticamente. Recusas e respostas aparecem no histórico do jogador. Vendas de capturas ao BCP seguem o mesmo fluxo de pedido e aprovação.
- Ações de campanha, incluindo compras, vendas, cancelamentos, viagens, missões, fabricação e uso de itens, só podem ser enviadas no turno do jogador. Fora do turno, ele pode trocar vara e linha equipadas; a troca exige estar fora da pescaria. A troca de balde continua restrita ao turno.
- Em **Ações → Pescar**, o jogador começa a pescaria no próprio turno. O mestre vê o pedido e informa o resultado do D4 físico de espera. Nos turnos seguintes, o jogador escolhe **Esperar**, **Tentar outra vez** (novo D4) ou **Recolher a vara**. A pescaria fica salva entre turnos e pode ser cancelada no turno do jogador.
- Quando o mestre define a espécie e o peso, o jogo calcula o alvo do jogador pelas puxadas das regras da espécie e o alvo do peixe pela resiliência da vara, resistência e força do jogador. A cada disputa, os dois rolam D20 e o jogador registra quem venceu. Ao atingir o alvo, a captura é encerrada; se o peixe atingir o alvo dele, o mestre rola D20 para verificar se a linha arrebenta.
- Cada espécie tem **XP por captura** editável em **Espécies**. O XP é entregue automaticamente ao registrar a captura; descobrir uma espécie pela primeira vez concede o dobro. Peixes que ainda não têm XP salvo usam o valor padrão da raridade até serem editados.
- O site usa efeitos sonoros curtos para ações, pescaria, vitória, captura, subida de nível e dinheiro recebido. Não há música. O navegador pode exigir um primeiro toque/clique para liberar áudio.
- Em **Jornais**, o mestre pode excluir uma edição publicada. O site remove cópias e ofertas ligadas àquela edição e recusa pedidos de compra ainda pendentes. Excluir a identidade de um jornal remove todas as edições e aplica a mesma limpeza. O site pede confirmação antes de excluir.
- O painel online usa o espaço largo no computador e reorganiza abas, formulários e cartões para celular. Os formulários preservam a seleção atual enquanto o jogador edita.

Documentação do Supabase: [chaves do projeto](https://supabase.com/docs/guides/api/api-keys) e [configuração de URLs de autenticação](https://supabase.com/docs/guides/auth/redirect-urls).

### Migrar uma campanha da v0.7

- Trabalhe numa cópia isolada do banco que tenha as tabelas da v0.7. Use **Baixar cópia da v0.7** com uma conta autorizada como mestre nas duas versões. A leitura preserva IDs de jogadores e itens, inventário, bestiário, espécies, manual, relógio, NPCs, relações, lojas de texto e XP. Pause edições durante essa exportação porque as tabelas são lidas em páginas.
- Confira o JSON no modo local ou publique como primeira revisão online. Contas com os mesmos UUIDs reconhecem suas fichas. Se os UUIDs mudaram, vincule as fichas originais pelo painel. Senhas e sessões de autenticação são mantidas no serviço de contas. O JSON contém dados da campanha.
- Lojas antigas de texto continuam no painel de referência. Configure ofertas e estoque em **Comércio** quando quiser processar compras dessas lojas pelo jogo. Peixes antigos sem data continuam identificados como **Sem data de captura**.
- Em campanhas antigas, use **Mapa e ações → Preparar a região e o jogador** para posicionar as fichas e configurar os serviços. Isso habilita viagens e controle de presença por região. Regiões e atributos antigos são mantidos. Regras de clima legadas com “Limpo” também se aplicam a “Ensolarado”.
- Compras e vendas de fichas posicionadas consomem um turno ao aprovar. Fichas antigas sem posição mantêm o fluxo de aprovação anterior até serem posicionadas.

### Balanceamento desta versão

- A caminhada usa D4 dentro da região ou D8 entre regiões da mesma ilha, com redução pela Velocidade e mínimo de um turno. Com o campo em branco, use dois ou quatro turnos, respectivamente. Barcos levam três turnos.
- A isca é preservada com 1–2 em D10. Redes têm capacidade de 2, 4, 6 ou 8 capturas, nas janelas de 24 rodadas, 1, 3 ou 7 dias. A vigia evita fugas, e a retirada desgasta a rede.
- A lança tem alcance de 3 m e +4 de mira. O arpão alcança 10 m e dá +1. Use D20, mire contra 10 + distância e resolva a disputa normal após acertar.
- O balde tolera até 25% de excesso na ação **Forçar no balde**. A tentativa usa D20 e gasta 20 de durabilidade. Em caso de quebra, as capturas derramadas continuam registradas na região.
- Negociação de venda usa D20 + Carisma + interpretação de 0 a 10. Totais de 15, 22 e 30 concedem respectivamente 5%, 10% e 15%. Cada captura pode entrar em uma tentativa.
- O Manual de bordo traz as regras de necessidades, conservação, licenças, academia, missões, mergulho, prêmios e serviços. Preços e disponibilidade de atividades podem ser ajustados na campanha.

## Testes

- `npm test` executa as regressões do checkpoint e os testes de regras da v0.8.
- `npm install` e `npm run test:sql` executam a migração em PostgreSQL local via PGlite com contas e dados fictícios. O teste cobre reexecução, permissões, isolamento de dados, revisão e fila.
- `node test-beta19.mjs` verifica XP por espécie, contadores de disputa, espera, nova tentativa, cancelamento e quebra de linha.
- Para repetir os testes do navegador, instale Playwright para Python e o navegador Chromium. Rode `python test-browser-v08.py`, `python test-browser13.py` e `python test-browser14.py`. Você pode indicar outro executável Chromium com a variável `FISCH_CHROMIUM`. Os dois últimos testes simulam o Supabase.
- A migração e as permissões do Realtime foram testadas localmente no PostgreSQL via PGlite. Os testes de regras e sincronização rodam com `npm test`; o login e as notificações no Supabase hospedado dependem do projeto escolhido.
