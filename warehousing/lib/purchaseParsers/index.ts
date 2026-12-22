import { goDaddyParser } from './godaddy'
import { amazonParser } from './amazon'
import { cambridgeWaterEmailParser } from './cambridgeWaterEmail'
import { costcoParser } from './costco'
import { officebuggyParser } from './officebuggy'
import { ulineParser } from './uline'
import type { ParsedPurchaseSuggestion, PurchaseParseInput, PurchaseParser } from './types'

const parsers: PurchaseParser[] = [
  goDaddyParser,
  cambridgeWaterEmailParser,
  ulineParser,
  officebuggyParser,
  costcoParser,
  amazonParser,
  // Add other supplier parsers here as needed.
]

export function parsePurchaseInput(input: PurchaseParseInput): ParsedPurchaseSuggestion {
  const parser = parsers.find(candidate => candidate.canParse(input))
  if (!parser) {
    return {
      parserId: null,
      lines: [],
      warnings: ['No supported vendor parser matched this content.'],
    }
  }
  return parser.parse(input)
}

export type { ParsedPurchaseLine, ParsedPurchaseSuggestion, PurchaseParseInput, PurchaseParser } from './types'
