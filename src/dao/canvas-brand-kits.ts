import type { Brand } from "@/model/canvas-brand";
import { getDb } from "./mongo";

type BrandDocument = {
  _id: string;
  scope: string;
  name: string;
  kit: Brand;
  updatedAt: Date;
};
export async function brandKitsCollection() {
  return (await getDb()).collection<BrandDocument>("canvas_brand_kits");
}
