// Keep the idle development badge clear of mobile controls in local preview.
export default function nextConfig() {
  return process.env.ANRVS_PREVIEW === "1" ? { devIndicators: false } : {};
}
