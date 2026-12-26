export const dynamic = "force-dynamic"; export default async function P() { await new Promise((r) => setTimeout(r, 1500)); throw new Error("zz-nav test"); }
