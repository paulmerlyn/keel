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
} as const;

export type HelpTipTopic = keyof typeof HELP_TIPS;
