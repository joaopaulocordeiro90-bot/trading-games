# Trading Games 2.0 — staging técnico

Snapshot independente, não incorporar à main da V1. Base comercial: da4670e9d1e21cdaaee341b2440e19a4da66deeb.

- Portal V7 preservado (alteração exclusiva dos destinos de navegação).
- L1: mapa original, motor de cálculo e score extraídos sem a tela legada.
- L2/L3: arquivos aprovados reaproveitados.
- Iniciante e Expert: primeira interface nativa funcional, usando os dados originais e funções de custo, FIFO, MTM, demurrage, P&L e resultado extraídas da V1.
- Expert: prévia técnica **sem PIN**, não publicar como ambiente oficial antes de migrar a autenticação. Admin permanece pendente; não editar dados de produção a partir desta prévia.
- Testes executados no motor: compra, BID, vínculo, FIFO, restrição de corredor, prazo de embarque e caso aprovado L1. Testes completos de navegador, regressão econômica dos dois modos, admin e temas ainda pendentes.
- Progresso usa as mesmas chaves de localStorage; em GitHub Pages do mesmo domínio pode compartilhar progresso. Não pressupor portabilidade entre domínios/navegadores.

## Executar localmente

`python -m http.server 8080`, abrir http://localhost:8080/. O mapa utiliza Leaflet local e tiles Esri via rede.

## Transferir para o novo repositório

Criar o repositório vazio trading-games-v2. Exportar apenas a árvore deste snapshot, sem o histórico da V1, e adicionar os arquivos ao novo repositório. Não publicar a prévia Expert sem proteção.
