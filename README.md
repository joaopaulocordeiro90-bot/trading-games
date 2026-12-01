# Trading Games — Campanha 1.0 RC1

Candidato à versão estável de 30/11/2026. Site: https://joaopaulocordeiro90-bot.github.io/trading-games/

## Escopo
L1: originação pura, 5 rodadas. L2: 5 rodadas, dois modais. L3: 6 rodadas, interação Chicago/câmbio/físico/fretes e competição entre terminais. Porto único Santos, navio 60.000 t. Iniciante e Expert preservados.

## Operação e manutenção
- Dados canônicos em data/campaign/levels/levelN.json. Admin edita localmente e exporta o JSON; alterações L2/L3 não entram na versão pública até a publicação do arquivo validado. Os índices e tarifas recalculam custos dependentes. Os textos de reação precisam de revisão humana quando os índices forem editados.
- Cotações e notícias são simuladas; referências BRZ documentadas. Ferrovia georreferenciada a partir da malha Infra S.A./ANTT, não itinerário operacional homologado. Roteamento rodoviário público OSRM sem restrições específicas de caminhão.
- GitHub Pages estático, sem autenticação real, dados e respostas inspecionáveis. Não hospedar dados comerciais privados ou senhas. Recordes e desbloqueios locais, não ranking seguro.
- Publicar via main somente após PR e CI aprovados. A versão anterior permanece recuperável pelo commit b39e4344da862b5a26fdc9640bdadee14097a643.

## Homologação
Executar python .qa/validate_site.py; node .qa/test_level1_score.cjs; node .qa/test_multimodal.cjs; node .qa/test_multimodal_admin.cjs. O CI executa também testes Selenium desktop e emulação de celular, com capturas. A homologação comercial por usuários e testes em aparelhos físicos permanecem necessários antes de declarar a versão definitiva 1.0.

Ver docs/level1-final-calibration.md, docs/campaign-multimodal.md, docs/campaign-round-ui-v3.md e docs/homologacao-1-0.md.
