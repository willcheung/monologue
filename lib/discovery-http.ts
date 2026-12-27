export const discoveryHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "public, max-age=300, s-maxage=3600",
  "Access-Control-Allow-Origin": "*",
  "X-Content-Type-Options": "nosniff",
};

export function discoveryJson(body: unknown) {
  return Response.json(body, { headers: discoveryHeaders });
}
