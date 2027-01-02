export const HELP_TIPS = {
  conformityScore:
    "A 0–100 summary of how closely the portfolio matches its policy. It is not a prediction of returns.",
  bucket:
    "A group of holdings with a shared portfolio role. Cash is tracked on its own and also counts inside diversifiers.",
  headroom:
    "The percentage points between a holding's current bucket weight and the nearest band edge. If the band ends at 10% and the weight is 8%, headroom is 2 percentage points.",
  singleNameCap:
    "A maximum portfolio weight for one company's stock, combined across accounts. At a 5% limit, a 6% holding is 1 percentage point over.",
  themeConcentration:
    "A check on how much of the portfolio shares a theme, such as AI and data centers. Holdings must be tagged before Keel can measure it.",
  dataGap:
    "A data gap means a needed fact is missing. Foreign-company filings may be partial, so Keel sends the holding for review rather than guessing.",
  userOverride:
    "Your bucket choice takes precedence over automatic rules and AI suggestions until you change it.",
  deterministicRule:
    "A fixed rule uses instrument type to assign a bucket without a model. For example, a money-market fund is classified as cash.",
  durabilityScore:
    "A 0–100 summary of five tests of earnings durability. It describes reported evidence, not future returns or whether to buy or sell.",
  debtLoad:
    "This test checks whether debt looks manageable relative to earnings and interest costs. Lower net debt compared with EBITDA generally scores better.",
  cashGeneration:
    "This test checks whether operating cash flow remains after capital spending and how consistently cash supports reported earnings.",
  returnOnCapital:
    "This test measures after-tax operating profit against the capital used by the business. It is not a forecast of future returns.",
  earningsStability:
    "This test looks at annual earnings history and how much earnings varied or fell into a loss.",
  valuationTest:
    "This test compares today's price-to-earnings ratio with Keel's configured valuation anchors. Historical valuation comparisons remain unavailable until Keel has price history.",
  durabilityTrafficLight:
    "Sturdy, mixed, and fragile summarize the score's configured range. The word and score are always shown; color is only an extra cue.",
  durabilityConfidence:
    "This describes how much of the requested evidence is available. For example, a result based on three of five tests is less complete, not a prediction that the score is wrong.",
} as const;

export type HelpTipTopic = keyof typeof HELP_TIPS;
