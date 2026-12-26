export interface FreeResourcePage {
  kind: "deals" | "giveaways" | "redeem-codes";
  name: string;
  englishName: string;
  icon: string;
  title: string;
  englishTitle: string;
  description: string;
  englishDescription: string;
}
export const resourcePages: Record<string, FreeResourcePage>;
