# Brand-o-checker

MVP de auditoria de marca no navegador. Você escolhe (ou edita) as regras de um brandbook em JSON, sobe uma peça em PNG/JPG e recebe um **Brand Score** com diagnóstico por critério, marcações sobre a imagem e um relatório em Markdown pronto para colar no Jira/Slack.

## O que é real e o que é simulado

Esta é uma versão de prova de conceito. Vale deixar claro:

| Parte | Status |
| --- | --- |
| Extração de cores dos pixels (Canvas, quantização + clusterização) | **Real** |
| Distância perceptual entre cor da peça e paleta oficial (Delta-E **CIEDE2000**) | **Real** |
| Mapa de desvios: pixels fora da paleta, antes/depois e cor oficial sugerida | **Real** |
| Proporção cromática: área de cada cor oficial vs. faixa do manual (só quando o manual traz o número) | **Real** |
| Contraste WCAG nas bordas entre cores oficiais que se tocam | **Real** |
| Regras editáveis ao vivo (o score recalcula ao mudar o JSON) | **Real** |
| Exportar relatório em Markdown | **Real** |
| Raio-X do manual (cores, fontes, regras em texto, página de origem) | **Real**, só na leitura local |
| Leitura de PDF de manual | **Dois modos.** Local (padrão, grátis): pdf.js no navegador lê cores em hex/RGB/CMYK/Pantone, fontes embutidas e regras em texto. Por IA (opcional): a API da Anthropic lê o manual inteiro. Nos dois casos, revise o JSON (o app o abre automaticamente) |
| Identificação de tipografia | **Heurística** — não há OCR nem análise de glifos |
| Área de respiro do logo e tom de voz | **Heurística** — os valores vêm de faixas fixas; nas peças de exemplo, os desvios são pré-definidos |

## Rodando localmente

Requer Node 20+.

```bash
npm install
npm run dev   # só o front (sem leitura de PDF; veja "Desenvolvimento local")
```

Outros comandos:

```bash
npm run typecheck   # tsc --noEmit (modo strict)
npm run build       # typecheck + build de produção em dist/
npm run preview     # serve o build localmente
```

## Leitura de manual: dois modos

**Local (padrão, grátis).** Roda 100% no navegador com pdf.js. Sem servidor, sem chave e sem limite de 4 MB. Lê só o que está como **texto** no PDF:

- cores escritas como `#RRGGBB`, `RGB 37 99 235`, `rgb(37, 99, 235)` ou `R 37 G 99 B 235`;
- nomes das fontes embutidas (as mais usadas viram `primaryFont` e `secondaryFont`; podem ser as do próprio documento, não as da marca);
- o nome da cor é um palpite (texto ao lado ou logo acima); papéis, logo, contraste e tom de voz **não** são lidos;
- PDF escaneado ou com cores só em imagem não funciona: use o JSON manual ou o modo IA.

**Por IA (opcional, marque a caixa no app).** Precisa de chave e de crédito na API da Anthropic. Veja a seção abaixo.

## Leitura por IA (Vercel)

O upload de PDF chama a função `api/extract-manual.ts`, que envia o documento ao modelo e força uma resposta estruturada no formato das regras. A saída é validada (hex normalizados, campos desconhecidos descartados) e campos ausentes no manual ficam de fora em vez de inventados.

**Configuração na Vercel**

1. Em *Settings → Environment Variables*, crie `ANTHROPIC_API_KEY` (e, opcionalmente, `ANTHROPIC_MODEL`).
2. Faça um novo deploy (variáveis só valem para deploys criados depois de salvas).
3. Defina um limite de gasto para a chave no console da Anthropic. O endpoint é público: sem isso, qualquer pessoa com a URL pode gerar custo na sua chave. Considere também uma regra de rate limit no Vercel Firewall.

**Limites**

- PDF de até ~4 MB: as funções da Vercel aceitam no máximo 4,5 MB de corpo. Para manuais maiores, comprima o arquivo ou exporte só as páginas de identidade. A API também limita o número de páginas por PDF (100 na documentação consultada).
- Brandbooks em PDF escaneado ou com muito texto em imagem funcionam pior; revise o resultado.

**Desenvolvimento local**

`npm run dev` serve só o front. Para testar a leitura de PDF localmente:

```bash
npm i -g vercel
cp .env.example .env.local   # preencha ANTHROPIC_API_KEY
vercel dev
```

## Formato das regras (JSON)

Todos os campos são opcionais; o que faltar cai em valores padrão.

```json
{
  "brand": "Aura Tech",
  "palette": {
    "toleranceDeltaE": 14,
    "colors": [
      { "name": "Electric Cobalt", "hex": "#2563EB", "role": "Primária / Ação", "expectedShare": "15-30%" }
    ]
  },
  "typography": { "primaryFont": "Space Grotesk", "minHierarchyRatio": 2.2 },
  "logo": { "clearspaceModule": "1.5x altura do símbolo", "minMarginPercent": 6 },
  "contrast": { "minWcagRatio": 4.5 },
  "artDirection": { "style": "...", "toneOfVoice": "..." }
}
```

## Como a nota é calculada

A nota usa **só o que foi medido** na peça; o que não é medido aparece no diagnóstico como "não entra na nota".

| Pilar | Peso base | O que mede |
| --- | --- | --- |
| Aderência à paleta | 50 | 100 − % da área fora da paleta (ΔE2000 ≤ tolerância) |
| Proporção cromática | 20 | área de cada cor oficial (sobre a área que está na paleta) vs. faixa do manual |
| Contraste nas bordas | 30 | 100 − % das bordas entre cores oficiais com contraste abaixo do mínimo WCAG |

Os pesos são renormalizados para somar 100 entre os pilares medidos: sem proporção no manual, o pilar sai e a nota usa paleta e contraste. Logo, tipografia e tom de voz **não** entram (ainda não há OCR nem visão computacional).

- `palette.toleranceDeltaE` é em **ΔE2000** (padrão 8; ~2 é quase imperceptível, acima de 12 é frouxo). JSONs antigos feitos para CIE76 (padrão 14) ficam mais permissivos: vale baixar o valor.
- `expectedShare` aceita `"50%"` (aceita ±10 pontos) ou `"15-30%"` (faixa exata). Qualquer outro texto é ignorado. A leitura local só preenche quando o manual escreve a proporção junto do nome da cor ("50% verde, 35% creme").
- Bordas, antialiasing e texto muito fino ficam fora da medição de cor; o contraste nas bordas só é medido quando há bordas suficientes entre cores oficiais (senão a tela avisa que é estimativa).

## Estrutura

```
api/
  extract-manual.ts  # Vercel Function: PDF -> regras JSON (API da Anthropic), modo IA
  extract-ds-url.ts  # Vercel Function: URL de Design System -> regras JSON
src/
  App.tsx      # lógica de cor, motor de auditoria e interface (arquivo único por enquanto)
  lib/pdfLocal.ts  # leitura local de PDF: monta as regras a partir do texto lido
  lib/pdfText.ts   # pdf.js: texto com posição, fontes reais, prévia de página (carregado sob demanda)
  lib/colorBlocks.ts  # agrupa HEX/RGB/CMYK/Pantone + nome por proximidade
  lib/manualXray.ts   # regras em texto (não/sempre/medida) com página de origem
  lib/proportions.ts  # "50% verde, 35% creme" -> expectedShare; nível WCAG (AA/AAA)
  lib/color.ts        # CIEDE2000, Lab, contraste WCAG
  lib/deviation.ts    # medição por pixel: desvios, proporção e contraste nas bordas
  lib/audit.ts        # nota e checklist a partir das medições
  components/DeviationViewer.tsx  # abas Original / Desvios / Antes-depois
  components/ManualXray.tsx       # Raio-X do manual
  components/MeasurementPanel.tsx # barras de proporção e pares de cores que se tocam
  components/UploadDropzone.tsx  # dropzone (arrastar/soltar) com estados vazio, arrastando, carregando e erro
  types.ts     # tipos compartilhados
  main.tsx     # entrypoint
  index.css    # Tailwind v4
```

## Stack

React 19, TypeScript, Vite, Tailwind CSS v4, lucide-react, pdf.js (`pdfjs-dist`), Vercel Functions + `@anthropic-ai/sdk` (modo IA).
